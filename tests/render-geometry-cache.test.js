// Regression tests for canvas geometry caching, idle hover raycast skipping,
// incoming/emotes visibility write guards, and plan-mode SVG dirty-checking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OrthographicCamera, Vector3 } from 'three';
import { Engine } from '../src/render/Engine.js';
import { BoardScene } from '../src/render/board/BoardScene.js';
import { GameInput } from '../src/input/GameInput.js';
import { createGame, toggleStream, PLAYER, ENEMY, NEUTRAL } from '../src/core/simulation.js';
import { createFeature as createIncoming } from '../src/ui/features/incoming.js';
import { createFeature as createEmotes } from '../src/ui/features/emotes.js';
import { createFeature as createPlanMode } from '../src/ui/features/plan-mode.js';

function createDomShim() {
  const counts = {
    offsetWidth: 0,
    svgSetAttribute: 0,
    styleDisplay: 0,
    styleVisibility: 0,
    classToggle: 0,
  };
  const byId = new Map();

  function makeElement(tag, isSvg = false) {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    let _display = '';
    let _visibility = '';
    let _transform = '';
    const style = {
      get display() { return _display; },
      set display(v) { counts.styleDisplay++; _display = v; },
      get visibility() { return _visibility; },
      set visibility(v) { counts.styleVisibility++; _visibility = v; },
      get transform() { return _transform; },
      set transform(v) { _transform = v; },
    };
    return {
      tagName: tag.toUpperCase(),
      style,
      dataset: {},
      children: [],
      className: '',
      textContent: '',
      innerHTML: '',
      get offsetWidth() { counts.offsetWidth++; return 160; },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          counts.classToggle++;
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
      },
      setAttribute(k, v) {
        if (isSvg) counts.svgSetAttribute++;
        attrs.set(k, String(v));
      },
      getAttribute(k) { return attrs.get(k); },
      appendChild(child) { this.children.push(child); return child; },
      append(...nodes) { this.children.push(...nodes); },
      remove() {},
      querySelector() { return makeElement('span'); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchClick() {
        for (const fn of (listeners.get('click') || [])) fn();
      },
    };
  }

  const head = makeElement('head');
  const prevDoc = globalThis.document;
  globalThis.document = {
    head,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeElement(tag, false),
    createElementNS: (_ns, tag) => makeElement(tag, true),
  };

  return {
    counts,
    makeElement,
    resetCounts() {
      for (const k of Object.keys(counts)) counts[k] = 0;
    },
    restore() {
      globalThis.document = prevDoc;
    },
  };
}

test('Engine caches canvasRect on resize, refreshes on resize/scroll/orientationchange, and BoardScene.fortScreen / GameInput.setRay avoid per-frame reads', () => {
  let rectReads = 0;
  let currentRect = { left: 10, top: 20, right: 810, bottom: 620, width: 800, height: 600 };

  const canvasTarget = new EventTarget();
  const canvas = {
    style: { cursor: '' },
    parentElement: { clientWidth: 800, clientHeight: 600 },
    addEventListener: (t, fn, o) => canvasTarget.addEventListener(t, fn, o),
    removeEventListener: (t, fn) => canvasTarget.removeEventListener(t, fn),
    getBoundingClientRect() {
      rectReads++;
      return { ...currentRect };
    },
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
  };

  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  camera.position.set(0, 10, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const winTarget = new EventTarget();
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = {
    addEventListener: (t, fn, o) => winTarget.addEventListener(t, fn, o),
    removeEventListener: (t, fn) => winTarget.removeEventListener(t, fn),
  };
  globalThis.document = {
    removeEventListener() {},
  };

  try {
    const engine = Object.create(Engine.prototype);
    engine.canvas = canvas;
    engine.camera = camera;
    engine.canvasRect = null;
    engine.onResize = () => {};
    engine.backdrop = { dispose() {} };
    engine.renderer = { domElement: canvas, setSize() {}, dispose() {} };
    engine.resizeObserver = { disconnect() {} };
    engine.visibilityChange = () => {};
    engine.updateCanvasRect = Engine.prototype.updateCanvasRect.bind(engine);
    engine.stop = () => {};

    // Wire window listeners the same way Engine constructor does, and verify Engine.js registers all 3.
    const engineSrc = readFileSync(new URL('../src/render/Engine.js', import.meta.url), 'utf8');
    assert.match(engineSrc, /window\.addEventListener\('resize', this\.updateCanvasRect/);
    assert.match(engineSrc, /window\.addEventListener\('scroll', this\.updateCanvasRect/);
    assert.match(engineSrc, /window\.addEventListener\('orientationchange', this\.updateCanvasRect/);

    globalThis.window.addEventListener('resize', engine.updateCanvasRect, { passive: true });
    globalThis.window.addEventListener('scroll', engine.updateCanvasRect, { passive: true });
    globalThis.window.addEventListener('orientationchange', engine.updateCanvasRect, { passive: true });

    engine.resize();
    assert.equal(rectReads, 1, 'initial resize measures once');
    assert.deepEqual(engine.canvasRect, currentRect);

    const board = Object.create(BoardScene.prototype);
    board.engine = engine;
    board.positions = new Map([['a', new Vector3(0, 0, 0)]]);

    const input = new GameInput({
      canvas,
      engine,
      board: { hitTest: () => null },
      getGame: () => ({ phase: 'playing', towers: [], links: [], streams: [], groups: [] }),
    });

    // Steady-state calls must trigger zero getBoundingClientRect reads.
    rectReads = 0;
    for (let i = 0; i < 60; i++) {
      const p = board.fortScreen('a');
      assert.equal(p.visible, true);
      assert.ok(Math.abs(p.x - 410) < 1e-6);
      assert.ok(Math.abs(p.y - 320) < 1e-6);
      input.setRay({ clientX: 410, clientY: 320 });
      assert.ok(Math.abs(input.pointer.x) < 1e-6);
      assert.ok(Math.abs(input.pointer.y) < 1e-6);
    }
    assert.equal(rectReads, 0, 'steady-state fortScreen and setRay perform zero getBoundingClientRect reads');

    // Resize updates cached rect and new coordinates take effect immediately.
    currentRect = { left: 50, top: 40, right: 1050, bottom: 840, width: 1000, height: 800 };
    engine.resize();
    assert.equal(rectReads, 1, 'resize refreshes cached rect once');
    rectReads = 0;
    const afterResize = board.fortScreen('a');
    assert.ok(Math.abs(afterResize.x - 550) < 1e-6);
    assert.ok(Math.abs(afterResize.y - 440) < 1e-6);
    assert.equal(rectReads, 0);

    // Scroll and orientationchange refresh cached rect.
    currentRect = { left: 0, top: -30, right: 1000, bottom: 770, width: 1000, height: 800 };
    winTarget.dispatchEvent(new Event('scroll'));
    assert.equal(rectReads, 1, 'scroll refreshes cached rect');
    assert.equal(engine.canvasRect.top, -30);

    currentRect = { left: 0, top: 0, right: 768, bottom: 1024, width: 768, height: 1024 };
    winTarget.dispatchEvent(new Event('orientationchange'));
    assert.equal(rectReads, 2, 'orientationchange refreshes cached rect');
    assert.equal(engine.canvasRect.width, 768);

    // Fallback when canvasRect is absent: measures once and caches.
    engine.canvasRect = null;
    rectReads = 0;
    board.fortScreen('a');
    board.fortScreen('a');
    input.setRay({ clientX: 384, clientY: 512 });
    assert.equal(rectReads, 1, 'absent cache falls back to one measurement only');

    // Dispose removes window listeners.
    engine.dispose();
    rectReads = 0;
    winTarget.dispatchEvent(new Event('resize'));
    winTarget.dispatchEvent(new Event('scroll'));
    winTarget.dispatchEvent(new Event('orientationchange'));
    assert.equal(rectReads, 0, 'dispose removes resize/scroll/orientationchange listeners');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('GameInput.pointerMove skips hitTest and setRay on idle mouse hover when selectedId is null', () => {
  let hitCalls = 0;
  let rectReads = 0;
  let cursorWrites = 0;
  let _cursor = '';
  const target = new EventTarget();
  const canvas = {
    style: {
      get cursor() { return _cursor; },
      set cursor(v) { cursorWrites++; _cursor = v; },
    },
    addEventListener: (t, fn, o) => target.addEventListener(t, fn, o),
    removeEventListener: (t, fn) => target.removeEventListener(t, fn),
    dispatch(type, props = {}) {
      const ev = new Event(type, { cancelable: true, bubbles: true });
      Object.assign(ev, props);
      target.dispatchEvent(ev);
    },
    getBoundingClientRect() {
      rectReads++;
      return { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 };
    },
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
  };

  let nextHit = 'b';
  const board = {
    hitTest: () => { hitCalls++; return nextHit; },
  };
  const engine = {
    camera: new OrthographicCamera(-5, 5, 5, -5, 0.1, 100),
    canvasRect: { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 },
  };
  const input = new GameInput({
    canvas,
    engine,
    board,
    getGame: () => ({ phase: 'playing', towers: [], links: [], streams: [], groups: [] }),
  });
  input.enabled = true;

  // Idle hover (selectedId === null): zero hitTest, zero getBoundingClientRect, cursor written once.
  for (let i = 0; i < 120; i++) {
    canvas.dispatch('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 100 + i, clientY: 100, buttons: 0 });
  }
  assert.equal(hitCalls, 0, 'idle hover must skip hitTest');
  assert.equal(rectReads, 0, 'idle hover must skip getBoundingClientRect');
  assert.equal(canvas.style.cursor, 'grab');
  assert.equal(cursorWrites, 1, 'cursor only written when it differs');

  // With a fort selected, hover resumes raycasting and updates cursor to pointer on valid target.
  input.selectedId = 'a';
  input.validIds = ['b'];
  canvas.dispatch('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 250, clientY: 150, buttons: 0 });
  assert.equal(hitCalls, 1, 'selected hover calls hitTest');
  assert.equal(rectReads, 0, 'cached canvasRect still avoids getBoundingClientRect');
  assert.equal(canvas.style.cursor, 'pointer');

  nextHit = null;
  canvas.dispatch('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 300, clientY: 150, buttons: 0 });
  assert.equal(canvas.style.cursor, 'grab');
});

test('incoming.js never reads offsetWidth, centers AI intent with translateX(-50%), and guards style.visibility writes', () => {
  const dom = createDomShim();
  try {
    const game = createGame({
      id: 1, chapter: 0,
      towers: [
        { id: 'p1', x: 0, y: 0, owner: PLAYER, troops: 10 },
        { id: 'e1', x: 1, y: 0, owner: ENEMY, troops: 10 },
      ],
      links: [['e1', 'p1']],
    });
    toggleStream(game, 'e1', 'p1', ENEMY);

    const screenPos = { x: 320, y: 240, visible: true };
    const layer = dom.makeElement('div');
    const feature = createIncoming({
      getGame: () => game,
      fortScreen: () => screenPos,
      layer,
      t: (k) => k,
      calmMotion: () => false,
    });

    // aiIntent activates sense chip synchronously; initial scan activates bubble.
    feature.onEvent('aiIntent', { phase: 'gathering', owner: ENEMY, target: 'p1', sources: ['e1'], strength: 10, delay: 1.5 });
    feature.update(0.35);
    assert.equal(dom.counts.offsetWidth, 0, 'sense.offsetWidth must never be read');
    const senseEl = layer.children.find((el) => el.className === 'pip-sense');
    assert.equal(senseEl.style.transform, 'translate(320px, 280px) translateX(-50%)');

    // Steady-state frames: zero visibility writes, zero offsetWidth reads.
    dom.resetCounts();
    for (let i = 0; i < 60; i++) feature.update(1 / 60);
    assert.equal(dom.counts.offsetWidth, 0);
    assert.equal(dom.counts.styleVisibility, 0, 'steady-state frames must not rewrite style.visibility');

    // Visibility flip updates once per transition.
    screenPos.visible = false;
    feature.update(1 / 60);
    assert.equal(dom.counts.styleVisibility, 2, 'bubble + sense hide once');
    assert.equal(senseEl.style.visibility, 'hidden');
    feature.update(1 / 60);
    assert.equal(dom.counts.styleVisibility, 2, 'staying hidden writes nothing');

    screenPos.visible = true;
    feature.update(1 / 60);
    assert.equal(dom.counts.styleVisibility, 4, 'bubble + sense show once');
    assert.equal(senseEl.style.visibility, '');
  } finally {
    dom.restore();
  }
});

test('emotes.js guards redundant style.visibility writes on steady-state frames', () => {
  const dom = createDomShim();
  try {
    const screenPos = { x: 200, y: 150, visible: true };
    const layer = dom.makeElement('div');
    const feature = createEmotes({
      fortScreen: () => screenPos,
      layer,
      calmMotion: () => false,
    });
    feature.onEvent('capture', { by: 'player', tower: { id: 'p1' } });
    feature.update(1 / 60);

    dom.resetCounts();
    for (let i = 0; i < 30; i++) feature.update(1 / 60);
    assert.equal(dom.counts.styleVisibility, 0, 'steady-state emote frames must not rewrite style.visibility');

    screenPos.visible = false;
    feature.update(1 / 60);
    assert.equal(dom.counts.styleVisibility, 1);
    assert.equal(layer.children[0].style.visibility, 'hidden');
    feature.update(1 / 60);
    assert.equal(dom.counts.styleVisibility, 1);
  } finally {
    dom.restore();
  }
});

test('plan-mode.js dirty-checks per-slot geometry and state to skip redundant SVG/DOM writes', () => {
  const dom = createDomShim();
  try {
    const game = createGame({
      id: 1, chapter: 0,
      towers: [
        { id: 'p1', x: 0, y: 0, owner: PLAYER, troops: 10 },
        { id: 'p2', x: 0, y: 1, owner: PLAYER, troops: 10 },
        { id: 'p3', x: 0, y: 2, owner: PLAYER, troops: 10 },
        { id: 'n1', x: 1, y: 0, owner: NEUTRAL, troops: 3 },
        { id: 'n2', x: 1, y: 1, owner: NEUTRAL, troops: 3 },
        { id: 'e1', x: 1, y: 2, owner: ENEMY, troops: 8 },
      ],
      links: [
        ['p1', 'n1'], ['p1', 'n2'], ['p2', 'n1'], ['p2', 'e1'], ['p3', 'n2'], ['p3', 'e1'],
      ],
    });
    // Open one stream so queueing it sets severs = true.
    toggleStream(game, 'p1', 'n1', PLAYER);

    const coords = {
      p1: { x: 100, y: 100, visible: true },
      p2: { x: 100, y: 200, visible: true },
      p3: { x: 100, y: 300, visible: true },
      n1: { x: 400, y: 100, visible: true },
      n2: { x: 400, y: 200, visible: true },
      e1: { x: 400, y: 300, visible: true },
    };

    let intercept = null;
    const layer = dom.makeElement('div');
    const feature = createPlanMode({
      getGame: () => game,
      fortScreen: (id) => coords[id],
      layer,
      t: (k) => k,
      calmMotion: () => false,
      audio: {},
      plan: { setFrozen() {}, setIntercept(fn) { intercept = fn; } },
    });

    feature.onEvent('levelStart');
    // The think banner may be appended after the button (no banner stack here).
    const button = layer.children.find((el) => String(el.className).includes('pip-think') && !String(el.className).includes('banner')
      && typeof el.dispatchClick === 'function' && el.tagName?.toLowerCase?.() === 'button') ?? layer.children[layer.children.length - 2];
    button.dispatchClick(); // enter planning

    intercept('p1', 'n1'); // severs: true
    intercept('p1', 'n2');
    intercept('p2', 'n1');
    intercept('p2', 'e1');
    intercept('p3', 'n2');
    intercept('p3', 'e1');

    // Initial paint writes attributes and display.
    feature.update();

    // Steady-state frames: zero SVG setAttribute, style.display, or classList.toggle calls.
    dom.resetCounts();
    for (let f = 0; f < 60; f++) feature.update();
    assert.equal(dom.counts.svgSetAttribute, 0, 'steady-state plan mode writes zero SVG attributes');
    assert.equal(dom.counts.styleDisplay, 0, 'steady-state plan mode writes zero style.display');
    assert.equal(dom.counts.classToggle, 0, 'steady-state plan mode writes zero classList.toggle');

    // Camera pan moves p1.x only -> updates x1 on the two slots starting at p1.
    coords.p1.x = 125;
    feature.update();
    assert.equal(dom.counts.svgSetAttribute, 2, 'only changed x1 attributes are written');
    assert.equal(dom.counts.styleDisplay, 0);
    assert.equal(dom.counts.classToggle, 0);

    // Unqueueing the severing move shifts slot 1 (severs: false) into slot 0 and hides slot 5.
    dom.resetCounts();
    intercept('p1', 'n1');
    feature.update();
    assert.ok(dom.counts.classToggle > 0, 'severs class updates when slot state changes');
    assert.ok(dom.counts.styleDisplay > 0, 'removed trailing slot hides');

    // Next steady-state frame is back to zero writes.
    dom.resetCounts();
    feature.update();
    assert.equal(dom.counts.svgSetAttribute, 0);
    assert.equal(dom.counts.styleDisplay, 0);
    assert.equal(dom.counts.classToggle, 0);
  } finally {
    dom.restore();
  }
});
