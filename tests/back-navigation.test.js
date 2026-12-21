import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createBackNavigation, NAV_STATE_KEY } from '../src/platform/back-navigation.js';

// Feature modules import their own .css (bundled by Vite); stub it for Node.
register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, context, next) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default "";', shortCircuit: true };
  return next(url, context);
}`));

/**
 * Browser-accurate History + Window harness for Node tests.
 * `history.go(delta)` moves the pointer and dispatches `popstate` asynchronously
 * (in a microtask), matching Chromium/Safari/Firefox event semantics.
 */
function createMockBrowser({ initialUrl = '/pips-pocket-forts/?pip-proof=1', initialState = null } = {}) {
  const listeners = new Map();
  const entries = [{ state: initialState, url: initialUrl }];
  let index = 0;
  let exited = false;
  const calls = { pushState: 0, replaceState: 0, go: [] };

  const win = {
    location: {
      pathname: initialUrl.split('?')[0],
      search: initialUrl.includes('?') ? `?${initialUrl.split('?')[1]}` : '',
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchPopState(state) {
      const event = { type: 'popstate', state };
      for (const fn of [...(listeners.get('popstate') || [])]) fn(event);
    },
  };

  const history = {
    get length() { return entries.length; },
    get state() { return entries[index]?.state ?? null; },
    pushState(state, _title, url) {
      calls.pushState += 1;
      assert.equal(url, undefined, 'pushState must omit URL so pathname and ?pip-proof=1 stay intact');
      entries.splice(index + 1);
      entries.push({ state, url: `${win.location.pathname}${win.location.search}` });
      index = entries.length - 1;
    },
    replaceState(state, _title, url) {
      calls.replaceState += 1;
      assert.equal(url, undefined, 'replaceState must omit URL so pathname and ?pip-proof=1 stay intact');
      entries[index] = { state, url: `${win.location.pathname}${win.location.search}` };
    },
    go(delta) {
      calls.go.push(delta);
      const next = index + delta;
      if (next < 0) {
        exited = true;
        return;
      }
      if (next >= entries.length) return;
      index = next;
      const state = entries[index].state;
      Promise.resolve().then(() => win.dispatchPopState(state));
    },
    back() {
      this.go(-1);
    },
  };

  /** Simulate a user pressing system Back or Forward. */
  function userBack() {
    if (index === 0) {
      exited = true;
      return false;
    }
    index -= 1;
    win.dispatchPopState(entries[index].state);
    return true;
  }

  function userForward() {
    if (index + 1 >= entries.length) return false;
    index += 1;
    win.dispatchPopState(entries[index].state);
    return true;
  }

  async function flush() {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  }

  return {
    win,
    history,
    calls,
    userBack,
    userForward,
    flush,
    get index() { return index; },
    get entries() { return entries; },
    get exited() { return exited; },
  };
}

test('root initialization uses replaceState only, preserves URL/search, and leaves no exit trap', () => {
  const browser = createMockBrowser({
    initialUrl: '/app/index.html?pip-proof=1',
    initialState: { existing: true },
  });
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  try {
    assert.equal(browser.calls.replaceState, 1);
    assert.equal(browser.calls.pushState, 0);
    assert.equal(browser.history.length, 1);
    assert.equal(browser.index, 0);
    assert.equal(browser.win.location.pathname, '/app/index.html');
    assert.equal(browser.win.location.search, '?pip-proof=1');
    assert.equal(browser.history.state.existing, true);
    assert.equal(browser.history.state[NAV_STATE_KEY].depth, 0);
    assert.equal(nav.depth, 0);

    // Pressing back at idle root menu exits cleanly without trapping.
    const stayed = browser.userBack();
    assert.equal(stayed, false);
    assert.equal(browser.exited, true);
  } finally {
    nav.dispose();
  }
});

test('push and popstate unwind layers in LIFO order', () => {
  const browser = createMockBrowser();
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  const events = [];
  try {
    nav.push('map', () => events.push('close-map'));
    nav.push('modal:settings', () => events.push('close-settings'));
    assert.equal(nav.depth, 2);
    assert.equal(browser.index, 2);

    browser.userBack();
    assert.deepEqual(events, ['close-settings']);
    assert.equal(nav.depth, 1);
    assert.equal(browser.index, 1);

    browser.userBack();
    assert.deepEqual(events, ['close-settings', 'close-map']);
    assert.equal(nav.depth, 0);
    assert.equal(browser.index, 0);

    // Next back exits cleanly.
    assert.equal(browser.userBack(), false);
    assert.equal(browser.exited, true);
  } finally {
    nav.dispose();
  }
});

test('programmatic close synchronizes history with re-entrancy guard and no duplicate callbacks', async () => {
  const browser = createMockBrowser();
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  let backCalls = 0;
  try {
    const unregister = nav.push('modal:how', () => { backCalls += 1; });
    assert.equal(nav.depth, 1);
    assert.equal(browser.index, 1);

    // User clicks Close button -> unregisters programmatically.
    unregister();
    assert.equal(nav.depth, 0);
    await browser.flush();

    assert.equal(browser.index, 0);
    assert.deepEqual(browser.calls.go, [-1]);
    assert.equal(backCalls, 0, 'programmatic history.go(-1) must not trigger onBack');

    // Idle root menu still exits cleanly.
    assert.equal(browser.userBack(), false);
    assert.equal(browser.exited, true);
  } finally {
    nav.dispose();
  }
});

test('same-tick close and open coalesces into replaceState without async history.go races', async () => {
  const browser = createMockBrowser();
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  const events = [];
  try {
    const closeDaily = nav.push('overlay:daily', () => events.push('daily'));
    assert.equal(browser.index, 1);

    // Simulates daily.js playDay(): closes sheet and starts a battle in the same tick.
    closeDaily();
    nav.push('game', () => events.push('game'));
    await browser.flush();

    assert.deepEqual(browser.calls.go, [], 'coalesced replace must not call history.go');
    assert.equal(browser.index, 1);
    assert.equal(nav.depth, 1);
    assert.equal(nav.top.kind, 'game');

    browser.userBack();
    assert.deepEqual(events, ['game']);
  } finally {
    nav.dispose();
  }
});

test('forward navigation to a closed/gated entry bounces back and never invokes stale handlers', async () => {
  const browser = createMockBrowser();
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  let gatedBackCalls = 0;
  try {
    const unreg = nav.push('modal:grownups', () => { gatedBackCalls += 1; });
    assert.equal(browser.index, 1);

    // Close grownups programmatically -> returns to depth 0.
    unreg();
    await browser.flush();
    assert.equal(browser.index, 0);
    assert.equal(nav.depth, 0);

    // User presses browser Forward toward the stale grownups entry.
    const moved = browser.userForward();
    assert.equal(moved, true);
    await browser.flush();

    assert.equal(browser.index, 0, 'forward nav must bounce back to depth 0');
    assert.equal(nav.depth, 0);
    assert.equal(gatedBackCalls, 0);
  } finally {
    nav.dispose();
  }
});

test('active battle popstate pauses via pauseGame and stays protected after resuming', async () => {
  const browser = createMockBrowser();
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  const state = 'game';
  let paused = false;
  let pauseCount = 0;
  let unregPause = null;

  function openPause() {
    paused = true;
    pauseCount += 1;
    unregPause = nav.push('modal:pause', () => {
      unregPause = null;
      paused = false;
    });
  }

  function pushGame() {
    nav.push('game', () => {
      if (state !== 'game') return;
      pushGame();
      if (!paused) openPause();
    });
  }

  try {
    pushGame();
    assert.equal(nav.depth, 1);
    assert.equal(browser.index, 1);

    // 1st accidental edge swipe during battle -> opens pause, game remains protected underneath.
    browser.userBack();
    assert.equal(paused, true);
    assert.equal(pauseCount, 1);
    assert.equal(nav.depth, 2);
    assert.equal(browser.index, 2);

    // Resume via on-screen button -> closes pause, back to active battle at depth 1.
    unregPause();
    unregPause = null;
    paused = false;
    await browser.flush();
    assert.equal(nav.depth, 1);
    assert.equal(browser.index, 1);

    // 2nd accidental edge swipe -> still pauses instead of exiting app!
    browser.userBack();
    assert.equal(paused, true);
    assert.equal(pauseCount, 2);
    assert.equal(browser.exited, false);

    // Back from pause modal resumes battle.
    browser.userBack();
    assert.equal(paused, false);
    assert.equal(nav.depth, 1);
  } finally {
    nav.dispose();
  }
});

/** Minimal DOM stub for testing UI modal flows and feature overlays in Node. */
function installMockDom() {
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevRAF = globalThis.requestAnimationFrame;
  const prevMatchMedia = globalThis.matchMedia;
  const prevElement = globalThis.HTMLTextAreaElement;

  const docListeners = new Map();
  const byId = new Map();

  function makeClassList() {
    const set = new Set();
    return {
      add(...names) { for (const n of names) set.add(n); },
      remove(...names) { for (const n of names) set.delete(n); },
      toggle(name, force) {
        if (force === undefined) { if (set.has(name)) set.delete(name); else set.add(name); return set.has(name); }
        if (force) set.add(name); else set.delete(name);
        return Boolean(force);
      },
      contains(name) { return set.has(name); },
    };
  }

  function makeElement(tag = 'div', id = '') {
    const attrs = new Map();
    const elListeners = new Map();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      classList: makeClassList(),
      dataset: {},
      style: { setProperty() {}, removeProperty() {} },
      textContent: '',
      innerHTML: '',
      value: '',
      disabled: false,
      hidden: false,
      scrollTop: 0,
      isConnected: true,
      parentElement: null,
      children,
      focused: false,
      focus() { this.focused = true; mockDoc.activeElement = this; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      hasAttribute(k) { return attrs.has(k); },
      addEventListener(type, fn) {
        if (!elListeners.has(type)) elListeners.set(type, new Set());
        elListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { elListeners.get(type)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of [...(elListeners.get(ev.type) || [])]) fn(ev); },
      append(...nodes) { for (const n of nodes) { if (n && typeof n === 'object') { n.parentElement = this; n.isConnected = true; children.push(n); } } },
      appendChild(n) { this.append(n); return n; },
      replaceChildren(...nodes) { children.length = 0; this.append(...nodes); },
      insertBefore(n) { this.append(n); return n; },
      insertAdjacentElement(_pos, n) { this.append(n); return n; },
      insertAdjacentHTML() {},
      remove() {
        this.isConnected = false;
        if (this.parentElement) {
          const i = this.parentElement.children.indexOf(this);
          if (i >= 0) this.parentElement.children.splice(i, 1);
        }
      },
      contains(other) { return other === this || children.includes(other); },
      closest() { return null; },
      getBoundingClientRect() { return { width: 0, height: 0, left: 0, right: 0, bottom: 0, top: 0 }; },
      querySelector(sel) {
        if (sel === 'use') return makeElement('use');
        if (sel === 'span:last-child') return makeElement('span');
        if (sel === '.lang-entry-name') return makeElement('span');
        if (sel === '.pd-day' || sel === '.pa-close') return makeElement('button');
        if (sel === '.pa-detail' || sel === '.pa-count' || sel === '.pa-page-title'
          || sel === '.pa-page-no' || sel === '.pa-prev' || sel === '.pa-next'
          || sel === '.pa-grid' || sel === '.pa-empty') return makeElement('div');
        return el._queryMap?.get(sel) || null;
      },
      querySelectorAll() { return []; },
      _queryMap: new Map(),
    };
    if (id) byId.set(id, el);
    return el;
  }

  const body = makeElement('body');
  const mockDoc = {
    body,
    documentElement: { lang: 'en', dir: 'ltr' },
    title: '',
    activeElement: null,
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, makeElement('div', id));
      return byId.get(id);
    },
    createElement(tag) { return makeElement(tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev); },
  };

  globalThis.document = mockDoc;
  globalThis.window = {
    innerWidth: 1024,
    innerHeight: 768,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.HTMLTextAreaElement = class {};

  return {
    document: mockDoc,
    makeElement,
    restore() {
      globalThis.document = prevDocument;
      globalThis.window = prevWindow;
      globalThis.requestAnimationFrame = prevRAF;
      globalThis.matchMedia = prevMatchMedia;
      globalThis.HTMLTextAreaElement = prevElement;
    },
  };
}

test('UI multi-step modals, result routing, and parental gate safety on popstate', async () => {
  const dom = installMockDom();
  const browser = createMockBrowser();
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  const { UI } = await import('../src/ui/ui.js');

  const closedTypes = [];
  const escapedTypes = [];
  const store = {
    unlocked: 1,
    beaten: [],
    stars: {},
    muted: true,
    soundChosen: true,
    soundInvited: true,
    readAloud: false,
    reducedMotion: false,
    leftHanded: false,
    aiMode: 'auto',
    qualityMode: 'auto',
    parental: { limitMin: 0, breakEvery: 0 },
  };
  const callbacks = {
    onPlay() {},
    onSelectLevel() {},
    onRestart() {},
    onNext() {},
    onPause() {},
    onSettings() {},
    onMap() {},
    onMapBack() {},
    onMenu() {},
    onModalClosed(type) { closedTypes.push(type); },
    onEscape(type) { escapedTypes.push(type); },
    onToggleSound() {},
    onSetting() {},
    onSave() {},
    onExtendTime() {},
    onResetProgress() {},
    onEasierTry() {},
    onLocale() {},
    onAIMode() {},
    onQualityMode() {},
    onReducedMotion() {},
    onRead() {},
    getQualityStats() { return { tier: 'medium', fps: 60 }; },
  };

  try {
    const ui = new UI(store, callbacks, nav);
    // Avoid full innerHTML template wiring in stubbed DOM by focusing on state transitions
    // while still executing renderModal's parental gate guard.
    ui.renderModal = function guardedRender() {
      if (!this.modalType) return;
      if (this.gateOpen === false && ['grownups', 'about', 'reset'].includes(this.modalType)) {
        this.modalType = 'gate';
        this.modalData = { next: 'grownups', back: null, challenge: { a: 2, b: 3, answer: 5 } };
      }
    };

    // 1. Simple modal: open settings -> popstate closes it cleanly.
    ui.showSettings();
    assert.equal(ui.modalType, 'settings');
    assert.equal(nav.depth, 1);
    browser.userBack();
    assert.equal(ui.modalType, null);
    assert.equal(nav.depth, 0);
    assert.deepEqual(closedTypes, ['settings']);

    // 2. Result modal: popstate routes through callbacks.onEscape('result').
    ui.showResult({ won: true, stars: 3, time: 40, captures: 5 });
    assert.equal(ui.modalType, 'result');
    assert.equal(nav.depth, 1);
    browser.userBack();
    assert.deepEqual(escapedTypes, ['result']);

    // 3. Multi-step modal: settings -> gate -> popstate steps back to settings.
    ui.showSettings();
    ui.openGate('grownups', { type: 'settings', data: {} });
    assert.equal(ui.modalType, 'gate');
    assert.equal(nav.depth, 2);
    browser.userBack();
    assert.equal(ui.modalType, 'settings');
    assert.equal(nav.depth, 1);

    // 4. Solve gate -> grownups -> about -> popstate steps back to grownups.
    ui.openGate('grownups', { type: 'settings', data: {} });
    ui.gateOpen = true;
    ui.goto('grownups', {}, { replace: true });
    assert.equal(ui.modalType, 'grownups');
    assert.equal(nav.depth, 2);

    ui.goto('about');
    assert.equal(ui.modalType, 'about');
    assert.equal(nav.depth, 3);

    browser.userBack();
    assert.equal(ui.modalType, 'grownups');
    assert.equal(nav.depth, 2);

    // 5. grownups -> reset -> popstate steps back to grownups while gateOpen is true.
    ui.openGate('reset', { type: 'grownups', data: {} });
    ui.goto('reset', {}, { replace: true });
    assert.equal(ui.modalType, 'reset');
    assert.equal(nav.depth, 3);

    browser.userBack();
    assert.equal(ui.modalType, 'grownups');
    assert.equal(nav.depth, 2);

    // 6. Parental gate safety: if gateOpen resets to false, popstate from about/reset
    //    NEVER re-opens grownups.
    ui.goto('about');
    ui.gateOpen = false;
    browser.userBack();
    assert.equal(ui.modalType, null, 'must close instead of re-opening grownups when gateOpen is false');
    await browser.flush();
    assert.equal(nav.depth, 0);
    assert.equal(browser.index, 0);

    // 7. Forward navigation after closing grownups NEVER re-opens grownups/about.
    browser.userForward();
    await browser.flush();
    assert.equal(ui.modalType, null);
    assert.equal(browser.index, 0);
  } finally {
    nav.dispose();
    dom.restore();
  }
});

test('Daily Island and Sticker Album overlays register on FeatureContext and close on popstate', async () => {
  const dom = installMockDom();
  const browser = createMockBrowser();
  const nav = createBackNavigation({ win: browser.win, history: browser.history });
  const { createFeature: createDaily } = await import('../src/ui/features/daily.js');
  const { createFeature: createAlbum } = await import('../src/ui/features/album.js');

  const openerDaily = dom.makeElement('button', 'menu-daily');
  const openerAlbum = dom.makeElement('button', 'menu-album');

  // Wire menu container so ensureMenuButton attaches buttons we can click.
  const topbar = dom.makeElement('div');
  const origQuerySelector = dom.document.querySelector;
  dom.document.querySelector = (sel) => (sel === '#menu .topbar-actions' ? topbar : origQuerySelector(sel));

  const ctx = {
    getGame: () => null,
    getLevel: () => null,
    fortScreen: () => ({ x: 0, y: 0, visible: false }),
    layer: dom.makeElement('div'),
    store: { unlocked: 10, stickers: {} },
    save() {},
    t: (k) => k,
    calmMotion: () => true,
    audio: {},
    levels: [],
    plan: { setFrozen() {}, setIntercept() {} },
    startCustomLevel() {},
    registerOverlay: (id, onBack) => nav.push(`overlay:${id}`, onBack),
  };

  let dailyFeature;
  let albumFeature;
  try {
    dailyFeature = createDaily(ctx);
    albumFeature = createAlbum(ctx);

    // Find injected menu buttons.
    const dailyBtn = topbar.children.find((el) => el.id === 'menu-daily');
    const albumBtn = topbar.children.find((el) => el.id === 'menu-album');
    assert.ok(dailyBtn, 'daily menu button should exist');
    assert.ok(albumBtn, 'album menu button should exist');

    const waitForOverlay = async () => {
      for (let i = 0; i < 20 && dom.document.body.children.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    };

    // Open Daily sheet -> popstate closes it and restores focus to opener.
    dom.document.activeElement = openerDaily;
    openerDaily.focused = false;
    dailyBtn.dispatchEvent({ type: 'click' });
    await waitForOverlay();
    assert.equal(nav.depth, 1);
    assert.equal(nav.top.kind, 'overlay:daily');
    assert.equal(dom.document.body.children.length, 1);

    browser.userBack();
    assert.equal(nav.depth, 0);
    assert.equal(dom.document.body.children.length, 0);
    assert.equal(openerDaily.focused, true, 'focus must return to opener after popstate');

    // Open Sticker Album -> popstate closes it and restores focus to opener.
    dom.document.activeElement = openerAlbum;
    openerAlbum.focused = false;
    albumBtn.dispatchEvent({ type: 'click' });
    await waitForOverlay();
    assert.equal(nav.depth, 1);
    assert.equal(nav.top.kind, 'overlay:album');
    assert.equal(dom.document.body.children.length, 1);

    browser.userBack();
    assert.equal(nav.depth, 0);
    assert.equal(dom.document.body.children.length, 0);
    assert.equal(openerAlbum.focused, true, 'focus must return to opener after popstate');

    // Programmatic close via Escape unregisters and syncs history back to depth 0.
    albumBtn.dispatchEvent({ type: 'click' });
    await waitForOverlay();
    assert.equal(nav.depth, 1);
    dom.document.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {} });
    await browser.flush();
    assert.equal(nav.depth, 0);
    assert.equal(browser.index, 0);
    assert.equal(dom.document.body.children.length, 0);
  } finally {
    dailyFeature?.dispose();
    albumFeature?.dispose();
    nav.dispose();
    dom.restore();
  }
});
