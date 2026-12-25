// A child must see at a glance which number belongs to which fort: on every island, on phones both
// ways up, each number stands right by its own fort and nearer to it than to any other. The chrome
// below is as measured in a browser at these sizes.
import test from 'node:test';
import assert from 'node:assert/strict';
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
// hud: its lower edge; bottom: the upper edge of the bar below; then the camera button, the folded
// card (only on a phone on its side), the sandglass and the goal of a challenge island.
const PHONES = {
  '568x320': { w: 568, h: 320, hud: 54, bottom: 312, camera: box(504, 72, 560, 128), card: box(12, 252, 120, 312), sandglass: box(14, 198, 62, 246), goal: box(10, 64, 80, 114) },
  '667x375': { w: 667, h: 375, hud: 54, bottom: 367, camera: box(603, 72, 659, 128), card: box(12, 307, 120, 367), sandglass: box(14, 253, 62, 301), goal: box(10, 64, 80, 114) },
  '320x568': { w: 320, h: 568, hud: 126, bottom: 432, camera: box(252, 254, 312, 314), sandglass: box(14, 425, 62, 473), goal: box(10, 132, 80, 182) },
  '375x667': { w: 375, h: 667, hud: 102, bottom: 539, camera: box(307, 304, 367, 364), sandglass: box(14, 533, 62, 581), goal: box(10, 108, 80, 158) },
};

let phone;
let folded = false;
const element = (rect) => ({ getBoundingClientRect: () => rect });
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => context() }),
  getElementById: (id) => ({
    'game-hud': element(box(0, 0, phone.w, phone.hud)),
    'game-bottom': element(box(0, phone.card && !folded ? phone.h - 68 : phone.bottom, phone.w, phone.h)),
    'camera-controls': element(phone.camera),
  })[id] || null,
  querySelector: () => (folded ? element(phone.card) : null),
  querySelectorAll: () => [phone.sandglass, phone.goal, ...(folded ? [phone.card] : [])].map(element),
};
globalThis.getComputedStyle = () => ({ display: 'flex' });

const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { NEAR_LIMIT_PX } = await import('../src/render/board/LabelBatch.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { getLevel, LEVEL_COUNT } = await import('../src/levels/catalog.js');
const { createGame } = await import('../src/core/simulation.js');

const gap = (a, b) => Math.hypot(Math.max(a.x - b.x - b.w, 0, b.x - a.x - a.w), Math.max(a.y - b.y - b.h, 0, b.y - a.y - a.h));

function strayNumbers() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  const board = new BoardScene({ scene, camera, canvasRect: box(0, 0, phone.w, phone.h), setEnvironment() {} }, QUALITY_PRESETS.low);
  board.resize(phone.w, phone.h);
  const stray = [];
  for (let id = 1; id <= LEVEL_COUNT; id++) {
    folded = Boolean(phone.card) && id > 3; // ui.showGame folds the card after the first three islands
    const level = getLevel(id);
    board.loadLevel(level, QUALITY_PRESETS.low);
    board.setMode('game');
    board.refitChrome();
    board.update(0.016, 0.016, createGame(level));
    const numbers = [...board.fortBatch.labelBatch.layout.values()];
    assert.equal(numbers.length, level.towers.length, `island ${id} shows a number for every fort`);
    for (const number of numbers) {
      const { rect } = number.placement;
      const middle = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, w: 0, h: 0 };
      const own = gap(middle, number.bodyScreen);
      const away = gap(rect, number.bodyScreen);
      const taken = numbers.some((other) => other !== number && gap(middle, other.bodyScreen) <= own);
      if (away > NEAR_LIMIT_PX || taken) stray.push(`${id}:${number.entry.id} ${away.toFixed(0)}px${taken ? ', nearer another fort' : ''}`);
    }
  }
  board.dispose();
  return stray;
}

for (const size of Object.keys(PHONES)) {
  test(`on a ${size} phone every number of every island stands by its own fort`, () => {
    phone = PHONES[size];
    assert.ok(NEAR_LIMIT_PX <= 16, 'by its fort means within half a fingertip');
    assert.deepEqual(strayNumbers(), []);
  });
}
