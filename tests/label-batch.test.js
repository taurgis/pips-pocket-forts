import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// LabelBatch draws its atlas through document.createElement('canvas') by default.
// Node has no DOM, so inject a recording 2D-context stub via canvasFactory.
function makeRecordingCanvas() {
  const log = [];
  const ctx = new Proxy({}, {
    get(target, prop) {
      if (prop === '__log') return log;
      if (typeof prop === 'string' && !(prop in target)) {
        target[prop] = (...args) => { log.push([prop, ...args]); };
      }
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; log.push(['set', prop, value]); return true; },
  });
  const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx, __log: log };
  return canvas;
}

const {
  LabelBatch, OWNER_LABEL_STYLES, drawChip, drawGlyph, drawPlate,
  ATLAS_W, ATLAS_H, TILE_H, CHIP_W, DIGIT_W, MAX_W, LEADER_W, ARROW_W, DOT_W, UV_INSET, DIGIT_CAP_FRACTION,
  DIGIT_FONT_PX, CAP_FONT_PX, PLATE_PAD_X, PLATE_H, PLATE_RADIUS, PLATE_BORDER, PLATE_CELLS,
  REFERENCE_PX_PER_WORLD, INK, HALO, OFFSCREEN_INDICATOR_SLOT_PX,
  FORT_TOP_Y, LABEL_ANCHOR_Y, LABEL_HALF_W, LABEL_VIEW_H, LABEL_CAMERA_CONTRACT, CLEAR_RATIO, NEAR_LIMIT_PX, SIZE_STEPS, UI_OBSTACLE_SELECTOR,
} = await import('../src/render/board/LabelBatch.js');

function makeBatch(options = {}) {
  const parent = new THREE.Group();
  const canvas = makeRecordingCanvas();
  const batch = new LabelBatch(parent, { canvasFactory: () => canvas, ...options });
  return { batch, parent, canvas };
}

const entry = (id, over = {}) => ({
  id, x: 0, z: 0, anchorY: 2, troops: 5, owner: 'player', visible: true, ...over,
});

test('atlas is drawn exactly once, deterministically, without own randomness', () => {
  // three.js itself calls Math.random for UUIDs, so count calls instead of
  // throwing: two identical constructions must make identical call counts and
  // identical draw logs (LabelBatch adds no randomness of its own).
  let calls = 0;
  const realRandom = Math.random;
  Math.random = () => { calls += 1; return realRandom(); };
  try {
    const a = makeBatch();
    const callsA = calls;
    const b = makeBatch();
    const callsB = calls - callsA;
    assert.equal(callsA, callsB, 'same number of Math.random calls (three UUIDs only)');
    assert.deepEqual(a.canvas.__log, b.canvas.__log, 'identical draw logs');
    assert.ok(a.canvas.__log.length > 50, 'atlas actually drawn');
    assert.equal(a.canvas.width, ATLAS_W);
    assert.equal(a.canvas.height, ATLAS_H);
    a.batch.dispose();
    b.batch.dispose();
  } finally {
    Math.random = realRandom;
  }
});

test('five owner chips use distinct silhouettes and icons (shape+icon+color, not color alone)', () => {
  const owners = ['player', 'enemy', 'enemy2', 'enemy3', 'neutral'];
  const shapes = owners.map((o) => OWNER_LABEL_STYLES[o].shape);
  const icons = owners.map((o) => OWNER_LABEL_STYLES[o].icon);
  assert.equal(new Set(shapes).size, 5, 'five distinct chip silhouettes');
  assert.equal(new Set(icons).size, 5, 'five distinct icons');
  // The painter dispatches different path programs per shape.
  const logs = owners.map((owner) => {
    const canvas = makeRecordingCanvas();
    drawChip(canvas.getContext('2d'), owner, 0, 0);
    return canvas.__log.filter(([op]) => ['moveTo', 'lineTo', 'arc', 'quadraticCurveTo', 'rect'].includes(op));
  });
  for (let i = 0; i < logs.length; i++) {
    for (let j = i + 1; j < logs.length; j++) {
      assert.notDeepEqual(logs[i], logs[j], `${owners[i]} vs ${owners[j]} chip paths differ`);
    }
  }
});

test('digits, cap, owner chips, number plates and leader furniture have distinct inset atlas cells', () => {
  const { batch } = makeBatch();
  const rects = [...batch.atlasRects.entries()];
  assert.equal(rects.filter(([k]) => k.startsWith('digit:')).length, 10);
  assert.ok(batch.atlasRects.has('cap'));
  assert.equal(rects.filter(([k]) => k.startsWith('chip:')).length, 5);
  assert.equal(rects.filter(([k]) => k.startsWith('plate:')).length, 3, 'plate:1, plate:2, plate:max share the atlas');
  for (const key of ['leader', 'arrow', 'dot']) assert.ok(batch.atlasRects.has(key), `${key} shares the atlas`);
  const widthFor = (key) => key.startsWith('chip') ? CHIP_W
    : key === 'cap' ? MAX_W
    : key === 'leader' ? LEADER_W
    : key === 'arrow' ? ARROW_W
    : key === 'dot' ? DOT_W
    : key === 'plate:1' ? DIGIT_W + PLATE_PAD_X * 2
    : key === 'plate:2' ? DIGIT_W * 2 + PLATE_PAD_X * 2
    : key === 'plate:max' ? MAX_W + PLATE_PAD_X * 2
    : DIGIT_W;
  for (const [key, [u0, v0, u1, v1]] of rects) {
    assert.ok(u0 >= 0 && u1 <= 1 && v0 >= 0 && v1 <= 1, `${key} uv inside [0,1]`);
    assert.ok(u1 > u0 && v1 > v0, `${key} uv rect has area`);
    // Inset guarantees no LinearFilter bleeding across tile edges. Check the
    // actual furniture width too; the old digit-only assumption was too narrow.
    assert.ok(Math.abs((u1 - u0) * ATLAS_W - (widthFor(key) - 2 * UV_INSET)) < 1e-6, `${key} inset respected`);
    const expectedH = key.startsWith('plate:') ? PLATE_H : TILE_H;
    assert.ok(Math.abs((v1 - v0) * ATLAS_H - (expectedH - 2 * UV_INSET)) < 1e-6, `${key} height inset respected`);
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const [, a] = rects[i]; const [, b] = rects[j];
    const overlapX = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
    const overlapY = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    assert.ok(overlapX <= 0 || overlapY <= 0, `${rects[i][0]} and ${rects[j][0]} do not overlap`);
  }
  batch.dispose();
});

test('slot pooling is deterministic: stable id→slot, lowest free slot reused', () => {
  const { batch } = makeBatch({ capacity: 4 });
  batch.sync([entry('a'), entry('b'), entry('c')]);
  const slotOf = (id) => batch.slots.get(id).index;
  assert.deepEqual([slotOf('a'), slotOf('b'), slotOf('c')], [0, 1, 2]);
  batch.sync([entry('a'), entry('c')]); // b disappears
  assert.equal(batch.slots.has('b'), false);
  batch.sync([entry('a'), entry('c'), entry('d')]);
  assert.equal(slotOf('d'), 1, 'lowest free slot reused');
  assert.equal(slotOf('a'), 0, 'stable slot across syncs');
  // Input order must not matter.
  const { batch: b2 } = makeBatch({ capacity: 4 });
  b2.sync([entry('c'), entry('a'), entry('b')]);
  assert.deepEqual([b2.slots.get('a').index, b2.slots.get('b').index, b2.slots.get('c').index], [0, 1, 2]);
  batch.dispose();
  b2.dispose();
});

test('unchanged syncs perform zero label writes (deterministic no-op updates)', () => {
  const { batch } = makeBatch();
  const entries = [entry('a'), entry('b', { x: 3, troops: 42, owner: 'enemy' })];
  batch.sync(entries);
  const writesAfterFirst = batch.stats.writes;
  assert.ok(writesAfterFirst > 0);
  batch.sync(entries);
  batch.sync(entries);
  assert.equal(batch.stats.writes, writesAfterFirst, 'no writes when nothing changed');
  batch.sync([entry('a'), entry('b', { x: 3, troops: 43, owner: 'enemy' })]);
  assert.equal(batch.stats.writes, writesAfterFirst + 1, 'exactly one label rewritten on troop change');
  batch.dispose();
});

test('capacity clamp drops extra labels without crashing; quads stay contiguous', () => {
  const { batch } = makeBatch({ capacity: 2, maxQuadsPerLabel: 4 });
  batch.sync([entry('a'), entry('b'), entry('c'), entry('d')]);
  assert.equal(batch.slots.size, 2);
  assert.ok(batch.geometry.instanceCount <= 2 * 4);
  assert.ok(batch.geometry.instanceCount > 0);
  batch.dispose();
});

test('troop values map to the right glyph quads (1 digit, 2 digits, cap label)', () => {
  const { batch } = makeBatch();
  batch.sync([entry('a', { troops: 5 })]);
  assert.equal(batch.layout.get('a').quads.length, 2, 'chip + 1 digit');
  assert.equal(batch.layout.get('a').quads[1].key, 'digit:5');
  batch.sync([entry('a', { troops: 42 })]);
  assert.equal(batch.layout.get('a').quads.length, 3, 'chip + 2 digits');
  assert.deepEqual(batch.layout.get('a').quads.slice(1).map((q) => q.key), ['digit:4', 'digit:2']);
  batch.sync([entry('a', { troops: 99 })]);
  assert.equal(batch.layout.get('a').quads.length, 2, 'chip + cap glyph');
  assert.equal(batch.layout.get('a').quads[1].key, 'cap');
  batch.dispose();
  const { batch: b2 } = makeBatch({ capLabel: 'MAX', capAt: 50 });
  b2.sync([entry('a', { troops: 50 })]);
  assert.equal(b2.layout.get('a').quads[1].key, 'cap', 'configurable capAt');
  b2.dispose();
});

test('label bottom clears anchorY + clearance by construction (no flag/roof overlap)', () => {
  const { batch } = makeBatch({ anchorClearance: 0.15 });
  batch.sync([entry('a', { anchorY: 2.5 })]);
  const l = batch.layout.get('a');
  assert.ok(Math.abs(l.bottomY - (2.5 + 0.15)) < 1e-9, 'bottom = anchorY + clearance');
  // Quad origins are bottom-center: aCenter.y IS the label bottom.
  // aCenter is a Float32Array, so compare with float32 tolerance.
  const slot = batch.slots.get('a');
  assert.ok(Math.abs(batch.aCenter.array[slot.quadStart * 3 + 1] - l.bottomY) < 1e-6);
  batch.dispose();
});

test('deterministic stagger resolves label-label overlap, stable under input shuffling', () => {
  const mk = () => makeBatch();
  const a = mk();
  a.batch.sync([entry('a', { x: 0, z: 0 }), entry('b', { x: 0.4, z: 0.2 })]);
  const bottomA = a.batch.layout.get('a').bottomY;
  const bottomB = a.batch.layout.get('b').bottomY;
  assert.ok(bottomB > bottomA, 'overlapping label is raised');
  assert.ok(Math.abs((bottomB - bottomA) - a.batch.quadH * 0.55) < 1e-9, 'raised by one stagger step');
  const b = mk();
  b.batch.sync([entry('b', { x: 0.4, z: 0.2 }), entry('a', { x: 0, z: 0 })]); // shuffled input
  assert.equal(b.batch.layout.get('a').bottomY, bottomA, 'same result regardless of input order');
  assert.equal(b.batch.layout.get('b').bottomY, bottomB);
  // Far-apart labels are not staggered.
  const c = mk();
  c.batch.sync([entry('a', { x: 0, z: 0 }), entry('b', { x: 30, z: 0 })]);
  assert.equal(c.batch.layout.get('b').bottomY, c.batch.layout.get('a').bottomY);
  a.batch.dispose(); b.batch.dispose(); c.batch.dispose();
});

test('numeric camera metrics: pxPerWorld, auto-fit and predicted digit px', () => {
  const { batch } = makeBatch({ targetDigitPx: 16 });
  // Current camera-controls reference states, expressed as real frustum heights.
  const portraitPx = 24.83;
  const portraitViewH = 844 / portraitPx;
  const camera = new THREE.OrthographicCamera(-10, 10, portraitViewH / 2, -portraitViewH / 2, 0.1, 120);
  camera.updateProjectionMatrix();
  const pxPerWorld = LabelBatch.pxPerWorld(camera, 844);
  assert.ok(Math.abs(pxPerWorld - portraitPx) < 1e-6);
  batch.setViewport(390, 844);
  batch.setCameraProvider(() => camera);
  const expectedQuadH = 16 / (DIGIT_CAP_FRACTION * pxPerWorld);
  assert.ok(Math.abs(batch.quadH - expectedQuadH) < 1e-9, 'auto-fit hits the conservative 16px target');
  assert.ok(batch.predictedDigitPx() >= 16 - 1e-9, 'predicted digit px >= 16');

  const densePx = 23.66;
  const denseViewH = 844 / densePx;
  const denseCamera = new THREE.OrthographicCamera(-10, 10, denseViewH / 2, -denseViewH / 2, 0.1, 120);
  denseCamera.updateProjectionMatrix();
  batch.setCameraProvider(() => denseCamera);
  assert.ok(Math.abs(batch.predictedDigitPx() - 16) < 1e-9, 'dense reference also fits');
  assert.ok(batch.quadH <= batch.maxQuadH, 'fit stays inside the wide safety rails');

  const desktopPx = 39.95;
  const desktopViewH = 900 / desktopPx;
  const desktopCamera = new THREE.OrthographicCamera(-10, 10, desktopViewH / 2, -desktopViewH / 2, 0.1, 120);
  desktopCamera.updateProjectionMatrix();
  batch.setViewport(1440, 900);
  batch.setCameraProvider(() => desktopCamera);
  assert.ok(Math.abs(batch.predictedDigitPx() - 16) < 1e-9, 'desktop reference also fits');

  // Without a provider the documented fallback is used; it is not a zoom guarantee.
  const { batch: b2 } = makeBatch({ targetDigitPx: 16 });
  assert.equal(b2.pxPerWorld(), REFERENCE_PX_PER_WORLD);
  assert.equal(REFERENCE_PX_PER_WORLD, 23.66);
  assert.ok(b2.predictedDigitPx() >= 16 - 1e-9, 'reference sizing reaches the target at its reference scale');
  batch.dispose();
  b2.dispose();
});

test('measure() projects label rects to CSS pixels consistent with the camera', () => {
  const { batch } = makeBatch();
  const camera = new THREE.OrthographicCamera(-11, 11, 23.77, -23.77, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  batch.setViewport(390, 844);
  batch.setCameraProvider(() => camera);
  batch.sync([entry('a', { x: 0, z: 0, anchorY: 2 })]);
  const m = batch.measure(camera, 390, 844);
  assert.equal(m.labels.length, 1);
  const label = m.labels[0];
  assert.ok(label.rect.w > 0 && label.rect.h > 0);
  assert.ok(Math.abs(label.rect.h - batch.quadH * m.pxPerWorldY) < 1e-6, 'rect height = quadH × pxPerWorld');
  assert.ok(label.digitPxPredicted >= 16 - 1e-9);
  assert.equal(label.digitRects.length, 1, 'one digit quad for troops=5');
  batch.dispose();
});

test('debugInfo reports exactly one draw call for any label count', () => {
  const { batch } = makeBatch({ capacity: 16 });
  batch.sync([entry('a'), entry('b'), entry('c'), entry('d', { troops: 42 })]);
  const info = batch.debugInfo();
  assert.equal(info.drawCalls, 1);
  assert.equal(info.labels, 4);
  assert.equal(info.atlas.textures, 1);
  assert.ok(info.quads >= 5 && info.quads <= 4 * 4);
  batch.setEnabled(false);
  assert.equal(batch.debugInfo().drawCalls, 0);
  batch.dispose();
});

test('dispose releases geometry, material, texture and detaches; double dispose is safe', () => {
  const { batch, parent } = makeBatch();
  batch.sync([entry('a')]);
  let geometryDisposed = false;
  let materialDisposed = false;
  let textureDisposed = false;
  batch.geometry.addEventListener('dispose', () => { geometryDisposed = true; });
  batch.material.addEventListener('dispose', () => { materialDisposed = true; });
  batch.texture.addEventListener('dispose', () => { textureDisposed = true; });
  batch.dispose();
  assert.ok(geometryDisposed && materialDisposed && textureDisposed);
  assert.equal(parent.children.length, 0, 'mesh detached from parent');
  assert.equal(batch.slots.size, 0);
  batch.dispose(); // no throw
});

test('glyph painter uses solid ink fill with a same-color emboldening stroke (opaque plate provides contrast)', () => {
  const canvas = makeRecordingCanvas();
  const ctx = canvas.getContext('2d');
  drawGlyph(ctx, '7', 0, TILE_H, DIGIT_W, DIGIT_FONT_PX);
  const ops = canvas.__log;
  assert.ok(ops.some(([op]) => op === 'strokeText'), 'emboldening stroke drawn');
  assert.ok(ops.some(([op]) => op === 'fillText'), 'ink fill drawn');
  const fillIdx = ops.findIndex(([op, prop, value]) => op === 'set' && prop === 'fillStyle' && value === INK);
  assert.ok(fillIdx > -1, 'ink fill color set');
  const strokeIdx = ops.findIndex(([op, prop, value]) => op === 'set' && prop === 'strokeStyle' && value === INK);
  assert.ok(strokeIdx > -1, 'stroke uses INK (same-color emboldening), not the old light halo');
  assert.ok(!ops.some(([op, prop, value]) => op === 'set' && prop === 'strokeStyle' && value === HALO), 'no light halo stroke (hollow look over dark biomes)');
  assert.ok(ops.some(([op, prop, value]) => op === 'set' && prop === 'font' && String(value).includes(`${DIGIT_FONT_PX}px`)), 'glyph raster size is the enlarged font');
});

test('plate painter draws an opaque warm-white rounded plate with a subtle ink edge', () => {
  const canvas = makeRecordingCanvas();
  const ctx = canvas.getContext('2d');
  drawPlate(ctx, 10, 20, 132, PLATE_H);
  const ops = canvas.__log;
  assert.ok(ops.some(([op]) => op === 'arcTo'), 'rounded corners drawn');
  assert.equal(ops.filter(([op]) => op === 'arcTo').length, 4, 'four rounded corners');
  assert.ok(ops.some(([op, prop, value]) => op === 'set' && prop === 'fillStyle' && value === HALO), 'opaque warm-white fill');
  assert.ok(ops.some(([op, prop, value]) => op === 'set' && prop === 'strokeStyle' && value === PLATE_BORDER), 'subtle ink edge stroke');
  assert.ok(ops.some(([op]) => op === 'fill'), 'plate filled');
  assert.ok(PLATE_RADIUS > 0 && PLATE_H < TILE_H, 'plate is rounded and shorter than the tile');
});

test('readability defaults: 24px target, raised maxQuadH, tabular digit cells and cap-height parity for MAX', () => {
  const { batch } = makeBatch();
  assert.equal(batch.targetDigitPx, 24, 'default target is 24 CSS px actual glyph height');
  assert.equal(batch._targetDigitPxNow(), 24);
  assert.ok(batch.maxQuadH >= 16, 'maxQuadH raised so supported zoom-out cannot silently clamp below target');
  assert.ok(DIGIT_CAP_FRACTION > 0.5, 'enlarged glyphs fill more of the tile (was 0.40)');
  assert.equal(CAP_FONT_PX, DIGIT_FONT_PX, 'MAX keeps digit cap-height parity (was 42px → 12px rendered)');
  assert.equal(PLATE_CELLS.length, 3);
  assert.equal(PLATE_CELLS[0].w, DIGIT_W + PLATE_PAD_X * 2);
  assert.equal(PLATE_CELLS[1].w, DIGIT_W * 2 + PLATE_PAD_X * 2);
  assert.equal(PLATE_CELLS[2].w, MAX_W + PLATE_PAD_X * 2);
  // Viewport-responsive target functions resolve against the live viewport.
  const { batch: responsive } = makeBatch({ targetDigitPx: (vp) => (vp && vp.width < 500 ? 28 : 24) });
  responsive.setViewport(390, 844);
  assert.equal(responsive._targetDigitPxNow(), 28, 'small screens can target 28px');
  responsive.setViewport(1280, 800);
  assert.equal(responsive._targetDigitPxNow(), 24, 'desktop keeps 24px');
  batch.dispose();
  responsive.dispose();
});

test('live camera and viewport providers refit after zoom, resize and orbit', () => {
  const TARGET = 24; // default readability target (docs/research/readable-numbers.md)
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-10, 10, 23.77, -23.77, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  batch.sync([entry('a')]);
  const initialPx = LabelBatch.pxPerWorld(camera, viewport.height);
  const initialQuadH = batch.quadH;
  assert.ok(Math.abs(batch.predictedDigitPx() - TARGET) < 1e-9);

  // Deliberately do not call updateProjectionMatrix here: the provider must
  // make direct camera.zoom edits visible on the next sync.
  camera.zoom = 2;
  batch.sync([entry('a')]);
  const zoomPx = LabelBatch.pxPerWorld(camera, viewport.height);
  assert.ok(Math.abs(zoomPx - initialPx * 2) < 1e-9, 'zoom is included in px/world');
  assert.ok(Math.abs(batch.quadH - initialQuadH / 2) < 1e-9, 'world quad shrinks as zoom increases');
  assert.ok(Math.abs(batch.predictedDigitPx() - TARGET) < 1e-9, 'digit stays at target after zoom');
  const zoomMeasure = batch.measure(camera, viewport.width, viewport.height);
  assert.ok(Math.abs(zoomMeasure.labels[0].rect.h - TARGET / DIGIT_CAP_FRACTION) < 1e-6, 'CSS quad height stays constant');

  viewport.height = 422;
  batch.sync([entry('a')]);
  assert.ok(Math.abs(batch.predictedDigitPx() - TARGET) < 1e-9, 'dynamic viewport resize refits digit');
  assert.ok(batch.quadH > initialQuadH / 2, 'smaller CSS viewport needs a larger world quad');

  camera.position.set(-8, 14, -20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  batch.sync([entry('a')]);
  const orbited = batch.measure(camera, viewport.width, viewport.height);
  assert.ok(Number.isFinite(orbited.labels[0].rect.x) && Number.isFinite(orbited.labels[0].rect.y), 'orbit projection stays finite');
  assert.ok(Math.abs(orbited.predictedDigitPx - TARGET) < 1e-9, 'orbit keeps digit target');
  batch.dispose();
});

test('position-only changes update quad centers while identical syncs remain no-ops', () => {
  const { batch } = makeBatch();
  batch.sync([entry('a')]);
  const beforeX = batch.layout.get('a').quads[0].cx;
  const writes = batch.stats.writes;
  batch.sync([entry('a')]);
  assert.equal(batch.stats.writes, writes, 'identical input is still a no-op');
  batch.sync([entry('a', { x: 2 })]);
  assert.equal(batch.stats.writes, writes + 1, 'position change rewrites one label');
  assert.notEqual(batch.layout.get('a').quads[0].cx, beforeX, 'quad center follows setPositions/resize');
  batch.dispose();
});

test('atlas re-enable restores pooled quads and camera contract exports are coherent', () => {
  const { batch } = makeBatch();
  batch.sync([entry('a'), entry('b', { troops: 42 })]);
  const quads = batch.geometry.instanceCount;
  batch.setEnabled(false);
  assert.equal(batch.geometry.instanceCount, 0);
  batch.setEnabled(true);
  assert.equal(batch.geometry.instanceCount, quads, 'A/B re-enable restores all quads');
  batch.dispose();

  assert.equal(LABEL_CAMERA_CONTRACT.fortTopY, FORT_TOP_Y);
  assert.equal(LABEL_CAMERA_CONTRACT.labelAnchorY, LABEL_ANCHOR_Y);
  assert.equal(LABEL_CAMERA_CONTRACT.labelHalfW, LABEL_HALF_W);
  assert.equal(LABEL_CAMERA_CONTRACT.labelViewH, LABEL_VIEW_H);
  assert.ok(FORT_TOP_Y >= 0.26 + 2.52 * 1.16 + 0.72, 'fort top includes capture pulse and flag');
  assert.ok(LABEL_ANCHOR_Y > FORT_TOP_Y + LABEL_CAMERA_CONTRACT.anchorClearance);
  assert.ok(LABEL_HALF_W > 0 && LABEL_VIEW_H > 0);
});

test('attached-camera placement strictly avoids every fort obstacle and is input-order deterministic', () => {
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const box = (x, z) => ({ min: [x - 0.65, 0, z - 0.65], max: [x + 0.65, 3.2, z + 0.65] });
  const entries = [
    entry('a', { x: -1.2, z: 0.4, anchorY: 2.7, troops: 42, obstacle: box(-1.2, 0.4) }),
    entry('b', { x: -0.2, z: 0.2, anchorY: 2.7, troops: 5, owner: 'neutral', obstacle: box(-0.2, 0.2) }),
    entry('c', { x: 0.8, z: -0.3, anchorY: 2.7, troops: 42, owner: 'enemy', obstacle: box(0.8, -0.3) }),
    entry('d', { x: 1.8, z: 0.5, anchorY: 2.7, troops: 5, owner: 'enemy2', obstacle: box(1.8, 0.5) }),
  ];
  const make = () => makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  const a = make();
  a.batch.sync(entries);
  const measured = a.batch.measure(camera, viewport.width, viewport.height);
  const project = a.batch._projector(camera, viewport.width, viewport.height);
  const obstacles = entries.map((e) => ({ id: e.id, rect: a.batch._projectBox(e.obstacle, project) }));
  const overlap = (r, s) => Math.max(0, Math.min(r.x + r.w, s.x + s.w) - Math.max(r.x, s.x)) * Math.max(0, Math.min(r.y + r.h, s.y + s.h) - Math.max(r.y, s.y));
  assert.equal(measured.labels.length, entries.length, 'no label is hidden');
  assert.equal(a.batch.collisionStats.unresolved, 0);
  assert.equal(a.batch.collisionStats.labelOverlapMax, 0);
  assert.equal(a.batch.collisionStats.obstacleOverlapMax, 0);
  for (const label of measured.labels) {
    for (const obstacle of obstacles) assert.equal(overlap(label.rect, obstacle.rect), 0, `${label.id} clears ${obstacle.id}`);
    for (const other of measured.labels) if (other.id !== label.id) assert.equal(overlap(label.rect, other.rect), 0, `${label.id} clears ${other.id}`);
  }
  const b = make();
  b.batch.sync([...entries].reverse());
  const shuffled = b.batch.measure(camera, viewport.width, viewport.height);
  assert.deepEqual(shuffled.labels.map((l) => ({ id: l.id, rect: l.rect })), measured.labels.map((l) => ({ id: l.id, rect: l.rect })));
  a.batch.dispose(); b.batch.dispose();
});

test('offscreen anchors retain full digits inside safe margins and emit an atlas indicator', () => {
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-10, 10, 20, -20, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const { batch } = makeBatch({
    cameraProvider: () => camera, viewportProvider: () => viewport,
    safeInsets: { top: 40, right: 30, bottom: 50, left: 20 },
  });
  batch.sync([entry('far', { x: 1000, z: 0, anchorY: 2, troops: 42, owner: 'enemy', obstacle: { min: [999, 0, -1], max: [1001, 3, 1] } })]);
  const label = batch.measure(camera, viewport.width, viewport.height).labels[0];
  assert.ok(label.rect.x >= 28 && label.rect.y >= 48, 'left/top safe insets');
  assert.ok(label.rect.x + label.rect.w <= 352 && label.rect.y + label.rect.h <= 786, 'right/bottom safe insets');
  assert.equal(label.digitRects.length, 2, 'both digits survive offscreen placement');
  assert.equal(label.placement.offscreen, true);
  assert.equal(label.placement.indicator, true);
  assert.ok(label.leader?.indicator, 'offscreen association is visible');
  assert.equal(label.leader.routing, 'offscreen-indicator');
  assert.equal(label.leader.segmentCount, 0, 'no long leader to an invisible anchor');
  assert.equal(batch.collisionStats.leaderOffscreenIndicators, 1);
  assert.equal(batch.collisionStats.leaderUnresolved, 0);
  assert.equal(batch.collisionStats.indicatorCount, 1);
  assert.deepEqual(batch.collisionStats.offscreenAnchors, ['far']);
  assert.ok(batch.layout.get('far').quads.some((q) => q.kind === 'arrow'), 'indicator is an atlas quad');
  assert.ok([...batch.aKind.array.slice(0, batch.geometry.instanceCount)].includes(2), 'arrow has a distinct proof-filter kind');
  assert.equal(batch.material.uniforms.uKindFilter.value, -1, 'normal rendering includes every quad kind');
  assert.equal(batch.debugInfo().drawCalls, 1, 'label + indicator still share one draw call');
  batch.dispose();
});

test('validated placement cache rejects a newly conflicting obstacle', () => {
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20); camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  const e = entry('a', { x: 0, z: 0, anchorY: 2.5, obstacle: { min: [20, 0, 20], max: [21, 2, 21] } });
  batch.sync([e]);
  const initial = { ...batch.layout.get('a').placement.rect };
  batch.sync([e]);
  assert.equal(batch.cacheStats.hits, 1, 'identical frame uses validated cache');
  e.obstacle = { min: [-2, 1, -2], max: [2, 8, 2] };
  batch.sync([e]);
  assert.ok(batch.cacheStats.misses >= 2, 'new obstacle invalidates the cached route');
  assert.notDeepEqual({ ...batch.layout.get('a').placement.rect }, initial, 'label moves instead of retaining a stale rect');
  assert.equal(batch.collisionStats.unresolved, 0, 'replacement placement is still strict');
  batch.dispose();
});

function segmentHitsRectForTest(a, b, rect) {
  // Independent Liang-Barsky check with a tiny open-boundary rail.
  const epsilon = 1e-6;
  const r = { x: rect.x + epsilon, y: rect.y + epsilon, w: rect.w - 2 * epsilon, h: rect.h - 2 * epsilon };
  const dx = b.x - a.x; const dy = b.y - a.y;
  let lo = 0; let hi = 1;
  for (const [p, q] of [[-dx, a.x - r.x], [dx, r.x + r.w - a.x], [-dy, a.y - r.y], [dy, r.y + r.h - a.y]]) {
    if (Math.abs(p) < 1e-12) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > hi) return false; lo = Math.max(lo, t); }
    else { if (t < lo) return false; hi = Math.min(hi, t); }
  }
  return hi - lo > epsilon;
}

function leaderFixture(id, rect, target = { x: 61.68146503884572, y: 428.607947854782 }) {
  const quadH = 2;
  const glyphWs = [7 / 6];
  return {
    entry: { id, owner: 'player' },
    placement: { rect: { ...rect }, offscreen: false, indicator: false },
    anchorScreen: { x: target.x, y: target.y - 2.5 }, targetScreen: { ...target },
    anchor: { x: 0, y: 0, z: 0 }, glyphs: ['digit:3'], glyphWs, chipW: 1.5, gap: 0.12, quadH,
    numberW: glyphWs.reduce((a, w) => a + w, 0),
    plateKey: 'plate:1',
    plateW: quadH * ((DIGIT_W + PLATE_PAD_X * 2) / TILE_H),
    plateH: quadH * (PLATE_H / TILE_H),
  };
}

const LEADER_VIEWPORT = { width: 390, height: 844 };
const LEADER_BOUNDS = { minX: 9, minY: 9, maxX: 381, maxY: 835 };

test('leader routing detours around another label and emits every segment within capacity', () => {
  const { batch } = makeBatch();
  const label = leaderFixture('n3', { x: 42.44, y: 297, w: 55.7333333333, h: 40 });
  const other = leaderFixture('n1', { x: 42.44, y: 361, w: 55.7333333333, h: 40 });
  const layouts = [label, other];
  const leader = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, layouts, []);
  assert.equal(leader.routing, 'visibility');
  assert.ok(leader.points.length > 2, 'direct vertical path is replaced by a real detour');
  assert.equal(leader.unresolved, false);
  assert.deepEqual(leader.conflicts, []);
  assert.equal(leader.segmentCount, leader.points.length - 1);
  assert.ok(leader.segmentCount <= batch.maxLeaderSegments);
  for (let i = 1; i < leader.points.length; i++) {
    assert.equal(segmentHitsRectForTest(leader.points[i - 1], leader.points[i], other.placement.rect), false, `segment ${i - 1} clears the other label`);
    assert.equal(segmentHitsRectForTest(leader.points[i - 1], leader.points[i], label.placement.rect), false, `segment ${i - 1} does not double back through own digits`);
  }
  const repeated = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, layouts, []);
  assert.deepEqual(repeated.points, leader.points, 'identical input produces identical route points');

  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20); camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const context = batch._viewProjector(camera, LEADER_VIEWPORT.width, LEADER_VIEWPORT.height);
  label.leader = leader;
  const quads = batch._buildScreenQuads(label, context, 20, 20);
  assert.equal(quads.filter((quad) => quad.kind === 'leader').length, leader.segmentCount, 'every route segment is rendered');
  assert.equal(quads.filter((quad) => quad.kind === 'arrow').length, 0, 'an onscreen leader needs no offscreen arrow');
  assert.ok(quads.length <= batch.quadsPerLabelCapacity, 'chip + digit + all segments fit capacity');

  const offscreen = leaderFixture('far', { x: 9, y: 500, w: 55.7333333333 + OFFSCREEN_INDICATOR_SLOT_PX, h: 40 }, { x: 1000, y: 500 });
  offscreen.placement.offscreen = true;
  offscreen.leader = batch._makeLeader(offscreen, LEADER_VIEWPORT, LEADER_BOUNDS, [offscreen], []);
  assert.equal(offscreen.leader.routing, 'offscreen-indicator');
  assert.equal(offscreen.leader.segmentCount, 0, 'no misleading line to an invisible fort');
  const offscreenQuads = batch._buildScreenQuads(offscreen, context, 20, 20);
  assert.equal(offscreenQuads.filter((quad) => quad.kind === 'leader').length, 0);
  assert.equal(offscreenQuads.filter((quad) => quad.kind === 'arrow').length, 1, 'offscreen indicator remains in the same mesh');
  assert.equal(offscreenQuads.filter((quad) => quad.key.startsWith('digit:')).length, 1, 'offscreen digits are not hidden');
  assert.ok(offscreenQuads.length <= batch.quadsPerLabelCapacity, 'chip + digit + indicator arrow fit capacity');
  batch.dispose();
});

test('leader routing avoids a cross-fort obstacle without changing label placement', () => {
  const { batch } = makeBatch();
  const label = leaderFixture('n3', { x: 42.44, y: 297, w: 55.7333333333, h: 40 });
  const rect = { x: 42.44, y: 361, w: 55.7333333333, h: 40 };
  const before = { ...label.placement.rect };
  const leader = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], [{ id: 'n1', rect }]);
  assert.equal(leader.routing, 'visibility');
  assert.equal(leader.unresolved, false);
  assert.deepEqual(label.placement.rect, before, 'leader routing never moves the label rectangle');
  for (let i = 1; i < leader.points.length; i++) assert.equal(segmentHitsRectForTest(leader.points[i - 1], leader.points[i], rect), false);
  batch.dispose();
});

test('leader terminal near a neighbour AABB is not falsely declared unreachable', () => {
  const { batch } = makeBatch();
  const target = { x: 237.45309029154825, y: 424.96897930749714 };
  const label = leaderFixture('n5', { x: 309.96, y: 361, w: 55.7333333333, h: 40 }, target);
  label.anchorScreen = { x: 237.45309029154825, y: 423.953235369639 };
  const neighbourLabel = leaderFixture('n4', { x: 276.52, y: 425, w: 55.7333333333, h: 40 }, { x: 219.5406201011187, y: 398.2912097958115 });
  const obstacles = [
    { id: 'e1', rect: { x: 267.41794050900637, y: 363.9061480491684, w: 34.51195578044633, h: 47.55520234102215 } },
    // The terminal is 2.237 px to the right of this real AABB: outside the
    // conflict area, but inside the old blanket 3 px terminal clearance.
    { id: 'n4', rect: { x: 202.04573573695575, y: 383.45690243041247, w: 33.17041586708916, h: 44.18120547589683 } },
  ];
  const leader = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label, neighbourLabel], obstacles);
  assert.notEqual(leader.routing, 'direct-fallback');
  assert.equal(leader.unresolved, false);
  assert.deepEqual(leader.conflicts, []);
  for (let i = 1; i < leader.points.length; i++) {
    for (const obstacle of obstacles) assert.equal(segmentHitsRectForTest(leader.points[i - 1], leader.points[i], obstacle.rect), false, `segment ${i - 1} clears ${obstacle.id}`);
  }
  batch.dispose();
});

test('unreachable leader destination stays visible with an honest conflict', () => {
  const { batch } = makeBatch();
  const label = leaderFixture('n3', { x: 42.44, y: 297, w: 55.7333333333, h: 40 });
  const leader = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], [{ id: 'blocked', rect: { x: 50, y: 420, w: 30, h: 30 } }]);
  assert.equal(leader.routing, 'direct-fallback');
  assert.equal(leader.unresolved, true);
  assert.ok(leader.conflicts.some((conflict) => conflict.type === 'obstacle' && conflict.id === 'blocked'));
  assert.ok(label.placement.rect.w > 0 && label.placement.rect.h > 0, 'label is not hidden to make the metric pass');
  batch.dispose();
});

test('placement cache revalidates leader segments against new cross-fort obstacles', () => {
  const { batch } = makeBatch();
  const label = leaderFixture('a', { x: 100, y: 100, w: 40, h: 40 }, { x: 120, y: 200 });
  const other = leaderFixture('b', { x: 300, y: 300, w: 40, h: 40 }, { x: 320, y: 400 });
  const layouts = [label, other];
  const start = { x: 120, y: 140 }; const end = { x: 120, y: 200 };
  const leader = {
    start, end, points: [start, end], target: { ...end }, direction: { x: 0, y: 1 },
    offscreen: false, indicator: false, lengthPx: 60, segmentCount: 1,
    routing: 'direct', routingNodes: 0, conflicts: [], unresolved: false,
  };
  const saved = (layout, savedLeader) => ({
    placement: { rect: { ...layout.placement.rect }, offscreen: false, indicator: false },
    stagger: 0, leader: savedLeader,
  });
  batch._screenCache = {
    key: 'leader-cache-test', stats: { mode: 'screen-space-2d-v1' },
    placements: new Map([[label.entry.id, saved(label, leader)], [other.entry.id, saved(other, null)]]),
  };
  assert.equal(batch._restoreScreenCache(layouts, [], 'leader-cache-test', LEADER_BOUNDS, {}, false, LEADER_VIEWPORT), true);
  assert.equal(batch.collisionStats.leaderUnresolved, 0);
  assert.equal(batch.cacheStats.hits, 1);
  const movedObstacle = [{ id: 'fort', rect: { x: 110, y: 160, w: 20, h: 20 } }];
  assert.equal(batch._restoreScreenCache(layouts, movedObstacle, 'leader-cache-test', LEADER_BOUNDS, {}, false, LEADER_VIEWPORT), false, 'new leader-only conflict invalidates the cache');
  assert.equal(batch.cacheStats.hits, 1, 'failed validation is not counted as a hit');
  batch.dispose();
});

function crossingFixture() {
  return [
    leaderFixture('a', { x: 40, y: 180, w: 50, h: 40 }, { x: 165, y: 160 }),
    leaderFixture('b', { x: 140, y: 180, w: 50, h: 40 }, { x: 65, y: 160 }),
  ];
}

test('leader crossing metric counts only proper crossings, not endpoint or collinear contact', () => {
  const { batch } = makeBatch();
  const line = (id, points) => ({ id, points });
  assert.equal(batch._crossingsBetween(
    line('a', [{ x: 0, y: 0 }, { x: 10, y: 10 }]),
    line('b', [{ x: 0, y: 10 }, { x: 10, y: 0 }]),
  ).length, 1, 'an X is one proper crossing');
  assert.equal(batch._crossingsBetween(
    line('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
    line('b', [{ x: 10, y: 0 }, { x: 10, y: 10 }]),
  ).length, 0, 'endpoint-only contact is not a crossing');
  assert.equal(batch._crossingsBetween(
    line('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
    line('b', [{ x: 5, y: 0 }, { x: 15, y: 0 }]),
  ).length, 0, 'collinear overlap is not mislabeled as a proper crossing');
  batch.dispose();
});

test('visibility-graph crossing penalty selects a real detour instead of a shorter crossing', () => {
  const routeWithPenalty = (leaderCrossingPenalty) => {
    const { batch } = makeBatch({ leaderCrossingPenalty });
    const layouts = crossingFixture();
    const first = batch._makeLeader(layouts[0], LEADER_VIEWPORT, LEADER_BOUNDS, layouts, []);
    const previous = [{ id: 'a', points: first.points }];
    const second = batch._makeLeader(layouts[1], LEADER_VIEWPORT, LEADER_BOUNDS, layouts, [], null, previous, true);
    const result = { points: second.points, cost: batch._leaderRouteCost(second, previous) };
    batch.dispose();
    return result;
  };
  const unpunished = routeWithPenalty(0);
  const punished = routeWithPenalty(2000);
  assert.equal(unpunished.cost.crossings, 1, 'zero penalty keeps the short crossing route');
  assert.equal(punished.cost.crossings, 0, 'crossing cost changes the actual visibility-graph path');
  assert.ok(punished.cost.length > unpunished.cost.length, 'the detour is genuinely longer, not a metric relabel');
  assert.ok(punished.points.length > 2, 'the detour has real intermediate vertices');
  assert.equal(punished.cost.label, 0);
  assert.equal(punished.cost.obstacle, 0);
});

test('forward/reverse leader optimization removes a baseline crossing deterministically without moving labels', () => {
  const resolve = (reverse) => {
    const { batch } = makeBatch();
    const layouts = crossingFixture();
    if (reverse) layouts.reverse();
    const rectsBefore = layouts.map((layout) => ({ id: layout.entry.id, rect: { ...layout.placement.rect } }));
    batch._resolveLeaders(layouts, LEADER_VIEWPORT, LEADER_BOUNDS, []);
    const result = {
      optimization: batch.leaderOptimizationStats,
      stats: batch._leaderStats(layouts),
      rects: layouts.map((layout) => ({ id: layout.entry.id, rect: layout.placement.rect })),
      leaders: layouts.map((layout) => ({ id: layout.entry.id, points: layout.leader?.points, routing: layout.leader?.routing })),
    };
    assert.deepEqual([...result.rects].sort((a, b) => a.id.localeCompare(b.id)), [...rectsBefore].sort((a, b) => a.id.localeCompare(b.id)), 'label rectangles are untouched');
    batch.dispose();
    return result;
  };
  const forward = resolve(false);
  const reverse = resolve(true);
  assert.equal(forward.optimization.baseline.crossings, 1, 'fixture reproduces the old independent-route crossing');
  assert.equal(forward.optimization.selected.crossings, 0);
  assert.equal(forward.optimization.selected.label, 0);
  assert.equal(forward.optimization.selected.obstacle, 0);
  assert.equal(forward.optimization.selected.alternates, 0, 'this case is solved by routing, not by moving a target');
  assert.equal(forward.stats.leaderLeaderCrossings, 0);
  const normalize = (result) => ({
    optimization: result.optimization,
    leaders: [...result.leaders].sort((a, b) => a.id.localeCompare(b.id)),
  });
  assert.deepEqual(normalize(reverse), normalize(forward), 'input order and pass direction cannot change the selected result');
});

test('terminal obstacle conflict can use a precise alternate anchor with a visible dot and retained original target', () => {
  const { batch } = makeBatch();
  const original = { x: 61.68146503884572, y: 428.607947854782 };
  const label = leaderFixture('n3', { x: 42.44, y: 297, w: 55.7333333333, h: 40 }, original);
  const alternate = { x: 100, y: original.y, source: 'mesh-flag', confidence: 0 };
  label.anchorCandidatesScreen = [{ ...alternate }];
  const obstacles = [{ id: 'blocked', rect: { x: 50, y: 420, w: 30, h: 30 } }];
  const primary = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], obstacles);
  assert.equal(primary.unresolved, true, 'the original terminal really is inside the obstacle');
  assert.ok(primary.conflicts.some((conflict) => conflict.terminal), 'terminal conflict is explicit');
  const leader = batch._makeSequentialLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], obstacles, []);
  assert.equal(leader.unresolved, false);
  assert.deepEqual(leader.conflicts, []);
  assert.equal(leader.alternateAnchor, true);
  assert.equal(leader.anchorSource, 'mesh-flag');
  assert.equal(leader.anchorConfidence, 0);
  assert.deepEqual(leader.originalTarget, original);
  assert.deepEqual(leader.target, original, 'metric target remains the original fort anchor');
  assert.deepEqual(leader.end, { x: alternate.x, y: alternate.y });
  assert.ok(leader.anchorDistancePx > 0, 'anchor displacement is measured, not hidden');

  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20); camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const context = batch._viewProjector(camera, LEADER_VIEWPORT.width, LEADER_VIEWPORT.height);
  label.leader = leader;
  label.screenSpace = true;
  label.quads = batch._buildScreenQuads(label, context, 20, 20);
  label.bottomY = label.anchor.y;
  assert.equal(label.quads.filter((quad) => quad.kind === 'dot').length, 1, 'alternate anchor has a visible atlas dot');
  assert.equal(label.quads.filter((quad) => quad.key.startsWith('digit:')).length, 1, 'digits remain present');
  assert.ok(label.quads.length <= batch.quadsPerLabelCapacity, 'dot and every segment fit capacity');
  batch.layout = new Map([[label.entry.id, label]]);
  const measured = batch.measure(camera, LEADER_VIEWPORT.width, LEADER_VIEWPORT.height).labels[0];
  assert.equal(measured.leader.alternateAnchor, true);
  assert.equal(measured.leader.anchorSource, 'mesh-flag');
  assert.deepEqual(measured.leader.originalTarget, original);
  assert.deepEqual(measured.leader.target, original);
  assert.equal(measured.anchorCandidatesScreen.length, 1);
  assert.equal(measured.digitRects.length, 1, 'dot is not counted as a digit or label');
  batch.dispose();
});

test('anchor candidates are bounded, deterministic, deduplicated by confidence and never inside another obstacle', () => {
  const { batch } = makeBatch({ maxAnchorCandidates: 12 });
  const label = leaderFixture('n3', { x: 42.44, y: 297, w: 55.7333333333, h: 40 });
  const own = { id: 'n3', rect: { x: 40, y: 400, w: 60, h: 40 } };
  const blocked = { id: 'other', rect: { x: 200, y: 400, w: 40, h: 40 } };
  label.anchorCandidatesScreen = [
    { x: 40, y: 400, source: 'mesh-corner', confidence: 0 },
    ...Array.from({ length: 20 }, (_, i) => ({ x: 100 + i * 3, y: 500 + (i % 3), source: `mesh-${i}`, confidence: 0 })),
    { x: 210, y: 410, source: 'inside-blocked', confidence: 0 },
  ];
  const candidates = batch._leaderAnchorCandidates(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], [own, blocked]);
  assert.equal(candidates[0].source, 'primary');
  assert.equal(candidates.length, 13, 'primary + at most 12 alternates');
  assert.equal(candidates.filter((candidate) => candidate.source === 'inside-blocked').length, 0);
  const precise = candidates.find((candidate) => candidate.point.x === 40 && candidate.point.y === 400);
  assert.equal(precise.source, 'mesh-corner', 'union samples cannot fill the cap before precise anchors are evaluated');
  assert.equal(precise.confidence, 0);
  const dedupLabel = leaderFixture('n3', { x: 42.44, y: 297, w: 55.7333333333, h: 40 });
  dedupLabel.anchorCandidatesScreen = [{ x: 40, y: 400, source: 'mesh-corner', confidence: 0 }];
  const dedupCandidates = batch._leaderAnchorCandidates(dedupLabel, LEADER_VIEWPORT, LEADER_BOUNDS, [dedupLabel], [own]);
  const samePoint = dedupCandidates.filter((candidate) => candidate.point.x === 40 && candidate.point.y === 400);
  assert.equal(samePoint.length, 1, 'identical precise and union-edge points are deduplicated');
  assert.equal(samePoint[0].source, 'mesh-corner', 'the precise candidate wins the deduplication');
  assert.equal(samePoint[0].confidence, 0);
  const repeated = batch._leaderAnchorCandidates(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], [own, blocked]);
  assert.deepEqual(repeated, candidates, 'candidate ordering is deterministic');
  batch.dispose();

  const { batch: disabled } = makeBatch({ maxAnchorCandidates: 0 });
  const primaryOnly = disabled._leaderAnchorCandidates(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], [own, blocked]);
  assert.equal(primaryOnly.length, 1, 'disabling alternates never changes the primary target or hides the label');
  disabled.dispose();
});

test('placement cache rejects and refuses to store proper leader crossings', () => {
  const { batch } = makeBatch();
  const layouts = crossingFixture();
  for (const layout of layouts) layout.leader = batch._makeLeader(layout, LEADER_VIEWPORT, LEADER_BOUNDS, layouts, []);
  assert.equal(batch._leaderLeaderCrossings(layouts).length, 1, 'cached fixture starts with a real crossing');
  const saved = (layout) => ({
    placement: { ...layout.placement, rect: { ...layout.placement.rect } },
    stagger: 0, leader: batch._cloneLeader(layout.leader),
  });
  batch._screenCache = {
    key: 'crossing-cache-test', stats: { mode: 'screen-space-2d-v1' },
    placements: new Map(layouts.map((layout) => [layout.entry.id, saved(layout)])),
  };
  assert.equal(batch._restoreScreenCache(layouts, [], 'crossing-cache-test', LEADER_BOUNDS, {}, false, LEADER_VIEWPORT), false);
  assert.equal(batch.cacheStats.hits, 0, 'crossing rejection is not counted as a cache hit');
  batch.collisionStats = { unresolved: 0, ...batch._leaderStats(layouts) };
  batch._storeScreenCache('crossing-cache-test', layouts);
  assert.equal(batch._screenCache, null, 'a crossing route is never stored for reuse');
  batch.dispose();
});

test('world-space anchor candidates project through the live camera and invalidate the placement cache', () => {
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20); camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  const e = entry('a', {
    x: 0, z: 0, anchorY: 2.5,
    obstacle: { min: [20, 0, 20], max: [21, 2, 21] },
    anchorCandidates: [{ x: 0.2, y: 2.1, z: 0, source: 'mesh-flag', confidence: 0 }],
  });
  batch.sync([e]);
  const first = batch.measure(camera, viewport.width, viewport.height).labels[0].anchorCandidatesScreen[0];
  assert.equal(first.source, 'mesh-flag');
  assert.equal(first.confidence, 0);
  assert.ok(Number.isFinite(first.x) && Number.isFinite(first.y));
  batch.sync([e]);
  assert.equal(batch.cacheStats.hits, 1, 'unchanged precise anchors can use the validated cache');
  e.anchorCandidates[0].x = 0.4;
  batch.sync([e]);
  assert.ok(batch.cacheStats.misses >= 2, 'moving a precise anchor invalidates stale routes');
  const second = batch.measure(camera, viewport.width, viewport.height).labels[0].anchorCandidatesScreen[0];
  assert.notEqual(second.x, first.x, 'the new world anchor is really projected');
  batch.dispose();
});

test('global leader optimization preserves offscreen indicators and never adds an alternate dot to them', () => {
  const { batch } = makeBatch();
  const layouts = crossingFixture();
  const offscreen = leaderFixture('far', { x: 9, y: 700, w: 55.7333333333 + OFFSCREEN_INDICATOR_SLOT_PX, h: 40 }, { x: 1000, y: 500 });
  offscreen.placement.offscreen = true;
  layouts.push(offscreen);
  batch._resolveLeaders(layouts, LEADER_VIEWPORT, LEADER_BOUNDS, []);
  assert.equal(offscreen.leader.routing, 'offscreen-indicator');
  assert.equal(offscreen.leader.segmentCount, 0);
  assert.equal(offscreen.leader.alternateAnchor, false);
  assert.deepEqual(offscreen.leader.originalTarget, { x: 1000, y: 500 });
  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20); camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const context = batch._viewProjector(camera, LEADER_VIEWPORT.width, LEADER_VIEWPORT.height);
  const quads = batch._buildScreenQuads(offscreen, context, 20, 20);
  assert.equal(quads.filter((quad) => quad.kind === 'arrow').length, 1);
  assert.equal(quads.filter((quad) => quad.kind === 'dot').length, 0);
  assert.equal(quads.filter((quad) => quad.key.startsWith('digit:')).length, 1);
  assert.equal(batch._leaderStats(layouts).leaderOffscreenIndicators, 1);
  batch.dispose();
});

test('onscreen anchors outside safe bounds use an explicit dotted safe-bounds target', () => {
  const { batch } = makeBatch();
  const original = { x: 8.796534924504847, y: 338.65422801499193 };
  const label = leaderFixture('r5', { x: 9, y: 73, w: 55.7333333333, h: 40 }, original);
  const leader = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], []);
  assert.equal(leader.alternateAnchor, true);
  assert.equal(leader.anchorSource, 'safe-bounds');
  assert.equal(leader.anchorConfidence, 0);
  assert.deepEqual(leader.originalTarget, original);
  assert.deepEqual(leader.target, original, 'the real fort target remains in the evidence');
  assert.equal(leader.end.x, LEADER_BOUNDS.minX);
  assert.equal(leader.end.y, original.y);
  assert.ok(leader.anchorDistancePx > 0);
  assert.ok(leader.points.every((point) => point.x >= LEADER_BOUNDS.minX && point.x <= LEADER_BOUNDS.maxX && point.y >= LEADER_BOUNDS.minY && point.y <= LEADER_BOUNDS.maxY));
  label.leader = leader;
  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20); camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const context = batch._viewProjector(camera, LEADER_VIEWPORT.width, LEADER_VIEWPORT.height);
  const quads = batch._buildScreenQuads(label, context, 20, 20);
  assert.equal(quads.filter((quad) => quad.kind === 'dot').length, 1, 'safe clamping is visible, not a hidden endpoint edit');
  assert.equal(batch._leaderStats([label]).leaderSafeBoundsAnchors, 1);
  batch.dispose();
});

test('visibility routes keep every helper vertex inside safe bounds even when obstacle corners exceed them', () => {
  const { batch } = makeBatch();
  const label = leaderFixture('edge', { x: 100, y: 100, w: 50, h: 40 }, { x: 200, y: 200 });
  const obstacles = [{ id: 'other', rect: { x: 160, y: 160, w: 224, h: 20 } }]; // right edge x=384 > maxX=381
  const leader = batch._makeLeader(label, LEADER_VIEWPORT, LEADER_BOUNDS, [label], obstacles);
  assert.equal(leader.routing, 'visibility');
  assert.equal(leader.unresolved, false);
  assert.ok(leader.points.length > 2, 'the obstacle really requires a detour');
  assert.ok(leader.points.every((point) => point.x >= LEADER_BOUNDS.minX && point.x <= LEADER_BOUNDS.maxX && point.y >= LEADER_BOUNDS.minY && point.y <= LEADER_BOUNDS.maxY));
  batch.dispose();
});

function l100GreedyFixture() {
  const layouts = [
    leaderFixture('e2', { x: 325.2666666666666, y: 330.61338991157805, w: 55.73333333333335, h: 40 }, { x: 366.81320165185355, y: 515.2042182620712 }),
    leaderFixture('n1', { x: 243.08, y: 329.00000000000006, w: 55.733333333333405, h: 40 }, { x: 377.84467465052825, y: 451.5305275366125 }),
    leaderFixture('n2', { x: 325.2666666666666, y: 262.9540983501939, w: 55.733333333333405, h: 40 }, { x: 363.0413507355776, y: 399.5449267006871 }),
  ];
  for (const layout of layouts) layout.anchorScreen = { x: layout.targetScreen.x, y: layout.targetScreen.y - 0.59082835 };
  const obstacles = [
    { id: 'e2', rect: { x: 352.02193768779756, y: 500.405145855818, w: 29.582527079363786, h: 38.968681094793226 } },
    { id: 'n1', rect: { x: 368.86825799453374, y: 442.82464399361635, w: 20.67395675466463, h: 25.155607058668068 } },
    { id: 'n2', rect: { x: 348.43469079743386, y: 385.49302067618385, w: 28.06621888535045, h: 37.00261330976724 } },
  ];
  return { layouts, obstacles };
}

test('L100 global repair removes the residual greedy crossing with a real deterministic detour', () => {
  const resolve = (leaderRepairPasses, reverse = false) => {
    const { batch } = makeBatch({ leaderRepairPasses });
    const { layouts, obstacles } = l100GreedyFixture();
    if (reverse) layouts.reverse();
    const rects = layouts.map((layout) => ({ id: layout.entry.id, rect: { ...layout.placement.rect } }));
    batch._resolveLeaders(layouts, LEADER_VIEWPORT, LEADER_BOUNDS, obstacles);
    const result = {
      optimization: batch.leaderOptimizationStats,
      crossings: batch._leaderLeaderCrossings(layouts),
      leaders: layouts.map((layout) => ({ id: layout.entry.id, points: layout.leader?.points, conflicts: layout.leader?.conflicts })),
      rects: layouts.map((layout) => ({ id: layout.entry.id, rect: layout.placement.rect })),
      expectedRects: rects,
    };
    batch.dispose();
    return result;
  };
  const before = resolve(0);
  assert.equal(before.optimization.selected.crossings, 1, 'the real L100 subset reproduces the greedy residual');
  assert.equal(before.crossings.length, 1);
  const after = resolve(4);
  assert.equal(after.optimization.selected.crossings, 0);
  assert.equal(after.optimization.selected.label, 0);
  assert.equal(after.optimization.selected.obstacle, 0);
  assert.equal(after.optimization.repairChanges, 1);
  assert.equal(after.crossings.length, 0);
  assert.equal(after.leaders.length, 3, 'no label or leader is hidden');
  assert.ok(after.leaders.every((leader) => leader.points?.length > 1 && leader.conflicts.length === 0));
  assert.ok(after.optimization.selected.length > before.optimization.selected.length, 'the fix is a real longer detour');
  const e2 = after.leaders.find((leader) => leader.id === 'e2');
  assert.ok(e2.points.length >= 5 && e2.points.some((point) => point.x > 377), 'e2 visibly routes around the other side');
  for (const layout of after.leaders) {
    const expected = after.expectedRects.find((rect) => rect.id === layout.id);
    assert.deepEqual(after.rects.find((rect) => rect.id === layout.id), expected, 'leader repair never moves label rectangles');
  }
  const shuffled = resolve(4, true);
  const normalize = (result) => ({
    selected: result.optimization.selected,
    repairChanges: result.optimization.repairChanges,
    leaders: [...result.leaders].sort((a, b) => a.id.localeCompare(b.id)),
  });
  assert.deepEqual(normalize(shuffled), normalize(after), 'global repair is deterministic under input shuffling');
});

// --- Strict leader-length improvement pass (_improvePlacements) ---
// Relocation + equal-size swaps, accepted only when strictly conflict-free and
// strictly reducing total anchor displacement. No gate is weakened, no label is
// hidden or shrunk; the strict final audit in _resolveScreenSpace re-verifies.

function improvementHarness(options = {}) {
  const { batch } = makeBatch({ labelGap: 10, obstaclePadding: 2, ...options });
  const layout = (id, ax, ay) => ({ entry: { id }, anchorScreen: { x: ax, y: ay } });
  const cand = (x, y, w = 40, h = 20, kind = 'above') => ({ rect: { x, y, w, h }, kind, cost: 0, stagger: 0 });
  return { batch, layout, cand };
}

test('leader-length improvement: relocation accepts only nearer strictly conflict-free candidates', () => {
  const { batch, layout, cand } = improvementHarness();
  // Free nearer candidate (bottom-center exactly on the anchor): accepted.
  const current = cand(100, -20);
  const near = cand(-20, -20);
  const placements = [current];
  batch._improvePlacements([layout('a', 0, 0)], [[current, near]], [], placements);
  assert.equal(placements[0], near, 'relocated to the nearer conflict-free candidate');
  // Nearer but label-conflicting candidate: rejected (b already sits near its own
  // anchor, so no swap can strictly reduce the total either).
  const aCurrent = cand(100, -20);
  const aNear = cand(-20, -20); // spans -20..20
  const bCurrent = cand(0, -20); // spans 0..40 -> overlaps aNear
  const placements2 = [aCurrent, bCurrent];
  batch._improvePlacements(
    [layout('a', 0, 0), layout('b', 20, 0)],
    [[aCurrent, aNear], [bCurrent]],
    [],
    placements2,
  );
  assert.equal(placements2[0], aCurrent, 'conflicting relocation rejected');
  assert.equal(placements2[1], bCurrent, 'other label untouched');
  batch.dispose();
});

test('leader-length improvement: equal-size swaps untangle greedy order, different-size pairs never swap', () => {
  const { batch, layout, cand } = improvementHarness();
  const layouts = [layout('a', 0, 0), layout('b', 200, 0)];
  // Equal sizes: a sits near b's anchor and vice versa (id-order greedy crossing).
  // Swapping strictly reduces total displacement (360 -> 40) and is conflict-safe
  // because the same rect multiset is merely permuted between labels.
  const aSpot = cand(180, -20); // bottom-center (200,0): 200px from a's anchor
  const bSpot = cand(20, -20); // bottom-center (40,0): 160px from b's anchor
  const placements = [aSpot, bSpot];
  batch._improvePlacements(layouts, [[aSpot], [bSpot]], [], placements);
  assert.equal(placements[0], bSpot, 'a moves to the spot near its own anchor');
  assert.equal(placements[1], aSpot, 'b moves to the spot near its own anchor');
  // Different sizes: _buildScreenQuads lays quads out with the label's OWN
  // chip/plate/digit widths, so a swapped candidate with different dimensions
  // would break the quad<->placement.rect invariant (regression guard).
  const wide = cand(20, -20, 80, 20);
  const placements2 = [cand(180, -20, 40, 20), wide];
  const before2 = [...placements2];
  batch._improvePlacements(layouts, [[placements2[0]], [wide]], [], placements2);
  assert.deepEqual(placements2, before2, 'different-size pair never swaps');
  // No strict improvement -> no swap.
  const placements3 = [cand(20, -20), cand(180, -20)]; // already near own anchors
  const before3 = [...placements3];
  batch._improvePlacements(layouts, [[placements3[0]], [placements3[1]]], [], placements3);
  assert.deepEqual(placements3, before3, 'no swap without strict improvement');
  batch.dispose();
});

test('leader-length improvement keeps every strict gate and never increases total displacement (dense mixed-size sync)', () => {
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const box = (x, z) => ({ min: [x - 0.65, 0, z - 0.65], max: [x + 0.65, 3.2, z + 0.65] });
  // Dense cluster with mixed digit counts (1-digit, 2-digit, cap) and owners.
  const troops = [5, 42, 99, 7, 42, 5];
  const entries = troops.map((t, i) => {
    const x = -2.2 + (i % 3) * 2.2;
    const z = -0.9 + Math.floor(i / 3) * 1.8;
    return entry(`t${i}`, {
      x, z, anchorY: 2.7, troops: t,
      owner: ['player', 'neutral', 'enemy'][i % 3], obstacle: box(x, z),
    });
  });
  const make = () => makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  const totalDisplacement = (batch) => batch.measure(camera, viewport.width, viewport.height).labels
    .reduce((sum, label) => sum + Math.hypot(
      label.rect.x + label.rect.w / 2 - label.anchorScreen.x,
      label.rect.y + label.rect.h - label.anchorScreen.y,
    ), 0);
  const improved = make();
  improved.batch.sync(entries);
  const baseline = make();
  baseline.batch._improvePlacements = () => {}; // instance-level disable, pre-sync
  baseline.batch.sync(entries);
  for (const [name, b] of [['improved', improved.batch], ['baseline', baseline.batch]]) {
    assert.equal(b.collisionStats.unresolved, 0, `${name}: no unresolved AABB case`);
    assert.equal(b.collisionStats.labelOverlapMax, 0, `${name}: no label-label overlap`);
    assert.equal(b.collisionStats.obstacleOverlapMax, 0, `${name}: no obstacle overlap`);
    assert.equal(b.measure(camera, viewport.width, viewport.height).labels.length, entries.length, `${name}: no label hidden`);
    // Quad<->placement.rect invariant (the equal-size swap guard's purpose):
    // exact to float precision in the real route; 0.01px tolerance only absorbs
    // float32 quad storage, while a size-mismatched swap would delta 20-60px.
    const measured = b.measure(camera, viewport.width, viewport.height);
    for (const label of measured.labels) {
      const pr = b.layout.get(label.id).placement.rect;
      const delta = Math.max(
        Math.abs(label.rect.x - pr.x), Math.abs(label.rect.y - pr.y),
        Math.abs(label.rect.w - pr.w), Math.abs(label.rect.h - pr.h),
      );
      assert.ok(delta < 0.01, `${name}/${label.id}: rendered quad union matches placement rect (delta ${delta})`);
    }
  }
  assert.ok(
    totalDisplacement(improved.batch) <= totalDisplacement(baseline.batch) + 1e-9,
    'improvement never increases total anchor displacement',
  );
  improved.batch.dispose();
  baseline.batch.dispose();
});

test('silhouette-top screen anchor: natural above-anchor placement clears the own fort AABB under a tilted camera', () => {
  const viewport = { width: 390, height: 844 };
  const camera = new THREE.OrthographicCamera(-7, 7, 14, -14, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const anchorY = 2.7;
  // Realistic fort-local AABB: top exactly at anchorY (flag top) with real
  // depth extent, so the tilted projection pokes above the anchor point.
  const box = (x, z) => ({ min: [x - 0.65, 0, z - 0.65], max: [x + 0.65, anchorY, z + 0.65] });
  const entries = [
    entry('a', { x: -4, z: 0.4, anchorY, troops: 42, obstacle: box(-4, 0.4) }),
    entry('b', { x: 0, z: -0.6, anchorY, troops: 5, owner: 'neutral', obstacle: box(0, -0.6) }),
    entry('c', { x: 4, z: 0.5, anchorY, troops: 99, owner: 'enemy', obstacle: box(4, 0.5) }),
  ];
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  batch.sync(entries);
  const project = batch._projector(camera, viewport.width, viewport.height);
  const measured = batch.measure(camera, viewport.width, viewport.height);
  assert.equal(batch.collisionStats.unresolved, 0, 'no unresolved AABB case');
  assert.equal(batch.collisionStats.labelOverlapMax, 0, 'no label-label overlap');
  assert.equal(batch.collisionStats.obstacleOverlapMax, 0, 'no obstacle overlap');
  for (const e of entries) {
    const l = batch.layout.get(e.id);
    const own = batch._projectBox(e.obstacle, project);
    const worldAnchor = project(e.x, anchorY + batch.anchorClearance, e.z);
    assert.ok(worldAnchor.y > own.y, `${e.id}: precondition - raw anchor projection sits below the silhouette top`);
    assert.ok(
      l.anchorScreen.y <= own.y - 2 * batch.obstaclePadding - batch.rasterMargin + 1e-9,
      `${e.id}: screen anchor raised to silhouette top minus strict padding (anchorScreen.y=${l.anchorScreen.y}, ownTop=${own.y})`,
    );
    const m = measured.labels.find((x) => x.id === e.id);
    assert.equal(m.placement.candidate, 'above', `${e.id}: natural above-anchor candidate is feasible`);
    assert.equal(m.leader, null, `${e.id}: adjacent label needs no leader`);
  }
  batch.dispose();
});

test('layout cache hits on same-width troop tick and owner change while updating aUv and stats.writes', () => {
  const viewport = { width: 1280, height: 800 };
  const camera = new THREE.OrthographicCamera(-10, 10, 6.25, -6.25, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  const e = entry('a', { x: 0, z: 0, anchorY: 2.5, troops: 13, owner: 'player', obstacle: { min: [-0.6, 0, -0.6], max: [0.6, 2.5, 0.6] } });

  batch.sync([e]);
  const missesAfterFirst = batch.cacheStats.misses;
  const writesAfterFirst = batch.stats.writes;
  const uvInitial = Array.from(batch.aUv.array.slice(0, batch.geometry.instanceCount * 4));
  const rectInitial = { ...batch.layout.get('a').placement.rect };

  // Same digit width (13 -> 12): layout cache must hit, GPU UVs and writes must update.
  e.troops = 12;
  batch.sync([e]);
  assert.equal(batch.cacheStats.hits, 1, 'same-width troop tick hits the layout cache');
  assert.equal(batch.cacheStats.misses, missesAfterFirst, 'same-width troop tick does not re-solve layout');
  assert.ok(batch.stats.writes > writesAfterFirst, 'troop digit change increments stats.writes');
  const uvAfterTick = Array.from(batch.aUv.array.slice(0, batch.geometry.instanceCount * 4));
  assert.notDeepEqual(uvAfterTick, uvInitial, 'aUv updates for the new digit glyph');
  assert.deepEqual(batch.layout.get('a').placement.rect, rectInitial, 'cached placement rect is preserved');

  // Owner change (player -> enemy) with same digit width: layout cache must hit, chip UV must update.
  const writesAfterTick = batch.stats.writes;
  e.owner = 'enemy';
  batch.sync([e]);
  assert.equal(batch.cacheStats.hits, 2, 'owner change with same width hits the layout cache');
  assert.equal(batch.cacheStats.misses, missesAfterFirst, 'owner change does not re-solve layout');
  assert.ok(batch.stats.writes > writesAfterTick, 'owner chip change increments stats.writes');
  const uvAfterOwner = Array.from(batch.aUv.array.slice(0, batch.geometry.instanceCount * 4));
  assert.notDeepEqual(uvAfterOwner, uvAfterTick, 'aUv updates for the new owner chip');
  batch.dispose();
});

test('layout cache misses and re-solves when troop count crosses a digit width boundary (9->10, 98->cap)', () => {
  const viewport = { width: 1280, height: 800 };
  const camera = new THREE.OrthographicCamera(-10, 10, 6.25, -6.25, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  const e = entry('a', { x: 0, z: 0, anchorY: 2.5, troops: 9, owner: 'player', obstacle: { min: [-0.6, 0, -0.6], max: [0.6, 2.5, 0.6] } });

  batch.sync([e]);
  const misses1 = batch.cacheStats.misses;
  const width1 = batch.layout.get('a').placement.rect.w;

  // Crossing 9 -> 10 widens the plate from 1 digit to 2 digits: must miss and re-solve.
  e.troops = 10;
  batch.sync([e]);
  assert.equal(batch.cacheStats.misses, misses1 + 1, '9 -> 10 crossing invalidates layout cache');
  assert.equal(batch.collisionStats.cacheHit, false, '9 -> 10 re-solves layout');
  const width2 = batch.layout.get('a').placement.rect.w;
  assert.ok(width2 > width1, '2-digit placement rect is wider than 1-digit rect');

  // Crossing into cap (98 -> 99 where capAt defaults to 99, rendering MAX): must miss and re-solve.
  e.troops = 98;
  batch.sync([e]);
  const missesBeforeCap = batch.cacheStats.misses;
  e.troops = 99;
  batch.sync([e]);
  assert.equal(batch.cacheStats.misses, missesBeforeCap + 1, '98 -> cap (99) crossing invalidates layout cache');
  assert.equal(batch.collisionStats.cacheHit, false, 'crossing to cap re-solves layout');
  assert.ok(batch.layout.get('a').placement.rect.w > width2, 'MAX placement rect is wider than 2-digit rect');
  assert.equal(batch.collisionStats.unresolved, 0, 're-solved placement remains strictly conflict-free');
  batch.dispose();
});
test('staged lazy candidate search: unobstructed layout misses stay within local tiers and avoid full-viewport grid enumeration', () => {
  const viewport = { width: 1280, height: 800 };
  const camera = new THREE.OrthographicCamera(-12, 12, 7.5, -7.5, 0.1, 120);
  camera.position.set(10, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const box = (x, z) => ({ min: [x - 0.65, 0, z - 0.65], max: [x + 0.65, 2.7, z + 0.65] });
  const entries = [
    entry('f1', { x: -6, z: -2, anchorY: 2.7, troops: 12, owner: 'player', obstacle: box(-6, -2) }),
    entry('f2', { x: -2, z: 2.2, anchorY: 2.7, troops: 24, owner: 'neutral', obstacle: box(-2, 2.2) }),
    entry('f3', { x: 2.5, z: -1.8, anchorY: 2.7, troops: 42, owner: 'enemy', obstacle: box(2.5, -1.8) }),
    entry('f4', { x: 6.2, z: 1.9, anchorY: 2.7, troops: 99, owner: 'enemy2', obstacle: box(6.2, 1.9) }),
  ];
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  let fullCandidatesCalls = 0;
  let tier3Calls = 0;
  let conflictCalls = 0;
  const origCandidates = batch._candidates.bind(batch);
  batch._candidates = (...args) => { fullCandidatesCalls += 1; return origCandidates(...args); };
  const origTier3 = batch._addTier3Candidates.bind(batch);
  batch._addTier3Candidates = (...args) => { tier3Calls += 1; return origTier3(...args); };
  const origConflict = batch._conflict.bind(batch);
  batch._conflict = (...args) => { conflictCalls += 1; return origConflict(...args); };

  batch.sync(entries);

  assert.equal(batch.collisionStats.cacheHit, false, 'initial sync is a layout miss');
  assert.equal(batch.collisionStats.unresolved, 0, 'no unresolved AABB case');
  assert.equal(batch.collisionStats.labelOverlapMax, 0, 'no label-label overlap');
  assert.equal(batch.collisionStats.obstacleOverlapMax, 0, 'no obstacle overlap');
  assert.equal(fullCandidatesCalls, 0, 'unobstructed layout miss does not eagerly invoke full _candidates');
  assert.equal(tier3Calls, 0, 'unobstructed layout miss avoids Tier 3 full-viewport grid enumeration');
  assert.equal(conflictCalls, 0, 'unobstructed layout miss does not fall back to un-prepared _conflict filtering');
  assert.ok(
    batch.collisionStats.candidateTests > 0 && batch.collisionStats.candidateTests < entries.length * 40,
    `candidateTests (${batch.collisionStats.candidateTests}) stays bounded to local tiers (< ${entries.length * 40})`,
  );
  // Direct _candidates compatibility check: still returns full Tier 1 + 2 + 3 list.
  const firstLayout = batch.layout.get('f1');
  const full = origCandidates(firstLayout, firstLayout.anchorScreen, batch.collisionStats.placementBounds, null);
  assert.ok(full.length > 100, `_candidates still enumerates full grid for direct callers (got ${full.length})`);
  assert.ok(full.some((c) => c.kind === 'grid'), '_candidates includes Tier 3 grid candidates');

  // Obstructed fallback check: surround f2 with UI obstacles covering all local
  // and ring positions so Tier 3 must lazily expand and still solve with zero overlap.
  const f2 = batch.layout.get('f2');
  const cx = f2.anchorScreen.x;
  const cy = f2.anchorScreen.y;
  batch.setUiObstaclesProvider(() => [
    { x: cx - 500, y: cy - 300, w: 1000, h: 600 },
  ]);
  batch.sync(entries);
  assert.equal(batch.collisionStats.unresolved, 0, 'lazy Tier 3 fallback keeps zero unresolved overlaps');
  assert.equal(batch.collisionStats.labelOverlapMax, 0, 'lazy Tier 3 fallback keeps zero label overlap');
  assert.equal(batch.collisionStats.obstacleOverlapMax, 0, 'lazy Tier 3 fallback keeps zero obstacle overlap');
  assert.ok(tier3Calls > 0, 'Tier 3 expands lazily when local tiers are obstructed');
  batch.dispose();
});

test('standalone DOM fallback in _safeInsets honors left- and right-anchored camera-controls', () => {
  const viewport = { width: 390, height: 844 };
  const { batch } = makeBatch();
  const prevDoc = globalThis.document;
  try {
    // Left-anchored camera-controls without explicit `right` property.
    globalThis.document = {
      getElementById: (id) => ({
        'game-hud': { getBoundingClientRect: () => ({ bottom: 68, height: 68 }) },
        'game-bottom': { getBoundingClientRect: () => ({ top: 716, height: 128 }) },
        'camera-controls': { getBoundingClientRect: () => ({ left: 14, width: 60 }) },
      }[id] || null),
    };
    const leftInsets = batch._safeInsets(viewport);
    assert.equal(leftInsets.left, 74 + batch.safeMargin);
    assert.equal(leftInsets.right, batch.safeMargin);
    assert.equal(leftInsets.top, 68 + batch.safeMargin);
    assert.equal(leftInsets.bottom, 128 + batch.safeMargin);

    // Right-anchored camera-controls.
    globalThis.document = {
      getElementById: (id) => ({
        'game-hud': { getBoundingClientRect: () => ({ bottom: 68, height: 68 }) },
        'game-bottom': { getBoundingClientRect: () => ({ top: 716, height: 128 }) },
        'camera-controls': { getBoundingClientRect: () => ({ left: 336, width: 54 }) },
      }[id] || null),
    };
    const rightInsets = batch._safeInsets(viewport);
    assert.equal(rightInsets.left, batch.safeMargin);
    assert.equal(rightInsets.right, 54 + batch.safeMargin);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    batch.dispose();
  }
});

// --- Fallback on small screens (_leastCovering) ---
// When no candidate is free, a number may cover a fort but not another number:
// two numbers on top of each other are both unreadable.
test('fallback placement covers a fort before another number, and avoids buttons', () => {
  const { batch, cand } = improvementHarness();
  const forts = batch._prepareObstacleBounds([{ id: 'p', rect: { x: 100, y: 0, w: 60, h: 40 } }]);
  const buttons = batch._prepareObstacleBounds([{ id: '__ui:0', rect: { x: 200, y: 0, w: 60, h: 40 } }]);
  const placed = [batch._inflateLabelBound('q', { x: 0, y: 0, w: 40, h: 20 })];
  const onNumber = cand(0, 0);
  const onFort = cand(110, 10);
  const underButton = cand(210, 10);
  const pick = (list) => batch._leastCovering(list, [...forts, ...buttons], placed, 'a');
  assert.equal(pick([onNumber, onFort]), onFort, 'a fort is covered rather than another number');
  assert.equal(pick([underButton, onFort]), onFort, 'a fort is covered rather than hiding under a button');
  assert.equal(pick([onNumber, underButton]), underButton, 'a button is still better than a shared number');
  batch.dispose();
});

// --- Numbers stay at their own fort (touch audit: on a 320px phone they stood
// all over the island, tied to their forts by long crossing lines). ----------

/** A full island on the smallest phone: rows of forts close together. */
function fullIsland(columns, rows) {
  const viewport = { width: 320, height: 568 };
  const camera = new THREE.OrthographicCamera(-6.4, 6.4, 11.36, -11.36, 0.1, 120);
  camera.position.set(0, 20, 14);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const entries = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < columns; c += 1) {
      const x = (c - (columns - 1) / 2) * 3 + (r % 2) * 0.9;
      const z = (r - (rows - 1) / 2) * 3.6;
      entries.push(entry(`f${r}${c}`, { x, z, anchorY: 2.4, troops: 8, obstacle: { min: [x - 0.8, 0, z - 0.8], max: [x + 0.8, 2.4, z + 0.8] } }));
    }
  }
  return { viewport, camera, entries };
}

/** Per label: how far its number stands from the edge of its own fort, in px. */
function distancesToOwnFort(batch, camera, viewport, entries) {
  const project = batch._projector(camera, viewport.width, viewport.height);
  return batch.measure(camera, viewport.width, viewport.height).labels.map((label) => {
    const fort = batch._projectBox(entries.find((e) => e.id === label.id).obstacle, project);
    const r = label.rect;
    return Math.hypot(Math.max(fort.x - (r.x + r.w), r.x - (fort.x + fort.w), 0), Math.max(fort.y - (r.y + r.h), r.y - (fort.y + fort.h), 0));
  });
}

test('on a full island on a small phone every number stands at its own fort', () => {
  for (const [columns, rows] of [[3, 4], [4, 4], [4, 5]]) {
    const { viewport, camera, entries } = fullIsland(columns, rows);
    const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
    batch.sync(entries);
    const far = distancesToOwnFort(batch, camera, viewport, entries);
    assert.equal(far.length, entries.length, 'no number hidden');
    assert.ok(Math.max(...far) <= NEAR_LIMIT_PX + 1, `${columns}x${rows}: furthest number ${Math.max(...far).toFixed(0)}px from its fort`);
    assert.equal(batch.collisionStats.labelOverlapMax, 0, `${columns}x${rows}: no number over another`);
    batch.dispose();
  }
});

test('numbers keep the full size where they fit, and shrink by steps on a full island, never below two thirds', () => {
  const digits = (columns, rows) => {
    const { viewport, camera, entries } = fullIsland(columns, rows);
    const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
    batch.sync(entries);
    const size = batch.quadH;
    // Troops grow to two digits during play: the size must not change.
    batch.sync(entries.map((e) => ({ ...e, troops: 40 })));
    assert.equal(batch.quadH, size);
    batch.dispose();
    return size;
  };
  const roomy = digits(2, 2);
  const full = digits(4, 5);
  assert.ok(full < roomy, 'smaller on a full island');
  assert.ok(full >= roomy * SIZE_STEPS.at(-1) - 1e-9, 'not below the last step');
});

test('a number on the roof of its own fort does not make every frame place all numbers again', () => {
  const { viewport, camera, entries } = fullIsland(4, 5);
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  batch.sync(entries);
  assert.ok([...batch.layout.values()].some((l) => l.placement.candidate === 'own-roof'), 'the scene covers a roof');
  assert.equal(batch.collisionStats.unresolved, 0);
  const misses = batch.cacheStats.misses;
  batch.sync(entries);
  assert.equal(batch.cacheStats.misses, misses);
  batch.dispose();
});

test('numbers keep clear of the challenge badge and of Pip in his corner', () => {
  for (const selector of ['.pip-think.is-ready', '.pip-goal-badge:not([hidden])', 'body.coach-folded .coach-card']) {
    assert.ok(UI_OBSTACLE_SELECTOR.split(', ').includes(selector), selector);
  }
});

test('every number reads at its own fort, or a short line ties it to it', () => {
  for (const [columns, rows] of [[3, 4], [4, 4], [4, 5]]) {
    const { viewport, camera, entries } = fullIsland(columns, rows);
    const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
    batch.sync(entries);
    const project = batch._projector(camera, viewport.width, viewport.height);
    const forts = entries.map((e) => ({ id: e.id, rect: batch._projectBox(e.obstacle, project) }));
    const gap = (p, r) => Math.hypot(Math.max(r.x - p.x, p.x - r.x - r.w, 0), Math.max(r.y - p.y, p.y - r.y - r.h, 0));
    let lines = 0;
    for (const [id, l] of batch.layout) {
      const { rect } = l.placement;
      const middle = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
      const own = gap(middle, forts.find((f) => f.id === id).rect);
      const clear = forts.every((f) => f.id === id || gap(middle, f.rect) >= own * CLEAR_RATIO - 1e-6);
      if (clear) continue;
      lines += 1;
      assert.ok(l.leader, `${columns}x${rows} ${id}: a number that could be another fort's has a line`);
      assert.ok(l.leader.lengthPx <= NEAR_LIMIT_PX + 8, `${columns}x${rows} ${id}: the line is short (${l.leader.lengthPx.toFixed(0)}px)`);
    }
    assert.equal(batch.collisionStats.leaderUnresolved, 0, `${columns}x${rows}: ${lines} lines, none over another number or fort`);
    batch.dispose();
  }
});

test('a smaller number drops the space between its sign and its digits', () => {
  const small = fullIsland(4, 5);
  const roomy = fullIsland(2, 2);
  const gapOf = ({ viewport, camera, entries }) => {
    const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
    batch.sync(entries);
    const [l] = batch.layout.values();
    const share = l.gap / l.quadH;
    batch.dispose();
    return share;
  };
  assert.ok(gapOf(roomy) > 0, 'a gap at full size');
  assert.ok(gapOf(small) <= 0, 'none when smaller');
});

test('when one number does not fit, only that one is made small', () => {
  // Sixteen forts seen a little closer: exactly one has no room for a full number.
  const { viewport, camera, entries } = fullIsland(4, 4);
  camera.left *= 0.92; camera.right *= 0.92; camera.top *= 0.92; camera.bottom *= 0.92;
  camera.updateProjectionMatrix();
  const { batch } = makeBatch({ cameraProvider: () => camera, viewportProvider: () => viewport });
  batch.sync(entries);
  const sizes = [...batch.layout.values()].map((l) => l.quadH);
  const small = Math.min(...sizes);
  assert.equal(sizes.filter((h) => h === small).length, 1, 'one smaller number');
  assert.equal(new Set(sizes).size, 2, 'the rest share one size');
  assert.ok(small < batch.quadH);
  const far = distancesToOwnFort(batch, camera, viewport, entries);
  assert.ok(Math.max(...far) <= NEAR_LIMIT_PX + 1, 'and then every number stands at its fort');
  batch.dispose();
});
