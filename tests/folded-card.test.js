// On a phone on its side Pip's folded card and the sandglass stand in the bottom left corner: no fort
// may lie half under them, on any island. The chrome below is as measured in a browser at 568x320.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

const context = () => new Proxy({}, {
  get(target, prop) {
    if (prop === 'measureText') return () => ({ width: 8 });
    if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (!(prop in target)) target[prop] = () => undefined;
    return target[prop];
  },
  set(target, prop, value) { target[prop] = value; return true; },
});

const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const HUD = box(0, 0, 568, 54);
const CONTROLS = box(504, 72, 560, 128);
const CARD = box(12, 252, 120, 312);
const SANDGLASS = box(14, 198, 62, 246);
const NEAR_PX = 20; // half a fort, as a finger sees it

let folded = true;
let leftHanded = false; // then everything stands on the other side
const side = (r) => (leftHanded ? box(568 - r.right, r.top, 568 - r.left, r.bottom) : r);
const chrome = {
  'game-hud': () => HUD,
  'game-bottom': () => (folded ? box(0, 312, 568, 320) : box(0, 252, 568, 320)),
  'camera-controls': () => side(CONTROLS),
};
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => context() }),
  getElementById: (id) => (chrome[id] ? { getBoundingClientRect: chrome[id] } : null),
  querySelector: (selector) => (folded && selector.startsWith('body.coach-folded') ? { getBoundingClientRect: () => side(CARD) } : null),
  querySelectorAll: () => [],
};
globalThis.getComputedStyle = () => ({ display: 'flex' });

const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { getLevel, LEVEL_COUNT } = await import('../src/levels/catalog.js');

function board() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  const made = new BoardScene({ scene, camera, canvasRect: box(0, 0, 568, 320), setEnvironment() {} }, QUALITY_PRESETS.low);
  made.resize(568, 320);
  return made;
}

const distance = (p, r) => Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom));

function fortsUnderIt() {
  const made = board();
  const under = [];
  for (let id = 1; id <= LEVEL_COUNT; id++) {
    folded = id > 3; // ui.showGame folds the card after the first three islands
    const level = getLevel(id);
    made.loadLevel(level, QUALITY_PRESETS.low);
    made.setMode('game');
    made.refitChrome();
    for (const tower of level.towers) {
      const p = made.fortHitScreen(tower.id);
      assert.ok(p.visible, `${id}:${tower.id} is on screen`);
      if (distance(p, side(SANDGLASS)) < NEAR_PX || (folded && distance(p, side(CARD)) < NEAR_PX)) under.push(`${id}:${tower.id}`);
    }
  }
  made.dispose();
  return under;
}

test('on a sideways 568x320 phone no fort of any island lies under the folded card or the sandglass', () => {
  leftHanded = false;
  assert.deepEqual(fortsUnderIt(), []);
});

test('the same for a left-handed child, with card and sandglass on the right', () => {
  leftHanded = true;
  assert.deepEqual(fortsUnderIt(), []);
  leftHanded = false;
});

test('the board is measured again once the interface is up', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /ui\.showGame\(level\);\s*board\.refitChrome\(\);/);
});
