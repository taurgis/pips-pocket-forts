// SPDX-License-Identifier: MIT
// LabelBatch browser proof — measures the REAL BoardScene + FortBatch in a real
// browser (no mocks): draw calls per quality tier, actual rendered digit pixels
// (readRenderTargetPixels), and screen-space occlusion of labels vs flags,
// habitats and other labels — for legacy sprites vs the LabelBatch atlas.
//
// Dev: `vite dev` at /tools/label-proof.html. Final evidence: build once with
// `node tools/label-proof.build.mjs`, serve the emitted immutable dist, and do
// not rebuild during the browser run. Exposes window.__PROOF__:
//   await __PROOF__.ready
//   __PROOF__.runRegressions()  → level 7/30 before/after + zoom/orbit/resize
//   __PROOF__.runAll()          → full measurement matrix (JSON)
//   __PROOF__.show(config)      → build one config + render (for screenshots)
//   __PROOF__.measureCurrent()  → measure the currently shown config
//   __PROOF__.environment()     → production manifest, browser/GPU/DPR metadata
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/manrope';
import * as THREE from 'three';
import { BoardScene } from '../src/render/board/BoardScene.js';
import { QualityManager, QUALITY_PRESETS } from '../src/render/QualityManager.js';
import { LEVELS } from '../src/levels/index.js';
import { createGame, step, toggleStream } from '../src/core/simulation.js';
import { FLAG_TOP_Y } from '../src/render/board/FortBatch.js';
import { LabelBatch, CHIP_W, TILE_H, DIGIT_W } from '../src/render/board/LabelBatch.js';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';

const canvas = document.getElementById('c');
const hud = document.getElementById('hud');
const errBox = document.getElementById('err');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false;

const TIER_MODE = { high: 'high', medium: 'balanced', low: 'battery' };
let board = null;
let quality = null;
let scene = null;
let camera = null;
let game = null;
let current = null;
let rt = null;
let postFX = null;
let buildInfo = null;
const buildInfoPromise = fetch(new URL('../proof-build.json', import.meta.url))
  .then((response) => response.ok ? response.json() : null)
  .catch(() => null); // dev server has no immutable build manifest

function environment() {
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    mode: import.meta.env.PROD ? 'production' : 'development',
    build: buildInfo,
    url: location.href,
    userAgent: navigator.userAgent,
    devicePixelRatio: window.devicePixelRatio || 1,
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    visualViewport: window.visualViewport ? {
      width: window.visualViewport.width,
      height: window.visualViewport.height,
      scale: window.visualViewport.scale,
    } : null,
    screen: { width: window.screen?.width ?? null, height: window.screen?.height ?? null },
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    viewport: current ? { width: current.w, height: current.h } : null,
    canvas: { width: canvas.width, height: canvas.height, cssWidth: canvas.style.width, cssHeight: canvas.style.height },
    drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
    rendererPixelRatio: renderer.getPixelRatio(),
    gpu: {
      vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    },
  };
}

async function ensurePostFX() {
  if (postFX) return postFX;
  const { PostFX } = await import('../src/render/PostFX.js');
  postFX = new PostFX({ renderer, scene, camera, canvas });
  return postFX;
}

function disposeBoard() {
  if (board) { board.dispose(); board = null; }
  if (scene) { scene.clear(); scene = null; }
  game = null;
}

// Proof-only precise anchor provider and reference implementation for the
// FortBatch handoff. The production route is unchanged unless explicitly enabled.
let proofHullCache = new WeakMap();
let proofHullStats = [];
let preciseSyncStats = {};
function resetPreciseAnchorProof() {
  proofHullCache = new WeakMap();
  proofHullStats = [];
  preciseSyncStats = { enabled: false, syncs: 0, totalSyncMs: 0, maxSyncMs: 0, lastSyncMs: 0, lastCandidateCount: 0, maxCandidateCount: 0 };
}
resetPreciseAnchorProof();

function hullPointsForGeometry(geometry) {
  if (proofHullCache.has(geometry)) return proofHullCache.get(geometry);
  const started = performance.now();
  const attribute = geometry.attributes.position;
  const input = [];
  const seen = new Set();
  for (let i = 0; i < attribute.count; i += 1) {
    const point = new THREE.Vector3().fromBufferAttribute(attribute, i);
    const key = point.toArray().map((value) => value.toFixed(6)).join('|');
    if (!seen.has(key)) { seen.add(key); input.push(point); }
  }
  let faces = [];
  try { faces = new ConvexHull().setFromPoints(input).faces; } catch { faces = []; }
  const points = [];
  if (!faces.length) {
    // Coplanar flags and degenerate geometry still contribute their real vertices.
    points.push(...input.map((point) => point.clone()));
  } else {
    const hullSeen = new Set();
    for (const face of faces) {
      let edge = face.edge;
      do {
        const point = edge.head().point;
        const key = point.toArray().map((value) => value.toFixed(6)).join('|');
        if (!hullSeen.has(key)) { hullSeen.add(key); points.push(point.clone()); }
        edge = edge.next;
      } while (edge !== face.edge);
    }
  }
  const record = { uuid: geometry.uuid, inputVertices: attribute.count, hullVertices: points.length, computeMs: performance.now() - started, method: faces.length ? '3d-convex-hull' : 'unique-input-fallback' };
  proofHullStats.push(record);
  proofHullCache.set(geometry, points);
  return points;
}

function proofConvexHull2D(points) {
  const sorted = [...new Map(points.map((point, index) => [`${point.x.toFixed(6)}|${point.y.toFixed(6)}`, { ...point, index }])).values()]
    .sort((a, b) => a.x - b.x || a.y - b.y || a.index - b.index);
  if (sorted.length <= 2) return sorted;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const point = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
    upper.push(point);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

function componentHullCandidates(batch, fb, state, stateIndex) {
  const habitat = fb.habitats[state.variantIndex];
  const components = [['habitat', habitat.structure, state.habitatIndex], ['flag', fb.flag, stateIndex], ['pole', fb.pole, stateIndex]];
  const width = board.width;
  const height = board.height;
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix?.();
  batch.mesh.updateWorldMatrix(true, false);
  const candidates = [];
  const componentStats = [];
  for (const [name, mesh, instanceIndex] of components) {
    const localHull = hullPointsForGeometry(mesh.geometry);
    const matrix = camera.matrixWorld.clone();
    mesh.getMatrixAt(instanceIndex, matrix);
    const projected = localHull.map((local, index) => {
      const world = local.clone().applyMatrix4(matrix);
      const screen = world.clone().applyMatrix4(batch.mesh.matrixWorld).project(camera);
      return {
        x: (screen.x * 0.5 + 0.5) * width,
        y: (1 - (screen.y * 0.5 + 0.5)) * height,
        local: world,
        index,
      };
    });
    const hull = proofConvexHull2D(projected);
    const add = (local, source) => candidates.push({ x: local.x, y: local.y, z: local.z, component: name, source, confidence: 0 });
    for (const point of hull) add(point.local, `mesh-hull:${name}:vertex`);
    const edgeCount = hull.length > 2 ? hull.length : Math.max(0, hull.length - 1);
    for (let i = 0; i < edgeCount; i += 1) {
      const a = hull[i];
      const b = hull[(i + 1) % hull.length];
      add(a.local.clone().add(b.local).multiplyScalar(0.5), `mesh-hull:${name}:edge`);
    }
    componentStats.push({ component: name, inputVertices: mesh.geometry.attributes.position.count, localHullVertices: localHull.length, screenHullVertices: hull.length, candidates: hull.length + edgeCount });
  }
  return { candidates, componentStats };
}

function preciseAnchorStats() {
  return {
    ...preciseSyncStats,
    meanSyncMs: preciseSyncStats.syncs ? preciseSyncStats.totalSyncMs / preciseSyncStats.syncs : 0,
    hulls: proofHullStats.map((record) => ({ ...record })),
  };
}

function setPreciseAnchorProvider(enabled = true) {
  const fb = board?.fortBatch;
  const batch = fb?.labelBatch;
  if (!batch) return null;
  if (!batch.__proofOriginalSync) batch.__proofOriginalSync = batch.sync.bind(batch);
  const original = batch.__proofOriginalSync;
  if (!enabled) {
    batch.sync = original;
    batch._screenCache = null;
    preciseSyncStats.enabled = false;
    return preciseAnchorStats();
  }
  batch.sync = (entries) => {
    const started = performance.now();
    const stateIndices = new Map(fb.states.map((state, index) => [state.id, index]));
    let candidateCount = 0;
    const components = [];
    const enriched = entries.map((entry) => {
      const stateIndex = stateIndices.get(entry.id);
      if (stateIndex == null) return entry;
      const result = componentHullCandidates(batch, fb, fb.states[stateIndex], stateIndex);
      candidateCount += result.candidates.length;
      components.push({ id: entry.id, components: result.componentStats });
      return { ...entry, anchorCandidates: result.candidates };
    });
    original(enriched);
    const duration = performance.now() - started;
    preciseSyncStats.enabled = true;
    preciseSyncStats.syncs += 1;
    preciseSyncStats.totalSyncMs += duration;
    preciseSyncStats.lastSyncMs = duration;
    preciseSyncStats.maxSyncMs = Math.max(preciseSyncStats.maxSyncMs, duration);
    preciseSyncStats.lastCandidateCount = candidateCount;
    preciseSyncStats.maxCandidateCount = Math.max(preciseSyncStats.maxCandidateCount, candidateCount);
    preciseSyncStats.lastComponents = components;
  };
  batch._screenCache = null;
  preciseSyncStats.enabled = true;
  return preciseAnchorStats();
}

function build(config) {
  disposeBoard();
  resetPreciseAnchorProof();
  if (postFX) { postFX.dispose(); postFX = null; } // scene/camera are rebuilt below
  const { w, h, tier, level, mode = 'atlas', zoom = 1, cameraHook = true } = config;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  const engine = {
    scene, camera, renderer, canvas,
    setEnvironment(color) {
      scene.background.set(color);
      if (scene.fog) scene.fog.color.set(color);
    },
  };
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  quality = new QualityManager(renderer, {
    mode: TIER_MODE[tier] || 'balanced',
    // config.dpr overrides the emulated device DPR (QualityManager applies the
    // tier's pixelRatioCap/minPixelRatio to it, exactly like the real game).
    devicePixelRatio: config.dpr ?? window.devicePixelRatio ?? 1,
    onChange: (preset) => { if (board) board.setQuality(preset); },
  });
  board = new BoardScene(engine, quality.preset);
  board.width = w;
  board.height = h;
  const levelData = LEVELS[level - 1];
  board.loadLevel(levelData, quality.preset);
  board.setMode('game');
  board.resize(w, h);
  if (cameraHook && board.fortBatch.setCameraProvider) {
    board.fortBatch.setCameraProvider(() => camera);
    if (config.dynamicViewport === false) {
      board.fortBatch.setViewportProvider?.(null);
      board.fortBatch.setViewport(w, h);
    } else if (config.dynamicViewport === true) {
      // Return BoardScene itself so measureSafeInsets() remains available.
      board.fortBatch.setViewportProvider(() => board);
    } else if (!board.fortBatch.viewportProvider) {
      board.fortBatch.setViewport(w, h);
    }
  } else {
    // Detached reference arm: no live camera/viewport provider.
    board.fortBatch.setCameraProvider?.(null);
    board.fortBatch.setViewportProvider?.(null);
    board.fortBatch.setViewport?.(0, 0);
  }
  if (board.fortBatch.setLabelMode) board.fortBatch.setLabelMode(mode);
  // Real-route precise-anchor A/B: FortBatch integrates component-hull candidates
  // natively (default on). config.fortPreciseAnchors === false selects the legacy
  // union-edge route for the standard-matrix arm; the proof monkeypatch below is
  // a separate, older reference implementation kept for comparison only.
  if (config.fortPreciseAnchors === false && board.fortBatch.preciseAnchors !== undefined) {
    board.fortBatch.preciseAnchors = false;
    board.fortBatch.clearAnchorCache?.();
  }
  const labelBatch = board.fortBatch.labelBatch;
  labelBatch?.setPlacementMode(config.placement || 'screen');
  if (config.safeInsets) labelBatch?.setSafeInsets(config.safeInsets);
  if (config.preciseAnchors) setPreciseAnchorProvider(true);
  if (zoom !== 1) board.zoomBy(zoom);
  game = createGame(levelData);
  // Open one player stream so cadets march and troop counts tick.
  const link = levelData.links.find(([a, b]) => {
    const ta = levelData.towers.find((t) => t.id === a);
    return ta && ta.owner === 'player';
  });
  if (link) toggleStream(game, link[0], link[1], 'player');
  for (let i = 0; i < 90; i++) step(game, 1 / 60);
  for (let i = 0; i < 4; i++) board.update(1 / 60, 1 + i / 60, game, {});
  current = { ...config, levelData };
  render();
  updateHud();
  hud.style.display = config.hideHud ? 'none' : '';
  return current;
}

function render() {
  if (!board) return;
  renderer.info.reset();
  renderer.render(scene, camera);
}

function cssRectFromWorldBox(box, matrix) {
  // Project the 8 corners of a world-space box (geometry bbox × instance matrix).
  const pts = [];
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const v = new THREE.Vector3(x, y, z).applyMatrix4(matrix).project(camera);
        pts.push({ x: (v.x * 0.5 + 0.5) * current.w, y: (1 - (v.y * 0.5 + 0.5)) * current.h });
      }
    }
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

function projectPoint(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * current.w, y: (1 - (v.y * 0.5 + 0.5)) * current.h };
}

function overlapArea(a, b) {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

function labelRects() {
  const fb = board.fortBatch;
  const pxPerWorldY = LabelBatch.pxPerWorld(camera, current.h);
  const pxPerWorldX = LabelBatch.pxPerWorldX(camera, current.w) || pxPerWorldY;
  const out = [];
  if (current.mode === 'atlas' && fb.labelBatch) {
    const m = fb.labelBatch.measure(camera, current.w, current.h);
    for (const l of m.labels) {
      out.push({
        id: l.id, rect: l.rect, digitRects: l.digitRects, digitPxPredicted: l.digitPxPredicted,
        bottomY: l.bottomY, screenSpace: l.screenSpace, placement: l.placement,
        leader: l.leader, anchorScreen: l.anchorScreen, targetScreen: l.targetScreen,
        anchorCandidatesScreen: l.anchorCandidatesScreen || [],
      });
    }
  } else {
    fb.states.forEach((state, i) => {
      if (!state.sprite || !state.position) return;
      const c = projectPoint(state.sprite.position.x, state.sprite.position.y, state.sprite.position.z);
      const w = 1.85 * pxPerWorldX;
      const h = 1.16 * pxPerWorldY;
      const rect = { x: c.x - w / 2, y: c.y - h / 2, w, h };
      // Legacy sprite: digit occupies the central band of the 256×160 canvas.
      const digitRects = [{ x: rect.x + rect.w * 0.3, y: rect.y + rect.h * 0.18, w: rect.w * 0.4, h: rect.h * 0.5 }];
      out.push({ id: state.id, rect, digitRects, digitPxPredicted: null, spriteY: state.sprite.position.y });
    });
  }
  return out;
}

function measureOcclusion(labels) {
  const fb = board.fortBatch;
  camera.updateMatrixWorld();
  fb.group.updateWorldMatrix(true, false);
  const flagBox = fb.flag.geometry.boundingBox ?? (fb.flag.geometry.computeBoundingBox(), fb.flag.geometry.boundingBox);
  const poleBox = fb.pole.geometry.boundingBox ?? (fb.pole.geometry.computeBoundingBox(), fb.pole.geometry.boundingBox);
  const m4 = new THREE.Matrix4();
  const worldMatrix = new THREE.Matrix4();
  const rectFor = (mesh, index, box) => {
    mesh.getMatrixAt(index, m4);
    worldMatrix.multiplyMatrices(fb.group.matrixWorld, m4);
    return cssRectFromWorldBox(box, worldMatrix);
  };
  // Measure against EVERY fort, not only the label's own fort. This catches
  // dense-level roof/flag occlusion that an own-obstacle-only proof misses.
  const obstacles = [];
  fb.states.forEach((state, i) => {
    if (!state.position) return;
    const habitat = fb.habitats[state.variantIndex];
    const structBox = habitat.structure.geometry.boundingBox ?? (habitat.structure.geometry.computeBoundingBox(), habitat.structure.geometry.boundingBox);
    obstacles.push({
      id: state.id,
      flag: rectFor(fb.flag, i, flagBox),
      pole: rectFor(fb.pole, i, poleBox),
      habitat: rectFor(habitat.structure, state.habitatIndex, structBox),
    });
  });
  return labels.map((label) => {
    const area = label.rect.w * label.rect.h;
    const maxOverlap = (key) => obstacles.reduce((acc, o) => Math.max(acc, overlapArea(label.rect, o[key]) / area), 0);
    const own = obstacles.find((o) => o.id === label.id);
    const ownOverlap = (key) => own ? overlapArea(label.rect, own[key]) / area : 0;
    const maxOther = labels.reduce((acc, l) => l.id === label.id ? acc : Math.max(acc, overlapArea(label.rect, l.rect) / area), 0);
    return {
      id: label.id,
      overlapFlag: maxOverlap('flag'),
      overlapPole: maxOverlap('pole'),
      overlapHabitat: maxOverlap('habitat'),
      ownOverlapFlag: ownOverlap('flag'),
      ownOverlapPole: ownOverlap('pole'),
      ownOverlapHabitat: ownOverlap('habitat'),
      overlapLabelMax: maxOther,
      labelBottomY: label.bottomY ?? null,
    };
  });
}

// Independent leader audit. This deliberately does not call LabelBatch's
// private conflict/crossing helpers: product metrics and proof metrics can fail
// independently and their counts are compared in every measured frame.
function proofPointStrictlyInsideRect(point, rect) {
  const epsilon = 1e-7;
  return point.x > rect.x + epsilon && point.x < rect.x + rect.w - epsilon
    && point.y > rect.y + epsilon && point.y < rect.y + rect.h - epsilon;
}

function proofSegmentIntersectsRect(a, b, rect) {
  const epsilon = 1e-7;
  const r = {
    x: rect.x + epsilon, y: rect.y + epsilon,
    w: Math.max(0, rect.w - epsilon * 2), h: Math.max(0, rect.h - epsilon * 2),
  };
  if (!(r.w > 0 && r.h > 0)) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-12) return q >= 0;
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
    return true;
  };
  return clip(-dx, a.x - r.x) && clip(dx, r.x + r.w - a.x)
    && clip(-dy, a.y - r.y) && clip(dy, r.y + r.h - a.y)
    && t1 - t0 > epsilon;
}

function proofProperCrossing(a, b, c, d) {
  const orientation = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  const epsilon = 1e-7;
  return ((o1 > epsilon && o2 < -epsilon) || (o1 < -epsilon && o2 > epsilon))
    && ((o3 > epsilon && o4 < -epsilon) || (o3 < -epsilon && o4 > epsilon));
}

function fortUnionObstacles() {
  const fb = board.fortBatch;
  camera.updateMatrixWorld();
  fb.group.updateWorldMatrix(true, false);
  const obstacles = [];
  const box = new THREE.Box3();
  const scratch = new THREE.Box3();
  const matrix = new THREE.Matrix4();
  fb.states.forEach((state, index) => {
    if (!state.position) return;
    const habitat = fb.habitats[state.variantIndex];
    const structureBox = habitat.structure.geometry.boundingBox ?? (habitat.structure.geometry.computeBoundingBox(), habitat.structure.geometry.boundingBox);
    const flagBox = fb.flag.geometry.boundingBox ?? (fb.flag.geometry.computeBoundingBox(), fb.flag.geometry.boundingBox);
    const poleBox = fb.pole.geometry.boundingBox ?? (fb.pole.geometry.computeBoundingBox(), fb.pole.geometry.boundingBox);
    habitat.structure.getMatrixAt(state.habitatIndex, matrix);
    box.copy(structureBox).applyMatrix4(matrix);
    fb.flag.getMatrixAt(index, matrix);
    box.union(scratch.copy(flagBox).applyMatrix4(matrix));
    fb.pole.getMatrixAt(index, matrix);
    box.union(scratch.copy(poleBox).applyMatrix4(matrix));
    obstacles.push({
      id: state.id,
      rect: cssRectFromWorldBox(box, fb.group.matrixWorld),
      worldBox: { min: box.min.toArray(), max: box.max.toArray() },
    });
  });
  return obstacles;
}

function leaderDiagnostics(labels, includeEvidence = false) {
  const fb = board.fortBatch;
  const batch = fb.labelBatch;
  if (current.mode !== 'atlas' || !batch) return { available: false, summary: { available: false } };
  const obstacles = fortUnionObstacles();
  const labelCases = [];
  const ownLabelCases = [];
  const ownFortCases = [];
  const terminalCases = [];
  const viewportCases = [];
  const boundsCases = [];
  const leaders = labels.filter((label) => label.leader && !label.leader.offscreen && (label.leader.points || []).length > 1);
  const bounds = batch.collisionStats.placementBounds;
  for (const label of leaders) {
    const leader = label.leader;
    const points = leader.points;
    for (let segment = 1; segment < points.length; segment += 1) {
      const a = points[segment - 1];
      const b = points[segment];
      if (Math.hypot(b.x - a.x, b.y - a.y) <= 1e-7) continue;
      for (const other of labels) {
        if (other.id === label.id) {
          if (proofSegmentIntersectsRect(a, b, other.rect)) ownLabelCases.push({ id: label.id, otherId: other.id, segment: segment - 1 });
          continue;
        }
        if (!proofSegmentIntersectsRect(a, b, other.rect)) continue;
        const isTerminal = segment === points.length - 1 && proofPointStrictlyInsideRect(b, other.rect);
        const item = { id: label.id, otherId: other.id, type: 'label', segment: segment - 1, terminal: isTerminal };
        labelCases.push(item);
        if (isTerminal) terminalCases.push(item);
      }
      for (const obstacle of obstacles) {
        const hit = proofSegmentIntersectsRect(a, b, obstacle.rect);
        if (obstacle.id === label.id) {
          if (hit) ownFortCases.push({ id: label.id, otherId: obstacle.id, segment: segment - 1 });
          continue;
        }
        if (!hit) continue;
        const isTerminal = segment === points.length - 1 && proofPointStrictlyInsideRect(b, obstacle.rect);
        const item = { id: label.id, otherId: obstacle.id, type: 'obstacle', segment: segment - 1, terminal: isTerminal };
        labelCases.push(item);
        if (isTerminal) terminalCases.push(item);
      }
    }
    if (points.some((point) => point.x < 0 || point.y < 0 || point.x > current.w || point.y > current.h)) viewportCases.push(label.id);
    if (bounds && points.some((point) => point.x < bounds.minX || point.y < bounds.minY || point.x > bounds.maxX || point.y > bounds.maxY)) boundsCases.push(label.id);
  }
  const crossingCases = [];
  for (let i = 0; i < leaders.length; i += 1) for (let j = i + 1; j < leaders.length; j += 1) {
    const a = leaders[i];
    const b = leaders[j];
    const ap = a.leader.points;
    const bp = b.leader.points;
    for (let ai = 1; ai < ap.length; ai += 1) for (let bi = 1; bi < bp.length; bi += 1) {
      if (!proofProperCrossing(ap[ai - 1], ap[ai], bp[bi - 1], bp[bi])) continue;
      crossingCases.push({ a: a.id, b: b.id, aSegment: ai - 1, bSegment: bi - 1 });
    }
  }
  const layouts = [...batch.layout.values()];
  const alternateAnchorCount = leaders.filter((label) => label.leader.alternateAnchor).length;
  const dotQuadCount = layouts.reduce((count, layout) => count + layout.quads.filter((quad) => quad.kind === 'dot').length, 0);
  const offscreen = labels.filter((label) => label.leader?.offscreen);
  const offscreenIndicatorMismatch = offscreen.filter((label) => {
    const layout = batch.layout.get(label.id);
    return label.leader.routing !== 'offscreen-indicator' || label.leader.segmentCount !== 0
      || !layout || layout.quads.filter((quad) => quad.kind === 'arrow').length !== 1;
  }).map((label) => label.id);
  const product = batch.collisionStats;
  const crossFortCases = labelCases.filter((item) => item.type === 'obstacle');
  const otherLabelCases = labelCases.filter((item) => item.type === 'label');
  // Leader-length workload metrics (association quality for young players:
  // long leaders make fort↔label ownership ambiguous even when collisions pass).
  const leaderLengths = leaders.map((label) => label.leader.lengthPx || 0);
  const leaderLengthTotal = leaderLengths.reduce((a, b) => a + b, 0);
  const alternateDistances = leaders.filter((label) => label.leader.alternateAnchor).map((label) => label.leader.anchorDistancePx || 0);
  const summary = {
    available: true,
    leaderCount: leaders.length,
    leaderLengthPxTotal: leaderLengthTotal,
    leaderLengthPxMean: leaders.length ? leaderLengthTotal / leaders.length : 0,
    leaderLengthPxMax: leaderLengths.length ? Math.max(...leaderLengths) : 0,
    alternateAnchorDistancePxMean: alternateDistances.length ? alternateDistances.reduce((a, b) => a + b, 0) / alternateDistances.length : 0,
    alternateAnchorDistancePxMax: alternateDistances.length ? Math.max(...alternateDistances) : 0,
    labelConflictCount: otherLabelCases.length,
    crossFortConflictCount: crossFortCases.length,
    terminalConflictCount: terminalCases.length,
    leaderLeaderCrossingCount: crossingCases.length,
    ownLabelContactCount: ownLabelCases.length,
    ownFortContactCount: ownFortCases.length,
    outsideViewport: viewportCases,
    outsidePlacementBounds: boundsCases,
    alternateAnchorCount,
    meshHullAnchorCount: leaders.filter((label) => String(label.leader.anchorSource || '').startsWith('mesh-hull:')).length,
    unionEdgeAnchorCount: leaders.filter((label) => String(label.leader.anchorSource || '').startsWith('union-edge:')).length,
    coarseAnchorCount: leaders.filter((label) => label.leader.alternateAnchor && (label.leader.anchorConfidence || 0) > 0).length,
    safeBoundsAnchorCount: leaders.filter((label) => label.leader.anchorSource === 'safe-bounds').length,
    dotQuadCount,
    alternateDotMismatch: alternateAnchorCount === dotQuadCount ? 0 : Math.abs(alternateAnchorCount - dotQuadCount),
    offscreenIndicatorCount: offscreen.length,
    offscreenIndicatorMismatch,
    product: {
      leaderUnresolved: product.leaderUnresolved || 0,
      leaderLabelConflicts: product.leaderLabelConflicts || 0,
      leaderCrossFortConflicts: product.leaderCrossFortConflicts || 0,
      leaderTerminalConflicts: product.leaderTerminalConflicts || 0,
      leaderLeaderCrossings: product.leaderLeaderCrossings || 0,
      leaderAlternateAnchors: product.leaderAlternateAnchors || 0,
      leaderCoarseAnchors: product.leaderCoarseAnchors || 0,
      leaderSafeBoundsAnchors: product.leaderSafeBoundsAnchors || 0,
    },
    mismatch: {
      label: otherLabelCases.length - (product.leaderLabelConflicts || 0),
      crossFort: crossFortCases.length - (product.leaderCrossFortConflicts || 0),
      terminal: terminalCases.length - (product.leaderTerminalConflicts || 0),
      leaderLeader: crossingCases.length - (product.leaderLeaderCrossings || 0),
      alternates: alternateAnchorCount - (product.leaderAlternateAnchors || 0),
      safeBounds: leaders.filter((label) => label.leader.anchorSource === 'safe-bounds').length - (product.leaderSafeBoundsAnchors || 0),
    },
  };
  return {
    summary,
    labelCases,
    terminalCases,
    crossingCases,
    ownLabelCases,
    ownFortCases,
    ...(includeEvidence ? { obstacles, leaders: leaders.map((label) => ({ id: label.id, leader: label.leader, rect: label.rect })) } : {}),
  };
}

function measurePixels(labels) {
  // Render ONLY the labels (via layers) to an offscreen target at CSS size, so
  // readback pixels are directly CSS pixels (independent of device dpr — the
  // renderer's RT pass uses the CSS viewport, verified via __RTDEBUG__).
  const W = Math.round(current.w);
  const H = Math.round(current.h);
  if (!rt || rt.width !== W || rt.height !== H) {
    if (rt) rt.dispose();
    rt = new THREE.WebGLRenderTarget(W, H);
    rt.texture.colorSpace = THREE.SRGBColorSpace;
  }
  const labelObjects = [];
  if (current.mode === 'atlas' && board.fortBatch.labelBatch) labelObjects.push(board.fortBatch.labelBatch.mesh);
  else board.fortBatch.states.forEach((s) => { if (s.sprite) labelObjects.push(s.sprite); });
  labelObjects.forEach((o) => o.layers.enable(1));
  const prevBackground = scene.background;
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  scene.background = null;
  renderer.setClearColor(0x000000, 0);
  camera.layers.set(1);
  const atlasBatch = current.mode === 'atlas' ? board.fortBatch.labelBatch : null;
  const kindUniform = atlasBatch?.material?.uniforms?.uKindFilter || null;
  const previousKindFilter = kindUniform?.value;
  // Isolate chip/digit quads from leaders and indicators for digit readback.
  // Normal rendering and the separate draw-call pass retain all quad kinds.
  if (kindUniform) kindUniform.value = 0;
  const buf = new Uint8Array(W * H * 4);
  try {
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  } finally {
    renderer.setRenderTarget(null);
    if (kindUniform) kindUniform.value = previousKindFilter;
  }
  window.__RTDEBUG__ = {
    W, H, rtW: rt.width, rtH: rt.height, drawingBuffer: [canvas.width, canvas.height],
    kindFilter: kindUniform ? 0 : null,
    pixelPass: kindUniform ? 'label-quads-only-leaders-excluded' : 'legacy-sprite-labels-only',
  };
  camera.layers.set(0);
  renderer.setClearColor(prevClear, prevAlpha);
  scene.background = prevBackground;
  labelObjects.forEach((o) => o.layers.disable(1));
  const px = (x, y) => {
    // readRenderTargetPixels is bottom-up; convert CSS-top-down coords.
    const gx = Math.round(x);
    const gy = H - 1 - Math.round(y);
    if (gx < 0 || gy < 0 || gx >= W || gy >= H) return null;
    const i = (gy * W + gx) * 4;
    return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
  };
  const out = [];
  for (const label of labels) {
    for (const dr of label.digitRects) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, count = 0;
      const x0 = Math.max(0, Math.floor(dr.x));
      const x1 = Math.min(current.w - 1, Math.ceil(dr.x + dr.w));
      const y0 = Math.max(0, Math.floor(dr.y));
      const y1 = Math.min(current.h - 1, Math.ceil(dr.y + dr.h));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const p = px(x, y);
          if (!p || p[3] < 40) continue;
          const isInk = p[0] < 110 && p[1] < 130 && p[2] < 130; // atlas digits: INK #173f45 (+AA edges)
          const isWhite = p[0] > 225 && p[1] > 225 && p[2] > 225; // legacy sprite digits: white
          if (current.mode === 'atlas' ? isInk : isWhite) {
            count += 1;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (count > 0) {
        out.push({ id: label.id, digitPxMeasured: maxY - minY + 1, digitPxWidth: maxX - minX + 1, pixels: count });
      } else {
        out.push({ id: label.id, digitPxMeasured: null, pixels: 0 });
      }
    }
  }
  return out;
}

function measureAnchorDots(labels) {
  const alternates = labels.filter((label) => label.leader?.alternateAnchor && !label.leader.offscreen);
  const empty = { expected: alternates.length, measured: 0, coverage: alternates.length ? 0 : 1, dots: [] };
  const batch = board.fortBatch.labelBatch;
  if (current.mode !== 'atlas' || !batch || !alternates.length) return empty;
  const W = Math.round(current.w);
  const H = Math.round(current.h);
  if (!rt || rt.width !== W || rt.height !== H) {
    if (rt) rt.dispose();
    rt = new THREE.WebGLRenderTarget(W, H);
    rt.texture.colorSpace = THREE.SRGBColorSpace;
  }
  const mesh = batch.mesh;
  mesh.layers.enable(1);
  const prevBackground = scene.background;
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const previousKindFilter = batch.material.uniforms.uKindFilter.value;
  scene.background = null;
  renderer.setClearColor(0x000000, 0);
  camera.layers.set(1);
  batch.material.uniforms.uKindFilter.value = 3;
  const buf = new Uint8Array(W * H * 4);
  try {
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  } finally {
    renderer.setRenderTarget(null);
    batch.material.uniforms.uKindFilter.value = previousKindFilter;
    camera.layers.set(0);
    renderer.setClearColor(prevClear, prevAlpha);
    scene.background = prevBackground;
    mesh.layers.disable(1);
  }
  const px = (x, y) => {
    const gx = Math.round(x);
    const gy = H - 1 - Math.round(y);
    if (gx < 0 || gy < 0 || gx >= W || gy >= H) return null;
    const i = (gy * W + gx) * 4;
    return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
  };
  const dots = alternates.map((label) => {
    const expected = label.leader.end;
    let count = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let sumX = 0, sumY = 0;
    const radius = 12;
    for (let y = Math.max(0, Math.floor(expected.y - radius)); y <= Math.min(H - 1, Math.ceil(expected.y + radius)); y += 1) {
      for (let x = Math.max(0, Math.floor(expected.x - radius)); x <= Math.min(W - 1, Math.ceil(expected.x + radius)); x += 1) {
        const p = px(x, y);
        if (!p || p[3] < 40) continue;
        // LEADER_INK #7c4f3d and its antialiased edges; white halo is excluded.
        const isDotInk = p[0] >= 70 && p[0] <= 170 && p[1] >= 35 && p[1] <= 140
          && p[2] >= 25 && p[2] <= 120 && p[0] > p[1] + 10 && p[1] >= p[2] - 10;
        if (!isDotInk) continue;
        count += 1;
        sumX += x; sumY += y;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    const center = count ? { x: sumX / count, y: sumY / count } : null;
    return {
      id: label.id,
      source: label.leader.anchorSource,
      expected,
      pixels: count,
      measured: count > 0,
      width: count ? maxX - minX + 1 : null,
      height: count ? maxY - minY + 1 : null,
      center,
      centerDeltaPx: center ? Math.hypot(center.x - expected.x, center.y - expected.y) : null,
    };
  });
  const measuredDots = dots.filter((dot) => dot.measured);
  const measured = measuredDots.length;
  const deltas = dots.map((dot) => dot.centerDeltaPx).filter((value) => value != null);
  return {
    expected: dots.length,
    measured,
    coverage: dots.length ? measured / dots.length : 1,
    minWidthPx: measuredDots.length ? Math.min(...measuredDots.map((dot) => dot.width)) : null,
    maxWidthPx: measuredDots.length ? Math.max(...measuredDots.map((dot) => dot.width)) : null,
    minHeightPx: measuredDots.length ? Math.min(...measuredDots.map((dot) => dot.height)) : null,
    maxHeightPx: measuredDots.length ? Math.max(...measuredDots.map((dot) => dot.height)) : null,
    maxCenterDeltaPx: deltas.length ? Math.max(...deltas) : null,
    kindFilter: 3,
    dots,
  };
}

// --- Readability measurement (P0: "de aantallen zijn zeer onduidelijk leesbaar") ---
// Acceptance baseline: docs/research/readable-numbers.md — W3C SC1.4.3/G18 (S1/S2,
// contrast incl. images of text and immediate-background halo/shading), Apple HIG
// Typography/Accessibility (S3/S4, weight/contrast, enlargement toward 200%),
// tabular figures (S5/S6, fixed digit widths). Stricter product targets: >=24 CSS px
// ACTUAL rasterized glyph height, opaque warm-white rounded plate behind the number
// group, no inter-digit gap, contrast >=7:1 where achievable and never <4.5:1.
// INK #173f45 on HALO #fffaf0 calculates to 11.01:1 by the WCAG formula; everything
// below measures ACTUAL rendered pixels from readRenderTargetPixels, not constants.

function srgbLuminance(r, g, b) {
  const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function wcagContrast(l1, l2) {
  if (l1 == null || l2 == null) return null;
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// Pixel classes for label readback. Thresholds deliberately exclude antialiased
// blend pixels from both pure classes so class means describe real ink/plate pixels.
// Ink requires near-opaque alpha: semi-transparent dark texels (e.g. plate edges)
// must never pollute glyph measurements.
function classifyLabelPixel(r, g, b, a) {
  if (a < 40) return 'transparent';
  if (a >= 100 && r < 110 && g < 130 && b < 140) return 'ink';   // INK #173f45 (23,63,69) + dark AA
  if (r > 225 && g > 215 && b > 195) return 'warm';  // HALO #fffaf0 (255,250,240) plate/halo
  return 'other';                                     // owner colors, biome, AA blends, plate edge
}

function rectStats(buf, W, H, rect) {
  const stats = {
    ink: { count: 0, lum: 0, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
    warm: { count: 0, lum: 0 },
    other: { count: 0, lum: 0 },
  };
  const x0 = Math.max(0, Math.floor(rect.x));
  const x1 = Math.min(W - 1, Math.ceil(rect.x + rect.w));
  const y0 = Math.max(0, Math.floor(rect.y));
  const y1 = Math.min(H - 1, Math.ceil(rect.y + rect.h));
  for (let y = y0; y <= y1; y += 1) {
    const gy = H - 1 - y; // readRenderTargetPixels is bottom-up; rects are CSS top-down
    for (let x = x0; x <= x1; x += 1) {
      const i = (gy * W + x) * 4;
      const cls = classifyLabelPixel(buf[i], buf[i + 1], buf[i + 2], buf[i + 3]);
      if (cls === 'transparent') continue;
      const lum = srgbLuminance(buf[i], buf[i + 1], buf[i + 2]);
      const s = stats[cls];
      s.count += 1;
      s.lum += lum;
      if (cls === 'ink') {
        if (x < s.minX) s.minX = x;
        if (x > s.maxX) s.maxX = x;
        if (y < s.minY) s.minY = y;
        if (y > s.maxY) s.maxY = y;
      }
    }
  }
  return stats;
}

const meanLum = (s) => (s.count ? s.lum / s.count : null);

// Two real render passes at CSS size: (A) label quads only on transparency —
// isolates digit ink, plate/halo and chip pixels; (B) the full composited scene —
// measures digit contrast against whatever biome/fort pixels are actually behind.
function measureReadability(labels) {
  const W = Math.round(current.w);
  const H = Math.round(current.h);
  if (!rt || rt.width !== W || rt.height !== H) {
    if (rt) rt.dispose();
    rt = new THREE.WebGLRenderTarget(W, H);
    rt.texture.colorSpace = THREE.SRGBColorSpace;
  }
  const batch = current.mode === 'atlas' ? board.fortBatch.labelBatch : null;
  if (!batch) return { available: false, reason: 'atlas mode required' };
  const mesh = batch.mesh;
  const kindUniform = batch.material.uniforms.uKindFilter;
  const prevBackground = scene.background;
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const previousKindFilter = kindUniform.value;
  const bufA = new Uint8Array(W * H * 4);
  const bufB = new Uint8Array(W * H * 4);
  mesh.layers.enable(1);
  try {
    // Pass A: labels only (kind 0 = chip + digits + plate; leaders/dots/arrows excluded).
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    camera.layers.set(1);
    kindUniform.value = 0;
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, bufA);
    // Pass B: full composited scene at CSS size, labels included (layer 0).
    kindUniform.value = previousKindFilter;
    camera.layers.set(0);
    scene.background = prevBackground;
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(rt, 0, 0, W, H, bufB);
  } finally {
    renderer.setRenderTarget(null);
    kindUniform.value = previousKindFilter;
    camera.layers.set(0);
    renderer.setClearColor(prevClear, prevAlpha);
    scene.background = prevBackground;
    mesh.layers.disable(1);
  }
  const ownerColors = {
    player: [25, 184, 208], enemy: [253, 109, 92], enemy2: [135, 102, 224],
    enemy3: [255, 208, 49], neutral: [130, 151, 146],
  };
  const perLabel = [];
  for (const label of labels) {
    const digitRects = label.digitRects || [];
    if (!digitRects.length) continue;
    const layout = batch.layout.get(label.id);
    const owner = layout?.entry?.owner || null;
    const minX = Math.min(...digitRects.map((r) => r.x));
    const minY = Math.min(...digitRects.map((r) => r.y));
    const maxX = Math.max(...digitRects.map((r) => r.x + r.w));
    const maxY = Math.max(...digitRects.map((r) => r.y + r.h));
    const numberRect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    const statsA = rectStats(bufA, W, H, numberRect);
    const expanded = { x: numberRect.x - 4, y: numberRect.y - 4, w: numberRect.w + 8, h: numberRect.h + 8 };
    const statsB = rectStats(bufB, W, H, expanded);
    const digits = digitRects.map((dr) => {
      const s = rectStats(bufA, W, H, dr);
      const ink = s.ink;
      return {
        capPx: ink.count ? ink.maxY - ink.minY + 1 : null,
        widthPx: ink.count ? ink.maxX - ink.minX + 1 : null,
        inkPixels: ink.count,
        inkBBox: ink.count ? { minX: ink.minX, maxX: ink.maxX, minY: ink.minY, maxY: ink.maxY } : null,
      };
    });
    let interDigitGapPx = null;
    let layoutGapPx = null;
    if (digits.length > 1) {
      const sorted = [...digits].sort((a, b) => (a.inkBBox?.minX ?? 0) - (b.inkBBox?.minX ?? 0));
      const gaps = [];
      for (let i = 1; i < sorted.length; i += 1) {
        const a = sorted[i - 1].inkBBox;
        const b = sorted[i].inkBBox;
        if (a && b) gaps.push(b.minX - a.maxX - 1);
      }
      interDigitGapPx = gaps.length ? Math.max(...gaps) : null;
      // Structural layout gap: distance between adjacent digit QUAD rects (from
      // measure()). The product target "no inter-digit gap" is asserted on this
      // layout value; ink-to-ink distance above is reported as typographic data
      // (tabular side bearings, S5/S6) and never hidden.
      const rects = [...digitRects].sort((a, b) => a.x - b.x);
      const layoutGaps = [];
      for (let i = 1; i < rects.length; i += 1) layoutGaps.push(rects[i].x - (rects[i - 1].x + rects[i - 1].w));
      layoutGapPx = layoutGaps.length ? Math.max(...layoutGaps.map((g) => Math.abs(g))) : null;
    }
    // Plate coverage normalized to the plate's vertical band (central 80% of the
    // number rect; the plate intentionally spans 76/96 = 79% of tile height), so
    // the metric is comparable before (halo only) and after (opaque plate).
    const bandH = numberRect.h * 0.8;
    const bandRect = { x: numberRect.x, y: numberRect.y + (numberRect.h - bandH) / 2, w: numberRect.w, h: bandH };
    const bandStats = rectStats(bufA, W, H, bandRect);
    const plateBandCoverage = bandStats.warm.count / Math.max(1, bandRect.w * bandRect.h);
    const inkLumA = meanLum(statsA.ink);
    const warmLumA = meanLum(statsA.warm);
    const inkLumB = meanLum(statsB.ink);
    const warmLumB = meanLum(statsB.warm);
    const otherLumB = meanLum(statsB.other);
    const areaA = Math.max(1, numberRect.w * numberRect.h);
    // Chip rect: the label rect left of the first digit quad.
    const chipRect = { x: label.rect.x, y: label.rect.y, w: Math.max(0, minX - label.rect.x), h: label.rect.h };
    const chipStats = rectStats(bufA, W, H, chipRect);
    let ownerColorFraction = null;
    let iconPixels = 0;
    let chipShapeHash = null;
    let chipShapeProfile = null;
    if (owner && chipRect.w > 2 && chipRect.h > 2) {
      const [or, og, ob] = ownerColors[owner] || ownerColors.neutral;
      // Position-independent relative sampling grid: same owner must produce the
      // same signature regardless of where the label was placed on screen.
      const NX = 24;
      const NY = 24;
      const BANDS = 8;
      const bandOwner = new Array(BANDS).fill(0);
      const bandTotal = new Array(BANDS).fill(0);
      let ownerCount = 0;
      let shape = '';
      for (let iy = 0; iy < NY; iy += 1) {
        const y = Math.round(chipRect.y + ((iy + 0.5) / NY) * chipRect.h);
        const gy = H - 1 - y;
        const band = Math.min(BANDS - 1, Math.floor((iy / NY) * BANDS));
        for (let ix = 0; ix < NX; ix += 1) {
          const x = Math.round(chipRect.x + ((ix + 0.5) / NX) * chipRect.w);
          if (x < 0 || y < 0 || x >= W || y >= H) { shape += '?'; continue; }
          const i = (gy * W + x) * 4;
          const r = bufA[i]; const g = bufA[i + 1]; const b = bufA[i + 2]; const a = bufA[i + 3];
          const cls = classifyLabelPixel(r, g, b, a);
          shape += cls === 'transparent' ? '.' : cls === 'ink' ? 'i' : cls === 'warm' ? 'w' : 'o';
          bandTotal[band] += 1;
          const isOwner = a >= 40 && Math.abs(r - or) + Math.abs(g - og) + Math.abs(b - ob) < 140;
          if (isOwner) { ownerCount += 1; bandOwner[band] += 1; }
          // Icon pixels: ink or warm samples in the chip interior (relative margin).
          if ((cls === 'ink' || cls === 'warm') && ix > 2 && ix < NX - 3 && iy > 2 && iy < NY - 3) iconPixels += 1;
        }
      }
      ownerColorFraction = ownerCount / (NX * NY);
      chipShapeProfile = bandOwner.map((count, index) => (bandTotal[index] ? count / bandTotal[index] : 0));
      let hash = 0;
      for (let i = 0; i < shape.length; i += 1) hash = ((hash * 31 + shape.charCodeAt(i)) >>> 0);
      chipShapeHash = hash.toString(16);
    }
    perLabel.push({
      id: label.id,
      owner,
      troops: layout?.entry?.troops ?? null,
      digitCount: digits.length,
      digits,
      digitCapPxMin: digits.reduce((m, d) => (d.capPx == null ? m : Math.min(m, d.capPx)), Infinity),
      interDigitGapPx,
      layoutGapPx,
      plateBandCoverage,
      numberRect,
      plateCoverage: statsA.warm.count / areaA,
      inkFraction: statsA.ink.count / areaA,
      contrastInkVsWarm: wcagContrast(inkLumA, warmLumA),
      contrastInkVsBackground: wcagContrast(inkLumB, otherLumB),
      contrastInkVsWarmComposited: wcagContrast(inkLumB, warmLumB),
      compositedWarmFraction: statsB.warm.count / Math.max(1, expanded.w * expanded.h),
      compositedOtherFraction: statsB.other.count / Math.max(1, expanded.w * expanded.h),
      chip: { rect: chipRect, ownerColorFraction, iconPixels, shapeHash: chipShapeHash, shapeProfile: chipShapeProfile },
      digitPxPredicted: label.digitPxPredicted ?? null,
    });
  }
  const minOf = (read) => {
    const values = perLabel.map(read).filter((v) => v != null && Number.isFinite(v));
    return values.length ? Math.min(...values) : null;
  };
  const maxOf = (read) => {
    const values = perLabel.map(read).filter((v) => v != null && Number.isFinite(v));
    return values.length ? Math.max(...values) : null;
  };
  const capValues = perLabel.flatMap((l) => l.digits.map((d) => d.capPx)).filter((v) => v != null);
  const shapeHashes = new Set(perLabel.map((l) => l.chip.shapeHash).filter(Boolean));
  const summary = {
    available: true,
    labelsMeasured: perLabel.length,
    digitCapPxMin: capValues.length ? Math.min(...capValues) : null,
    digitCapPxMax: capValues.length ? Math.max(...capValues) : null,
    digitPxPredictedMin: minOf((l) => l.digitPxPredicted),
    interDigitGapPxMax: maxOf((l) => l.interDigitGapPx),
    layoutGapPxMax: maxOf((l) => l.layoutGapPx),
    plateCoverageMin: minOf((l) => l.plateCoverage),
    plateBandCoverageMin: minOf((l) => l.plateBandCoverage),
    contrastInkVsWarmMin: minOf((l) => l.contrastInkVsWarm),
    contrastInkVsBackgroundMin: minOf((l) => l.contrastInkVsBackground),
    contrastInkVsWarmCompositedMin: minOf((l) => l.contrastInkVsWarmComposited),
    compositedWarmFractionMin: minOf((l) => l.compositedWarmFraction),
    chipOwnerColorFractionMin: minOf((l) => l.chip.ownerColorFraction),
    chipIconPixelsMin: minOf((l) => l.chip.iconPixels),
    chipDistinctShapeHashes: shapeHashes.size,
    targetDigitPx: (typeof batch._targetDigitPxNow === 'function' ? batch._targetDigitPxNow() : batch.targetDigitPx),
    fitClamped: batch.fitClamped,
    quadH: batch.quadH,
  };
  return { available: true, summary, labels: perLabel };
}

// Actual font metrics from the REAL bundled variable font (canvas measureText).
// Used to design/verify atlas cell widths (tabular figures, S5/S6) and cap height.
function measureFontMetrics() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  const sizes = {};
  for (const size of [60, 66, 72, 76, 80, 84, 88, 92, 96]) {
    ctx.font = `800 ${size}px "Bricolage Grotesque Variable", "Manrope Variable", sans-serif`;
    const digits = {};
    for (let d = 0; d <= 9; d += 1) {
      const m = ctx.measureText(String(d));
      digits[d] = {
        advance: m.width,
        ascent: m.actualBoundingBoxAscent,
        descent: m.actualBoundingBoxDescent,
        left: m.actualBoundingBoxLeft,
        right: m.actualBoundingBoxRight,
      };
    }
    const max = ctx.measureText('MAX');
    sizes[size] = {
      digits,
      MAX: { advance: max.width, ascent: max.actualBoundingBoxAscent, descent: max.actualBoundingBoxDescent },
      tabular: new Set(Object.values(digits).map((d) => d.advance.toFixed(3))).size === 1,
    };
  }
  return {
    fontLoaded: document.fonts.check('800 60px "Bricolage Grotesque Variable"'),
    sizes,
  };
}

// Synthetic gallery through the REAL LabelBatch.sync + atlas + shader path:
// every owner x {1-digit, 2-digit, MAX} so pixel evidence covers all cases.
function runReadabilityGallery(options = {}) {
  if (options.config) build(options.config);
  const fb = board.fortBatch;
  const batch = fb.labelBatch;
  if (!batch) return { error: 'atlas mode required' };
  const owners = options.owners || ['player', 'enemy', 'enemy2', 'enemy3', 'neutral'];
  const values = options.values || [5, 42, 150]; // 1-digit, 2-digit, MAX (capAt 99)
  const colSpacing = options.colSpacing ?? 5.5;
  const rowSpacing = options.rowSpacing ?? 3.4;
  const entries = [];
  let i = 0;
  for (const owner of owners) {
    for (const troops of values) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = (col - 1) * colSpacing;
      const z = (row - (Math.ceil(owners.length * values.length / 3) - 1) / 2) * rowSpacing;
      const anchorY = 2.2;
      entries.push({
        id: `g-${owner}-${troops}`, x, z, anchorY, troops, owner, visible: true,
        obstacle: { min: [x - 0.9, 0, z - 0.9], max: [x + 0.9, anchorY - 0.9, z + 0.9] },
      });
      i += 1;
    }
  }
  batch.sync([]); // release slots held by the real level before acquiring gallery ids
  batch.sync(entries);
  batch.sync(entries); // second pass: all slots free now, every gallery label acquires
  render();
  const labels = labelRects();
  const readability = measureReadability(labels);
  const info = batch.debugInfo();
  return {
    entries: entries.map((e) => ({ id: e.id, owner: e.owner, troops: e.troops })),
    viewport: { w: current.w, h: current.h },
    level: current.level,
    biome: board.biome?.id || null,
    sky: board.biome?.sky || null,
    readability,
    collision: info.collision,
    draws: measureDrawCalls(),
    labels,
  };
}

// Deterministic atlas-level evidence: hash each owner chip cell and count ink
// pixels per digit cell directly from the atlas canvas (no rasterization phase).
async function measureAtlasChipHashes() {
  const batch = board?.fortBatch?.labelBatch || new LabelBatch(new THREE.Group(), { capacity: 4 });
  const ctx = batch.canvas.getContext('2d');
  const owners = ['player', 'enemy', 'enemy2', 'enemy3', 'neutral'];
  const chipHashes = {};
  for (let i = 0; i < owners.length; i += 1) {
    const data = ctx.getImageData(i * CHIP_W, 0, CHIP_W, TILE_H).data;
    const digest = await crypto.subtle.digest('SHA-256', data);
    chipHashes[owners[i]] = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const digitInkPixels = {};
  for (let d = 0; d <= 9; d += 1) {
    const data = ctx.getImageData(d * DIGIT_W, TILE_H, DIGIT_W, TILE_H).data;
    let ink = 0;
    for (let p = 0; p < data.length; p += 4) {
      if (data[p + 3] >= 40 && data[p] < 110 && data[p + 1] < 130 && data[p + 2] < 140) ink += 1;
    }
    digitInkPixels[d] = ink;
  }
  return { chipHashes, distinctChipHashes: new Set(Object.values(chipHashes)).size, digitInkPixels };
}

// Locale evidence: the label atlas is built from digits + capLabel only. Build the
// real atlas under each locale and hash the actual pixels; identical hashes prove
// NL/FR/DE/EN labels do not differ (cap 'MAX' is language-independent).
async function runLocaleAtlasHashes() {
  const { setLocale, getLocale } = await import('../src/ui/i18n.js');
  const parent = new THREE.Group();
  const results = {};
  for (const locale of ['nl', 'fr', 'de', 'en']) {
    setLocale(locale);
    const batch = new LabelBatch(parent, { capacity: 4 });
    const data = batch.canvas.getContext('2d').getImageData(0, 0, batch.canvas.width, batch.canvas.height).data;
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    results[locale] = { hash, capLabel: batch.capLabel, bytes: data.length };
    batch.dispose();
  }
  const hashes = new Set(Object.values(results).map((r) => r.hash));
  return { results, identicalAcrossLocales: hashes.size === 1, localeAfter: getLocale() };
}

// Workload measured separately from FPS: CPU sync cost (cold + warm), draw calls,
// quads and triangles are workload counters; measureFps() is a separate observed
// frame-delivery number on this machine only — never a device claim.
function measureWorkload(options = {}) {
  const iterations = options.iterations ?? 30;
  const fb = board.fortBatch;
  const batch = fb.labelBatch;
  if (!batch) return { error: 'atlas mode required' };
  const labelSyncMs = [];
  const original = batch.sync.bind(batch);
  batch.sync = (entries) => {
    const t0 = performance.now();
    original(entries);
    labelSyncMs.push(performance.now() - t0);
  };
  const boardUpdateMs = [];
  const fortSyncMs = [];
  const originalFortSync = fb.sync.bind(fb);
  fb.sync = (...args) => {
    const t0 = performance.now();
    originalFortSync(...args);
    fortSyncMs.push(performance.now() - t0);
  };
  try {
    // Cold: invalidate the placement + anchor caches, then time one full board update.
    batch._screenCache = null;
    if (typeof fb.clearAnchorCache === 'function') fb.clearAnchorCache();
    const heapBefore = performance.memory?.usedJSHeapSize ?? null;
    let t0 = performance.now();
    board.update(1 / 60, 200, game, {});
    const coldBoardMs = performance.now() - t0;
    const coldLabelMs = labelSyncMs[labelSyncMs.length - 1] ?? null;
    const coldFortMs = fortSyncMs[fortSyncMs.length - 1] ?? null;
    const anchorStatsCold = typeof fb.anchorStats === 'function' ? fb.anchorStats() : null;
    for (let i = 0; i < iterations; i += 1) {
      // options.movingCamera forces anchor-cache misses every frame (worst-case
      // steady-state recompute cost), measured separately from the static hit path.
      if (options.movingCamera && board.rotateBy) board.rotateBy(0.02, 0.005);
      t0 = performance.now();
      board.update(1 / 60, 201 + i / 60, game, {});
      boardUpdateMs.push(performance.now() - t0);
    }
    const heapAfter = performance.memory?.usedJSHeapSize ?? null;
    const anchorStatsWarm = typeof fb.anchorStats === 'function' ? fb.anchorStats() : null;
    const warm = labelSyncMs.slice(1);
    const warmFort = fortSyncMs.slice(1);
    const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    const draws = measureDrawCalls();
    const info = batch.debugInfo();
    return {
      iterations,
      coldBoardUpdateMs: coldBoardMs,
      coldLabelSyncMs: coldLabelMs,
      coldFortSyncMs: coldFortMs,
      warmBoardUpdateMsMean: mean(boardUpdateMs),
      warmBoardUpdateMsMax: boardUpdateMs.length ? Math.max(...boardUpdateMs) : null,
      warmLabelSyncMsMean: mean(warm),
      warmLabelSyncMsMax: warm.length ? Math.max(...warm) : null,
      warmFortSyncMsMean: mean(warmFort),
      warmFortSyncMsMax: warmFort.length ? Math.max(...warmFort) : null,
      // Heap delta over the warm iterations: GC-noisy ESTIMATE of steady-state
      // allocation rate, labeled as such (not a precise allocation profiler).
      heapDeltaBytes: heapBefore != null && heapAfter != null ? heapAfter - heapBefore : null,
      heapDeltaBytesPerSync: heapBefore != null && heapAfter != null ? (heapAfter - heapBefore) / iterations : null,
      anchorStatsCold,
      anchorStatsWarm,
      draws,
      quads: info.quads,
      labels: info.labels,
      cacheStats: info.cacheStats,
    };
  } finally {
    batch.sync = original;
    fb.sync = originalFortSync;
  }
}

async function measureFps(options = {}) {
  const frames = options.frames ?? 90;
  return await new Promise((resolve) => {
    let count = 0;
    const start = performance.now();
    const tick = () => {
      board.update(1 / 60, 300 + count / 60, game, {});
      render();
      count += 1;
      const elapsed = performance.now() - start;
      if (count >= frames) {
        resolve({ frames: count, wallMs: elapsed, fps: count / (elapsed / 1000), note: 'observed on this machine only; not a device claim' });
      } else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function renderForMeasurement() {
  renderer.info.reset();
  if (current.postfx && postFX) {
    postFX.enabled = true;
    postFX.render(0.016);
  } else renderer.render(scene, camera);
}function measureDrawCalls() {
  renderForMeasurement();
  const calls = renderer.info.render.calls;
  const triangles = renderer.info.render.triangles;
  board.fortBatch.group.visible = false;
  renderForMeasurement();
  const callsWithoutForts = renderer.info.render.calls;
  board.fortBatch.group.visible = true;
  const labelObjects = [];
  if (current.mode === 'atlas' && board.fortBatch.labelBatch) labelObjects.push(board.fortBatch.labelBatch.mesh);
  else board.fortBatch.states.forEach((state) => { if (state.sprite) labelObjects.push(state.sprite); });
  const visibility = labelObjects.map((object) => object.visible);
  labelObjects.forEach((object) => { object.visible = false; });
  renderForMeasurement();
  const callsWithoutLabels = renderer.info.render.calls;
  labelObjects.forEach((object, index) => { object.visible = visibility[index]; });
  renderForMeasurement();
  return {
    calls, triangles, callsWithoutForts, callsWithoutLabels,
    fortBatchCalls: calls - callsWithoutForts,
    labelCalls: calls - callsWithoutLabels,
    labelObjects: labelObjects.length,
    pixelRatio: renderer.getPixelRatio(),
    postfx: Boolean(current.postfx && postFX),
  };
}

function measureCurrent(options = {}) {
  if (!board) return { error: 'no board built' };
  // Allow the exposed board handle to be resized/orbited/zoomed between calls.
  current.w = board.width;
  current.h = board.height;
  current.zoom = board.rig?.zoom ?? current.zoom ?? 1;
  const labels = labelRects();
  const occlusion = measureOcclusion(labels);
  const pixels = measurePixels(labels);
  const anchorDots = measureAnchorDots(labels);
  const draws = measureDrawCalls();
  const digitMeasured = pixels.map((p) => p.digitPxMeasured).filter((v) => v != null);
  const expectedDigitCount = labels.reduce((count, label) => count + label.digitRects.length, 0);
  const measuredDigitCount = pixels.filter((p) => p.digitPxMeasured != null).length;
  const outsideViewport = labels.filter((label) => {
    const r = label.rect;
    return r.x < 0 || r.y < 0 || r.x + r.w > current.w || r.y + r.h > current.h;
  }).map((label) => label.id);
  const info = board.fortBatch.labelBatch ? board.fortBatch.labelBatch.debugInfo() : null;
  const leaderDetail = leaderDiagnostics(labels, options.leaderEvidence === true);
  leaderDetail.summary.dotPixels = anchorDots;
  const readability = options.readability ? measureReadability(labels) : null;
  const safe = info?.collision?.safeInsets || { left: 0, right: 0, top: 0, bottom: 0 };
  const outsideSafeViewport = labels.filter((label) => {
    const r = label.rect;
    return r.x < safe.left || r.y < safe.top || r.x + r.w > current.w - safe.right || r.y + r.h > current.h - safe.bottom;
  }).map((label) => label.id);
  const layouts = board.fortBatch.labelBatch ? [...board.fortBatch.labelBatch.layout.values()] : [];
  const maxScreenDisplacement = labels.reduce((max, label) => {
    if (!label.anchorScreen || !label.placement) return max;
    return Math.max(max, Math.hypot(label.rect.x + label.rect.w / 2 - label.anchorScreen.x, label.rect.y + label.rect.h - label.anchorScreen.y));
  }, 0);
  const labelExtents = layouts.length ? {
    anchorY: Math.max(...layouts.map((l) => l.bottomY)),
    halfW: Math.max(...layouts.map((l) => l.width / 2)),
    viewH: Math.max(...layouts.map((l) => l.quadH / 2)),
    maxStagger: Math.max(...layouts.map((l) => l.stagger)),
    maxScreenDisplacement,
    fit: board.fortBatch.labelBatch.getCameraFitExtents?.() || null,
  } : null;
  const maxOcclusion = (key) => occlusion.reduce((acc, o) => Math.max(acc, o[key]), 0);
  const strictLabelsWithAnyOverlap = occlusion.filter((o) => Math.max(o.overlapFlag, o.overlapPole, o.overlapHabitat, o.overlapLabelMax) > 0).length;
  const summary = {
    mode: current.mode,
    tier: current.tier,
    viewport: `${current.w}x${current.h}`,
    level: current.level,
    zoom: current.zoom ?? 1,
    draws,
    labelCount: labels.length,
    expectedDigitCount,
    measuredDigitCount,
    digitMeasurementCoverage: expectedDigitCount ? measuredDigitCount / expectedDigitCount : 0,
    placement: current.placement || (current.mode === 'atlas' ? 'screen' : 'sprites'),
    outsideViewport,
    outsideSafeViewport,
    offscreenAnchors: info?.collision?.offscreenAnchors || [],
    indicatorCount: info?.collision?.indicatorCount || 0,
    strictAABB: {
      unresolved: strictLabelsWithAnyOverlap,
      labelOverlapMax: maxOcclusion('overlapLabelMax'),
      obstacleOverlapMax: Math.max(maxOcclusion('overlapFlag'), maxOcclusion('overlapPole'), maxOcclusion('overlapHabitat')),
    },
    cache: info?.cacheStats || null,
    digitPxPredictedMin: Math.min(...labels.map((l) => l.digitPxPredicted ?? Infinity)),
    digitPxMeasuredMin: digitMeasured.length ? Math.min(...digitMeasured) : null,
    digitPxMeasuredMax: digitMeasured.length ? Math.max(...digitMeasured) : null,
    occlusion: {
      // Own-fort contract and all-fort diagnostic are deliberately separate.
      ownFlagMax: maxOcclusion('ownOverlapFlag'),
      ownPoleMax: maxOcclusion('ownOverlapPole'),
      ownHabitatMax: maxOcclusion('ownOverlapHabitat'),
      allFlagMax: maxOcclusion('overlapFlag'),
      allPoleMax: maxOcclusion('overlapPole'),
      allHabitatMax: maxOcclusion('overlapHabitat'),
      // Legacy HUD fields retain the all-fort meaning; do not present them as
      // own-fort-only zeros in reports.
      flagMax: maxOcclusion('overlapFlag'),
      poleMax: maxOcclusion('overlapPole'),
      habitatMax: maxOcclusion('overlapHabitat'),
      labelMax: maxOcclusion('overlapLabelMax'),
      ownLabelsWithAnyOverlap: occlusion.filter((o) => Math.max(o.ownOverlapFlag, o.ownOverlapPole, o.ownOverlapHabitat, o.overlapLabelMax) > 0).length,
      labelsWithAnyOverlap: strictLabelsWithAnyOverlap,
      strictLabelsWithAnyOverlap,
      labelsWithAnyOverlapOver5pct: occlusion.filter((o) => Math.max(o.overlapFlag, o.overlapPole, o.overlapHabitat, o.overlapLabelMax) > 0.05).length,
    },
    leaders: leaderDetail.summary,
    anchorDots,
    readability: readability ? readability.summary : null,
    labelExtents,
    labelBatch: info,
    preciseAnchors: preciseAnchorStats(),
    flagTopY: FLAG_TOP_Y,
  };
  return { summary, labels, occlusion, pixels, anchorDots, leaders: leaderDetail, readability };
}

function updateHud(extra = '') {
  if (!current) return;
  let text = '';
  try {
    const m = measureCurrent();
    const s = m.summary;
    text = [
      `mode=${s.mode} tier=${s.tier} vp=${s.viewport} level=${s.level} zoom=${s.zoom}`,
      `draw calls=${s.draws.calls} (fortBatch=${s.draws.fortBatchCalls}, labels=${s.draws.labelCalls}) tris=${s.draws.triangles} dpr=${s.draws.pixelRatio}`,
      `labels=${s.labelCount} digitPx measured min=${s.digitPxMeasuredMin?.toFixed(1)} max=${s.digitPxMeasuredMax?.toFixed(1)} coverage=${s.digitMeasurementCoverage}`,
      `strict AABB unresolved=${s.strictAABB.unresolved} flag=${(s.occlusion.flagMax * 100).toFixed(1)}% habitat=${(s.occlusion.habitatMax * 100).toFixed(1)}% label=${(s.occlusion.labelMax * 100).toFixed(1)}%`,
      `outside=${s.outsideViewport.length} safeOutside=${s.outsideSafeViewport.length} offscreenAnchors=${s.offscreenAnchors.length} indicators=${s.indicatorCount}`,
      s.leaders?.available ? `leaders label=${s.leaders.labelConflictCount} crossFort=${s.leaders.crossFortConflictCount} terminal=${s.leaders.terminalConflictCount} leaderLeader=${s.leaders.leaderLeaderCrossingCount} alt=${s.leaders.alternateAnchorCount} dots=${s.leaders.dotQuadCount} mismatch=${JSON.stringify(s.leaders.mismatch)}` : 'leaders n/a (legacy sprites)',
      s.labelBatch ? `atlas quads=${s.labelBatch.quads} (leaders=${s.labelBatch.leaderQuads}) quadH=${s.labelBatch.quadH.toFixed(2)}w predictedDigitPx=${s.labelBatch.predictedDigitPx.toFixed(1)} cache=${s.cache?.hits || 0}/${s.cache?.misses || 0}` : `legacy sprites: measured label calls=${s.draws.labelCalls}`,
      `${environment().mode} proof`,
      extra,
    ].join('\n');
  } catch (e) {
    text = `measure error: ${e.message}`;
  }
  hud.textContent = text;
}

async function settleBoard() {
  if (!board || !game) return;
  for (let k = 0; k < 2; k++) {
    board.fitCamera();
    for (let i = 0; i < 3; i++) board.update(1 / 60, 30 + k + i / 60, game, {});
  }
  render();
}

async function runRegressions() {
  const results = { environment: environment(), configs: [], sequence: [] };
  const viewports = [{ w: 390, h: 844 }, { w: 1440, h: 900 }];
  const arms = [
    { arm: 'before-sprites', mode: 'sprites', placement: 'legacy' },
    { arm: 'before-atlas-legacy', mode: 'atlas', placement: 'legacy' },
    { arm: 'after-screen', mode: 'atlas', placement: 'screen' },
  ];
  for (const level of [7, 30]) for (const vp of viewports) for (const arm of arms) {
    const config = { ...arm, w: vp.w, h: vp.h, tier: 'medium', level, zoom: 1, cameraHook: true, dynamicViewport: true };
    try {
      build(config);
      await settleBoard();
      const detail = measureCurrent();
      results.configs.push({ config, summary: detail.summary, labels: detail.labels, occlusion: detail.occlusion, pixels: detail.pixels, leaders: detail.leaders });
    } catch (e) {
      results.configs.push({ config, error: String(e && e.stack || e) });
    }
  }
  for (const level of [7, 30]) {
    try {
      build({ w: 390, h: 844, tier: 'medium', level, mode: 'atlas', placement: 'screen', zoom: 1, cameraHook: true, dynamicViewport: true });
      await settleBoard();
      const snap = async (step) => {
        for (let i = 0; i < 3; i++) board.update(1 / 60, 40 + i / 60, game, {});
        render();
        const detail = measureCurrent();
        results.sequence.push({ level, step, summary: detail.summary, labels: detail.labels, occlusion: detail.occlusion, pixels: detail.pixels, leaders: detail.leaders });
      };
      await snap('initial-390');
      board.zoomBy(2); await snap('zoom-2');
      board.rotateBy(0.65, 0.18); await snap('orbit-after-zoom');
      board.zoomBy(0.275); await snap('zoom-0.55-after-orbit');
      renderer.setSize(1440, 900, false);
      canvas.style.width = '1440px'; canvas.style.height = '900px';
      board.resize(1440, 900); await snap('resize-desktop');
      renderer.setSize(390, 844, false);
      canvas.style.width = '390px'; canvas.style.height = '844px';
      board.resize(390, 844); await snap('resize-back-390');
    } catch (e) {
      results.sequence.push({ level, error: String(e && e.stack || e) });
    }
  }
  results.environment = environment();
  return results;
}

async function runAll() {
  const results = [];
  const viewports = [{ w: 390, h: 844 }, { w: 1440, h: 900 }];
  const tiers = ['high', 'medium', 'low'];
  for (const level of [7, 30, 12, 120]) {
    for (const vp of viewports) {
      for (const tier of tiers) {
        for (const mode of ['sprites', 'atlas']) {
          if (level === 120 && mode === 'sprites' && vp.w === 1440) continue; // keep runtime bounded
          try {
            build({ w: vp.w, h: vp.h, tier, level, mode, zoom: 1, placement: mode === 'atlas' ? 'screen' : 'legacy', dynamicViewport: true });
            const m = measureCurrent();
            results.push(m.summary);
          } catch (e) {
            results.push({ error: String(e && e.message || e), level, tier, mode, viewport: `${vp.w}x${vp.h}` });
          }
        }
      }
    }
  }
  // Zoomed phone gameplay (kids zoom in): atlas at zoom 2, medium tier.
  try {
    build({ w: 390, h: 844, tier: 'medium', level: 12, mode: 'atlas', zoom: 2, placement: 'screen', dynamicViewport: true });
    results.push(measureCurrent().summary);
    build({ w: 390, h: 844, tier: 'medium', level: 12, mode: 'sprites', zoom: 2, placement: 'legacy', dynamicViewport: true });
    results.push(measureCurrent().summary);
  } catch (e) {
    results.push({ error: String(e && e.message || e), note: 'zoom runs' });
  }
  // High tier WITH the postFX composer (what the real game runs on high):
  // measures the full pass chain cost on top of the scene draw calls.
  for (const vp of viewports) {
    for (const level of [7, 30, 12, 120]) {
      try {
        build({ w: vp.w, h: vp.h, tier: 'high', level, mode: 'atlas', zoom: 1, postfx: true, placement: 'screen', dynamicViewport: true });
        await ensurePostFX();
        postFX.setSize(vp.w, vp.h);
        results.push(measureCurrent().summary);
      } catch (e) {
        results.push({ error: String(e && e.message || e), note: `postfx ${vp.w} L${level}` });
      }
    }
  }
  return results;
}

async function runLeaderMatrix(options = {}) {
  const levels = options.levels || [7, 12, 30, 120];
  const viewports = options.viewports || [{ w: 390, h: 844 }, { w: 1440, h: 900 }];
  const tiers = options.tiers || ['medium'];
  const actions = options.actions || ['default', 'zoom-orbit', 'zoom-out', 'pan'];
  const output = {
    environment: environment(),
    options: { levels, viewports, tiers, actions, postfx: Boolean(options.postfx), preciseAnchors: Boolean(options.preciseAnchors), fortPreciseAnchors: options.fortPreciseAnchors !== false, includeLabels: Boolean(options.includeLabels), readability: Boolean(options.readability), readabilityTargetPx: options.readabilityTargetPx ?? null },
    frames: [],
    errors: [],
  };
  let elapsed = 100;
  for (const level of levels) for (const vp of viewports) for (const tier of tiers) {
    const config = {
      w: vp.w, h: vp.h, tier, level, mode: 'atlas', placement: 'screen', zoom: 1,
      cameraHook: true, dynamicViewport: true, postfx: Boolean(options.postfx), preciseAnchors: Boolean(options.preciseAnchors),
      fortPreciseAnchors: options.fortPreciseAnchors !== false,
    };
    try {
      build(config);
      if (options.postfx) {
        await ensurePostFX();
        postFX.setSize(vp.w, vp.h);
      }
      await settleBoard();
      for (const action of actions) {
        if (action === 'zoom-orbit') { board.zoomBy(2); board.rotateBy(0.65, 0.18); }
        else if (action === 'zoom-out') board.zoomBy(0.275);
        else if (action === 'pan') { board.panByScreen(vp.w * 0.42, vp.h * 0.36); board.rotateBy(-0.9, 0.28); }
        else if (action !== 'default') throw new Error(`unknown matrix action ${action}`);
        for (let i = 0; i < 3; i += 1) board.update(1 / 60, elapsed += 1 / 60, game, {});
        render();
        const detail = measureCurrent({ leaderEvidence: options.leaderEvidence === true, readability: options.readability === true });
        const s = detail.summary;
        const l = s.leaders;
        const issues = [];
        const expect = (condition, name) => { if (!condition) issues.push(name); };
        expect(s.labelCount === current.levelData.towers.length, 'label-count');
        expect(s.digitMeasurementCoverage === 1 && s.measuredDigitCount === s.expectedDigitCount, 'digit-coverage');
        expect(s.digitPxMeasuredMin != null && s.digitPxMeasuredMin >= 16, 'digit-under-16');
        expect(s.strictAABB.unresolved === 0, 'strict-label-aabb');
        expect(s.outsideViewport.length === 0, 'label-outside-viewport');
        expect(s.outsideSafeViewport.length === 0, 'label-outside-safe-area');
        expect(s.draws.labelCalls === 1, 'label-drawcall');
        if (tier === 'medium') expect(s.draws.calls <= 60, 'medium-over-60-calls');
        if (tier === 'low') expect(s.draws.calls <= 40, 'low-over-40-calls');
        expect(s.offscreenAnchors.length === s.indicatorCount, 'offscreen-indicator-count');
        if (l?.available) {
          expect(l.labelConflictCount === 0, 'leader-to-label');
          expect(l.crossFortConflictCount === 0, 'leader-to-cross-fort');
          expect(l.terminalConflictCount === 0, 'leader-terminal');
          expect(l.leaderLeaderCrossingCount === 0, 'leader-to-leader');
          expect(l.product.leaderUnresolved === 0, 'product-leader-unresolved');
          expect(Object.values(l.mismatch).every((value) => value === 0), 'product-proof-mismatch');
          expect(l.alternateDotMismatch === 0, 'alternate-dot-quad-mismatch');
          expect(l.dotPixels.coverage === 1, 'alternate-dot-pixels');
          expect(l.offscreenIndicatorMismatch.length === 0, 'offscreen-indicator-mismatch');
          expect(l.outsideViewport.length === 0, 'leader-outside-viewport');
          expect(l.outsidePlacementBounds.length === 0, 'leader-outside-placement-bounds');
        }
        // Readability acceptance (docs/research/readable-numbers.md): actual
        // rasterized glyph height >= target, contrast never below 4.5:1, no silent
        // fit clamping below target. Warnings report the stricter 7:1 target, inter-
        // digit gaps and plate coverage without failing the strict placement route.
        if (options.readability && s.readability?.available) {
          const r = s.readability;
          // Floor is the product target of 24 CSS px (docs/research/readable-numbers.md);
          // an explicit run override (e.g. 28 on small screens) raises it, never lowers it.
          const targetPx = Math.max(24, options.readabilityTargetPx ?? r.targetDigitPx ?? 24);
          expect(r.digitCapPxMin != null && r.digitCapPxMin >= targetPx, 'digit-under-target');
          expect(r.fitClamped !== true, 'digit-fit-clamped');
          if (r.contrastInkVsWarmMin != null) expect(r.contrastInkVsWarmMin >= 4.5, 'contrast-under-4.5');
          // "No inter-digit gap" is a LAYOUT property: adjacent digit quads must
          // touch. Ink-to-ink distance from tabular side bearings is reported as
          // data (interDigitGapPxMax), never asserted away or hidden.
          if (r.layoutGapPxMax != null) expect(r.layoutGapPxMax <= 0.5, 'inter-digit-layout-gap');
        }
        const warnings = [];
        if (options.readability && s.readability?.available) {
          const r = s.readability;
          if (r.contrastInkVsWarmMin != null && r.contrastInkVsWarmMin < 7) warnings.push('contrast-under-7');
          if ((r.plateBandCoverageMin ?? 1) < 0.5) warnings.push('plate-band-coverage-low');
        }
        let leaderDetail = detail.leaders;
        if (issues.length && options.evidenceIssues !== false) leaderDetail = leaderDiagnostics(detail.labels, true);
        const labelBatch = s.labelBatch ? {
          ...s.labelBatch,
          collision: { ...s.labelBatch.collision, leaderLeaderCrossingCases: undefined },
        } : null;
        const frame = {
          level, tier, action, postfx: Boolean(options.postfx), viewport: { w: vp.w, h: vp.h },
          camera: board.rig ? { ...board.rig } : null,
          quality: quality.getStats(),
          issues, warnings,
          summary: { ...s, labelBatch },
          pixels: detail.pixels,
          leaderCases: leaderDetail.labelCases || [],
          terminalCases: leaderDetail.terminalCases || [],
          crossingCases: leaderDetail.crossingCases || [],
          ...((issues.length || options.includeLabels) ? { labels: detail.labels, occlusion: detail.occlusion } : {}),
          ...(options.leaderEvidence === true || (issues.length && options.evidenceIssues !== false) ? { leaderEvidence: leaderDetail } : {}),
        };
        output.frames.push(frame);
      }
    } catch (error) {
      output.errors.push({ level, tier, viewport: vp, error: String(error && error.stack || error) });
    }
  }
  output.environment = environment();
  return output;
}

window.__PROOF__ = {
  ready: Promise.all([document.fonts.ready, buildInfoPromise]).then(([, info]) => { buildInfo = info; return true; }),
  runAll,
  runRegressions,
  runLeaderMatrix,
  environment,
  show(config) { build(config); return measureCurrent().summary; },
  measureCurrent,
  measureAnchorDots: () => measureAnchorDots(labelRects()),
  measureReadability: (options = {}) => measureReadability(labelRects()),
  measureFontMetrics,
  measureAtlasChipHashes,
  runReadabilityGallery,
  runLocaleAtlasHashes,
  measureWorkload,
  measureFps,
  leaderDiagnostics: (includeEvidence = false) => leaderDiagnostics(labelRects(), includeEvidence),
  fortUnionObstacles,
  setPreciseAnchorProvider,
  preciseAnchorStats,
  build,
  getBoard: () => board,
  getGame: () => game,
  getRenderer: () => renderer,
  getCamera: () => camera,
  getLabelBatch: () => board?.fortBatch?.labelBatch || null,
  ensurePostFX,
  refreshHud: updateHud,
  render,
};

build({ w: 390, h: 844, tier: 'medium', level: 12, mode: 'atlas', zoom: 1, placement: 'screen', dynamicViewport: true });
window.__PROOF__.ready.then(() => {
  build({ w: 390, h: 844, tier: 'medium', level: 12, mode: 'atlas', zoom: 1, placement: 'screen', dynamicViewport: true });
  errBox.textContent = '';
}).catch((e) => { errBox.textContent = String(e && e.stack || e); });
window.addEventListener('error', (e) => { errBox.textContent = String(e.message); });
