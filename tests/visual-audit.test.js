// SPDX-License-Identifier: MIT
// Geometric guards from the December 2026 visual audit (docs/research/visual-audit-2026-12.md).
// Every campaign level is loaded into a real BoardScene (node, stubbed 2D canvas) and the
// island dressing is checked against the procedural coast and the play corridor:
//   1. ground-contact geometry of scenery/landmarks stays on the island (no fences, planks,
//      conduits or lava strips hanging off an organic coast into the sky);
//   2. nothing static stands on a fort pad, on a road or in the creek;
//   3. volcano smoke rises at the back coast, never over the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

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
const { LEVELS } = await import('../src/levels/index.js');

function makeBoard() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffffff');
  scene.fog = new THREE.Fog('#ffffff', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  const board = new BoardScene({ scene, camera, setEnvironment() {} }, QUALITY_PRESETS.high);
  board.resize(1280, 800);
  return board;
}

// Not ground dressing: sky, clouds, weather, the island shell itself, water, and
// landmarks that are deliberately offshore (mesa/mirage backdrop, dock, buoy, skyline).
const SKIP = /sky gradient|aura|^Clouds|Weather|mist|^Island \d|water|creek|Backdrop|Fireflies|aurora|constellation|wave|ripple|Balloon|mesa|Mirage|dock|buoy|skyline/i;
// Animated or intentionally see-through overlays that may cross roads.
const MAY_CROSS_PLAY = /Tumbleweed|Ground cover: grid/;
const MAX_OVERHANG = 0.6; // rim dressing (roots, basalt, logs) may lean over the lip a little

function labelOf(object, root) {
  let label = object.name;
  let node = object;
  while (!label && node.parent && node.parent !== root) { node = node.parent; label = node.name; }
  return label || '(unnamed)';
}

function skipped(object, root) {
  for (let node = object; node && node !== root; node = node.parent) if (SKIP.test(node.name || '')) return true;
  return false;
}

function auditLevel(board, level) {
  board.loadLevel(level);
  board.setMode('game');
  const island = board.island;
  const root = board.environment;
  root.updateMatrixWorld(true);
  const overhang = [];
  const clips = [];
  const matrix = new THREE.Matrix4();
  const instance = new THREE.Matrix4();
  const v = new THREE.Vector3();
  root.traverse((object) => {
    if (!object.isMesh || !object.visible || skipped(object, root)) return;
    const position = object.geometry.attributes.position;
    if (!position) return;
    const label = labelOf(object, root);
    const count = object.isInstancedMesh ? object.count : 1;
    const stride = Math.max(1, Math.floor(position.count / 300));
    let worst = 0;
    let clip = null;
    for (let i = 0; i < count; i++) {
      matrix.copy(object.matrixWorld);
      if (object.isInstancedMesh) { object.getMatrixAt(i, instance); matrix.multiply(instance); }
      for (let k = 0; k < position.count; k += stride) {
        v.fromBufferAttribute(position, k).applyMatrix4(matrix);
        if (v.y < -0.3) continue; // under-island cliff/roots
        const inset = island.inset(v.x, v.z);
        if (v.y <= 0.6 && -inset > worst) worst = -inset;
        if (!clip && inset > 0 && v.y > -0.05 && v.y < 1.6 && !MAY_CROSS_PLAY.test(label)) {
          if (island.mask.fortDistance(v.x, v.z) < 0.95) clip = 'fort';
          else if (island.mask.roadDistance(v.x, v.z) < 0.36) clip = 'road';
          else if (island.riverDistance(v.x, v.z) < 0.45) clip = 'creek';
        }
      }
    }
    if (worst > MAX_OVERHANG) overhang.push(`${level.id} ${label} hangs ${worst.toFixed(2)} off the coast`);
    if (clip) clips.push(`${level.id} ${label} stands on a ${clip}`);
  });
  return { overhang, clips };
}

function auditSmoke(board, level, problems) {
  if (!board.cloudSmoke || board.biome.terrain?.style !== 'volcano') return false;
  const crater = board.island.anchor('back', 1.6);
  for (const cloud of board.cloudData) {
    if (Math.hypot(cloud.x - crater.x, cloud.z - crater.z) > 2.5) problems.push(`${level.id} smoke puff drifts away from the crater`);
  }
  return true;
}

function auditFence(board, level, problems) {
  const fence = board.environment.children.find((c) => c.name === 'Pasture fence');
  if (!fence) return;
  const posts = fence.children[0];
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  for (let i = 0; i < posts.count; i++) {
    posts.getMatrixAt(i, m);
    p.setFromMatrixPosition(m);
    if (p.y <= 0.1) problems.push(`${level.id} fence post ${i} has an unset matrix`);
  }
}

// One pass over all levels (loading a level is the expensive part).
const board = makeBoard();
const overhang = [];
const clips = [];
const smoke = [];
const fences = [];
let volcanoLevels = 0;
for (const level of LEVELS) {
  const result = auditLevel(board, level);
  overhang.push(...result.overhang);
  clips.push(...result.clips);
  if (auditSmoke(board, level, smoke)) volcanoLevels++;
  auditFence(board, level, fences);
}
board.dispose();

test('island dressing stays on the coast on every level', () => {
  assert.deepEqual(overhang, [], `props hanging off the island:\n${overhang.join('\n')}`);
});

test('island dressing never stands on a fort, a road or in the creek', () => {
  assert.deepEqual(clips, [], `props clipping the play corridor:\n${clips.join('\n')}`);
});

test('volcano smoke rises from the back-coast crater, not over the board', () => {
  assert.ok(volcanoLevels >= 10, `volcano levels checked (${volcanoLevels})`);
  assert.deepEqual(smoke, []);
});

test('fence posts are all placed (no stray post at the world origin)', () => {
  assert.deepEqual(fences, []);
});
