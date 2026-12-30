// Unit tests for pure PWA detection/lifecycle logic (src/platform/pwa-core.js),
// entry-point wiring (src/platform/pwa.js + src/main.js), and static bundle
// gates in tools/compat-lint.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  UPDATE_CHECK_MS,
  isStandaloneMode,
  isIOSSafari,
  requestPersistentStorage,
  initPWA,
} from '../src/platform/pwa-core.js';

const rootUrl = new URL('..', import.meta.url);
const root = fileURLToPath(rootUrl);
const read = (p) => readFileSync(new URL(p, rootUrl), 'utf8');

// --- Mock environment helpers ------------------------------------------------

function makeEventHost(initial = {}) {
  const listeners = new Map();
  return {
    ...initial,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    listenerCount(type) {
      return (listeners.get(type) || []).length;
    },
  };
}

function makeHarness({
  userAgent = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  platform = 'Linux x86_64',
  maxTouchPoints = 0,
  standalone = false,
  displayStandalone = false,
  onLine = true,
  storage = null,
  visibilityState = 'visible',
} = {}) {
  const nav = { userAgent, platform, maxTouchPoints, onLine };
  if (standalone) nav.standalone = true;
  if (storage) nav.storage = storage;

  const win = makeEventHost({
    navigator: nav,
    matchMedia: (query) => ({ matches: query === '(display-mode: standalone)' && displayStandalone }),
  });
  const doc = makeEventHost({ visibilityState });

  const intervals = [];
  const setIntervalFn = (fn, ms) => {
    const record = { fn, ms };
    intervals.push(record);
    return intervals.length;
  };

  let swOptions = null;
  const updateCalls = [];
  const updateHandle = async (reloadPage) => {
    updateCalls.push(reloadPage);
  };
  const registerSW = (options) => {
    swOptions = options;
    return updateHandle;
  };

  return {
    win,
    doc,
    nav,
    intervals,
    setIntervalFn,
    registerSW,
    updateHandle,
    updateCalls,
    getSwOptions: () => swOptions,
  };
}

// --- isStandaloneMode --------------------------------------------------------

test('isStandaloneMode detects iOS standalone flag, display-mode media query, and handles errors', () => {
  assert.equal(isStandaloneMode(null), false);
  assert.equal(isStandaloneMode(undefined), false);
  assert.equal(isStandaloneMode({}), false);
  assert.equal(isStandaloneMode({ navigator: { standalone: true } }), true);
  assert.equal(
    isStandaloneMode({
      navigator: { standalone: false },
      matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
    }),
    true,
  );
  assert.equal(
    isStandaloneMode({
      navigator: { standalone: false },
      matchMedia: () => ({ matches: false }),
    }),
    false,
  );
  assert.equal(
    isStandaloneMode({
      navigator: {},
      matchMedia: () => { throw new Error('matchMedia unavailable'); },
    }),
    false,
  );
});

// --- isIOSSafari -------------------------------------------------------------

test('isIOSSafari matches iPhone/iPad/iPod and iPadOS desktop UA, excludes other browsers and standalone', () => {
  const iosSafariUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1';
  const iPadDesktopUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Safari/605.1.15';

  assert.equal(isIOSSafari(null), false);
  assert.equal(isIOSSafari({ navigator: { userAgent: iosSafariUA } }), true);
  assert.equal(isIOSSafari({ navigator: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1' } }), true);
  assert.equal(isIOSSafari({ navigator: { userAgent: 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1' } }), true);
  assert.equal(
    isIOSSafari({ navigator: { userAgent: iPadDesktopUA, platform: 'MacIntel', maxTouchPoints: 5 } }),
    true,
    'iPadOS reporting MacIntel with touch points counts as iOS Safari',
  );
  assert.equal(
    isIOSSafari({ navigator: { userAgent: iPadDesktopUA, platform: 'MacIntel', maxTouchPoints: 0 } }),
    false,
    'macOS desktop Safari must not match',
  );
  assert.equal(
    isIOSSafari({ navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0' } }),
    false,
    'in-app WebViews have no Add to Home Screen',
  );

  for (const token of ['CriOS/120.0', 'FxiOS/120.0', 'EdgiOS/120.0', 'OPiOS/16.0']) {
    assert.equal(
      isIOSSafari({ navigator: { userAgent: `${iosSafariUA} ${token}` } }),
      false,
      `${token} must be excluded`,
    );
  }

  assert.equal(
    isIOSSafari({ navigator: { userAgent: iosSafariUA, standalone: true } }),
    false,
    'already installed standalone app must return false',
  );
  assert.equal(
    isIOSSafari({
      navigator: { userAgent: iosSafariUA },
      matchMedia: () => ({ matches: true }),
    }),
    false,
    'standalone display-mode must return false',
  );
  assert.equal(
    isIOSSafari({ navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0' } }),
    false,
  );
});

// --- requestPersistentStorage ------------------------------------------------

test('requestPersistentStorage handles missing API, already-persisted, persist grant/deny, and rejections', async () => {
  assert.equal(await requestPersistentStorage(null), false);
  assert.equal(await requestPersistentStorage({}), false);
  assert.equal(await requestPersistentStorage({ storage: {} }), false);

  let persistCalls = 0;
  const alreadyPersisted = {
    storage: {
      persisted: async () => true,
      persist: async () => { persistCalls += 1; return true; },
    },
  };
  assert.equal(await requestPersistentStorage(alreadyPersisted), true);
  assert.equal(persistCalls, 0, 'must not call persist() when already persisted');

  const granted = {
    storage: {
      persisted: async () => false,
      persist: async () => true,
    },
  };
  assert.equal(await requestPersistentStorage(granted), true);

  const denied = {
    storage: {
      persisted: async () => false,
      persist: async () => false,
    },
  };
  assert.equal(await requestPersistentStorage(denied), false);

  const noPersistedMethod = {
    storage: {
      persist: async () => true,
    },
  };
  assert.equal(await requestPersistentStorage(noPersistedMethod), true);

  const rejecting = {
    storage: {
      persisted: async () => { throw new Error('storage error'); },
      persist: async () => true,
    },
  };
  assert.equal(await requestPersistentStorage(rejecting), false);
});

// --- initPWA lifecycle -------------------------------------------------------

test('initPWA applies update immediately when document is hidden on onNeedRefresh', () => {
  const h = makeHarness({ visibilityState: 'hidden' });
  let readyCalled = 0;
  const returned = initPWA(
    { onUpdateReady: () => { readyCalled += 1; } },
    { registerSW: h.registerSW, win: h.win, doc: h.doc, nav: h.nav, setIntervalFn: h.setIntervalFn },
  );

  assert.equal(returned, h.updateHandle);
  assert.equal(h.getSwOptions().immediate, true);

  h.getSwOptions().onNeedRefresh();
  assert.deepEqual(h.updateCalls, [true]);
  assert.equal(readyCalled, 0, 'onUpdateReady must not be called when hidden');

  // Subsequent hidden visibilitychange should not trigger a duplicate reload.
  h.doc.dispatch('visibilitychange');
  assert.deepEqual(h.updateCalls, [true]);
});

test('initPWA defers update until document becomes hidden or apply callback is invoked', () => {
  const h = makeHarness({ visibilityState: 'visible' });
  const applyCallbacks = [];
  initPWA(
    { onUpdateReady: (apply) => applyCallbacks.push(apply) },
    { registerSW: h.registerSW, win: h.win, doc: h.doc, nav: h.nav, setIntervalFn: h.setIntervalFn },
  );

  h.getSwOptions().onNeedRefresh();
  assert.deepEqual(h.updateCalls, [], 'must not reload while document is visible');
  assert.equal(applyCallbacks.length, 1);

  // Staying visible does not apply the update.
  h.doc.dispatch('visibilitychange');
  assert.deepEqual(h.updateCalls, []);

  // Switching away / hiding applies the pending update once.
  h.doc.visibilityState = 'hidden';
  h.doc.dispatch('visibilitychange');
  assert.deepEqual(h.updateCalls, [true]);

  // A second hidden event does not re-apply.
  h.doc.dispatch('visibilitychange');
  assert.deepEqual(h.updateCalls, [true]);

  // Calling the explicit apply callback also triggers update(true) and clears updatePending.
  h.doc.visibilityState = 'visible';
  h.getSwOptions().onNeedRefresh();
  assert.equal(applyCallbacks.length, 2);
  applyCallbacks[1]();
  assert.deepEqual(h.updateCalls, [true, true]);
  h.doc.visibilityState = 'hidden';
  h.doc.dispatch('visibilitychange');
  assert.deepEqual(h.updateCalls, [true, true]);
});

test('initPWA never auto-applies an update while canApplyUpdate is false (battle in progress)', () => {
  const h = makeHarness({ visibilityState: 'hidden' });
  let safe = false;
  const ready = [];
  initPWA(
    { onUpdateReady: (apply) => ready.push(apply), canApplyUpdate: () => safe },
    { registerSW: h.registerSW, win: h.win, doc: h.doc, nav: h.nav, setIntervalFn: h.setIntervalFn },
  );
  h.getSwOptions().onNeedRefresh();
  assert.deepEqual(h.updateCalls, [], 'hidden mid-battle: no reload');
  assert.equal(ready.length, 1, 'banner is still offered');
  h.doc.dispatch('visibilitychange');
  assert.deepEqual(h.updateCalls, [], 'still in battle: no reload');
  safe = true;
  h.doc.dispatch('visibilitychange');
  assert.deepEqual(h.updateCalls, [true], 'applied once hidden on a safe screen');
});

test('initPWA defers onNeedReload until hidden on a safe screen and never reloads while visible', () => {
  const h = makeHarness({ visibilityState: 'visible' });
  let reloads = 0;
  let safe = false;
  initPWA(
    { canApplyUpdate: () => safe },
    { registerSW: h.registerSW, win: h.win, doc: h.doc, nav: h.nav, setIntervalFn: h.setIntervalFn,
      location: { reload: () => { reloads += 1; } } },
  );
  h.getSwOptions().onNeedReload();
  safe = true;
  assert.equal(reloads, 0, 'visible: no surprise reload, even on the menu');
  h.doc.dispatch('visibilitychange');
  assert.equal(reloads, 0);
  h.doc.visibilityState = 'hidden';
  h.doc.dispatch('visibilitychange');
  assert.equal(reloads, 1);
  h.doc.dispatch('visibilitychange');
  assert.equal(reloads, 1, 'only once');
});

test('main.js gates updates on game state and the update button ignores double taps', () => {
  const main = read('src/main.js');
  assert.match(main, /canApplyUpdate:\s*\(\)\s*=>\s*!inBattle\(\) && !ui\.modalType/);
  assert.match(main, /const inBattle = \(\) => state === 'game' \|\| .*resultDelay >= 0/);
  assert.doesNotMatch(main, /flushPendingUpdate/);
  const ui = read('src/ui/ui.js');
  assert.match(ui, /if \(applying\) return;/);
});

test('initPWA schedules periodic and visibility-based SW update checks respecting navigator.onLine', async () => {
  const h = makeHarness({ visibilityState: 'visible', onLine: true });
  let offlineReadyCalls = 0;
  initPWA(
    { onOfflineReady: () => { offlineReadyCalls += 1; } },
    { registerSW: h.registerSW, win: h.win, doc: h.doc, nav: h.nav, setIntervalFn: h.setIntervalFn },
  );

  // Null registration should be ignored safely.
  h.getSwOptions().onRegisteredSW('/sw.js', null);
  assert.equal(h.intervals.length, 0);

  let updateChecks = 0;
  let shouldReject = false;
  const registration = {
    update() {
      updateChecks += 1;
      return shouldReject ? Promise.reject(new Error('network down')) : Promise.resolve();
    },
  };

  h.getSwOptions().onRegisteredSW('/sw.js', registration);
  assert.equal(h.intervals.length, 1);
  assert.equal(h.intervals[0].ms, UPDATE_CHECK_MS);

  // Periodic tick while online triggers registration.update().
  h.intervals[0].fn();
  assert.equal(updateChecks, 1);

  // While offline, periodic tick skips registration.update().
  h.nav.onLine = false;
  h.intervals[0].fn();
  assert.equal(updateChecks, 1);

  // Back online + visibilitychange to visible triggers check; hidden does not.
  h.nav.onLine = true;
  h.doc.visibilityState = 'hidden';
  h.doc.dispatch('visibilitychange');
  assert.equal(updateChecks, 1);

  h.doc.visibilityState = 'visible';
  h.doc.dispatch('visibilitychange');
  assert.equal(updateChecks, 2);

  // Rejected update() is swallowed cleanly without unhandled rejection.
  shouldReject = true;
  h.intervals[0].fn();
  assert.equal(updateChecks, 3);
  await Promise.resolve();

  // onOfflineReady and onRegisterError callbacks work cleanly.
  h.getSwOptions().onOfflineReady();
  assert.equal(offlineReadyCalls, 1);
  assert.doesNotThrow(() => h.getSwOptions().onRegisterError(new Error('HTTP preview')));
});

test('initPWA handles standalone mode, beforeinstallprompt, appinstalled, and iOS install fallback', async () => {
  // 1. Standalone mode: hides install button and skips install event listeners.
  const standaloneHarness = makeHarness({ standalone: true });
  const standaloneInstalls = [];
  initPWA(
    {
      onInstall: (trigger) => standaloneInstalls.push(trigger),
      onIOSInstall: () => assert.fail('must not trigger iOS install in standalone mode'),
    },
    {
      registerSW: standaloneHarness.registerSW,
      win: standaloneHarness.win,
      doc: standaloneHarness.doc,
      nav: standaloneHarness.nav,
      setIntervalFn: standaloneHarness.setIntervalFn,
    },
  );
  assert.deepEqual(standaloneInstalls, [null]);
  assert.equal(standaloneHarness.win.listenerCount('beforeinstallprompt'), 0);
  assert.equal(standaloneHarness.win.listenerCount('appinstalled'), 0);

  // 2. Chromium beforeinstallprompt (dismissed then accepted) + appinstalled.
  let persistRequested = 0;
  const h = makeHarness({
    storage: {
      persisted: async () => false,
      persist: async () => { persistRequested += 1; return true; },
    },
  });
  const installTriggers = [];
  let installedCount = 0;
  initPWA(
    {
      onInstall: (trigger) => installTriggers.push(trigger),
      onInstalled: () => { installedCount += 1; },
    },
    { registerSW: h.registerSW, win: h.win, doc: h.doc, nav: h.nav, setIntervalFn: h.setIntervalFn },
  );
  await Promise.resolve();
  assert.equal(persistRequested, 1, 'initPWA requests persistent storage');

  // A prompt works only once: after a dismissal the button hides until a fresh beforeinstallprompt.
  let prevented = false;
  let promptCalls = 0;
  h.win.dispatch('beforeinstallprompt', {
    preventDefault() { prevented = true; },
    async prompt() { promptCalls += 1; },
    userChoice: Promise.resolve({ outcome: 'dismissed' }),
  });
  assert.equal(prevented, true);
  assert.equal(installTriggers.length, 1);
  assert.equal(typeof installTriggers[0], 'function');
  await installTriggers[0]();
  assert.equal(promptCalls, 1);
  assert.equal(installTriggers.length, 2, 'dismissed prompt hides the (now dead) install button');
  assert.equal(installTriggers[1], null);

  // Calling the same trigger again is a no-op because deferredPrompt was consumed.
  await installTriggers[0]();
  assert.equal(promptCalls, 1);

  // Accepted install prompt emits onInstall(null).
  let acceptedPromptCalls = 0;
  h.win.dispatch('beforeinstallprompt', {
    preventDefault() {},
    async prompt() { acceptedPromptCalls += 1; },
    userChoice: Promise.resolve({ outcome: 'accepted' }),
  });
  assert.equal(installTriggers.length, 3);
  await installTriggers[2]();
  assert.equal(acceptedPromptCalls, 1);
  assert.equal(installTriggers.length, 4);
  assert.equal(installTriggers[3], null);

  // appinstalled clears deferredPrompt, hides install button, and notifies onInstalled.
  h.win.dispatch('appinstalled');
  assert.equal(installTriggers.length, 5);
  assert.equal(installTriggers[4], null);
  assert.equal(installedCount, 1);

  // 3. iOS Safari fallback offers the 2-step guide callback via onInstall.
  const iosHarness = makeHarness({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6 like Mac OS X) AppleWebKit/605.1.15 Version/15.6 Mobile/15E148 Safari/604.1',
  });
  const iosTriggers = [];
  let iosGuideOpened = 0;
  initPWA(
    {
      onInstall: (trigger) => iosTriggers.push(trigger),
      onIOSInstall: () => { iosGuideOpened += 1; },
    },
    {
      registerSW: iosHarness.registerSW,
      win: iosHarness.win,
      doc: iosHarness.doc,
      nav: iosHarness.nav,
      setIntervalFn: iosHarness.setIntervalFn,
    },
  );
  assert.equal(iosTriggers.length, 1);
  assert.equal(typeof iosTriggers[0], 'function');
  iosTriggers[0]();
  assert.equal(iosGuideOpened, 1);
});

// --- Wiring guards -----------------------------------------------------------

test('src/platform/pwa.js binds virtual:pwa-register to pwa-core.js and src/main.js imports it', () => {
  const pwa = read('src/platform/pwa.js');
  assert.match(pwa, /import\s*\{\s*registerSW\s*\}\s*from\s*'virtual:pwa-register';/);
  assert.match(pwa, /from\s*'\.\/pwa-core\.js';/);
  assert.match(pwa, /export function initPWA\(/);
  assert.match(pwa, /initPWACore\(handlers,\s*\{\s*registerSW\s*\}\)/);

  const main = read('src/main.js');
  assert.match(main, /import\s*\{\s*initPWA\s*\}\s*from\s*'\.\/platform\/pwa\.js';/);
});

// --- Static bundle gates in tools/compat-lint.mjs ----------------------------

function createValidDistFixture(dir) {
  mkdirSync(join(dir, 'assets'), { recursive: true });
  mkdirSync(join(dir, 'icons'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    '<!doctype html><html><head><script type="module" src="./assets/app.js"></script></head>'
    + '<body><script src="./unsupported.js"></script></body></html>',
  );
  writeFileSync(join(dir, 'unsupported.js'), 'window.__PIP_UNSUPPORTED__ = false;');
  writeFileSync(join(dir, 'assets/app.js'), 'export const ok = 1;');
  writeFileSync(join(dir, 'icons/icon-192.png'), 'PNGDATA');
  writeFileSync(
    join(dir, 'manifest.webmanifest'),
    JSON.stringify({
      name: "Pip's Pocket Forts",
      icons: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    }),
  );
  writeFileSync(
    join(dir, 'sw.js'),
    'self.precacheAndRoute([{url:"index.html",revision:"abc"},{url:"unsupported.js",revision:"def"},'
    + '{url:"assets/app.js",revision:null},{url:"icons/icon-192.png",revision:"ghi"},'
    + '{url:"manifest.webmanifest",revision:"jkl"}],{});',
  );
}

function runCompatLint(distPath) {
  return spawnSync(process.execPath, ['tools/compat-lint.mjs', distPath], {
    cwd: root,
    encoding: 'utf8',
  });
}

test('tools/compat-lint.mjs validates dist/sw.js, Workbox precache entries, and manifest icons', () => {
  const cases = [
    {
      name: 'valid dist fixture passes',
      mutate: () => {},
      expectPass: true,
    },
    {
      name: 'missing dist/sw.js fails',
      mutate: (dir) => rmSync(join(dir, 'sw.js')),
      expectPass: false,
      match: /sw\.js ontbreekt/,
    },
    {
      name: 'dist/sw.js missing precacheAndRoute fails',
      mutate: (dir) => writeFileSync(join(dir, 'sw.js'), 'self.addEventListener("fetch", function () {});'),
      expectPass: false,
      match: /precacheAndRoute/,
    },
    {
      name: 'dist/sw.js referencing legacy src/game/ fails',
      mutate: (dir) => {
        const sw = readFileSync(join(dir, 'sw.js'), 'utf8');
        writeFileSync(join(dir, 'sw.js'), `${sw}\n// src/game/render.js`);
      },
      expectPass: false,
      match: /legacy src\/game\//,
    },
    {
      name: 'dist/sw.js with empty Workbox manifest fails',
      mutate: (dir) => writeFileSync(join(dir, 'sw.js'), 'self.precacheAndRoute([],{});'),
      expectPass: false,
      match: /precache-manifest is leeg/,
    },
    {
      name: 'dist/sw.js with duplicate Workbox entry fails',
      mutate: (dir) => {
        writeFileSync(
          join(dir, 'sw.js'),
          'self.precacheAndRoute([{url:"index.html",revision:"abc"},{url:"index.html",revision:"abc"}],{});',
        );
      },
      expectPass: false,
      match: /dubbele Workbox precache-entries/,
    },
    {
      name: 'dist/sw.js referencing missing precached asset fails',
      mutate: (dir) => rmSync(join(dir, 'assets/app.js')),
      expectPass: false,
      match: /bundle sw\.js precache: bestand ontbreekt.*assets\/app\.js/,
    },
    {
      name: 'dist/sw.js referencing empty (0-byte) precached asset fails',
      mutate: (dir) => writeFileSync(join(dir, 'assets/app.js'), ''),
      expectPass: false,
      match: /bundle sw\.js precache: bestand in dist is leeg.*assets\/app\.js/,
    },
    {
      name: 'dist/manifest.webmanifest referencing missing icon fails',
      mutate: (dir) => {
        writeFileSync(
          join(dir, 'manifest.webmanifest'),
          JSON.stringify({
            name: "Pip's Pocket Forts",
            icons: [{ src: 'icons/missing-512.png', sizes: '512x512', type: 'image/png' }],
          }),
        );
      },
      expectPass: false,
      match: /bundle manifest\.webmanifest icon: bestand ontbreekt.*icons\/missing-512\.png/,
    },
    {
      name: 'dist/manifest.webmanifest referencing empty (0-byte) icon fails',
      mutate: (dir) => writeFileSync(join(dir, 'icons/icon-192.png'), ''),
      expectPass: false,
      match: /bundle manifest\.webmanifest icon: bestand in dist is leeg.*icons\/icon-192\.png/,
    },
  ];

  for (const tc of cases) {
    const dir = mkdtempSync(join(tmpdir(), 'pip-pwa-gate-'));
    try {
      createValidDistFixture(dir);
      tc.mutate(dir);
      const res = runCompatLint(dir);
      if (tc.expectPass) {
        assert.equal(res.status, 0, `${tc.name}: expected exit 0, got ${res.status}\n${res.stdout}\n${res.stderr}`);
        assert.match(res.stdout, /COMPAT LINT OK/);
      } else {
        assert.notEqual(res.status, 0, `${tc.name}: expected non-zero exit code`);
        assert.match(res.stdout, tc.match, `${tc.name}: unexpected output:\n${res.stdout}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('tapping Update always reloads: SKIP_WAITING to the waiting worker, controllerchange, and a fallback timer', () => {
  // iOS home-screen apps can miss workbox's 'controlling' event, so update(true)
  // alone left the banner gone and nothing else happening.
  const h = makeHarness({ visibilityState: 'visible' });
  const swListeners = {};
  const nav = { onLine: true, serviceWorker: { addEventListener: (type, fn) => { swListeners[type] = fn; } } };
  const timers = [];
  let reloads = 0;
  const posted = [];
  const applyCallbacks = [];
  initPWA(
    { onUpdateReady: (apply) => applyCallbacks.push(apply) },
    {
      registerSW: h.registerSW, win: h.win, doc: h.doc, nav,
      setIntervalFn: () => {}, setTimeoutFn: (fn, ms) => timers.push({ fn, ms }),
      location: { reload: () => { reloads += 1; } },
    },
  );
  h.getSwOptions().onRegisteredSW('/sw.js', { update: async () => {}, waiting: { postMessage: (m) => posted.push(m) } });
  h.getSwOptions().onNeedRefresh();
  applyCallbacks[0]();
  assert.deepEqual(h.updateCalls, [true], 'workbox path still used');
  assert.deepEqual(posted, [{ type: 'SKIP_WAITING' }], 'waiting worker told to activate');
  assert.equal(reloads, 0, 'no reload before the new worker or the fallback');
  swListeners.controllerchange();
  assert.equal(reloads, 1, 'reloads when the new worker takes control');
  assert.ok(timers.length === 1 && timers[0].ms <= 3000, 'short fallback timer');
  timers[0].fn();
  assert.equal(reloads, 1, 'never reloads twice');

  // Without controllerchange the fallback still reloads.
  const h2 = makeHarness({ visibilityState: 'visible' });
  const timers2 = [];
  let reloads2 = 0;
  const apply2 = [];
  initPWA(
    { onUpdateReady: (apply) => apply2.push(apply) },
    { registerSW: h2.registerSW, win: h2.win, doc: h2.doc, nav: { onLine: true }, setIntervalFn: () => {}, setTimeoutFn: (fn) => timers2.push(fn), location: { reload: () => { reloads2 += 1; } } },
  );
  h2.getSwOptions().onNeedRefresh();
  apply2[0]();
  timers2[0]();
  assert.equal(reloads2, 1);
});

test('an automatic update never reloads once the child is looking again', () => {
  const h = makeHarness({ visibilityState: 'hidden' });
  const swListeners = {};
  const nav = { onLine: true, serviceWorker: { addEventListener: (type, fn) => { swListeners[type] = fn; } } };
  const timers = [];
  const offers = [];
  let reloads = 0;
  initPWA(
    { onUpdateReady: (apply) => offers.push(apply), canApplyUpdate: () => true },
    { registerSW: h.registerSW, win: h.win, doc: h.doc, nav, setIntervalFn: () => {}, setTimeoutFn: (fn) => timers.push(fn), location: { reload: () => { reloads += 1; } } },
  );
  h.getSwOptions().onNeedRefresh(); // hidden: applies on its own
  h.doc.visibilityState = 'visible'; // back before the new worker took over
  swListeners.controllerchange();
  timers[0]();
  assert.equal(reloads, 0, 'no reload in plain sight');
  assert.equal(offers.length, 1, 'the Update button appears instead');
  offers[0]();
  assert.equal(reloads, 1, 'a tap reloads at once: the new worker already has control');
});

/** A page that applied an update while hidden and was stopped before it could reload, with a clock of its own. */
function stoppedPage({ safe = true } = {}) {
  const h = makeHarness({ visibilityState: 'hidden' });
  const listeners = {};
  const page = { reloads: 0, offers: 0, time: 1_000_000, safe: true };
  const update = initPWA(
    { onUpdateReady: () => { page.offers += 1; }, canApplyUpdate: () => page.safe },
    {
      registerSW: h.registerSW, win: h.win, doc: h.doc, setIntervalFn: () => {}, setTimeoutFn: () => {}, now: () => page.time,
      nav: { onLine: true, serviceWorker: { addEventListener: (type, fn) => { listeners[type] = fn; } } },
      location: { reload: () => { page.reloads += 1; } },
    },
  );
  h.getSwOptions().onNeedRefresh();
  page.safe = safe;
  page.see = (state) => {
    h.doc.visibilityState = state;
    h.doc.dispatch('visibilitychange');
  };
  page.takeOver = () => listeners.controllerchange();
  page.makeRoom = update.makeRoom;
  return page;
}

test('a page that iOS stopped before it could reload does so just after it is seen again', () => {
  const page = stoppedPage();
  page.time += 3_600_000;
  page.see('visible');
  assert.equal(page.reloads, 0);
  page.time += 300;
  page.takeOver();
  assert.equal(page.reloads, 1);
  assert.equal(page.offers, 0);
});

test('that reload never comes over a battle or a dialog, nor once somebody looks at the menu', () => {
  const battle = stoppedPage({ safe: false });
  battle.see('visible');
  battle.takeOver();
  assert.equal(battle.reloads, 0);
  assert.equal(battle.offers, 1, 'the Update button is there afterwards');
  const menu = stoppedPage();
  menu.see('visible');
  menu.time += 6000;
  menu.takeOver();
  assert.equal(menu.reloads, 0);
});

test('a page makes room only when a new version has taken over, and stores first', () => {
  const page = stoppedPage({ safe: false });
  const done = [];
  assert.equal(page.makeRoom(() => done.push('stored')), false);
  page.see('visible');
  page.takeOver();
  assert.equal(page.makeRoom(() => done.push('stored', page.reloads)), true);
  assert.deepEqual([done, page.reloads], [['stored', 0], 1]);
});
