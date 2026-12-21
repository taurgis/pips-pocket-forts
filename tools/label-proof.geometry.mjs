// SPDX-License-Identifier: MIT
// Geometric feasibility classifier for leader-free label adjacency.
//
// For every real level, viewport and camera action this tool asks, per label:
// "could this label sit at its NATURAL position (directly above its anchor,
// zero displacement, hence no leader) without violating any strict gate?"
// It classifies the binding constraint(s) exactly like production placement
// does (same padding inflation, same bounds, same obstacle union), and computes
// the maximum label width that would make the natural position feasible
// (width-only analysis; vertical constraints are reported separately).
//
// A --sim-units="1:112,2:172,cap:268" override re-runs the classification with
// hypothetical compact-badge widths (atlas units on the TILE_H=96 basis) so a
// redesign can be sized BEFORE implementing it.
//
// Route: the real BoardScene (loadLevel -> rig/applyCamera -> fortBatch.sync),
// same harness as tools/label-proof.improve-ab.mjs. Node safe-area insets are
// zero (no DOM chrome); the browser matrix remains the authoritative gate
// evidence, this tool is for geometric classification and sizing.
//
// Usage:
//   node tools/label-proof.geometry.mjs [--levels=7,120] [--actions=default,zoom-out]
//       [--sim-units=1:112,2:172,cap:268] [--out=docs/reference/label-geometry.json]
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';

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
    getElementById: () => null,
  };
}
installDomStub();

const { LabelBatch } = await import('../src/render/board/LabelBatch.js');
let { LEVELS } = await import('../src/levels/index.js');
let levelsModulePath = null;
let levelsModuleMeta = null;
const levelsModuleArg = process.argv.find((a) => a.startsWith('--levels-module='));
if (levelsModuleArg) {
  levelsModulePath = levelsModuleArg.slice('--levels-module='.length);
  const mod = await import(levelsModulePath);
  LEVELS = mod.LEVELS || mod.MIXED_LEVELS || mod.default;
  levelsModuleMeta = mod.MIXED_CAMPAIGN_META || null;
}
let BoardScene = null;
let QUALITY_PRESETS = null;
if (!process.argv.includes('--fortbatch-only')) {
  ({ BoardScene } = await import('../src/render/board/BoardScene.js'));
  ({ QUALITY_PRESETS } = await import('../src/render/QualityManager.js'));
}

function mockEngine() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  return { scene, camera, setEnvironment() {} };
}

// Same helpers as LabelBatch's module-private ones (kept in sync by contract).
const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const inflate = (rect, amount) => ({
  x: rect.x - amount, y: rect.y - amount, w: rect.w + amount * 2, h: rect.h + amount * 2,
});
const pointInside = (p, w, h) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h;

const arg = (name, fallback) => {
  const found = process.argv.find((a) => a.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : fallback;
};
const fortbatchOnly = process.argv.includes('--fortbatch-only');
const onlyLevels = arg('levels', null);
const levels = LEVELS.filter((l) => !onlyLevels || onlyLevels.split(',').map(Number).includes(l.id));
const actionNames = arg('actions', 'default,zoom-out').split(',');
const simUnits = arg('sim-units', null);
const sim = simUnits ? Object.fromEntries(simUnits.split(',').map((pair) => {
  const [key, value] = pair.split(':');
  return [key, Number(value)];
})) : null;
const outPath = arg('out', sim ? 'docs/reference/label-geometry-sim.json' : 'docs/reference/label-geometry.json');

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
];
const actions = {
  default: (board) => { board.resetRig(); board.applyCamera(); },
  'zoom-out': (board) => { board.resetRig(); board.rig.zoom = 0.55; board.applyCamera(); },
  pan: (board) => {
    board.resetRig();
    board.rig.panX = (board.worldWidth / 2 + 1) * 0.6;
    board.rig.panZ = -(board.worldDepth / 2 + 1) * 0.4;
    board.applyCamera();
  },
  'zoom-orbit': (board) => {
    board.resetRig();
    board.rig.yaw += 0.5;
    board.rig.pitch = Math.min(1.32, board.rig.pitch + 0.25);
    board.rig.zoom = 0.55;
    board.applyCamera();
  },
};

const digitKey = (l) => (l.glyphs[0] === 'cap' ? 'cap' : String(l.glyphs.length));

function classifyFrame(board, viewport) {
  const batch = board.fortBatch.labelBatch;
  const camera = board.engine.camera;
  const W = viewport.width;
  const H = viewport.height;
  const layouts = [...batch.layout.values()];
  const measured = new Map(batch.measure(camera, W, H).labels.map((l) => [l.id, l]));
  const pxX = LabelBatch.pxPerWorldX(camera, W) || LabelBatch.pxPerWorld(camera, H);
  const pad = batch.obstaclePadding;
  const gap = batch.labelGap;
  const { bounds } = batch._boundsFor(board, layouts);
  const project = batch._projector(camera, W, H);

  // Obstacle union, constructed exactly like _resolveScreenSpace.
  const obstacles = [];
  const seen = new Set();
  for (const l of layouts) {
    const boxes = Array.isArray(l.entry.obstacles) ? l.entry.obstacles : [l.entry.obstacle];
    for (const box of boxes) {
      if (!box) continue;
      const rect = batch._projectBox(box, project);
      if (!rect || !(rect.w >= 0) || !(rect.h >= 0)) continue;
      const key = `${l.entry.id}|${rect.x}|${rect.y}|${rect.w}|${rect.h}`;
      if (seen.has(key)) continue;
      seen.add(key);
      obstacles.push({ id: l.entry.id, rect });
    }
  }

  // Width per label (simulated override on the atlas-unit basis if requested).
  const widthOf = (l) => {
    if (!sim) return l.widthPx;
    const units = sim[digitKey(l)];
    if (!units) return l.widthPx;
    return l.quadH * (units / 96) * pxX;
  };

  const rows = layouts.map((l) => {
    const m = measured.get(l.entry.id);
    const w = widthOf(l);
    const h = l.heightPx;
    const ax = l.anchorScreen.x;
    const ay = l.anchorScreen.y;
    const natural = { x: ax - w / 2, y: ay - h, w, h };
    const offscreen = !pointInside(l.targetScreen, W, H) || !pointInside(l.anchorScreen, W, H);
    const inBounds = natural.x >= bounds.minX - 1e-9 && natural.y >= bounds.minY - 1e-9
      && natural.x + w <= bounds.maxX + 1e-9 && natural.y + h <= bounds.maxY + 1e-9;
    // Obstacle conflicts (padded exactly like _conflict).
    let ownObstacle = false;
    let crossObstacle = false;
    let ownVerticalGapPx = null; // label bottom to own obstacle top (positive = clear)
    let wMaxObstacle = Infinity; // max width clearing every vertically-overlapping obstacle
    const paddedNatural = inflate(natural, pad);
    for (const obstacle of obstacles) {
      const o = inflate(obstacle.rect, pad);
      const verticalOverlap = overlapArea({ x: 0, y: paddedNatural.y, w: 1, h: paddedNatural.h }, { x: 0, y: o.y, w: 1, h: o.h }) > 0;
      if (!verticalOverlap) continue;
      const hit = overlapArea(paddedNatural, o) > 0;
      if (obstacle.id === l.entry.id) {
        if (hit) ownObstacle = true;
        const gapPx = obstacle.rect.y - (natural.y + h);
        ownVerticalGapPx = ownVerticalGapPx === null ? gapPx : Math.min(ownVerticalGapPx, gapPx);
      } else if (hit) crossObstacle = true;
      // Width-only escape: anchor-centered shrink must clear this obstacle
      // horizontally on at least one side.
      const leftRoom = o.x - pad - ax; // obstacle left edge (unpadded) minus 2*pad minus anchor
      const rightRoom = ax - (obstacle.rect.x + obstacle.rect.w) - 2 * pad;
      const halfMax = Math.max(leftRoom, rightRoom);
      wMaxObstacle = Math.min(wMaxObstacle, halfMax <= 0 ? 0 : halfMax * 2);
    }
    return {
      id: l.entry.id, digits: digitKey(l), w, h, ax, ay, natural, offscreen, inBounds,
      ownObstacle, crossObstacle, ownVerticalGapPx, wMaxObstacle,
      leader: m?.leader ? { lengthPx: m.leader.lengthPx || 0, offscreen: Boolean(m.leader.offscreen), points: (m.leader.points || []).length } : null,
      placement: m ? { x: m.rect.x, y: m.rect.y, w: m.rect.w, h: m.rect.h } : null,
    };
  });

  // Label-label conflicts between natural rects + per-label width ceiling.
  for (const row of rows) {
    row.labelLabel = false;
    row.wMaxLabel = Infinity;
  }
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      const a = rows[i];
      const b = rows[j];
      const dy = Math.abs((a.natural.y + a.h / 2) - (b.natural.y + b.h / 2));
      if (dy >= (a.h + b.h) / 2 + gap) continue; // no vertical overlap even padded
      const dx = Math.abs(a.ax - b.ax);
      if (dx < (a.w + b.w) / 2 + gap) { a.labelLabel = true; b.labelLabel = true; }
      // Width ceiling for a: shrink a only, keep b at its current width.
      const aCeil = 2 * dx - b.w - 2 * gap;
      const bCeil = 2 * dx - a.w - 2 * gap;
      a.wMaxLabel = Math.min(a.wMaxLabel, Math.max(0, aCeil));
      b.wMaxLabel = Math.min(b.wMaxLabel, Math.max(0, bCeil));
    }
  }

  const onScreen = rows.filter((r) => !r.offscreen);
  const feasible = onScreen.filter((r) => r.inBounds && !r.ownObstacle && !r.crossObstacle && !r.labelLabel);
  const leaders = rows.filter((r) => r.leader && !r.leader.offscreen && r.leader.points > 1);
  const lengths = leaders.map((r) => r.leader.lengthPx);
  const bound = onScreen.filter((r) => !feasible.includes(r));
  const wMaxAll = bound.map((r) => Math.min(r.wMaxObstacle, r.wMaxLabel));
  const nearest = rows.map((r) => {
    let best = Infinity;
    for (const other of rows) {
      if (other === r) continue;
      best = Math.min(best, Math.hypot(other.ax - r.ax, other.ay - r.ay));
    }
    return best;
  }).filter((v) => Number.isFinite(v));

  return {
    labels: rows.length,
    offscreen: rows.length - onScreen.length,
    naturalFeasible: feasible.length,
    naturalFeasibleFraction: onScreen.length ? feasible.length / onScreen.length : null,
    bindings: {
      bounds: onScreen.filter((r) => !r.inBounds).length,
      ownObstacle: onScreen.filter((r) => r.ownObstacle).length,
      crossObstacle: onScreen.filter((r) => r.crossObstacle).length,
      labelLabel: onScreen.filter((r) => r.labelLabel).length,
    },
    ownVerticalGapPxMin: Math.min(...onScreen.map((r) => r.ownVerticalGapPx ?? Infinity), Infinity),
    wMaxBoundMedianPx: wMaxAll.length ? wMaxAll.sort((a, b) => a - b)[Math.floor(wMaxAll.length / 2)] : null,
    wMaxBoundMinPx: wMaxAll.length ? Math.min(...wMaxAll) : null,
    widthsPx: Object.fromEntries(['1', '2', 'cap'].map((k) => {
      const values = rows.filter((r) => r.digits === k).map((r) => r.w);
      return [k, values.length ? { min: Math.min(...values), max: Math.max(...values) } : null];
    })),
    nearestAnchorPx: nearest.length ? {
      min: Math.min(...nearest),
      median: nearest.sort((a, b) => a - b)[Math.floor(nearest.length / 2)],
    } : null,
    leaderCount: leaders.length,
    leaderLengthPxMean: lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0,
    leaderLengthPxMax: lengths.length ? Math.max(...lengths) : 0,
    quadHPx: layouts.length ? layouts[0].heightPx : null,
    rows: rows.map((r) => ({
      id: r.id, digits: r.digits, w: +r.w.toFixed(2), offscreen: r.offscreen, inBounds: r.inBounds,
      ownObstacle: r.ownObstacle, crossObstacle: r.crossObstacle, labelLabel: r.labelLabel,
      ownVerticalGapPx: r.ownVerticalGapPx === null ? null : +r.ownVerticalGapPx.toFixed(2),
      wMaxPx: +Math.min(r.wMaxObstacle, r.wMaxLabel).toFixed(2),
      leaderLengthPx: r.leader && !r.leader.offscreen && r.leader.points > 1 ? +(r.leader.lengthPx || 0).toFixed(2) : null,
    })),
  };
}

// --- FortBatch-only fallback (approximate camera) ---------------------------
// Used only while BoardScene's dependency chain is temporarily unbuildable
// (concurrent edits outside this tool's ownership). Same classification math,
// but a fixed tilted camera and the fort-habitats test world dims instead of
// the real BoardScene fit. Label-width/fort-spacing RATIOS are preserved
// (both scale with pxX), so redesign sizing stays indicative; final numbers
// must come from the real route. Clearly flagged in the output.
const FB_CAMERAS = {
  // Square-pixel ortho poses (viewW/viewH matches the viewport aspect) so label
  // CSS widths are camera-independent, like the real fit. Mobile mirrors the
  // fort-habitats test pose; desktop uses a 28x17.5 world view for 1280x800.
  mobile: { left: -7, right: 7, top: 15.13, bottom: -15.13, pos: [0, 23, 16], worldW: 10.5, worldD: 14.5 },
  desktop: { left: -14, right: 14, top: 8.75, bottom: -8.75, pos: [0, 23, 16], worldW: 10.5, worldD: 14.5 },
};

async function runFortbatchOnly(viewport, level, actionName, classify) {
  const { FortBatch } = await import('../src/render/board/FortBatch.js');
  const cfg = FB_CAMERAS[viewport.name];
  const camera = new THREE.OrthographicCamera(cfg.left, cfg.right, cfg.top, cfg.bottom, 0.1, 120);
  camera.position.set(...cfg.pos);
  camera.lookAt(0, 0.35, 0);
  const towers = level.towers.map((t) => ({ ...t }));
  const positions = new Map(towers.map((t) => [t.id, new THREE.Vector3((t.x - 0.5) * cfg.worldW, 0.2, (t.y - 0.5) * cfg.worldD)]));
  const batch = new FortBatch(new THREE.Group(), Math.max(16, towers.length), {
    cameraProvider: () => camera, viewportProvider: () => viewport,
  });
  batch.reducedMotion = true;
  batch.load(towers, positions);
  batch.setLevelContext(level.id);
  // Approximate the action with camera zoom/pan on the fixed pose.
  if (actionName === 'zoom-out') camera.zoom = 0.55;
  if (actionName === 'pan') { camera.position.x += 3; camera.position.z += 2; }
  if (actionName === 'zoom-orbit') { camera.zoom = 0.55; camera.position.x += 4; }
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  batch.sync(towers, 0.016, 0.5);
  const fakeBoard = {
    engine: { camera },
    fortBatch: batch,
    width: viewport.width,
    height: viewport.height,
  };
  const result = classify(fakeBoard, viewport);
  batch.dispose();
  return result;
}

const results = {
  generatedAt: new Date().toISOString(),
  mode: fortbatchOnly ? 'fortbatch-only-approximate-camera' : 'real-board-scene-route',
  levelsModule: levelsModulePath,
  levelsModuleMeta,
  simUnits: sim,
  levels: levels.map((l) => l.id),
  viewports: viewports.map((v) => v.name),
  actions: actionNames,
  frames: {},
};

for (const viewport of viewports) {
  if (fortbatchOnly) {
    for (const level of levels) {
      for (const actionName of actionNames) {
        const key = `${viewport.name}|${level.id}|${actionName}`;
        results.frames[key] = await runFortbatchOnly(viewport, level, actionName, classifyFrame);
      }
    }
    console.log(`viewport ${viewport.name} done (fortbatch-only)`);
    continue;
  }
  const engine = mockEngine();
  const board = new BoardScene(engine, QUALITY_PRESETS.high);
  board.resize(viewport.width, viewport.height);
  for (const level of levels) {
    board.loadLevel(level, QUALITY_PRESETS.high);
    board.setMode('game');
    board.setReducedMotion(true);
    for (const actionName of actionNames) {
      actions[actionName](board);
      board.fortBatch.sync(level.towers, 0.016, 0.5);
      const key = `${viewport.name}|${level.id}|${actionName}`;
      results.frames[key] = classifyFrame(board, viewport);
    }
  }
  board.dispose?.();
  console.log(`viewport ${viewport.name} done`);
}

writeFileSync(new URL(`../${outPath}`, import.meta.url), `${JSON.stringify(results, null, 2)}\n`);

// Console summary per viewport x action.
for (const viewport of viewports) {
  for (const actionName of actionNames) {
    const frames = Object.entries(results.frames)
      .filter(([key]) => key.startsWith(`${viewport.name}|`) && key.endsWith(`|${actionName}`))
      .map(([, value]) => value);
    const sum = (field) => frames.reduce((a, f) => a + f[field], 0);
    const onScreen = sum('labels') - sum('offscreen');
    const feasible = sum('naturalFeasible');
    const leaderCount = sum('leaderCount');
    const totalLen = frames.reduce((a, f) => a + f.leaderLengthPxMean * f.leaderCount, 0);
    console.log(
      `${viewport.name}/${actionName}: labels ${sum('labels')} (offscreen ${sum('offscreen')}), ` +
      `natural-feasible ${feasible}/${onScreen} (${onScreen ? ((100 * feasible) / onScreen).toFixed(1) : '0'}%), ` +
      `bindings bounds=${sum('bindings.bounds') ?? frames.reduce((a, f) => a + f.bindings.bounds, 0)} ` +
      `own=${frames.reduce((a, f) => a + f.bindings.ownObstacle, 0)} ` +
      `cross=${frames.reduce((a, f) => a + f.bindings.crossObstacle, 0)} ` +
      `label=${frames.reduce((a, f) => a + f.bindings.labelLabel, 0)}, ` +
      `leaders ${leaderCount} mean ${(leaderCount ? totalLen / leaderCount : 0).toFixed(1)}px ` +
      `max ${Math.max(...frames.map((f) => f.leaderLengthPxMax)).toFixed(1)}px`,
    );
  }
}
