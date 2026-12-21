// Unit tests for semantic fort overlay, keyboard-only fort selection and stream
// launch, document-level Escape pause handling, and timing-free restart confirmation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OrthographicCamera } from 'three';
import { GameInput } from '../src/input/GameInput.js';
import { FortOverlay, fortAccessibleLabel } from '../src/ui/fort-overlay.js';
import { createGame, PLAYER, NEUTRAL, ENEMY, isEnemy } from '../src/core/simulation.js';

globalThis.document ??= { documentElement: { lang: '', dir: '' }, title: '' };
const { setLocale, t } = await import('../src/ui/i18n.js');

function makeEventTarget() {
  const target = new EventTarget();
  return {
    addEventListener: (type, fn, options) => target.addEventListener(type, fn, options),
    removeEventListener: (type, fn) => target.removeEventListener(type, fn),
    dispatch(type, props = {}) {
      const event = new Event(type, { cancelable: true, bubbles: true });
      for (const [key, value] of Object.entries(props)) {
        if (key === 'target') Object.defineProperty(event, 'target', { value, configurable: true });
        else event[key] = value;
      }
      target.dispatchEvent(event);
      return event;
    },
  };
}

function makeCanvas() {
  const base = makeEventTarget();
  return {
    ...base,
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
    focus() {},
  };
}

function makeBoard(screen = {}) {
  return {
    hitTest: () => null,
    groundPoint: (_raycaster, out) => { out.set(0, 0.3, 0); return out; },
    setDrag() {},
    rotateBy() {},
    panByScreen() {},
    panWorld() {},
    zoomBy() {},
    resetCamera() {},
    fortScreen: (id) => ({
      x: screen[id]?.[0] ?? 100,
      y: screen[id]?.[1] ?? 100,
      visible: screen[id] !== false,
    }),
  };
}

function makeGame() {
  return createGame({
    id: 1,
    name: 'Keyboard Test',
    aiCadence: 8,
    towers: [
      { id: 't1', x: 0, y: 0, owner: PLAYER, troops: 8 },
      { id: 't2', x: 0.5, y: 0, owner: NEUTRAL, troops: 4 },
      { id: 't3', x: 1, y: 0, owner: ENEMY, troops: 6 },
    ],
    links: [['t1', 't2'], ['t2', 't3']],
  });
}

function makeMockDom() {
  const doc = {
    activeElement: null,
    createElement(tag) {
      const attrs = new Map();
      const classes = new Set();
      const base = makeEventTarget();
      const el = {
        tagName: tag.toUpperCase(),
        type: '',
        dataset: {},
        style: {},
        tabIndex: 0,
        parentNode: null,
        ownerDocument: doc,
        classList: {
          add: (...names) => names.forEach((n) => classes.add(n)),
          remove: (...names) => names.forEach((n) => classes.delete(n)),
          toggle: (name, force) => (force === undefined
            ? (classes.has(name) ? classes.delete(name) : classes.add(name))
            : (force ? classes.add(name) : classes.delete(name))),
          contains: (name) => classes.has(name),
        },
        setAttribute: (name, value) => attrs.set(name, String(value)),
        getAttribute: (name) => attrs.get(name) ?? null,
        focus() {
          doc.activeElement = el;
          el.dispatch('focus');
        },
        ...base,
      };
      return el;
    },
  };
  const containerClasses = new Set(['fort-overlay', 'is-hidden']);
  const containerBase = makeEventTarget();
  const container = {
    children: [],
    ownerDocument: doc,
    classList: {
      add: (...names) => names.forEach((n) => containerClasses.add(n)),
      remove: (...names) => names.forEach((n) => containerClasses.delete(n)),
      contains: (name) => containerClasses.has(name),
    },
    replaceChildren(...nodes) {
      container.children = [...nodes];
    },
    append(...nodes) {
      for (const node of nodes) {
        node.parentNode = container;
        container.children.push(node);
      }
    },
    contains(node) {
      return node === container || container.children.includes(node);
    },
    ...containerBase,
  };
  return { doc, container };
}

test('GameInput: keyboard selects player fort without pointerDown and opens/stops a stream', () => {
  const game = makeGame();
  const canvas = makeCanvas();
  const doc = makeEventTarget();
  const actions = [];
  const selections = [];
  const input = new GameInput({
    canvas,
    doc,
    engine: { camera: new OrthographicCamera(-5, 5, 5, -5, 0.1, 100) },
    board: makeBoard(),
    getGame: () => game,
    onAction: (result, from, to) => actions.push([result, from, to]),
    onSelection: (selected, validIds, focusId) => selections.push({ selected, validIds: [...validIds], focusId }),
  });
  input.enabled = true;

  // ArrowRight on canvas with selectedId === null focuses the first player fort.
  const arrow1 = canvas.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(arrow1.defaultPrevented, true);
  assert.equal(input.focusId, 't1');
  assert.equal(input.selectedId, null);

  // Enter selects that player fort.
  const enter1 = canvas.dispatch('keydown', { key: 'Enter' });
  assert.equal(enter1.defaultPrevented, true);
  assert.equal(input.selectedId, 't1');
  assert.deepEqual(input.validIds, ['t2']);

  // ArrowRight cycles to valid target t2.
  canvas.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(input.focusId, 't2');

  // Enter opens the stream from t1 to t2.
  canvas.dispatch('keydown', { key: 'Enter' });
  assert.deepEqual(actions, [['opened', 't1', 't2']]);
  assert.equal(game.streams.length, 1);

  // Re-select and activate t2 again to stop the stream.
  assert.equal(input.activateFort('t1'), true);
  assert.equal(input.activateFort('t2'), true);
  assert.deepEqual(actions[1], ['severed', 't1', 't2']);
  assert.equal(game.streams.length, 0);
  assert.ok(selections.length > 0);
});

test('GameInput: document-level Escape clears selection first, then pauses when no modal is open', () => {
  const game = makeGame();
  const canvas = makeCanvas();
  const doc = makeEventTarget();
  let pauses = 0;
  let modalOpen = false;
  const input = new GameInput({
    canvas,
    doc,
    engine: { camera: new OrthographicCamera(-5, 5, 5, -5, 0.1, 100) },
    board: makeBoard(),
    getGame: () => game,
    onPause: () => { pauses += 1; },
    isModalOpen: () => modalOpen,
  });
  input.enabled = true;

  // With a fort selected, Escape from anywhere in document clears selection instead of pausing.
  input.selectFort('t1');
  const escClear = doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(escClear.defaultPrevented, true);
  assert.equal(input.selectedId, null);
  assert.equal(pauses, 0);

  // With no selection and no modal open, Escape from HUD/document pauses gameplay.
  const escPause = doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(escPause.defaultPrevented, true);
  assert.equal(pauses, 1);

  // When a modal is open, document-level Escape does not re-trigger pause.
  modalOpen = true;
  const escModal = doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(escModal.defaultPrevented, false);
  assert.equal(pauses, 1);
});

test('FortOverlay: renders accessible fort buttons with roving tabindex, arrow navigation, and throttled labels', () => {
  setLocale('en');
  const game = makeGame();
  const { doc, container } = makeMockDom();
  const focused = [];
  const activated = [];
  let screenCalls = 0;
  const overlay = new FortOverlay({
    container,
    getGame: () => game,
    fortScreen: (id) => {
      screenCalls += 1;
      return { x: id === 't1' ? 120 : id === 't2' ? 240 : 360, y: 180, visible: true };
    },
    input: {
      focusFort: (id) => focused.push(id),
      activateFort: (id) => activated.push(id),
      cameraKey: () => false,
    },
    t,
    isEnemy,
  });

  overlay.load(game);
  assert.equal(container.classList.contains('is-hidden'), false);
  assert.equal(container.children.length, 3);

  const [b1, b2, b3] = container.children;
  assert.equal(b1.tabIndex, 0, 'first player fort receives roving tabindex=0');
  assert.equal(b2.tabIndex, -1);
  assert.equal(b3.tabIndex, -1);
  assert.equal(b1.getAttribute('aria-pressed'), 'false');
  assert.equal(b1.getAttribute('aria-label'), fortAccessibleLabel(game.towers[0], 1, t, isEnemy));
  assert.match(b1.getAttribute('aria-label'), /Fort 1.*Pip’s blue fort.*8/);
  assert.match(b2.getAttribute('aria-label'), /Fort 2.*Neutral fort.*4/);
  assert.match(b3.getAttribute('aria-label'), /Fort 3.*Enemy fort.*6/);

  // Focus fort 1, arrow right to fort 2.
  b1.focus();
  assert.equal(focused.at(-1), 't1');
  const arrowRight = container.dispatch('keydown', { key: 'ArrowRight', target: b1 });
  assert.equal(arrowRight.defaultPrevented, true);
  assert.equal(doc.activeElement, b2);
  assert.equal(b1.tabIndex, -1);
  assert.equal(b2.tabIndex, 0);
  assert.equal(focused.at(-1), 't2');

  // Activate fort 1 and sync selection -> aria-pressed updates.
  b1.dispatch('click');
  assert.deepEqual(activated, ['t1']);
  overlay.syncSelection('t1', ['t2'], 't2');
  assert.equal(b1.getAttribute('aria-pressed'), 'true');
  assert.equal(b2.getAttribute('aria-pressed'), 'false');
  assert.equal(b2.classList.contains('is-target'), true);

  // Label updates are throttled at 1 Hz during frames, but immediate on focus.
  game.towers[0].troops = 12;
  overlay.update(0.2);
  assert.match(b1.getAttribute('aria-label'), /8/, 'not yet updated before 1s throttle');
  overlay.update(0.85);
  assert.match(b1.getAttribute('aria-label'), /12/, 'updated after 1s');

  // Positions only update on frame while keyboard focus is inside overlay.
  doc.activeElement = null;
  const beforeNoFocus = screenCalls;
  overlay.update(0.016);
  assert.equal(screenCalls, beforeNoFocus, 'no per-frame projection when focus is outside overlay');
  b1.focus();
  const beforeWithFocus = screenCalls;
  overlay.update(0.016);
  assert.ok(screenCalls > beforeWithFocus, 'projects positions on frame while keyboard focus is active');
});

test('UI.bindRestartHold: single-press keyboard activation opens timing-free confirmation without 800ms hold', async () => {
  const { UI } = await import('../src/ui/ui.js');
  const button = {
    ...makeEventTarget(),
    classList: {
      classes: new Set(),
      add(c) { this.classes.add(c); },
      remove(c) { this.classes.delete(c); },
      contains(c) { return this.classes.has(c); },
    },
  };
  let confirmCalls = 0;
  let toastCalls = 0;
  const mockUi = {
    callbacks: { onRestartConfirm: () => { confirmCalls += 1; }, onRestart: () => {} },
    showToast: () => { toastCalls += 1; },
  };
  UI.prototype.bindRestartHold.call(mockUi, button);

  // Keyboard activation fires click with detail === 0 -> immediate confirmation modal.
  button.dispatch('click', { detail: 0 });
  assert.equal(confirmCalls, 1);
  assert.equal(toastCalls, 0);

  // Quick pointer tap fires click with detail === 1 -> shows hold hint toast.
  button.dispatch('click', { detail: 1 });
  assert.equal(confirmCalls, 1);
  assert.equal(toastCalls, 1);
});

test('index.html exposes #fort-overlay, #board-status live region, and accurate #game-canvas aria-label', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="fort-overlay"[^>]*role="group"/);
  assert.match(html, /id="board-status"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /id="game-canvas"[^>]*data-i18n-aria="board\.canvasLabel"/);
});
