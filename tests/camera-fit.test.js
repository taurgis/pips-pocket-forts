// Targeted camera-fit tests for BoardScene's portrait framing rework.
// Pins: (1) portrait game fit uses the dedicated pose and fills more of the
// viewport than the legacy fit, (2) desktop/landscape/menu framing is
// byte-identical to the legacy algorithm, (3) the orbit/pan/zoom/reset rig API
// and raycast consistency are preserved, (4) safe-area insets are honored when
// the DOM provides chrome rects and safely fall back to zero without a DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// Same minimal DOM stub pattern as tests/biome-integration.test.js: BoardScene
// builds canvas textures at loadLevel time.
function installDomStub() {
  const makeContext = () => new Proxy({}, {
    get(target, prop) {
      if (prop === 'measureText') return () => ({ width: 8 });
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (!(prop in target)) target[prop] = () => undefined;
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => makeContext() }),
  };
}
installDomStub();

const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');

function mockEngine() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  return { scene, camera, setEnvironment() {} };
}

function makeLevel(id = 1) {
  return {
    id, name: `Test ${id}`, aiCadence: 8,
    towers: [
      { id: 'p1', x: 0.2, y: 0.5, owner: 'player', troops: 40 },
      { id: 'n1', x: 0.5, y: 0.5, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.8, y: 0.5, owner: 'enemy', troops: 8 },
      { id: 'n2', x: 0.5, y: 0.1, owner: 'neutral', troops: 2 },
      { id: 'e2', x: 0.5, y: 0.9, owner: 'enemy', troops: 4 },
    ],
    links: [['p1', 'n1'], ['n1', 'e1'], ['n1', 'n2'], ['n1', 'e2']],
  };
}

function makeBoard() {
  const engine = mockEngine();
  const board = new BoardScene(engine, QUALITY_PRESETS.high);
  board.loadLevel(makeLevel(), QUALITY_PRESETS.high);
  board.setMode('game');
  return { board, engine };
}

// Landscape/menu fit algorithm, replicated to pin non-portrait framing: legacy pose, padding
// and heights, but the footprint is the generated island's coast outline (+1.4) instead of
// the old rectangle (render/biomes/island-shape.js).
function legacyBaseView(board, camera) {
  const saved = camera.position.clone();
  if (board.mode === 'menu') camera.position.set(11, 15, 19);
  else camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const corner = new THREE.Vector3();
  for (const point of board.island.fitPoints(1.4)) for (const y of [-2.6, 4.6]) {
    corner.set(point.x, y, point.z).applyMatrix4(camera.matrixWorldInverse);
    minX = Math.min(minX, corner.x); maxX = Math.max(maxX, corner.x);
    minY = Math.min(minY, corner.y); maxY = Math.max(maxY, corner.y);
  }
  camera.position.copy(saved);
  camera.updateMatrixWorld();
  const aspect = board.width / board.height;
  const padding = board.mode === 'menu' ? 1.22 : 1.17;
  let viewWidth = (maxX - minX) * padding;
  let viewHeight = (maxY - minY) * padding;
  if (viewWidth / viewHeight < aspect) viewWidth = viewHeight * aspect;
  else viewHeight = viewWidth / aspect;
  let centerX = (minX + maxX) / 2;
  let centerY = (minY + maxY) / 2;
  const offsetX = board.mode === 'menu' && board.width > 900 ? 0.34 : 0;
  const offsetY = board.mode === 'menu' && board.width < 700 ? -0.12 : 0;
  centerX -= offsetX * viewWidth * 0.5;
  centerY -= offsetY * viewHeight * 0.5;
  return { width: viewWidth, height: viewHeight, centerX, centerY };
}

const nearArray = (actual, expected, eps = 1e-9) => actual.length === expected.length
  && actual.every((v, i) => Math.abs(v - expected[i]) <= eps);

test('desktop and landscape game framing keeps the legacy pose and fits the island outline', () => {
  const { board, engine } = makeBoard();
  for (const [w, h] of [[1280, 800], [844, 390], [1024, 768]]) {
    board.resize(w, h);
    const camera = engine.camera;
    assert.ok(nearArray(camera.position.toArray(), [8, 18, 20]), `${w}x${h} keeps the legacy game pose`);
    const expected = legacyBaseView(board, camera);
    assert.ok(Math.abs(board.baseView.width - expected.width) < 1e-9, `${w}x${h} view width`);
    assert.ok(Math.abs(board.baseView.height - expected.height) < 1e-9, `${w}x${h} view height`);
    assert.ok(Math.abs(board.baseView.centerX - expected.centerX) < 1e-9, `${w}x${h} centerX`);
    assert.ok(Math.abs(board.baseView.centerY - expected.centerY) < 1e-9, `${w}x${h} centerY`);
  }
  board.dispose();
});

test('menu framing keeps the legacy pose and fits the island outline', () => {
  const { board, engine } = makeBoard();
  board.setMode('menu');
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    board.resize(w, h);
    assert.ok(nearArray(engine.camera.position.toArray(), [11, 15, 19]), `${w}x${h} keeps the menu pose`);
    const expected = legacyBaseView(board, engine.camera);
    assert.ok(Math.abs(board.baseView.width - expected.width) < 1e-9);
    assert.ok(Math.abs(board.baseView.height - expected.height) < 1e-9);
    assert.ok(Math.abs(board.baseView.centerX - expected.centerX) < 1e-9);
    assert.ok(Math.abs(board.baseView.centerY - expected.centerY) < 1e-9);
  }
  board.dispose();
});

test('portrait game fit uses the dedicated pose and beats the legacy scale', () => {
  const { board, engine } = makeBoard();
  board.resize(390, 844); // node: no chrome DOM -> safe area = full viewport
  const camera = engine.camera;
  assert.ok(Math.abs(board.rig.yaw - 0) < 1e-9, 'portrait default yaw looks down the long axis');
  assert.ok(Math.abs(board.rig.pitch - 0.95) < 1e-9, 'portrait default pitch is the dedicated elevation');
  const pxPerWorld = 844 / (camera.top - camera.bottom);
  // Legacy fit at this viewport yields ~21.3 px/world with zero insets; the
  // portrait fit must be strictly larger (browser-measured: 17.8 -> 24.8 with
  // real chrome insets).
  board.setMode('menu');
  board.setMode('game'); // back to game mode for the legacy comparison below
  const legacy = legacyBaseView(board, camera);
  const legacyPxPerWorld = 844 / legacy.height;
  assert.ok(pxPerWorld > legacyPxPerWorld * 1.15, `portrait ${pxPerWorld.toFixed(2)} > legacy ${legacyPxPerWorld.toFixed(2)}`);
  board.dispose();
});

test('portrait fit contains every fort and the island base inside the frustum', () => {
  const { board, engine } = makeBoard();
  board.resize(390, 844);
  const camera = engine.camera;
  const hw = board.worldWidth / 2, hd = board.worldDepth / 2;
  const points = [];
  for (const x of [-hw - 1.125, hw + 1.125]) for (const z of [-hd - 1.125, hd + 1.125]) {
    points.push(new THREE.Vector3(x, -1.42, z), new THREE.Vector3(x, 0.2, z));
  }
  for (const p of board.positions.values()) points.push(new THREE.Vector3(p.x, 0.2, p.z), new THREE.Vector3(p.x, 3.5, p.z));
  for (const point of points) {
    const ndc = point.clone().project(camera);
    assert.ok(Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1, `content point ${point.toArray()} inside frustum (ndc ${ndc.x.toFixed(2)},${ndc.y.toFixed(2)})`);
  }
  board.dispose();
});

test('safe-area insets shift the portrait composition onto the safe center', () => {
  const { board, engine } = makeBoard();
  // Stub chrome rects: HUD 68px top, coach zone 128px bottom, camera buttons 54px right.
  globalThis.document.getElementById = (id) => ({
    'game-hud': { getBoundingClientRect: () => ({ bottom: 68, height: 68 }) },
    'game-bottom': { getBoundingClientRect: () => ({ top: 716, height: 128 }) },
    'camera-controls': { getBoundingClientRect: () => ({ left: 336, width: 54 }) },
  }[id] || null);
  globalThis.getComputedStyle = () => ({ display: 'flex' });
  board.resize(390, 844);
  const camera = engine.camera;
  const pxPerWorld = 844 / (camera.top - camera.bottom);
  // With insets the safe area is smaller, so the fit must not exceed the
  // zero-inset scale, and the content center must land on the safe center.
  const safeCx = (0 + 336) / 2, safeCy = (68 + 716) / 2;
  const target = new THREE.Vector3(0, 0.35, 0).project(camera);
  const targetPxX = (target.x + 1) / 2 * 390;
  const targetPxY = (1 - target.y) / 2 * 844;
  assert.ok(Math.abs(targetPxX - safeCx) < 30, `content centered horizontally on safe area (got ${targetPxX.toFixed(1)}, want ~${safeCx})`);
  assert.ok(Math.abs(targetPxY - safeCy) < 60, `content centered vertically on safe area (got ${targetPxY.toFixed(1)}, want ~${safeCy})`);
  assert.ok(pxPerWorld > 15, 'still a large scale with chrome insets');
  delete globalThis.document.getElementById;
  delete globalThis.getComputedStyle;
  board.dispose();
});

test('left-handed portrait safe-area insets assign left inset, keep full scale, and center right of the camera bar', () => {
  const { board, engine } = makeBoard();
  try {
    // Baseline right-handed portrait with an equivalent 74px right inset for scale parity.
    globalThis.document.getElementById = (id) => ({
      'game-hud': { getBoundingClientRect: () => ({ bottom: 68, height: 68 }) },
      'game-bottom': { getBoundingClientRect: () => ({ top: 716, height: 128 }) },
      'camera-controls': { getBoundingClientRect: () => ({ left: 316, width: 60 }) },
    }[id] || null);
    globalThis.getComputedStyle = () => ({ display: 'flex' });
    board.resize(390, 844);
    const rightHandedPxPerWorld = 844 / (engine.camera.top - engine.camera.bottom);

    // Left-handed portrait: camera-controls at left: 14, width: 60 (no `right` property).
    globalThis.document.getElementById = (id) => ({
      'game-hud': { getBoundingClientRect: () => ({ bottom: 68, height: 68 }) },
      'game-bottom': { getBoundingClientRect: () => ({ top: 716, height: 128 }) },
      'camera-controls': { getBoundingClientRect: () => ({ left: 14, width: 60 }) },
    }[id] || null);
    board.fitCamera();

    const insets = board.measureSafeInsets();
    assert.equal(insets.left, 74, 'left-anchored camera-controls assigns insets.left');
    assert.equal(insets.right, 0, 'left-anchored camera-controls leaves insets.right at 0');

    const camera = engine.camera;
    const leftHandedPxPerWorld = 844 / (camera.top - camera.bottom);
    assert.ok(
      Math.abs(leftHandedPxPerWorld - rightHandedPxPerWorld) < 1e-6,
      `left-handed portrait scale (${leftHandedPxPerWorld.toFixed(2)}) matches right-handed (${rightHandedPxPerWorld.toFixed(2)})`,
    );
    assert.ok(leftHandedPxPerWorld > 15, 'full portrait scale is preserved in left-handed mode');

    const safeCx = (74 + 390) / 2;
    const safeCy = (68 + 716) / 2;
    const target = new THREE.Vector3(0, 0.35, 0).project(camera);
    const targetPxX = (target.x + 1) / 2 * 390;
    const targetPxY = (1 - target.y) / 2 * 844;
    assert.ok(Math.abs(targetPxX - safeCx) < 30, `content centered right of camera bar (got ${targetPxX.toFixed(1)}, want ~${safeCx})`);
    assert.ok(Math.abs(targetPxY - safeCy) < 60, `content centered vertically on safe area (got ${targetPxY.toFixed(1)}, want ~${safeCy})`);

    // scheduleChromeRefit must treat insets.left as measured chrome and skip refit.
    let rafCalls = 0;
    const prevRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = () => { rafCalls += 1; return 1; };
    try {
      board.chromeRefitScheduled = false;
      board.scheduleChromeRefit({ top: 0, right: 0, bottom: 0, left: 74 });
      assert.equal(rafCalls, 0, 'non-zero insets.left prevents redundant chrome refit');
    } finally {
      if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
    }
  } finally {
    delete globalThis.document.getElementById;
    delete globalThis.getComputedStyle;
    board.dispose();
  }
});

test('rig API, clamps and raycast consistency survive the portrait fit', () => {
  const { board, engine } = makeBoard();
  board.resize(390, 844);
  const camera = engine.camera;
  const raycaster = new THREE.Raycaster();
  const ground = new THREE.Vector3();
  const targetGround = () => {
    const ndc = board.camTarget.clone().project(camera);
    raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
    return board.groundPoint(raycaster, ground);
  };
  const nearTarget = (p) => p && Math.abs(p.y - 0.3) < 1e-4 && Math.abs(p.x - board.rig.panX) < 0.25 && Math.abs(p.z - board.rig.panZ) < 0.25;

  assert.ok(nearTarget(targetGround()), 'default pose raycast hits the target');
  board.panByScreen(120, 40);
  assert.ok(nearTarget(targetGround()), 'raycast follows pan');
  board.rotateBy(0.6, 0.2);
  assert.ok(nearTarget(targetGround()), 'raycast follows orbit');
  board.zoomBy(2);
  assert.ok(nearTarget(targetGround()), 'raycast follows zoom');
  board.rotateBy(0, 10);
  assert.ok(Math.abs(board.rig.pitch - 1.32) < 1e-9, 'pitch clamps to max');
  board.rotateBy(0, -10);
  assert.ok(Math.abs(board.rig.pitch - 0.42) < 1e-9, 'pitch clamps to min');
  board.zoomBy(100);
  assert.ok(Math.abs(board.rig.zoom - 3) < 1e-9, 'zoom clamps to max');
  board.panWorld(1000, 1000);
  assert.ok(Math.abs(board.rig.panX) <= board.worldWidth / 2 + 3.5 + 1e-9, 'pan clamps to world bounds');
  board.resetCamera();
  assert.ok(Math.abs(board.rig.yaw - 0) < 1e-9 && Math.abs(board.rig.pitch - 0.95) < 1e-9 && board.rig.zoom === 1, 'reset restores portrait defaults');
  assert.ok(nearTarget(targetGround()), 'raycast exact after reset');
  board.dispose();
});

test('portrait threshold is shared with the world-dims switch', () => {
  const { board } = makeBoard();
  board.resize(390, 844);
  assert.ok(board.worldWidth >= 13.0 && board.worldDepth >= 18.0, 'portrait uses portrait base dimensions (scaled for MIN_HUT_DISTANCE)');
  assert.ok(Math.abs(board.worldWidth / board.worldDepth - 13.0 / 18.0) < 1e-6, 'portrait aspect ratio matches 13.0 / 18.0');
  board.resize(844, 390);
  assert.equal(board.worldWidth, 16.5);
  assert.equal(board.worldDepth, 13.0);
  board.dispose();
});

test('measureSafeInsets records #camera-controls under insets.left when body.layout-left is active', () => {
  const { board } = makeBoard();
  board.resize(844, 390);
  globalThis.document.getElementById = (id) => ({
    'game-hud': { getBoundingClientRect: () => ({ bottom: 56, height: 56 }) },
    'game-bottom': { getBoundingClientRect: () => ({ top: 322, height: 68 }) },
    'camera-controls': { getBoundingClientRect: () => ({ left: 14, right: 175, width: 161 }) },
  }[id] || null);
  globalThis.document.body = { classList: { contains: (cls) => cls === 'layout-left' } };
  globalThis.getComputedStyle = () => ({ display: 'grid' });
  const leftInsets = board.measureSafeInsets();
  assert.equal(leftInsets.left, 175);
  assert.equal(leftInsets.right, 0);
  assert.equal(leftInsets.top, 56);
  assert.equal(leftInsets.bottom, 68);

  globalThis.document.body = { classList: { contains: () => false } };
  globalThis.document.getElementById = (id) => ({
    'game-hud': { getBoundingClientRect: () => ({ bottom: 56, height: 56 }) },
    'game-bottom': { getBoundingClientRect: () => ({ top: 322, height: 68 }) },
    'camera-controls': { getBoundingClientRect: () => ({ left: 669, right: 830, width: 161 }) },
  }[id] || null);
  const rightInsets = board.measureSafeInsets();
  assert.equal(rightInsets.left, 0);
  assert.equal(rightInsets.right, 175);

  delete globalThis.document.getElementById;
  delete globalThis.document.body;
  delete globalThis.getComputedStyle;
  board.dispose();
});
test('menu mode syncs fort anchors and label layout in rest pose while animating levelRoot', () => {
  const { board } = makeBoard();
  board.setMode('menu');
  board.resize(1280, 800);
  board.reducedMotion = false;
  const game = {
    towers: board.level.towers.map((t) => ({ ...t })),
    streams: [],
    groups: [],
  };
  const frames = 10;
  const dt = 1 / 60;
  const poses = [];
  for (let i = 1; i <= frames; i += 1) {
    const elapsed = i * dt;
    board.update(dt, elapsed, game);
    poses.push({ y: board.levelRoot.position.y, ry: board.levelRoot.rotation.y });
  }
  const anchorStats = board.fortBatch.anchorStats();
  const labelCache = board.fortBatch.labelBatch.cacheStats;
  assert.equal(labelCache.misses, 1, 'only the first menu frame computes label layout');
  assert.equal(labelCache.hits, frames - 1, 'subsequent menu frames hit the label layout cache');
  assert.equal(anchorStats.misses, game.towers.length, 'only the first menu frame computes fort anchors');
  assert.equal(anchorStats.hits, game.towers.length * (frames - 1), 'subsequent menu frames hit the fort anchor cache');
  assert.ok(poses.some((p) => Math.abs(p.y) > 1e-4), 'levelRoot.position.y still bobs in menu mode');
  assert.ok(poses.some((p) => Math.abs(p.ry) > 1e-4), 'levelRoot.rotation.y still sways in menu mode');
  assert.notEqual(poses[0].y, poses[frames - 1].y, 'menu bob advances across frames');
  assert.notEqual(poses[0].ry, poses[frames - 1].ry, 'menu sway advances across frames');
  board.dispose();
});

test('zoomBy with an off-center anchor keeps the anchored ground point stationary on screen', () => {
  const raycaster = new THREE.Raycaster();
  const projectPx = (point, camera, w, h) => {
    const ndc = point.clone().project(camera);
    return { x: ((ndc.x + 1) / 2) * w, y: ((1 - ndc.y) / 2) * h };
  };
  const groundAt = (board, camera, ax, ay, w, h) => {
    raycaster.setFromCamera(new THREE.Vector2((ax / w) * 2 - 1, -(ay / h) * 2 + 1), camera);
    return board.groundPoint(raycaster, new THREE.Vector3());
  };

  for (const [w, h, ax, ay, yawDelta] of [
    [1280, 800, 920, 260, 0],
    [1280, 800, 310, 580, 0.65],
    [390, 844, 290, 240, 0],
    [390, 844, 95, 610, -0.45],
  ]) {
    const { board, engine } = makeBoard();
    board.resize(w, h);
    if (yawDelta) board.rotateBy(yawDelta, 0.1);
    for (const factor of [1.45, 0.72]) {
      const anchorWorld = groundAt(board, engine.camera, ax, ay, w, h);
      assert.ok(anchorWorld, 'anchor ray hits ground plane');
      board.zoomBy(factor, ax, ay);
      const after = projectPx(anchorWorld, engine.camera, w, h);
      assert.ok(
        Math.hypot(after.x - ax, after.y - ay) < 1e-3,
        `${w}x${h} factor=${factor}: anchored point stayed at (${ax},${ay}), got (${after.x.toFixed(4)},${after.y.toFixed(4)})`,
      );
    }
    board.dispose();
  }
});

test('zoomBy with anchor uses the clamped zoom ratio at MIN_ZOOM and MAX_ZOOM without drifting', () => {
  const { board, engine } = makeBoard();
  const w = 1280, h = 800, ax = 900, ay = 250;
  board.resize(w, h);
  const raycaster = new THREE.Raycaster();
  // Near MAX_ZOOM (3): partially clamped zoom keeps anchor stationary.
  board.zoomBy(2.8);
  raycaster.setFromCamera(new THREE.Vector2((ax / w) * 2 - 1, -(ay / h) * 2 + 1), engine.camera);
  const anchorMax = board.groundPoint(raycaster, new THREE.Vector3());
  board.zoomBy(1.5, ax, ay);
  assert.ok(Math.abs(board.rig.zoom - 3) < 1e-9, 'clamped to MAX_ZOOM');
  const afterMax = anchorMax.clone().project(engine.camera);
  const afterMaxX = ((afterMax.x + 1) / 2) * w;
  const afterMaxY = ((1 - afterMax.y) / 2) * h;
  assert.ok(Math.hypot(afterMaxX - ax, afterMaxY - ay) < 1e-3, 'partially clamped zoom keeps anchor stationary');

  // Already at MAX_ZOOM: further zoom-in applies zero compensating pan.
  const panAtMax = { x: board.rig.panX, z: board.rig.panZ };
  board.zoomBy(1.5, ax, ay);
  assert.equal(board.rig.panX, panAtMax.x);
  assert.equal(board.rig.panZ, panAtMax.z);

  // Already at MIN_ZOOM (0.55): further zoom-out applies zero compensating pan.
  board.zoomBy(0.01);
  assert.ok(Math.abs(board.rig.zoom - 0.55) < 1e-9, 'clamped to MIN_ZOOM');
  const panAtMin = { x: board.rig.panX, z: board.rig.panZ };
  board.zoomBy(0.5, ax, ay);
  assert.equal(board.rig.panX, panAtMin.x);
  assert.equal(board.rig.panZ, panAtMin.z);
  board.dispose();
});

test('zoomBy without anchor coordinates preserves viewport-center zoom', () => {
  const { board } = makeBoard();
  board.resize(1280, 800);
  board.panByScreen(80, -40);
  const { panX, panZ } = board.rig;
  board.zoomBy(1.6);
  assert.equal(board.rig.panX, panX, 'viewport-center zoom-in does not alter panX');
  assert.equal(board.rig.panZ, panZ, 'viewport-center zoom-in does not alter panZ');
  assert.ok(Math.abs(board.rig.zoom - 1.6) < 1e-9);
  board.zoomBy(0.5);
  assert.equal(board.rig.panX, panX, 'viewport-center zoom-out does not alter panX');
  assert.equal(board.rig.panZ, panZ, 'viewport-center zoom-out does not alter panZ');
  assert.ok(Math.abs(board.rig.zoom - 0.8) < 1e-9);
  board.dispose();
});
