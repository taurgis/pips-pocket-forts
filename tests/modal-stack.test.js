// Unit and static-guard tests for the unified modal stack controller, feature overlay
// coordination, parental gate session scoping, distinct icons, and calm-motion restart hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const uiSource = read('../src/ui/ui.js');
const mainSource = read('../src/main.js');
const cssSource = read('../src/styles.css');
const dailySource = read('../src/ui/features/daily.js');
const albumSource = read('../src/ui/features/album.js');
const readLineSource = read('../src/ui/features/read-line.js');

/** Minimal DOM harness sufficient to instantiate UI modal stack methods in Node. */
function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, force) => {
      const on = force === undefined ? !set.has(name) : Boolean(force);
      if (on) set.add(name);
      else set.delete(name);
      return on;
    },
    contains: (name) => set.has(name),
  };
}

function makeFakeElement(id = '') {
  const hiddenByDefault = id === 'modal' || id === 'menu' || id === 'level-select';
  const el = {
    id,
    classList: makeClassList(hiddenByDefault ? ['is-hidden'] : []),
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    textContent: '',
    value: '',
    scrollTop: 0,
    isConnected: true,
    focused: false,
    _html: '',
    _children: new Map(),
    focus() { this.focused = true; },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    getAttribute() { return ''; },
    contains() { return false; },
    closest() { return null; },
    replaceChildren() {},
    append() {},
    after() {},
    remove() {},
    select() {},
    insertAdjacentHTML() {},
    querySelector(sel) {
      if (sel === '[data-modal-close]' || sel === '.modal-close') {
        if (!this._children.has('__close')) this._children.set('__close', makeFakeElement('__close'));
        return this._children.get('__close');
      }
      if (!this._children.has(sel)) this._children.set(sel, makeFakeElement(sel));
      return this._children.get(sel);
    },
    querySelectorAll(sel) {
      if (sel === '[data-modal-close]') {
        if (this._html.includes('data-modal-close')) {
          return [this.querySelector('[data-modal-close]')];
        }
        return [];
      }
      return [];
    },
    get innerHTML() { return this._html; },
    set innerHTML(val) {
      this._html = String(val);
      this._children.clear();
    },
  };
  return el;
}

async function createTestUI(overrides = {}) {
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeFakeElement(id));
    return elements.get(id);
  };
  const opener = makeFakeElement('opener-btn');
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.document = {
    activeElement: opener,
    documentElement: { lang: 'en', dir: 'ltr' },
    body: { classList: makeClassList(), dataset: {} },
    title: '',
    getElementById: getEl,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: () => makeFakeElement(),
  };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
    location: { reload() {} },
  };
  globalThis.requestAnimationFrame = () => {};

  const { UI } = await import('../src/ui/ui.js');
  const closedEvents = [];
  const store = {
    unlocked: 1,
    beaten: [],
    stars: {},
    muted: false,
    readAloud: true,
    reducedMotion: false,
    leftHanded: false,
    soundChosen: true,
    soundInvited: true,
    aiMode: 'auto',
    qualityMode: 'auto',
    parental: { limitMin: 0, breakEvery: 0 },
    ...overrides.store,
  };
  const callbacks = {
    onPlay() {},
    onMap() {},
    onMapBack() {},
    onPause() {},
    onRestart() {},
    onSettings() {},
    onToggleSound() {},
    onRead() {},
    onEscape() {},
    onMenu() {},
    onNext() {},
    onEasierTry() {},
    onSelectLevel() {},
    onSetting() {},
    onSave() {},
    onExtendTime() {},
    onResetProgress() {},
    onLocale: async () => {},
    onAIMode() {},
    onQualityMode() {},
    onReducedMotion() {},
    getQualityStats: () => ({ tier: 'high', fps: 60 }),
    onModalClosed: (type) => closedEvents.push(type),
    ...overrides.callbacks,
  };
  const ui = new UI(store, callbacks);
  const cleanup = () => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.localStorage = prevStorage;
  };
  return { ui, closedEvents, opener, cleanup };
}

test('Pause -> Settings -> Done / Close / Escape pops back to Pause without calling onModalClosed', async () => {
  const { ui, closedEvents, cleanup } = await createTestUI();
  try {
    // Via Done button
    ui.showPause();
    assert.equal(ui.modalType, 'pause');
    ui.elements['modal-card'].querySelector('#pause-settings').onclick();
    assert.equal(ui.modalType, 'settings');
    assert.equal(ui.modalStack.length, 2);
    ui.elements['modal-card'].querySelector('#settings-done').onclick();
    assert.equal(ui.modalType, 'pause');
    assert.deepEqual(closedEvents, []);

    // Via top-right close button
    ui.elements['modal-card'].querySelector('#pause-settings').onclick();
    assert.equal(ui.modalType, 'settings');
    ui.elements['modal-card'].querySelector('[data-modal-close]').onclick();
    assert.equal(ui.modalType, 'pause');
    assert.deepEqual(closedEvents, []);

    // Via Escape
    ui.elements['modal-card'].querySelector('#pause-settings').onclick();
    assert.equal(ui.modalType, 'settings');
    ui.handleEscape();
    assert.equal(ui.modalType, 'pause');
    assert.deepEqual(closedEvents, []);

    // Closing Pause itself empties the stack and calls onModalClosed once
    ui.handleEscape();
    assert.equal(ui.modalType, null);
    assert.equal(ui.elements.modal.classList.contains('is-hidden'), true);
    assert.deepEqual(closedEvents, ['pause']);
  } finally {
    cleanup();
  }
});

test('Settings opened standalone closes and invokes onModalClosed on Done or Escape', async () => {
  const { ui, closedEvents, cleanup } = await createTestUI();
  try {
    ui.showSettings();
    assert.equal(ui.modalType, 'settings');
    assert.equal(ui.modalStack.length, 1);
    ui.elements['modal-card'].querySelector('#settings-done').onclick();
    assert.equal(ui.modalType, null);
    assert.deepEqual(closedEvents, ['settings']);
  } finally {
    cleanup();
  }
});

test('Grown-ups Corner unlocked: #reset-go pushes reset directly; closing re-locks gateOpen', async () => {
  const { ui, closedEvents, cleanup } = await createTestUI();
  try {
    ui.showSettings();
    ui.elements['modal-card'].querySelector('#open-grownups').onclick();
    assert.equal(ui.modalType, 'gate');
    assert.equal(ui.gateOpen, false);

    // Solve gate
    const answer = String(ui.modalData.challenge.answer);
    ui.gateInput = answer;
    ui.gateSubmit();
    assert.equal(ui.modalType, 'grownups');
    assert.equal(ui.gateOpen, true);

    // Clicking #reset-go goes directly to reset without a second gate
    ui.elements['modal-card'].querySelector('#reset-go').onclick();
    assert.equal(ui.modalType, 'reset');
    assert.equal(ui.gateOpen, true);

    // Cancelling reset returns to grownups with gateOpen still true
    ui.elements['modal-card'].querySelector('#reset-no').onclick();
    assert.equal(ui.modalType, 'grownups');
    assert.equal(ui.gateOpen, true);

    // Closing Grown-ups Corner clears stack and re-locks parental access
    ui.elements['modal-card'].querySelector('#grownups-done').onclick();
    assert.equal(ui.modalType, null);
    assert.equal(ui.gateOpen, false);
    assert.deepEqual(closedEvents, ['grownups']);
  } finally {
    cleanup();
  }
});

test('renderAbout uses #icon-close to close session and bottom Back button to pop to grownups', async () => {
  const { ui, closedEvents, cleanup } = await createTestUI();
  try {
    ui.gateOpen = true;
    ui.openModal('grownups');
    ui.elements['modal-card'].querySelector('#about-go').onclick();
    assert.equal(ui.modalType, 'about');
    const htmlCard = ui.elements['modal-card'].innerHTML;
    assert.match(htmlCard, /class="icon-button modal-close"[^>]*data-modal-close[^>]*><svg[^>]*><use href="#icon-close"\/>/);
    assert.ok(!htmlCard.includes('id="about-back"'));

    // Bottom Back button pops to grownups while keeping gateOpen true
    ui.elements['modal-card'].querySelector('#about-done').onclick();
    assert.equal(ui.modalType, 'grownups');
    assert.equal(ui.gateOpen, true);
    assert.deepEqual(closedEvents, []);

    // Top-right close button closes the whole session and re-locks gateOpen
    ui.elements['modal-card'].querySelector('#about-go').onclick();
    assert.equal(ui.modalType, 'about');
    ui.elements['modal-card'].querySelector('[data-modal-close]').onclick();
    assert.equal(ui.modalType, null);
    assert.equal(ui.gateOpen, false);
    assert.deepEqual(closedEvents, ['about']);
  } finally {
    cleanup();
  }
});

test('Overlay coordination closes Result modal before opening feature overlay and prevents stacked overlays', async () => {
  const { ui, cleanup } = await createTestUI();
  try {
    ui.showResult({ won: true, stars: 3, time: 45, captures: 4, hasNext: true });
    assert.equal(ui.modalType, 'result');
    assert.equal(ui.elements.modal.classList.contains('is-hidden'), false);

    let dailyClosed = 0;
    ui.openOverlay('daily', () => { dailyClosed += 1; });
    assert.equal(ui.modalType, null);
    assert.equal(ui.elements.modal.classList.contains('is-hidden'), true);

    let albumClosed = 0;
    ui.openOverlay('album', () => { albumClosed += 1; });
    assert.equal(dailyClosed, 1, 'opening second overlay closes the first');

    ui.openModal('settings');
    assert.equal(albumClosed, 1, 'opening a core modal closes any active feature overlay');
    assert.equal(ui.modalType, 'settings');
  } finally {
    cleanup();
  }
});

test('daily.js and album.js coordinate via FeatureContext.modals instead of querying #modal [data-modal-close]', () => {
  assert.ok(!dailySource.includes('[data-modal-close]'), 'daily.js must not query missing [data-modal-close]');
  assert.ok(!albumSource.includes('[data-modal-close]'), 'album.js must not query missing [data-modal-close]');
  assert.match(dailySource, /ctx\.modals\?\.openOverlay\('daily'/);
  assert.match(dailySource, /ctx\.modals\?\.closeModal\(false\)/);
  assert.match(albumSource, /ctx\.modals\?\.openOverlay\('album'/);
  assert.match(albumSource, /ctx\.modals\?\.closeModal\(false\)/);
  assert.match(mainSource, /modals:\s*\{/);
});

test('Read to me, How to play, Sound, and About each use distinct icons', () => {
  assert.match(html, /<symbol id="icon-read" viewBox="0 0 24 24">/);
  assert.match(html, /id="menu-read"[\s\S]*?<use href="#icon-read"\/>/);
  assert.match(html, /id="coach-read"[\s\S]*?<use href="#icon-read"\/>/);
  assert.match(html, /id="how-button"[\s\S]*?<use href="#icon-book"\/>/);
  assert.match(uiSource, /id="how-read"[^>]*>\$\{icon\('read'\)\}/);
  assert.match(uiSource, /tile\('read-switch', 'read'/);
  assert.match(uiSource, /id="result-read"[^>]*>\$\{icon\('read'\)\}/);
  assert.match(uiSource, /id="about-go"[^>]*>\$\{icon\('info'\)\}/);
  assert.match(readLineSource, /#icon-read/);
  assert.ok(!readLineSource.includes('M5 10v4h3l4 4V6l-4 4z'), 'read-line.js must not reuse speaker path');
});

test('Reduced motion and calm-motion preserve 800ms hold progress on #restart-button.holding::before', () => {
  assert.match(cssSource, /body\.calm-motion #restart-button\.holding::before \{ animation-duration: \.8s !important; \}/);
  assert.match(cssSource, /@media \(prefers-reduced-motion: reduce\) \{\s*#restart-button\.holding::before \{ animation-duration: \.8s !important; \}/);
});
