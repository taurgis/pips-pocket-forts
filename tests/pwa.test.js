import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';

// Provide a test stub for VitePWA's virtual module so Node can import src/platform/pwa.js directly.
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function resolve(specifier, context, nextResolve) {
      if (specifier === 'virtual:pwa-register') {
        return {
          shortCircuit: true,
          url: 'data:text/javascript,export function registerSW(opts) { return globalThis.__TEST_REGISTER_SW__(opts); }',
        };
      }
      return nextResolve(specifier, context);
    }`,
  )}`,
);

const { initPWA } = await import('../src/platform/pwa.js');
const { UI } = await import('../src/ui/ui.js');

/**
 * Minimal event-target mock that tracks live listener counts per event type
 * so teardown tests can assert zero leaked listeners.
 */
function createMockTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn(event);
    },
    listenerCount(type) {
      if (type) return listeners.get(type)?.size ?? 0;
      let total = 0;
      for (const set of listeners.values()) total += set.size;
      return total;
    },
  };
}

function createTestEnv({ standalone = false, visibilityState = 'visible', onLine = true } = {}) {
  const winTarget = createMockTarget();
  const docTarget = createMockTarget();
  let reloads = 0;
  const intervals = new Map();
  let nextIntervalId = 1;
  const warnings = [];
  let capturedSwOptions = null;
  const updateCalls = [];

  const original = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    warn: console.warn,
    registerSW: globalThis.__TEST_REGISTER_SW__,
  };

  const nav = {
    onLine,
    standalone,
    userAgent: 'Mozilla/5.0 Chrome/120.0.0.0',
    platform: 'Linux x86_64',
    maxTouchPoints: 0,
    storage: {
      persisted: async () => true,
      persist: async () => true,
    },
  };

  const win = {
    navigator: nav,
    location: { reload: () => { reloads += 1; } },
    matchMedia: () => ({ matches: standalone }),
    addEventListener: (type, fn) => winTarget.addEventListener(type, fn),
    removeEventListener: (type, fn) => winTarget.removeEventListener(type, fn),
  };

  const doc = {
    visibilityState,
    addEventListener: (type, fn) => docTarget.addEventListener(type, fn),
    removeEventListener: (type, fn) => docTarget.removeEventListener(type, fn),
  };

  globalThis.window = win;
  globalThis.document = doc;
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  globalThis.setInterval = (fn, ms) => {
    const id = nextIntervalId++;
    intervals.set(id, { fn, ms });
    return id;
  };
  globalThis.clearInterval = (id) => {
    intervals.delete(id);
  };
  console.warn = (...args) => { warnings.push(args); };
  globalThis.__TEST_REGISTER_SW__ = (options) => {
    capturedSwOptions = options;
    return async (reloadPage) => { updateCalls.push(reloadPage); };
  };

  const restore = () => {
    globalThis.window = original.window;
    globalThis.document = original.document;
    if (original.navigator) Object.defineProperty(globalThis, 'navigator', original.navigator);
    else delete globalThis.navigator;
    globalThis.setInterval = original.setInterval;
    globalThis.clearInterval = original.clearInterval;
    console.warn = original.warn;
    if (original.registerSW === undefined) delete globalThis.__TEST_REGISTER_SW__;
    else globalThis.__TEST_REGISTER_SW__ = original.registerSW;
  };

  return {
    win,
    doc,
    nav,
    winTarget,
    docTarget,
    intervals,
    warnings,
    updateCalls,
    get swOptions() { return capturedSwOptions; },
    get reloads() { return reloads; },
    setVisibility(next) {
      doc.visibilityState = next;
      docTarget.dispatch('visibilitychange');
    },
    restore,
  };
}

test('hiding the page during active gameplay does not apply waiting update or reload', () => {
  const env = createTestEnv();
  try {
    let screenState = 'game';
    let readyCalls = 0;
    const handle = initPWA({
      canApplyUpdate: () => screenState !== 'game',
      onUpdateReady: () => { readyCalls += 1; },
    });

    env.swOptions.onNeedRefresh();
    assert.equal(readyCalls, 1);
    assert.equal(env.updateCalls.length, 0);

    // Backgrounding the app mid-level must NOT trigger update(true) or reload.
    env.setVisibility('hidden');
    assert.equal(env.updateCalls.length, 0);
    assert.equal(env.reloads, 0);

    // Transitioning to menu flushes the queued update cleanly.
    screenState = 'menu';
    assert.equal(handle.flushPendingUpdate(), true);
    assert.deepEqual(env.updateCalls, [true]);

    // Subsequent flush or hide does not re-apply because updatePending was reset.
    assert.equal(handle.flushPendingUpdate(), false);
    env.setVisibility('hidden');
    assert.deepEqual(env.updateCalls, [true]);

    handle.dispose();
  } finally {
    env.restore();
  }
});

test('hiding the page on menu or map resets updatePending and applies the waiting update once', () => {
  const env = createTestEnv();
  try {
    let screenState = 'menu';
    const handle = initPWA({
      canApplyUpdate: () => screenState !== 'game',
      onUpdateReady: () => {},
    });

    env.swOptions.onNeedRefresh();
    env.setVisibility('hidden');
    assert.deepEqual(env.updateCalls, [true]);

    // Hiding again on map must not invoke update(true) a second time.
    screenState = 'map';
    env.setVisibility('visible');
    env.setVisibility('hidden');
    assert.deepEqual(env.updateCalls, [true]);

    handle.dispose();
  } finally {
    env.restore();
  }
});

test('onNeedRefresh while already hidden respects canApplyUpdate and resets updatePending', () => {
  const env = createTestEnv({ visibilityState: 'hidden' });
  try {
    let safe = false;
    let readyCalls = 0;
    const handle = initPWA({
      canApplyUpdate: () => safe,
      onUpdateReady: () => { readyCalls += 1; },
    });

    // Hidden while in game: must defer and not call update(true).
    env.swOptions.onNeedRefresh();
    assert.equal(env.updateCalls.length, 0);
    assert.equal(readyCalls, 1);

    // Once safe, hiding applies the deferred update.
    safe = true;
    env.setVisibility('hidden');
    assert.deepEqual(env.updateCalls, [true]);

    // Hidden while already safe: applies immediately and resets updatePending.
    env.swOptions.onNeedRefresh();
    assert.deepEqual(env.updateCalls, [true, true]);
    env.setVisibility('hidden');
    assert.deepEqual(env.updateCalls, [true, true]);

    handle.dispose();
  } finally {
    env.restore();
  }
});

test('manual apply callback resets updatePending before calling update(true)', () => {
  const env = createTestEnv();
  try {
    let applyFn = null;
    const handle = initPWA({
      canApplyUpdate: () => true,
      onUpdateReady: (apply) => { applyFn = apply; },
    });

    env.swOptions.onNeedRefresh();
    assert.equal(typeof applyFn, 'function');
    applyFn();
    assert.deepEqual(env.updateCalls, [true]);

    // Hiding after manual apply must not call update(true) again.
    env.setVisibility('hidden');
    assert.deepEqual(env.updateCalls, [true]);

    handle.dispose();
  } finally {
    env.restore();
  }
});

test('cross-tab onNeedReload defers reload during gameplay and reloads on safe transition', () => {
  const env = createTestEnv();
  try {
    let screenState = 'game';
    const handle = initPWA({
      canApplyUpdate: () => screenState !== 'game',
    });

    assert.equal(typeof env.swOptions.onNeedReload, 'function');
    env.swOptions.onNeedReload();
    assert.equal(env.reloads, 0, 'must not reload while in game');

    // Hiding while still in game must not reload either.
    env.setVisibility('hidden');
    assert.equal(env.reloads, 0);
    assert.equal(handle.flushPendingUpdate(), false);

    // Returning to map triggers the deferred reload once.
    screenState = 'map';
    assert.equal(handle.flushPendingUpdate(), true);
    assert.equal(env.reloads, 1);
    assert.equal(handle.flushPendingUpdate(), false);
    assert.equal(env.reloads, 1);

    // When already on a safe screen, onNeedReload reloads immediately.
    env.swOptions.onNeedReload();
    assert.equal(env.reloads, 2);

    handle.dispose();
  } finally {
    env.restore();
  }
});

test('window online event triggers registration.update() when registration is active', async () => {
  const env = createTestEnv({ onLine: true });
  try {
    let regUpdates = 0;
    const registration = {
      update: () => {
        regUpdates += 1;
        return Promise.resolve();
      },
    };
    const handle = initPWA({ canApplyUpdate: () => true });
    env.swOptions.onRegisteredSW('./sw.js', registration);

    assert.equal(env.intervals.size, 1);
    assert.equal(env.winTarget.listenerCount('online'), 1);

    env.winTarget.dispatch('online');
    assert.equal(regUpdates, 1);
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Offline guard prevents calling registration.update() while offline.
    env.nav.onLine = false;
    env.winTarget.dispatch('online');
    assert.equal(regUpdates, 1);

    // Coming back online calls registration.update() again.
    env.nav.onLine = true;
    env.winTarget.dispatch('online');
    assert.equal(regUpdates, 2);

    handle.dispose();
  } finally {
    env.restore();
  }
});

test('onRegisterError logs failures with console.warn instead of discarding them', () => {
  const env = createTestEnv();
  try {
    const handle = initPWA({ canApplyUpdate: () => true });
    const err = new Error('SW blocked on insecure origin');
    env.swOptions.onRegisterError(err);

    assert.equal(env.warnings.length, 1);
    assert.equal(env.warnings[0][1], err);

    handle.dispose();
  } finally {
    env.restore();
  }
});

test('dispose() clears the 30-minute interval and removes all document and window listeners', () => {
  const env = createTestEnv({ standalone: false });
  try {
    const registration = { update: () => Promise.resolve() };
    const handle = initPWA({ canApplyUpdate: () => true });
    env.swOptions.onRegisteredSW('./sw.js', registration);

    assert.equal(env.intervals.size, 1);
    assert.equal(env.docTarget.listenerCount('visibilitychange'), 2);
    assert.equal(env.winTarget.listenerCount('online'), 1);
    assert.equal(env.winTarget.listenerCount('beforeinstallprompt'), 1);
    assert.equal(env.winTarget.listenerCount('appinstalled'), 1);

    handle.dispose();

    assert.equal(env.intervals.size, 0, 'interval must be cleared');
    assert.equal(env.docTarget.listenerCount(), 0, 'all document listeners must be removed');
    assert.equal(env.winTarget.listenerCount(), 0, 'all window listeners must be removed');

    // Late onRegisteredSW after dispose must not register leaked timers/listeners.
    env.swOptions.onRegisteredSW('./sw.js', registration);
    assert.equal(env.intervals.size, 0);
    assert.equal(env.docTarget.listenerCount(), 0);
    assert.equal(env.winTarget.listenerCount(), 0);
  } finally {
    env.restore();
  }
});

test('standalone mode still returns flushPendingUpdate and dispose handle', () => {
  const env = createTestEnv({ standalone: true });
  try {
    let installArg = 'unset';
    const handle = initPWA({
      canApplyUpdate: () => true,
      onInstall: (val) => { installArg = val; },
    });

    assert.equal(installArg, null);
    assert.equal(typeof handle.flushPendingUpdate, 'function');
    assert.equal(typeof handle.dispose, 'function');
    assert.equal(env.docTarget.listenerCount('visibilitychange'), 1);

    handle.dispose();
    assert.equal(env.docTarget.listenerCount(), 0);
    assert.equal(env.winTarget.listenerCount(), 0);
  } finally {
    env.restore();
  }
});

test('UI.showUpdate guards #update-button against double-clicks and re-entry', () => {
  const classes = new Set(['is-hidden']);
  const banner = {
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
  };
  const button = { disabled: true, onclick: null };

  let applyCount = 0;
  const apply = () => {
    applyCount += 1;
    // Simulate re-entrant click during apply().
    button.onclick();
  };

  UI.prototype.showUpdate.call(
    { elements: { 'update-banner': banner, 'update-button': button } },
    apply,
  );

  assert.equal(banner.classList.contains('is-hidden'), false);
  assert.equal(button.disabled, false);

  button.onclick();
  button.onclick();

  assert.equal(applyCount, 1, 'apply() must be invoked only once across double-clicks and re-entry');
  assert.equal(button.disabled, true);
  assert.equal(banner.classList.contains('is-hidden'), true);
});

test('src/main.js passes canApplyUpdate and flushes pending updates on safe screen transitions', () => {
  const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(mainSource, /canApplyUpdate\s*:\s*\(\)\s*=>\s*state !== 'game' && resultDelay < 0/);
  assert.match(mainSource, /function showMenu\(\)[\s\S]*?pwa\?\.flushPendingUpdate\(\);/);
  assert.match(mainSource, /function openMap\(origin = 'menu'\)[\s\S]*?if \(origin !== 'game'\) pwa\?\.flushPendingUpdate\(\);/);
});
