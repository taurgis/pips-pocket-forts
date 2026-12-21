// SPDX-License-Identifier: MIT
// Node-level A/B for LabelBatch's strict leader-length improvement pass
// (_improvePlacements: relocation + equal-size swaps, zero-conflict only).
//
// Runs the REAL BoardScene route (loadLevel -> rig/applyCamera -> fortBatch.sync
// -> labelBatch.measure) for every level, both viewports and four camera actions,
// twice: "improved" (current code) and "baseline" (prototype-patched no-op).
// Identical cameras, levels, elapsed time and reduced-motion state in both arms.
//
// Metrics per frame use the same leader definition as tools/label-proof.js:
//   leaders = labels.filter(l => l.leader && !l.leader.offscreen && points.length > 1)
// Strict gates (unresolved / labelOverlapMax / obstacleOverlapMax / leader
// conflicts / crossings) are recorded per arm; the improvement pass must never
// weaken them. Output: docs/reference/label-improve-ab.json (evidence).
//
// Usage: node tools/label-proof.improve-ab.mjs [--levels=7,30,100,120]
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';

// Minimal DOM stub (same pattern as tests/biome-integration.test.js): BoardScene
// and FortBatch build canvas textures at construction/load time.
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

const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { LabelBatch } = await import('../src/render/board/LabelBatch.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { LEVELS } = await import('../src/levels/index.js');

function mockEngine() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  return { scene, camera, setEnvironment() {} };
}

const onlyArg = process.argv.find((arg) => arg.startsWith('--levels='));
const only = onlyArg ? new Set(onlyArg.slice('--levels='.length).split(',').map(Number)) : null;
const levels = LEVELS.filter((level) => !only || only.has(level.id));

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
];
// Same four action families as the browser proof matrix. Rig limits mirror
// BoardScene: zoom [0.55, 3], pitch [0.42, 1.32], pan clamped to world/2 + 1.
const actions = [
  { name: 'default', apply(board) { board.resetRig(); board.applyCamera(); } },
  { name: 'zoomout', apply(board) { board.resetRig(); board.rig.zoom = 0.55; board.applyCamera(); } },
  {
    name: 'pan',
    apply(board) {
      board.resetRig();
      board.rig.panX = (board.worldWidth / 2 + 1) * 0.6;
      board.rig.panZ = -(board.worldDepth / 2 + 1) * 0.4;
      board.applyCamera();
    },
  },
  {
    name: 'orbit',
    apply(board) {
      board.resetRig();
      board.rig.yaw += 0.5;
      board.rig.pitch = Math.min(1.32, board.rig.pitch + 0.25);
      board.applyCamera();
    },
  },
];

function frameMetrics(board, viewport) {
  const batch = board.fortBatch.labelBatch;
  const measured = batch.measure(board.engine.camera, viewport.width, viewport.height);
  const labels = measured.labels;
  const leaders = labels.filter((label) => label.leader && !label.leader.offscreen && (label.leader.points || []).length > 1);
  const lengths = leaders.map((label) => label.leader.lengthPx || 0);
  const total = lengths.reduce((a, b) => a + b, 0);
  const displacements = labels.filter((label) => label.anchorScreen).map((label) => Math.hypot(
    label.rect.x + label.rect.w / 2 - label.anchorScreen.x,
    label.rect.y + label.rect.h - label.anchorScreen.y,
  ));
  const dispTotal = displacements.reduce((a, b) => a + b, 0);
  const stats = batch.collisionStats;
  return {
    labels: labels.length,
    leaderCount: leaders.length,
    leaderLengthPxTotal: total,
    leaderLengthPxMax: lengths.length ? Math.max(...lengths) : 0,
    displacementPxTotal: dispTotal,
    displacementPxMax: displacements.length ? Math.max(...displacements) : 0,
    unresolved: stats.unresolved,
    labelOverlapMax: stats.labelOverlapMax,
    obstacleOverlapMax: stats.obstacleOverlapMax,
    leaderConflicts: stats.leaderConflicts,
    leaderTerminalUnresolved: stats.leaderTerminalUnresolved,
    leaderLeaderCrossings: stats.leaderLeaderCrossings,
    leaderUnresolved: stats.leaderUnresolved,
    offscreenIndicators: stats.indicatorCount,
  };
}

const results = { generatedAt: new Date().toISOString(), levels: levels.map((l) => l.id), viewports: viewports.map((v) => v.name), actions: actions.map((a) => a.name), arms: {} };

for (const arm of ['improved', 'baseline']) {
  // Baseline patches the prototype for the whole arm; improved restores it.
  const proto = LabelBatch.prototype;
  const original = proto._improvePlacements;
  if (arm === 'baseline') proto._improvePlacements = function _disabledImprovement() {};
  else proto._improvePlacements = original;
  const armResults = {};
  try {
    for (const viewport of viewports) {
      const engine = mockEngine();
      const board = new BoardScene(engine, QUALITY_PRESETS.high);
      board.resize(viewport.width, viewport.height);
      const vpResults = {};
      for (const level of levels) {
        board.loadLevel(level, QUALITY_PRESETS.high);
        board.setMode('game');
        board.setReducedMotion(true);
        for (const action of actions) {
          action.apply(board);
          board.fortBatch.sync(level.towers, 0.016, 0.5);
          const key = `${level.id}|${action.name}`;
          vpResults[key] = frameMetrics(board, viewport);
        }
      }
      armResults[viewport.name] = vpResults;
      board.dispose?.();
    }
  } finally {
    proto._improvePlacements = original;
  }
  results.arms[arm] = armResults;
  console.log(`arm ${arm} done`);
}

// Aggregate comparison per viewport x action.
const comparison = {};
for (const viewport of viewports) {
  comparison[viewport.name] = {};
  for (const action of actions) {
    const agg = { improved: {}, baseline: {} };
    for (const arm of ['improved', 'baseline']) {
      const frames = Object.entries(results.arms[arm][viewport.name])
        .filter(([key]) => key.endsWith(`|${action.name}`))
        .map(([, value]) => value);
      const sum = (field) => frames.reduce((a, f) => a + f[field], 0);
      const max = (field) => frames.reduce((a, f) => Math.max(a, f[field]), 0);
      agg[arm] = {
        frames: frames.length,
        labels: sum('labels'),
        leaderCount: sum('leaderCount'),
        leaderLengthPxTotal: sum('leaderLengthPxTotal'),
        leaderLengthPxMean: sum('leaderCount') ? sum('leaderLengthPxTotal') / sum('leaderCount') : 0,
        leaderLengthPxMax: max('leaderLengthPxMax'),
        displacementPxTotal: sum('displacementPxTotal'),
        displacementPxMean: sum('labels') ? sum('displacementPxTotal') / sum('labels') : 0,
        displacementPxMax: max('displacementPxMax'),
        unresolved: sum('unresolved'),
        labelOverlapMax: max('labelOverlapMax'),
        obstacleOverlapMax: max('obstacleOverlapMax'),
        leaderConflicts: sum('leaderConflicts'),
        leaderTerminalUnresolved: sum('leaderTerminalUnresolved'),
        leaderLeaderCrossings: sum('leaderLeaderCrossings'),
        leaderUnresolved: sum('leaderUnresolved'),
        offscreenIndicators: sum('offscreenIndicators'),
      };
    }
    const b = agg.baseline;
    const i = agg.improved;
    agg.delta = {
      leaderLengthPxTotalPct: b.leaderLengthPxTotal ? (100 * (i.leaderLengthPxTotal - b.leaderLengthPxTotal)) / b.leaderLengthPxTotal : 0,
      leaderLengthPxMeanPct: b.leaderLengthPxMean ? (100 * (i.leaderLengthPxMean - b.leaderLengthPxMean)) / b.leaderLengthPxMean : 0,
      leaderCountDelta: i.leaderCount - b.leaderCount,
      displacementPxMeanPct: b.displacementPxMean ? (100 * (i.displacementPxMean - b.displacementPxMean)) / b.displacementPxMean : 0,
      crossingsDelta: i.leaderLeaderCrossings - b.leaderLeaderCrossings,
    };
    comparison[viewport.name][action.name] = agg;
  }
}
results.comparison = comparison;

writeFileSync(new URL('../docs/reference/label-improve-ab.json', import.meta.url), `${JSON.stringify(results, null, 2)}\n`);

for (const viewport of viewports) {
  for (const action of actions) {
    const agg = comparison[viewport.name][action.name];
    const b = agg.baseline;
    const i = agg.improved;
    const d = agg.delta;
    console.log(
      `${viewport.name}/${action.name}: leaders ${b.leaderCount}->${i.leaderCount}, ` +
      `lenMean ${b.leaderLengthPxMean.toFixed(1)}->${i.leaderLengthPxMean.toFixed(1)}px (${d.leaderLengthPxMeanPct.toFixed(1)}%), ` +
      `lenMax ${b.leaderLengthPxMax.toFixed(1)}->${i.leaderLengthPxMax.toFixed(1)}, ` +
      `dispMean ${b.displacementPxMean.toFixed(1)}->${i.displacementPxMean.toFixed(1)}px (${d.displacementPxMeanPct.toFixed(1)}%), ` +
      `crossings ${b.leaderLeaderCrossings}->${i.leaderLeaderCrossings}, ` +
      `gates unres ${b.unresolved}->${i.unresolved} labelOv ${b.labelOverlapMax}->${i.labelOverlapMax} obsOv ${b.obstacleOverlapMax}->${i.obstacleOverlapMax} leadConf ${b.leaderConflicts}->${i.leaderConflicts}`,
    );
  }
}
