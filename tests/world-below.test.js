// The world far below the floating island (render/board/world-below.js), the
// layer that keeps it in step with the level and the picture it is kept in.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWorldBelow, worldBelowSteps } from '../src/render/board/world-below.js';
import { cloudGeometry, createCloudRing } from '../src/render/board/clouds.js';
import { BelowLayer } from '../src/render/board/below-layer.js';
import { Backdrop } from '../src/render/backdrop.js';
import { BIOME_IDS, BIOME_VARIANTS } from '../src/render/biomes/biome-variants.js';

const SIZE = { width: 18, depth: 14 };
const world = (id, seed = 9, tier = 'medium') => createWorldBelow(BIOME_VARIANTS[id], { seed, tier, ...SIZE });
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (r, g, b) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** Screen colours of every corner that can be on screen at the normal view, with its place. */
function corners(mesh) {
  const at = mesh.geometry.attributes.position.array;
  const paint = mesh.geometry.attributes.paint.array;
  const list = [];
  for (let i = 0; i < at.length; i += 3) {
    if (Math.abs(at[i]) <= 40 && Math.abs(at[i + 2]) <= 34) {
      list.push({ x: at[i], z: at[i + 2], rgb: [paint[i], paint[i + 1], paint[i + 2]] });
    }
  }
  return list;
}

/** OKLab, to measure how far two colours are apart for the eye. */
function oklab([r, g, b]) {
  const [x, y, z] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

const screenColour = (hex) => {
  const c = new THREE.Color(hex).convertLinearToSRGB();
  return [c.r, c.g, c.b];
};

test('every landscape has a world of its own, and a level always gets the same one', () => {
  const seen = new Set();
  for (const id of BIOME_IDS) {
    const [first, again, other] = [world(id), world(id), world(id, 10)];
    const bytes = (mesh) => Buffer.from(mesh.geometry.attributes.position.array.buffer);
    assert.ok(first.geometry.attributes.position.count > 3000, `${id} has a world`);
    assert.ok(bytes(first).equals(bytes(again)), `${id}: same level, same world`);
    assert.ok(!bytes(first).equals(bytes(other)), `${id}: another level, another world`);
    seen.add(`${first.geometry.attributes.position.count}:${first.geometry.attributes.paint.array.slice(0, 9).join()}`);
  }
  assert.equal(seen.size, BIOME_IDS.length, 'twelve different worlds');
});

test('the world is made in small steps, so that no step holds up an old tablet', () => {
  for (const id of BIOME_IDS) {
    for (const tier of ['medium', 'high']) {
      const steps = worldBelowSteps(BIOME_VARIANTS[id], { seed: 9, tier, ...SIZE });
      let made = 0;
      let count = 0;
      let most = 0;
      let step = steps.next();
      while (!step.done) {
        most = Math.max(most, step.value - made);
        made = Math.max(made, step.value);
        count += 1;
        step = steps.next();
      }
      most = Math.max(most, step.value.geometry.attributes.position.count - made);
      assert.ok(count >= 5, `${id} ${tier}: ${count} steps`);
      assert.ok(most <= 14000, `${id} ${tier}: ${most} corners in one step`);
      assert.ok(step.value.geometry.attributes.position.count / 3 <= 75000, `${id} ${tier}: triangles`);
    }
  }
});

test('nothing below is loud: one limit of contrast for all twelve landscapes, clouds included', () => {
  const LIMIT = 3;
  for (const id of BIOME_IDS) {
    let low = 1;
    let high = 0;
    const note = (value) => {
      low = Math.min(low, value);
      high = Math.max(high, value);
    };
    for (const seed of [1, 9, 40, 150]) {
      for (const corner of corners(world(id, seed))) note(luminance(...corner.rgb));
    }
    if (BIOME_VARIANTS[id].decorations.clouds?.kind === 'puff') {
      const colours = cloudGeometry(BIOME_VARIANTS[id]).attributes.color.array; // linear already
      for (let i = 0; i < colours.length; i += 3) note(0.2126 * colours[i] + 0.7152 * colours[i + 1] + 0.0722 * colours[i + 2]);
    }
    const contrast = (high + 0.05) / (low + 0.05);
    assert.ok(contrast <= LIMIT, `${id}: contrast ${contrast.toFixed(2)}`);
  }
});

test('the rim of the island stands out from what lies round it', () => {
  for (const id of BIOME_IDS) {
    const biome = BIOME_VARIANTS[id];
    const near = corners(world(id)).filter((c) => Math.hypot(c.x / (SIZE.width * 0.7), c.z / (SIZE.depth * 0.7)) < 1.3);
    const mean = [0, 1, 2].map((k) => near.reduce((sum, c) => sum + c.rgb[k], 0) / near.length);
    const apart = (hex) => Math.hypot(...oklab(screenColour(hex)).map((v, k) => v - oklab(mean)[k]));
    // The island's edge shows its top and its side; at least one is clearly another colour.
    const best = Math.max(apart(biome.terrain?.top || biome.grass), apart(biome.terrain?.base || biome.earth));
    assert.ok(best >= 0.08, `${id}: ${best.toFixed(3)}`);
  }
});

test('the clouds are a ring of nine round the island, none over the middle', () => {
  const { mesh, data } = createCloudRing(BIOME_VARIANTS.meadow, { seed: 4, ...SIZE });
  assert.equal(data.length, 9);
  assert.equal(mesh.material.transparent, false);
  for (const cloud of data) {
    assert.ok(Math.hypot(cloud.x / (SIZE.width / 2), cloud.z / (SIZE.depth / 2)) > 1, 'outside the island');
    assert.ok(cloud.y <= -4.5, 'below the rim');
  }
});

/** A renderer that only counts what the backdrop asks of it. */
function countingRenderer() {
  const calls = { pictures: 0, freed: 0 };
  const colour = new THREE.Color();
  return {
    calls,
    size: [800, 600],
    getDrawingBufferSize(target) { return target.set(...this.size); },
    getClearAlpha: () => 1,
    getClearColor: (target) => target.copy(colour),
    setClearColor() {},
    setRenderTarget() {},
    clear() {},
    render() {},
    copyFramebufferToTexture(texture) {
      calls.pictures += 1;
      if (!texture.userData.watched) {
        texture.userData.watched = true;
        texture.addEventListener('dispose', () => { calls.freed += 1; });
      }
    },
  };
}

function rig() {
  const renderer = countingRenderer();
  const scene = new THREE.Scene();
  const backdrop = new Backdrop(renderer, scene);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  const frames = (n) => { for (let i = 0; i < n; i += 1) backdrop.draw(camera, false); };
  return { renderer, scene, backdrop, camera, frames };
}

test('the picture is made once while the camera stands still, and not while it moves', () => {
  const { renderer, backdrop, camera, frames } = rig();
  const mesh = world('meadow');
  backdrop.set(mesh, '#b9e3d7');
  for (let i = 0; i < 40; i += 1) {
    camera.position.x += 0.1;
    frames(1);
  }
  assert.equal(renderer.calls.pictures, 0, 'no picture while moving');
  assert.equal(mesh.visible, true, 'the mesh itself is drawn');
  frames(60);
  assert.equal(renderer.calls.pictures, 1);
  assert.equal(mesh.visible, false, 'the picture stands in for it');
  assert.equal(backdrop.sheet.visible, true);

  camera.position.x += 0.1;
  frames(1);
  assert.equal(mesh.visible, true, 'never the old picture after a move');
  assert.equal(backdrop.sheet.visible, false);
  frames(30);
  assert.equal(renderer.calls.pictures, 2);

  renderer.size = [600, 800];
  frames(30);
  assert.equal(renderer.calls.pictures, 3, 'another screen size, another picture');
});

test('a new world never shows the old picture, and the picture is freed', () => {
  const { renderer, scene, backdrop, frames } = rig();
  backdrop.set(world('meadow'), '#b9e3d7');
  frames(30);
  const next = world('night');
  backdrop.set(next, '#263550');
  assert.equal(backdrop.sheet.visible, false);
  assert.equal(next.visible, true);
  frames(30);
  backdrop.release();
  assert.equal(backdrop.picture, null, 'freed in the background and on a lost canvas');
  assert.equal(renderer.calls.freed, 1);
  frames(30);
  assert.equal(backdrop.sheet.visible, true, 'and made again when needed');
  backdrop.set(null);
  assert.equal(renderer.calls.freed, 2);
  assert.deepEqual(scene.children.map((o) => o.name), ['World below, picture']);
  backdrop.dispose();
  assert.equal(scene.children.length, 0);
});

test('the layer follows level and tier, and frees the old world', () => {
  const shown = [];
  const layer = new BelowLayer({ setBackdrop: (mesh) => shown.push(mesh ? mesh.name : null) });
  const freed = [];
  const watch = (name) => {
    layer.mesh.geometry.addEventListener('dispose', () => freed.push(`${name} shape`));
    layer.mesh.material.addEventListener('dispose', () => freed.push(`${name} paint`));
  };
  const sync = (id, seed, tier, width = 18) => {
    layer.sync(BIOME_VARIANTS[id], { seed, tier, width, depth: 14 });
    layer.flush();
  };

  sync('meadow', 1, 'medium');
  watch('first');
  sync('meadow', 1, 'medium');
  assert.deepEqual(shown, ['World below'], 'nothing is made twice');

  layer.sync(BIOME_VARIANTS.meadow, { seed: 1, tier: 'medium', width: 14, depth: 18 });
  assert.deepEqual(freed, [], 'the same level in another shape keeps its world until the new one is there');
  layer.flush();
  assert.deepEqual(freed, ['first shape', 'first paint']);
  watch('second');

  layer.sync(BIOME_VARIANTS.night, { seed: 5, tier: 'medium', width: 18, depth: 14 });
  assert.deepEqual(freed.slice(2), ['second shape', 'second paint'], 'another level: the old world goes at once');
  assert.equal(shown.at(-1), null);
  layer.flush();
  watch('third');

  sync('night', 5, 'low');
  assert.equal(layer.mesh, null, 'Battery saver has the plain sky');
  assert.deepEqual(freed.slice(4), ['third shape', 'third paint']);
  layer.clear();
});
