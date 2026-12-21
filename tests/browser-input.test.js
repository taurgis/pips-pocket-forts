// Browser-input tests for GameInput: real-time mouse orbit, browser-gesture
// hardening (preventDefault / listener behavior) and preservation of fort
// drag, tap-tap, two-finger and raycast input. Drives the real GameInput
// class through a mock canvas (Node EventTarget) with a spy board, so no
// browser or WebGL is needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OrthographicCamera, Vector3 } from 'three';
import { GameInput } from '../src/input/GameInput.js';
import { createGame, PLAYER, NEUTRAL, ENEMY } from '../src/core/simulation.js';
import { BoardScene } from '../src/render/board/BoardScene.js';
import { PLATFORM_Y } from '../src/render/board/FortBatch.js';

const YAW_PER_PX = 0.005;
const PITCH_PER_PX = 0.0035;

function makeCanvas() {
  const target = new EventTarget();
  return {
    style: {},
    addEventListener: (type, fn, options) => target.addEventListener(type, fn, options),
    removeEventListener: (type, fn) => target.removeEventListener(type, fn),
    dispatch(type, props = {}) {
      const event = new Event(type, { cancelable: true, bubbles: true });
      Object.assign(event, props);
      target.dispatchEvent(event);
      return event;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
    focus() {},
  };
}

function makeBoard(hitQueue = []) {
  const calls = { rotateBy: [], panByScreen: [], zoomBy: [], panWorld: [], setDrag: [], resetCamera: [] };
  return {
    calls,
    hitTest: () => (hitQueue.length ? hitQueue.shift() : null),
    groundPoint: (raycaster, out) => { out.set(0, 0.3, 0); return out; },
    setDrag: (...args) => calls.setDrag.push(args),
    rotateBy: (yaw, pitch) => calls.rotateBy.push([yaw, pitch]),
    panByScreen: (dx, dy) => calls.panByScreen.push([dx, dy]),
    panWorld: (right, away) => calls.panWorld.push([right, away]),
    zoomBy: (factor) => calls.zoomBy.push([factor]),
    resetCamera: (...args) => calls.resetCamera.push(args),
  };
}

function setup({ hits = [], game } = {}) {
  const canvas = makeCanvas();
  const board = makeBoard(hits);
  const current = game || { phase: 'playing', towers: [], links: [], streams: [], groups: [] };
  const input = new GameInput({
    canvas,
    engine: { camera: new OrthographicCamera(-5, 5, 5, -5, 0.1, 100) },
    board,
    getGame: () => current,
  });
  input.enabled = true;
  return { input, canvas, board, game: current };
}

function streamGame() {
  return createGame({
    id: 99, name: 'Test', aiCadence: 8,
    towers: [
      { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 5 },
      { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 5 },
      { id: 'dummy', x: 0.5, y: 0.5, owner: ENEMY, troops: 1 },
    ],
    links: [['a', 'b']],
  });
}

const mouse = (type, x, y, extra = {}) => ({
  pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, button: 0, buttons: 1, ...extra,
});
const touch = (id, type, x, y, extra = {}) => mouse(type, x, y, { pointerId: id, pointerType: 'touch', ...extra });
const rightDrag = (type, x, y, extra = {}) => mouse(type, x, y, { button: 2, buttons: 2, ...extra });

// --- Real-time mouse orbit -------------------------------------------------

test('right-drag orbit applies every pointermove delta immediately, 1:1 from the first pixel', () => {
  const { canvas, board } = setup();
  canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
  for (let i = 1; i <= 10; i++) canvas.dispatch('pointermove', rightDrag('pointermove', 100 + i, 100));
  assert.equal(board.calls.rotateBy.length, 10, 'every one of the 10 moves must rotate (no dead zone)');
  for (const [yaw, pitch] of board.calls.rotateBy) {
    assert.ok(Math.abs(yaw - YAW_PER_PX) < 1e-12, `per-move yaw delta, got ${yaw}`);
    assert.equal(pitch, 0);
  }
});

test('shift+left-drag orbit applies yaw and pitch deltas on the very first move', () => {
  const { canvas, board } = setup();
  canvas.dispatch('pointerdown', mouse('pointerdown', 100, 100, { shiftKey: true }));
  canvas.dispatch('pointermove', mouse('pointermove', 103, 102));
  assert.equal(board.calls.rotateBy.length, 1);
  const [yaw, pitch] = board.calls.rotateBy[0];
  assert.ok(Math.abs(yaw - 3 * YAW_PER_PX) < 1e-12);
  assert.ok(Math.abs(pitch - 2 * PITCH_PER_PX) < 1e-12);
});

test('orbit never applies a delayed catch-up jump when crossing the drag threshold', () => {
  const { canvas, board } = setup();
  canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
  for (const x of [101, 102, 103, 104, 105, 106]) canvas.dispatch('pointermove', rightDrag('pointermove', x, 100));
  const yaws = board.calls.rotateBy.map(([yaw]) => yaw);
  assert.equal(yaws.length, 6);
  for (const yaw of yaws) assert.ok(Math.abs(yaw - YAW_PER_PX) < 1e-12, `no jump, got ${yaw}`);
});

test('orbit deltas stay per-move across direction reversals and coalesced jumps', () => {
  const { canvas, board } = setup();
  canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
  for (const x of [105, 110, 108, 106, 112]) canvas.dispatch('pointermove', rightDrag('pointermove', x, 100));
  const yaws = board.calls.rotateBy.map(([yaw]) => +yaw.toFixed(6));
  assert.deepEqual(yaws, [0.025, 0.025, -0.01, -0.01, 0.03].map((v) => +v.toFixed(6)));

  const fresh = setup();
  fresh.canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
  fresh.canvas.dispatch('pointermove', rightDrag('pointermove', 120, 100)); // one coalesced 20px jump
  assert.equal(fresh.board.calls.rotateBy.length, 1);
  assert.ok(Math.abs(fresh.board.calls.rotateBy[0][0] - 20 * YAW_PER_PX) < 1e-12);
});

test('orbit does not start while disabled or when the game is not playing', () => {
  const { input, canvas, board, game } = setup();
  input.enabled = false;
  canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
  canvas.dispatch('pointermove', rightDrag('pointermove', 120, 100));
  assert.equal(board.calls.rotateBy.length, 0);
  input.enabled = true;
  game.phase = 'won';
  canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
  canvas.dispatch('pointermove', rightDrag('pointermove', 120, 100));
  assert.equal(board.calls.rotateBy.length, 0);
});

test('pointermove during an orbit is default-prevented', () => {
  const { canvas } = setup();
  canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
  const event = canvas.dispatch('pointermove', rightDrag('pointermove', 110, 100));
  assert.equal(event.defaultPrevented, true);
});

// --- Browser-gesture hardening ----------------------------------------------

test('wheel is always swallowed on the canvas; zoom only applies during play', () => {
  const { canvas, board, game } = setup();
  const playing = canvas.dispatch('wheel', { deltaY: -120, deltaMode: 0 });
  assert.equal(playing.defaultPrevented, true);
  assert.equal(board.calls.zoomBy.length, 1);
  assert.ok(board.calls.zoomBy[0][0] > 1, 'scroll up zooms in');

  const horizontal = canvas.dispatch('wheel', { deltaY: 0, deltaX: 80, deltaMode: 0 });
  assert.equal(horizontal.defaultPrevented, true);
  assert.equal(board.calls.zoomBy.length, 1, 'horizontal wheel never zooms');

  game.phase = 'won';
  const idle = canvas.dispatch('wheel', { deltaY: -120, deltaMode: 0 });
  assert.equal(idle.defaultPrevented, true, 'wheel is swallowed even when not playing');
  assert.equal(board.calls.zoomBy.length, 1, 'no zoom when not playing');
});

test('context menu, native drag and text selection are prevented on the canvas', () => {
  const { canvas } = setup();
  assert.equal(canvas.dispatch('contextmenu').defaultPrevented, true);
  assert.equal(canvas.dispatch('dragstart').defaultPrevented, true);
  assert.equal(canvas.dispatch('selectstart').defaultPrevented, true);
});

test('pointercancel and lostpointercapture clean up an in-progress orbit', () => {
  for (const type of ['pointercancel', 'lostpointercapture']) {
    const { input, canvas, board } = setup();
    canvas.dispatch('pointerdown', rightDrag('pointerdown', 100, 100));
    canvas.dispatch('pointermove', rightDrag('pointermove', 110, 100));
    canvas.dispatch(type, rightDrag(type, 110, 100));
    assert.equal(input.gesture, null, `${type} ends the gesture`);
    canvas.dispatch('pointermove', mouse('pointermove', 120, 100, { buttons: 0 }));
    assert.equal(board.calls.rotateBy.length, 1, `${type}: no rotation after cleanup`);
  }
});

// --- Preserved game input ----------------------------------------------------

test('fort drag still opens a stream and never moves the camera', () => {
  const game = streamGame();
  const { input, canvas, board } = setup({ hits: ['a', 'b'], game });
  const actions = [];
  input.onAction = (result, from, to) => actions.push([result, from, to]);
  canvas.dispatch('pointerdown', mouse('pointerdown', 50, 50));
  assert.equal(input.gesture?.type, 'stream');
  canvas.dispatch('pointermove', mouse('pointermove', 200, 200));
  canvas.dispatch('pointerup', mouse('pointerup', 200, 200, { buttons: 0 }));
  assert.deepEqual(actions, [['opened', 'a', 'b']]);
  assert.equal(game.streams.length, 1);
  assert.equal(board.calls.rotateBy.length, 0, 'stream drag never orbits');
  assert.equal(board.calls.panByScreen.length, 0, 'stream drag never pans');
  assert.ok(board.calls.setDrag.length >= 1, 'drag guideline was driven');
});

test('tap-tap still selects a fort and then opens a stream on the second tap', () => {
  const game = streamGame();
  const { input, canvas } = setup({ hits: ['a', 'a', 'b'], game });
  const actions = [];
  input.onAction = (result, from, to) => actions.push([result, from, to]);
  canvas.dispatch('pointerdown', mouse('pointerdown', 50, 50));
  canvas.dispatch('pointerup', mouse('pointerup', 50, 50, { buttons: 0 }));
  assert.equal(input.selectedId, 'a', 'first tap keeps the source selected');
  canvas.dispatch('pointerdown', mouse('pointerdown', 200, 200));
  assert.deepEqual(actions, [['opened', 'a', 'b']]);
  assert.equal(game.streams.length, 1);
});

test('two-finger gesture pans, zooms and rotates once BOTH fingers move deliberately', () => {
  const { input, canvas, board } = setup();
  canvas.dispatch('pointerdown', touch(11, 'pointerdown', 100, 100));
  canvas.dispatch('pointerdown', touch(12, 'pointerdown', 200, 100));
  assert.equal(input.gesture?.type, 'two');
  assert.equal(input.gesture.confirmed, false, 'starts unconfirmed (child-safety gate)');
  // Both fingers travel past the 12px confirm threshold together.
  canvas.dispatch('pointermove', touch(11, 'pointermove', 120, 120));
  canvas.dispatch('pointermove', touch(12, 'pointermove', 220, 120));
  assert.equal(input.gesture.confirmed, true);
  assert.equal(board.calls.panByScreen.length, 0, 'confirming movement is re-based, never applied as a jump');
  assert.equal(board.calls.zoomBy.length, 0);
  assert.equal(board.calls.rotateBy.length, 0);
  // After confirmation a deliberate pinch+twist applies per-move deltas.
  canvas.dispatch('pointermove', touch(12, 'pointermove', 220, 220));
  assert.equal(board.calls.panByScreen.length, 1, 'midpoint moved -> pan');
  assert.equal(board.calls.zoomBy.length, 1, 'distance changed -> zoom');
  assert.equal(board.calls.rotateBy.length, 1, 'angle changed -> rotate');
  assert.ok(Math.abs(board.calls.rotateBy[0][0] - Math.PI / 4) < 1e-9);
});

test('child-safety gate: an accidental second finger or resting thumb never moves the camera', () => {
  const { input, canvas, board } = setup();
  canvas.dispatch('pointerdown', touch(11, 'pointerdown', 100, 100));
  canvas.dispatch('pointerdown', touch(12, 'pointerdown', 200, 100));
  // Finger 12 rests (drifts 3px) while finger 11 drags far: one-finger-dominant motion.
  canvas.dispatch('pointermove', touch(12, 'pointermove', 203, 101));
  for (let i = 1; i <= 10; i++) canvas.dispatch('pointermove', touch(11, 'pointermove', 100 + i * 15, 100));
  assert.equal(input.gesture.confirmed, false, 'a resting finger keeps the gesture unconfirmed');
  assert.equal(board.calls.panByScreen.length, 0, 'no pan');
  assert.equal(board.calls.zoomBy.length, 0, 'no pinch-zoom');
  assert.equal(board.calls.rotateBy.length, 0, 'no rotate');

  // A two-finger tap (both fingers drift only a few px) also stays inert.
  const fresh = setup();
  fresh.canvas.dispatch('pointerdown', touch(11, 'pointerdown', 100, 100));
  fresh.canvas.dispatch('pointerdown', touch(12, 'pointerdown', 200, 100));
  fresh.canvas.dispatch('pointermove', touch(11, 'pointermove', 105, 103));
  fresh.canvas.dispatch('pointermove', touch(12, 'pointermove', 204, 102));
  assert.equal(fresh.input.gesture.confirmed, false);
  const total = fresh.board.calls.panByScreen.length + fresh.board.calls.zoomBy.length + fresh.board.calls.rotateBy.length;
  assert.equal(total, 0, 'a two-finger tap never moves the camera');
});

test('child-safety gate: a second finger landing mid one-finger pan cannot jump the camera', () => {
  const { input, canvas, board } = setup();
  canvas.dispatch('pointerdown', touch(11, 'pointerdown', 100, 100));
  for (let i = 1; i <= 8; i++) canvas.dispatch('pointermove', touch(11, 'pointermove', 100 + i * 5, 100));
  const pansBefore = board.calls.panByScreen.length;
  assert.ok(pansBefore > 0, 'one-finger pan works before the second finger');
  // Accidental second finger lands and rests.
  canvas.dispatch('pointerdown', touch(12, 'pointerdown', 300, 300));
  assert.equal(input.gesture?.type, 'two');
  assert.equal(input.gesture.confirmed, false);
  // Finger 11 keeps dragging while finger 12 rests: no camera motion at all.
  for (let i = 9; i <= 16; i++) canvas.dispatch('pointermove', touch(11, 'pointermove', 100 + i * 5, 100));
  assert.equal(board.calls.panByScreen.length, pansBefore, 'no pan jump from the resting second finger');
  assert.equal(board.calls.zoomBy.length, 0, 'no zoom jump');
  assert.equal(board.calls.rotateBy.length, 0, 'no rotate jump');
});

test('a second finger never steals an in-progress stream drag, and its motion never moves the camera', () => {
  const game = streamGame();
  const { input, canvas, board } = setup({ hits: ['a'], game });
  canvas.dispatch('pointerdown', touch(11, 'pointerdown', 50, 50));
  assert.equal(input.gesture?.type, 'stream');
  canvas.dispatch('pointerdown', touch(12, 'pointerdown', 300, 300));
  assert.equal(input.gesture?.type, 'stream', 'stream drag wins over the two-finger camera');
  assert.equal(input.pointers.has(12), false, 'the second finger is ignored');
  // The ignored second finger moves a lot: still no camera motion, stream intact.
  for (let i = 1; i <= 5; i++) canvas.dispatch('pointermove', touch(12, 'pointermove', 300 + i * 20, 300 + i * 20));
  assert.equal(board.calls.panByScreen.length, 0);
  assert.equal(board.calls.zoomBy.length, 0);
  assert.equal(board.calls.rotateBy.length, 0);
  assert.equal(input.gesture?.type, 'stream', 'stream gesture survives the second finger');
});

test('empty-ground tap still deselects without panning; drag pans after the threshold', () => {
  const { input, canvas, board } = setup();
  input.selectedId = 'a';
  canvas.dispatch('pointerdown', mouse('pointerdown', 100, 100));
  canvas.dispatch('pointerup', mouse('pointerup', 100, 100, { buttons: 0 }));
  assert.equal(input.selectedId, null, 'tap on empty ground deselects');
  assert.equal(board.calls.panByScreen.length, 0, 'a tap never pans');

  canvas.dispatch('pointerdown', mouse('pointerdown', 100, 100));
  for (let i = 1; i <= 3; i++) canvas.dispatch('pointermove', mouse('pointermove', 100 + i, 100));
  assert.equal(board.calls.panByScreen.length, 0, 'sub-threshold moves do not pan (click vs drag)');
  for (let i = 4; i <= 10; i++) canvas.dispatch('pointermove', mouse('pointermove', 100 + i, 100));
  assert.ok(board.calls.panByScreen.length > 0, 'dragging past the threshold pans');
  canvas.dispatch('pointerup', mouse('pointerup', 110, 100, { buttons: 0 }));
});

test('raycast pointer mapping stays exact (NDC from client coordinates)', () => {
  const { input } = setup();
  input.setRay({ clientX: 400, clientY: 300 });
  assert.ok(Math.abs(input.pointer.x) < 1e-12 && Math.abs(input.pointer.y) < 1e-12, 'center maps to (0,0)');
  input.setRay({ clientX: 0, clientY: 0 });
  assert.ok(Math.abs(input.pointer.x + 1) < 1e-12 && Math.abs(input.pointer.y - 1) < 1e-12, 'top-left maps to (-1,1)');
  input.setRay({ clientX: 800, clientY: 600 });
  assert.ok(Math.abs(input.pointer.x - 1) < 1e-12 && Math.abs(input.pointer.y + 1) < 1e-12, 'bottom-right maps to (1,-1)');
});

test('keyboard camera controls are unchanged', () => {
  const { input, canvas, board } = setup();
  const event = canvas.dispatch('keydown', { key: 'q' });
  assert.equal(board.calls.rotateBy.length, 1);
  assert.ok(board.calls.rotateBy[0][0] < 0, 'Q rotates left');
  assert.equal(event.defaultPrevented, true);
  canvas.dispatch('keydown', { key: 'e' });
  assert.equal(board.calls.rotateBy.length, 2);
  assert.ok(board.calls.rotateBy[1][0] > 0, 'E rotates right');
  assert.ok(input.cameraKey({ key: 'x', preventDefault() {} }) === false, 'unrelated keys pass through');
});

// Touch: a finger near (not on) your fort still grabs it instead of panning the map.
function touchBoard(input, board, screen) {
  board.fortScreen = (id) => ({ x: screen[id]?.[0] ?? -999, y: screen[id]?.[1] ?? -999, visible: Boolean(screen[id]) });
  return input;
}

test('touch: a near miss next to your own fort starts a stream drag, not a pan', () => {
  const { input, canvas, board } = setup({ game: streamGame() });
  touchBoard(input, board, { a: [200, 200], b: [500, 200], dummy: [350, 400] });
  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 240, 215)); // ~43 px from fort a, ray misses
  assert.equal(input.gesture?.type, 'stream');
  assert.equal(input.gesture.from, 'a');
  canvas.dispatch('pointermove', touch(1, 'pointermove', 300, 215));
  assert.equal(board.calls.panByScreen.length, 0, 'the map never pans during a fort drag');
});

test('touch: far from any fort still pans, but only after a larger slop', () => {
  const { input, canvas, board } = setup({ game: streamGame() });
  touchBoard(input, board, { a: [200, 200], b: [500, 200] });
  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 350, 500));
  assert.equal(input.gesture?.type, 'pan');
  canvas.dispatch('pointermove', touch(1, 'pointermove', 358, 500)); // 8 px wobble: no pan
  canvas.dispatch('pointermove', touch(1, 'pointermove', 359, 500));
  assert.equal(board.calls.panByScreen.length, 0);
  canvas.dispatch('pointermove', touch(1, 'pointermove', 380, 500));
  canvas.dispatch('pointermove', touch(1, 'pointermove', 400, 500));
  assert.ok(board.calls.panByScreen.length > 0, 'a real swipe still pans');
});

test('touch: releasing a drag next to a valid target sends the crew there', () => {
  const { input, canvas, board } = setup({ game: streamGame() });
  touchBoard(input, board, { a: [200, 200], b: [500, 200] });
  const sent = [];
  input.attempt = (from, to) => sent.push([from, to]);
  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 205, 200));
  canvas.dispatch('pointermove', touch(1, 'pointermove', 470, 230));
  canvas.dispatch('pointerup', touch(1, 'pointerup', 470, 230)); // ~42 px from b, ray misses
  assert.deepEqual(sent, [['a', 'b']]);
});

test('mouse keeps exact picking (no touch radius)', () => {
  const { input, canvas, board } = setup({ game: streamGame() });
  touchBoard(input, board, { a: [200, 200] });
  canvas.dispatch('pointerdown', mouse('pointerdown', 240, 215));
  assert.equal(input.gesture?.type, 'pan');
});

test('touch: direct roof hit on a valid non-player fort is never overridden by nearFort', () => {
  const game = streamGame();
  const { input, canvas, board } = setup({ hits: ['a', 'a', 'b'], game });
  touchBoard(input, board, { a: [200, 200], b: [260, 200], dummy: [230, 240] });
  let nearFortCalls = 0;
  const origNearFort = input.nearFort.bind(input);
  input.nearFort = (...args) => { nearFortCalls += 1; return origNearFort(...args); };
  const actions = [];
  input.onAction = (result, from, to) => actions.push([result, from, to]);

  // First tap selects player fort 'a'.
  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 200, 200));
  canvas.dispatch('pointerup', touch(1, 'pointerup', 200, 200));
  assert.equal(input.selectedId, 'a');

  // Second tap directly hits roof of valid target 'b', even though screen coords are closer to 'a'.
  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 210, 200));
  assert.equal(nearFortCalls, 0, 'nearFort must not run when 3D raycast hits directly');
  assert.deepEqual(actions, [['opened', 'a', 'b']]);
});

test('touch: direct hit on an invalid non-player fort is never hijacked by a nearby player fort', () => {
  const game = streamGame();
  const { input, canvas, board } = setup({ hits: ['dummy'], game });
  touchBoard(input, board, { a: [200, 200], dummy: [230, 200], b: [500, 200] });

  // Press lands directly on enemy fort 'dummy' right next to player fort 'a'.
  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 225, 200));
  assert.equal(input.gesture?.type, 'hold', 'direct hit on non-player fort stays a hold gesture');
  assert.equal(input.gesture.id, 'dummy');
});

test('touch: releasing a moved stream drag honors valid gesture.snapId over invalid direct hit or source hit', () => {
  for (const releaseHit of ['dummy', 'a']) {
    const game = streamGame();
    const { input, canvas, board } = setup({ hits: ['a', releaseHit], game });
    board.positions = new Map([
      ['a', new Vector3(0, 0, 0)],
      ['b', new Vector3(1, 0, 0)],
      ['dummy', new Vector3(0.5, 0, 0.5)],
    ]);
    board.groundPoint = (_raycaster, out) => { out.set(1, 0.3, 0); return out; };
    const actions = [];
    input.onAction = (result, from, to) => actions.push([result, from, to]);

    canvas.dispatch('pointerdown', touch(1, 'pointerdown', 200, 200));
    assert.equal(input.gesture?.type, 'stream');
    canvas.dispatch('pointermove', touch(1, 'pointermove', 260, 200));
    assert.equal(input.gesture.snapId, 'b', 'drag guideline snapped to valid target b');

    canvas.dispatch('pointerup', touch(1, 'pointerup', 260, 200));
    assert.deepEqual(actions, [['opened', 'a', 'b']], `snapId wins when release hitTest returns ${releaseHit}`);
  }
});

test('touch: dense-board neighbor spacing clamps fallback radius to D/2 so open gaps pan', () => {
  const game = streamGame();
  const { input, canvas, board } = setup({ game });
  // Forts a and dummy are D = 80 CSS px apart (< 112), so each fort's fallback radius is clamped to 40 px.
  touchBoard(input, board, { a: [200, 200], dummy: [280, 200], b: [500, 200] });

  // Midpoint gap (distance 40 from both): neither fort captures -> starts pan.
  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 240, 200));
  assert.equal(input.gesture?.type, 'pan', 'midpoint between dense forts starts a pan');
  canvas.dispatch('pointerup', touch(1, 'pointerup', 240, 200));

  // Offset gap (distance ~44.7 from a, < 56 fixed radius but > 40 clamped radius): starts pan.
  canvas.dispatch('pointerdown', touch(2, 'pointerdown', 240, 220));
  assert.equal(input.gesture?.type, 'pan', 'open gap beyond D/2 starts a pan instead of grabbing a fort');
  canvas.dispatch('pointermove', touch(2, 'pointermove', 240, 240));
  canvas.dispatch('pointermove', touch(2, 'pointermove', 240, 260));
  assert.ok(board.calls.panByScreen.length > 0, 'dragging from the gap pans the camera');
  canvas.dispatch('pointerup', touch(2, 'pointerup', 240, 260));

  // Closer to dummy (distance 30 from dummy, 50 from a): a must not capture across D/2.
  canvas.dispatch('pointerdown', touch(3, 'pointerdown', 250, 200));
  assert.equal(input.gesture?.type, 'pan', 'press closer to neighbor fort than D/2 is not captured by player fort');
  canvas.dispatch('pointerup', touch(3, 'pointerup', 250, 200));

  // Within D/2 of player fort a (distance 30 < 40): still grabs a.
  canvas.dispatch('pointerdown', touch(4, 'pointerdown', 230, 200));
  assert.equal(input.gesture?.type, 'stream', 'press within clamped D/2 radius still selects player fort');
  assert.equal(input.gesture.from, 'a');
});

test('touch: nearFort prefers board.fortHitScreen over board.fortScreen and falls back when absent', () => {
  const game = streamGame();
  const { input, canvas, board } = setup({ game });
  // Base projection is far away, while hit-sphere projection is near the tap.
  board.fortScreen = (id) => ({ x: id === 'a' ? 200 : 500, y: 300, visible: true });
  board.fortHitScreen = (id) => ({ x: id === 'a' ? 200 : 500, y: 200, visible: true });

  canvas.dispatch('pointerdown', touch(1, 'pointerdown', 200, 220));
  assert.equal(input.gesture?.type, 'stream', 'nearFort uses fortHitScreen when available');
  assert.equal(input.gesture.from, 'a');
  canvas.dispatch('pointerup', touch(1, 'pointerup', 200, 220));

  // Removing fortHitScreen falls back cleanly to fortScreen.
  delete board.fortHitScreen;
  canvas.dispatch('pointerdown', touch(2, 'pointerdown', 200, 320));
  assert.equal(input.gesture?.type, 'stream', 'nearFort falls back to fortScreen for mocks without fortHitScreen');
  assert.equal(input.gesture.from, 'a');
});

test('BoardScene.fortHitScreen projects 3D hit-sphere center while fortScreen stays base-anchored', () => {
  const camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  camera.position.set(0, 10, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const rect = { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 };
  const topY = 2.4;
  const fakeBoard = {
    positions: new Map([['a', new Vector3(1, 0.2, -1)]]),
    engine: { camera, renderer: { domElement: { getBoundingClientRect: () => rect } } },
    fortBatch: { hitCenterY: (id) => (id === 'a' ? PLATFORM_Y + topY * 0.5 : null) },
    _projectFort: BoardScene.prototype._projectFort,
  };

  const base = BoardScene.prototype.fortScreen.call(fakeBoard, 'a');
  const hit = BoardScene.prototype.fortHitScreen.call(fakeBoard, 'a');

  const expectedBase = new Vector3(1, 0.2, -1).project(camera);
  const expectedHit = new Vector3(1, PLATFORM_Y + topY * 0.5, -1).project(camera);

  assert.equal(base.visible, true);
  assert.equal(hit.visible, true);
  assert.ok(Math.abs(base.x - (expectedBase.x * 0.5 + 0.5) * 800) < 1e-9);
  assert.ok(Math.abs(base.y - (-expectedBase.y * 0.5 + 0.5) * 600) < 1e-9);
  assert.ok(Math.abs(hit.x - (expectedHit.x * 0.5 + 0.5) * 800) < 1e-9);
  assert.ok(Math.abs(hit.y - (-expectedHit.y * 0.5 + 0.5) * 600) < 1e-9);
  assert.ok(hit.y < base.y, 'elevated hit-sphere center projects higher on screen than base');
});
