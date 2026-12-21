import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// Fort upgrade looks (docs/research/fort-upgrade-looks.md): shared gold trim
// (tier 2) + gold star (tier 3) plus per-hut kits. Guards: no clipping into
// cadet space or the label, only real strength is shown, no flicker.

globalThis.document = {
  createElement: () => ({
    width: 0, height: 0, style: {},
    getContext: () => new Proxy({}, {
      get(target, prop) {
        if (prop === 'measureText') return () => ({ width: 8 });
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop() {} });
        if (!(prop in target)) target[prop] = () => undefined;
        return target[prop];
      },
      set(target, prop, value) { target[prop] = value; return true; },
    }),
  }),
};

const { FortBatch, PLATFORM_Y, FLAG_TOP_Y } = await import('../src/render/board/FortBatch.js');
const {
  ANIMAL_VARIANTS, createHabitatGeometries, createHabitatUpgradeGeometries,
  createUpgradeSharedGeometries, UPGRADE_TOP_MARGIN,
} = await import('../src/render/animals/animal-variants.js');
const { FORT_CLEARANCE_RADIUS, FORT_MAX_PULSE, HABITAT_RADIUS_BUDGET } = await import('../src/render/animals/cadet-spatial.js');

function maxRadius(geometry) {
  const a = geometry.attributes.position.array;
  let r = 0;
  for (let i = 0; i < a.length; i += 3) r = Math.max(r, Math.hypot(a[i], a[i + 2]));
  return r;
}

function makeBatch(towers, reduced = true) {
  const batch = new FortBatch(new THREE.Group(), 16);
  batch.reducedMotion = reduced;
  const positions = new Map(towers.map((t, i) => [t.id, new THREE.Vector3(i * 3, 0.2, 0)]));
  batch.load(towers, positions);
  return batch;
}

const scaleOf = (mesh, index) => {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(index, m);
  return new THREE.Vector3().setFromMatrixScale(m).y;
};
const kitsOf = (batch, i) => {
  const state = batch.states[i];
  const habitat = batch.habitats[state.variantIndex];
  return { kit2: scaleOf(habitat.kit2, state.habitatIndex), kit3: scaleOf(habitat.kit3, state.habitatIndex), trim: scaleOf(batch.trim, i), star: scaleOf(batch.star, i) };
};

test('every hut has a tier-2 and tier-3 kit inside the clearance and height budget', () => {
  for (const variant of ANIMAL_VARIANTS) {
    const { structure } = createHabitatGeometries(variant.id);
    const kits = createHabitatUpgradeGeometries(variant.id);
    for (const [name, geometry] of Object.entries(kits)) {
      assert.ok(geometry.attributes.position.count > 0, `${variant.id} ${name} has geometry`);
      assert.ok(geometry.attributes.color, `${variant.id} ${name} is vertex-colored`);
      const r = maxRadius(geometry);
      assert.ok(r <= HABITAT_RADIUS_BUDGET, `${variant.id} ${name} radius ${r.toFixed(3)} > budget`);
      assert.ok(r * FORT_MAX_PULSE * 1.06 <= FORT_CLEARANCE_RADIUS, `${variant.id} ${name} leaves cadet clearance at peak pulse + overshoot`);
      assert.ok(geometry.boundingBox.max.y <= structure.boundingBox.max.y + UPGRADE_TOP_MARGIN,
        `${variant.id} ${name} pokes above the hut (would hit the flag/label)`);
      assert.ok(geometry.boundingBox.min.y >= -0.05, `${variant.id} ${name} sinks into the platform`);
      assert.ok(geometry.attributes.position.count / 3 <= 260, `${variant.id} ${name} stays low-poly`);
    }
  }
});

test('shared trim stays on the platform rim and the star stays under the label anchor', () => {
  const { trim, star } = createUpgradeSharedGeometries();
  assert.ok(maxRadius(trim) <= 0.95, 'trim never overhangs the platform');
  assert.ok(trim.boundingBox.max.y <= PLATFORM_Y + 0.1, 'trim is a low band');
  // star base sits at the pole top (worldTop + 0.67); its top stays close to the flag top
  assert.ok(0.67 + star.boundingBox.max.y <= FLAG_TOP_Y + 0.07, 'star does not tower over the label anchor');
});

test('kits follow the tier: none at 1, kit2 + trim at 2, everything at 3', () => {
  const towers = [{ id: 'p', owner: 'player', troops: 5, tier: 1 }];
  const batch = makeBatch(towers);
  batch.sync(towers, 0.016, 0);
  assert.deepEqual(kitsOf(batch, 0), { kit2: 0, kit3: 0, trim: 0, star: 0 });
  assert.equal(batch.trim.visible, false, 'no draw call without upgrades');
  towers[0].tier = 2;
  batch.sync(towers, 0.016, 0);
  let k = kitsOf(batch, 0);
  assert.ok(k.kit2 > 0.99 && k.trim > 0.99 && k.kit3 === 0 && k.star === 0, JSON.stringify(k));
  towers[0].tier = 3;
  batch.sync(towers, 0.016, 0);
  k = kitsOf(batch, 0);
  assert.ok(k.kit2 > 0.99 && k.kit3 > 0.99 && k.star > 0.99, JSON.stringify(k));
  batch.dispose();
});

test('only real strength shows: neutral never, enemy only with enemyTiers', () => {
  const towers = [
    { id: 'n', owner: 'neutral', troops: 30, tier: 3 },
    { id: 'e', owner: 'enemy', troops: 30, tier: 3 },
  ];
  const batch = makeBatch(towers);
  batch.sync(towers, 0.016, 0, { tiers: true });
  assert.equal(kitsOf(batch, 0).kit2, 0);
  assert.equal(kitsOf(batch, 1).kit2, 0, 'no bonus, no look');
  batch.sync(towers, 0.016, 0, { tiers: true, enemyTiers: true });
  assert.equal(kitsOf(batch, 0).kit3, 0);
  assert.ok(kitsOf(batch, 1).kit3 > 0.99);
  batch.dispose();
});

test('downgrades wait a second (no flicker), captures reset at once, kits animate in', () => {
  const towers = [{ id: 'p', owner: 'player', troops: 14, tier: 2 }];
  const batch = makeBatch(towers, false);
  for (let i = 0; i < 30; i++) batch.sync(towers, 1 / 60, i / 60);
  assert.ok(kitsOf(batch, 0).kit2 > 0.95, 'grown in after half a second');
  towers[0].tier = 1;
  for (let i = 0; i < 30; i++) batch.sync(towers, 1 / 60, 1);
  assert.ok(kitsOf(batch, 0).kit2 > 0.95, 'a short dip below 12 keeps the look');
  towers[0].tier = 2;
  batch.sync(towers, 1 / 60, 1);
  towers[0].tier = 1;
  for (let i = 0; i < 120; i++) batch.sync(towers, 1 / 60, 2);
  assert.equal(kitsOf(batch, 0).kit2, 0, 'a lasting drop removes it gently');
  towers[0].tier = 3;
  for (let i = 0; i < 60; i++) batch.sync(towers, 1 / 60, 3);
  towers[0].owner = 'enemy';
  towers[0].tier = 1;
  batch.reducedMotion = true;
  batch.sync(towers, 1 / 60, 4);
  assert.equal(kitsOf(batch, 0).kit3, 0, 'a captured fort loses its old upgrades immediately');
  batch.dispose();
});
