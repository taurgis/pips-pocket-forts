// SPDX-License-Identifier: MIT
import { distanceToRoad } from '../src/render/board/road-curves.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ANIMAL_VARIANTS,
  VARIANT_COUNT,
  variantIndexFor,
  variantForTower,
  resolveVariant,
  resolveVariantIndex,
  createCadetGeometries,
  createCadetMaterials,
  createHabitatGeometry,
  createHabitatGeometries,
  createHabitatMaterial,
  createHabitatMaterials,
  habitatClearanceReport,
  HABITAT_RADIUS_BUDGET,
  HABITAT_MAX_SCALE,
} from '../src/render/animals/animal-variants.js';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { linkCurveParams, evalLinkCurve } from '../src/render/animals/cadet-spatial.js';
import { LEVELS } from '../src/levels/index.js';
import { ownerInfo } from '../src/render/palette.js';

const EXPECTED_PAIRS = [
  'treehouse/squirrel',
  'cottage/hedgehog',
  'fox-den/fox',
  'rabbit-burrow/rabbit',
  'owl-nest/owl',
];
const OWNERS = ['player', 'enemy', 'enemy2', 'enemy3', 'neutral'];

function triangles(geometry) {
  return (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
}

function assertFiniteAttribute(geometry, name) {
  const attribute = geometry.attributes[name];
  assert.ok(attribute, `missing "${name}" attribute`);
  for (const value of attribute.array) {
    assert.ok(Number.isFinite(value), `"${name}" contains a non-finite value`);
  }
}

function assertFiniteGeometry(geometry) {
  assert.ok(geometry.isBufferGeometry, 'expected a BufferGeometry');
  for (const name of ['position', 'normal', 'uv', 'color']) assertFiniteAttribute(geometry, name);
  if (geometry.index) {
    for (const value of geometry.index.array) assert.ok(Number.isInteger(value) && value >= 0);
  }
  assert.ok(Number.isFinite(geometry.boundingSphere?.radius) && geometry.boundingSphere.radius > 0);
}

function watchDispose(geometry) {
  const state = { disposed: false };
  geometry.addEventListener('dispose', () => { state.disposed = true; });
  return state;
}

/** First campaign tower id per variant index (runtime-derived, hash-agnostic). */
function campaignIdsByVariant(levelId = 0) {
  const byVariant = new Map();
  for (const level of LEVELS) {
    for (const tower of level.towers) {
      const index = variantIndexFor(tower.id, levelId);
      if (!byVariant.has(index)) byVariant.set(index, tower.id);
    }
  }
  return byVariant;
}

function makePositions(ids) {
  const positions = new Map();
  ids.forEach((id, index) => positions.set(id, new THREE.Vector3(index * 1.7, 0.2, (index % 2) * 1.3)));
  positions.set('target', new THREE.Vector3(9, 0.2, 9));
  return positions;
}

test('five stable habitat/animal pairs with unique ids and full metadata', () => {
  assert.equal(ANIMAL_VARIANTS.length, 5);
  assert.equal(VARIANT_COUNT, 5);
  assert.deepEqual(ANIMAL_VARIANTS.map((variant) => variant.pair), EXPECTED_PAIRS);
  assert.equal(new Set(ANIMAL_VARIANTS.map((variant) => variant.id)).size, 5);
  assert.equal(new Set(ANIMAL_VARIANTS.map((variant) => variant.animal)).size, 5);
  assert.equal(new Set(ANIMAL_VARIANTS.map((variant) => variant.habitat)).size, 5);
  for (const variant of ANIMAL_VARIANTS) {
    assert.ok(Object.isFrozen(variant), `${variant.id} metadata must be frozen`);
    assert.equal(variant.pair, `${variant.habitat}/${variant.animal}`);
    assert.ok(variant.habitatLabel.length > 0 && variant.animalLabel.length > 0);
    assert.ok(variant.silhouette.length > 0, `${variant.id} needs a silhouette note`);
    for (const key of ['fur', 'furDark', 'cream', 'detail', 'habitat', 'habitatDark']) {
      assert.match(variant.colors[key], /^#[0-9a-f]{6}$/i, `${variant.id} colors.${key}`);
    }
  }
});

test('variant selection is deterministic, salted by level id and independent of Math.random', () => {
  for (const level of LEVELS) {
    for (const tower of level.towers) {
      const first = variantIndexFor(tower.id, level.id);
      assert.equal(variantIndexFor(tower.id, level.id), first, 'same inputs must give the same variant');
      assert.ok(Number.isInteger(first) && first >= 0 && first < VARIANT_COUNT);
      assert.equal(variantForTower(tower.id, level.id), ANIMAL_VARIANTS[first]);
    }
  }
  // A level-id salt changes the mapping deterministically (not randomly).
  const salted = LEVELS.flatMap((level) => level.towers.map((tower) => variantIndexFor(tower.id, level.id)));
  const saltedAgain = LEVELS.flatMap((level) => level.towers.map((tower) => variantIndexFor(tower.id, level.id)));
  assert.deepEqual(saltedAgain, salted);

  // three.js only uses Math.random for UUIDs; pin it to a constant and prove
  // variant selection and geometry content do not depend on it.
  const ids = LEVELS.flatMap((level) => level.towers.map((tower) => tower.id));
  const baseline = ids.map((id) => variantIndexFor(id, 7));
  const original = Math.random;
  Math.random = () => 0.123456789;
  try {
    assert.deepEqual(ids.map((id) => variantIndexFor(id, 7)), baseline);
    const patched = createCadetGeometries('fox-den').body.attributes.position.array;
    Math.random = original;
    const reference = createCadetGeometries('fox-den').body.attributes.position.array;
    assert.deepEqual(Array.from(patched), Array.from(reference), 'geometry must not depend on Math.random');
  } finally {
    Math.random = original;
  }
});

test('campaign towers spread across the five variants (tiered by level size)', () => {
  // The campaign grew to 120 levels with mixed tower-id schemes ('p1' vs 'p',
  // 'a', 'b'...). Contract, verified against all 120 levels:
  //  - any salt: no level with 2+ towers shows a single variant, and the
  //    campaign as a whole shows all five variants;
  //  - salt 0 (the default both batches use in game): every level with 4+
  //    towers shows 3+ distinct variants (the fmix32 finalizer in
  //    variantIndexFor keeps even tiny similar id sets spread).
  // A pure hash cannot guarantee the strong tier for arbitrary future id sets
  // or salts; fort<->cadet consistency is asserted separately (same derivation
  // on both batches).
  for (const salt of [0, 7, 42]) {
    const overall = new Set();
    for (const level of LEVELS) {
      const distinct = new Set();
      for (const tower of level.towers) {
        const index = variantIndexFor(tower.id, salt);
        distinct.add(index);
        overall.add(index);
      }
      const count = level.towers.length;
      if (count >= 2) {
        assert.ok(distinct.size >= 2, `level ${level.id} (${count} towers) shows a single variant (salt ${salt})`);
      }
      if (salt === 0 && count >= 4) {
        assert.ok(distinct.size >= 3, `level ${level.id} (${count} towers) only shows ${distinct.size} variants (default salt)`);
      }
    }
    assert.equal(overall.size, VARIANT_COUNT, `all variants must appear (salt ${salt})`);
  }
});

test('resolveVariant accepts index, id, animal and pair; rejects unknowns', () => {
  ANIMAL_VARIANTS.forEach((variant, index) => {
    assert.equal(resolveVariant(index), variant);
    assert.equal(resolveVariant(variant.id), variant);
    assert.equal(resolveVariant(variant.animal), variant);
    assert.equal(resolveVariant(variant.pair), variant);
    assert.equal(resolveVariantIndex(variant.pair), index);
    assert.equal(resolveVariantIndex(index), index);
  });
  assert.equal(resolveVariant('dragon'), null);
  assert.equal(resolveVariant(99), null);
  assert.equal(resolveVariant(-1), null);
  assert.equal(resolveVariant(null), null);
  assert.equal(resolveVariant(undefined), null);
  assert.equal(resolveVariantIndex('dragon'), -1);
  assert.equal(resolveVariantIndex(undefined), -1);
});

test('cadet geometries are finite, low-poly, readable and disposable', () => {
  for (const variant of ANIMAL_VARIANTS) {
    const { body, accent } = createCadetGeometries(variant.id);
    assertFiniteGeometry(body);
    assertFiniteGeometry(accent);

    const budget = triangles(body) + triangles(accent);
    assert.ok(budget <= 520, `${variant.pair} uses ${budget} triangles (budget 520)`);

    const box = new THREE.Box3().expandByObject(new THREE.Mesh(body)).union(
      new THREE.Box3().expandByObject(new THREE.Mesh(accent)),
    );
    const height = box.max.y;
    assert.ok(height >= 0.9 && height <= 1.8, `${variant.pair} height ${height} should read ~1.6-2x the old 0.75 cadet`);
    assert.ok(box.min.y >= -0.02, `${variant.pair} feet must sit at the origin (min.y ${box.min.y})`);
    assert.ok(box.max.x - box.min.x <= 1.2, `${variant.pair} too wide`);
    assert.ok(box.max.z - box.min.z <= 1.2, `${variant.pair} too deep`);

    // Accent is painted white so the instanced owner color tints it cleanly;
    // body carries real fur/cream/ink vertex colors.
    for (const value of accent.attributes.color.array) {
      assert.ok(value > 0.99, `${variant.pair} accent must be white for instanceColor tinting`);
    }
    assert.ok(Array.from(body.attributes.color.array).some((value) => value < 0.9), `${variant.pair} body needs fur colors`);

    const bodyDispose = watchDispose(body);
    const accentDispose = watchDispose(accent);
    body.dispose();
    accent.dispose();
    assert.ok(bodyDispose.disposed && accentDispose.disposed, `${variant.pair} geometries must dispose`);
  }
  assert.throws(() => createCadetGeometries('dragon'), /unknown variant/);
});

test('habitat architectures are finite, bounded, owner-kitted and disposable', () => {
  for (const variant of ANIMAL_VARIANTS) {
    const { structure, accent } = createHabitatGeometries(variant.id);
    assertFiniteGeometry(structure);
    assertFiniteGeometry(accent);

    // Full architectures replace the fort superstructure: doc budget is
    // <= ~550 triangles per habitat (structure + accent combined).
    const budget = triangles(structure) + triangles(accent);
    assert.ok(budget <= 550, `${variant.pair} uses ${budget} triangles (budget 550)`);

    // Height/footprint: tall enough to read as a building, inside the radius
    // budget so the placed extent stays inside the cadet clearance circle.
    const { min, max } = structure.boundingBox;
    assert.ok(max.y >= 0.6 && max.y <= 2.8, `${variant.pair} habitat height ${max.y}`);
    let rawRadius = 0;
    for (const geometry of [structure, accent]) {
      const array = geometry.attributes.position.array;
      for (let i = 0; i < array.length; i += 3) {
        rawRadius = Math.max(rawRadius, Math.hypot(array[i], array[i + 2]));
      }
    }
    assert.ok(rawRadius <= HABITAT_RADIUS_BUDGET, `${variant.pair} raw radius ${rawRadius} > ${HABITAT_RADIUS_BUDGET}`);
    // Mound/hill lower halves are intentionally buried below the platform.
    assert.ok(min.y >= -0.7, `${variant.pair} sinks too far (min.y ${min.y})`);

    // Owner kit: accent is painted white for instanceColor tinting; structure
    // carries the matte nature palette (bark/leaf/earth/stone/thatch).
    for (const value of accent.attributes.color.array) {
      assert.ok(value > 0.99, `${variant.pair} accent must be white for instanceColor tinting`);
    }
    assert.ok(Array.from(structure.attributes.color.array).some((value) => value < 0.9), `${variant.pair} structure needs nature colors`);

    const structureDispose = watchDispose(structure);
    const accentDispose = watchDispose(accent);
    structure.dispose();
    accent.dispose();
    assert.ok(structureDispose.disposed && accentDispose.disposed, `${variant.pair} geometries must dispose`);
  }
  assert.throws(() => createHabitatGeometries('dragon'), /unknown variant/);
  // Compat wrapper: structure geometry alone.
  const compat = createHabitatGeometry('fox-den');
  assertFiniteGeometry(compat);
  compat.dispose();
});

test('clearance report: placed extent stays inside the cadet clearance circle', () => {
  const report = habitatClearanceReport();
  assert.equal(report.length, VARIANT_COUNT);
  assert.ok(Object.isFrozen(report), 'report is frozen');
  for (const entry of report) {
    assert.ok(Object.isFrozen(entry), `${entry.id} entry is frozen`);
    assert.ok(entry.rawRadius <= HABITAT_RADIUS_BUDGET, `${entry.id} raw radius ${entry.rawRadius}`);
    assert.ok(entry.placedRadius <= 1.02, `${entry.id} placed radius ${entry.placedRadius} exceeds FORT_CLEARANCE_RADIUS 1.02`);
    assert.ok(entry.topY > 0 && Number.isFinite(entry.topY), `${entry.id} topY ${entry.topY}`);
    assert.equal(entry.maxScale, HABITAT_MAX_SCALE);
    assert.ok(Math.abs(entry.placedRadius - entry.rawRadius * HABITAT_MAX_SCALE) < 1e-9);
  }
  // Cached: a second call returns the same frozen array.
  assert.equal(habitatClearanceReport(), report);
});

test('habitat materials stay matte: high roughness, no metalness, no emissive or additive glow', () => {
  const materials = createHabitatMaterials();
  for (const [name, material] of Object.entries(materials)) {
    assert.ok(material.isMeshStandardMaterial, `${name} should be MeshStandardMaterial`);
    assert.ok(material.vertexColors, `${name} should use vertex colors`);
    assert.ok(material.roughness >= 0.85, `${name} roughness ${material.roughness}`);
    assert.equal(material.metalness, 0);
    assert.equal(material.emissive.getHex(), 0, `${name} must not glow`);
    assert.equal(material.blending, THREE.NormalBlending, `${name} must not blend additively`);
    const state = watchDispose(material);
    material.dispose();
    assert.ok(state.disposed);
  }
});

test('materials stay matte: high roughness, no metalness, no emissive or additive glow', () => {
  const materials = { ...createCadetMaterials(), habitat: createHabitatMaterial() };
  for (const [name, material] of Object.entries(materials)) {
    assert.ok(material.isMeshStandardMaterial, `${name} should be MeshStandardMaterial`);
    assert.ok(material.vertexColors, `${name} should use vertex colors`);
    assert.ok(material.roughness >= 0.85, `${name} roughness ${material.roughness}`);
    assert.equal(material.metalness, 0);
    assert.equal(material.emissive.getHex(), 0, `${name} must not glow`);
    assert.equal(material.blending, THREE.NormalBlending, `${name} must not blend additively`);
    assert.equal(material.transparent, false);
    const state = watchDispose(material);
    material.dispose();
    assert.ok(state.disposed);
  }
});

test('CadetBatch keeps the BoardScene API and derives each animal from group.from', () => {
  const parent = new THREE.Group();
  const batch = new CadetBatch(parent, 16);
  assert.ok(parent.children.includes(batch.group));
  assert.equal(typeof batch.attach, 'function');
  assert.equal(typeof batch.sync, 'function');
  assert.equal(typeof batch.dispose, 'function');
  assert.equal(batch.reducedMotion, false);
  batch.attach(parent);
  assert.equal(parent.children.length, 1, 'attach() to the same parent is a no-op');

  const byVariant = campaignIdsByVariant();
  assert.equal(byVariant.size, VARIANT_COUNT);
  const ids = [...byVariant.values()];
  const positions = makePositions([...ids, 'target']);
  const groups = ids.map((id, index) => ({
    from: id, to: 'target', owner: OWNERS[index], count: 1, progress: 0.5,
  }));

  const geometriesBefore = batch.variants.map((variant) => variant.body.geometry);
  batch.sync(groups, positions, 0);
  batch.sync(groups, positions, 0.05);
  assert.deepEqual(batch.variants.map((variant) => variant.body.geometry), geometriesBefore,
    'sync must not recreate geometry');

  let total = 0;
  batch.variants.forEach((variant, index) => {
    const expectedId = byVariant.get(index);
    const expectedOwner = OWNERS[ids.indexOf(expectedId)];
    assert.equal(variant.count, 1, `${variant.id} should have exactly one cadet`);
    assert.equal(variant.body.count, 1);
    assert.equal(variant.accent.count, 1);
    assert.ok(variant.body.visible && variant.accent.visible);
    total += variant.count;

    const matrix = variant.body.instanceMatrix.array;
    for (let i = 0; i < 16; i++) assert.ok(Number.isFinite(matrix[i]), 'instance matrix must be finite');

    // Owner color rides on the accent (scarf/headwear) via instanceColor.
    const color = new THREE.Color();
    variant.accent.getColorAt(0, color);
    const expected = new THREE.Color(ownerInfo(expectedOwner).color);
    assert.ok(Math.abs(color.r - expected.r) < 1e-4
      && Math.abs(color.g - expected.g) < 1e-4
      && Math.abs(color.b - expected.b) < 1e-4,
    `${variant.id} accent should be owner color ${ownerInfo(expectedOwner).color}`);

    // Cadet is placed halfway along its winding road (progress 0.5).
    const from = positions.get(expectedId);
    const to = positions.get('target');
    const midX = (from.x + to.x) / 2;
    const midZ = (from.z + to.z) / 2;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const L = Math.hypot(dx, dz);
    const curve = linkCurveParams(expectedId, 'target', from.x, from.z, to.x, to.z, batch.fortX, batch.fortZ, batch.fortCount, batch.fortIndex.get(expectedId) ?? -1, batch.fortIndex.get('target') ?? -1);
    const off = evalLinkCurve(curve.arc, curve.sWave, 0.5);
    const expX = midX + (dz / L) * off;
    const expZ = midZ - (dx / L) * off;
    // The cadet walks the shared road curve by arc length: it sits ON the road
    // centreline, within the S-wave's small arc-vs-chord midpoint shift.
    const road = batch.roadInfoFor(groups.find((g) => g.from === expectedId), from, to).road;
    assert.ok(distanceToRoad(road, matrix[12], matrix[14]) < 1e-3, `${variant.id} stays on the road`);
    assert.ok(Math.hypot(matrix[12] - expX, matrix[14] - expZ) < 0.15, `${variant.id} near the road midpoint`);
  });
  assert.equal(total, groups.length);
  batch.dispose();
});

test('optional metadata overrides (setLevelContext, tower map, group.variant) win over the hash', () => {
  const parent = new THREE.Group();
  const batch = new CadetBatch(parent, 8);
  const byVariant = campaignIdsByVariant();
  const id = byVariant.get(0);
  const positions = makePositions([id, 'target']);
  const group = { from: id, to: 'target', owner: 'player', count: 1, progress: 0.5 };
  const activeIndex = () => batch.variants.findIndex((variant) => variant.count > 0);

  // Default: unsalted hash.
  batch.sync([group], positions, 0);
  assert.equal(activeIndex(), variantIndexFor(id, 0));

  // Level-id salt (find a tower whose mapping actually changes with the salt).
  const salted = LEVELS.flatMap((level) => level.towers)
    .find((tower) => variantIndexFor(tower.id, 0) !== variantIndexFor(tower.id, 7));
  assert.ok(salted, 'expected some tower to change variant under a level salt');
  const saltedPositions = makePositions([salted.id, 'target']);
  batch.setLevelContext(7);
  batch.sync([{ ...group, from: salted.id }], saltedPositions, 0);
  assert.equal(activeIndex(), variantIndexFor(salted.id, 7));

  // Explicit per-tower map.
  batch.setLevelContext(0, new Map([[id, 'owl']]));
  batch.sync([group], positions, 0);
  assert.equal(activeIndex(), resolveVariantIndex('owl-nest'));

  // Per-group override beats the map; invalid override falls back to the hash.
  batch.sync([{ ...group, variant: 'rabbit-burrow/rabbit' }], positions, 0);
  assert.equal(activeIndex(), resolveVariantIndex('rabbit'));
  batch.setLevelContext(0, null);
  batch.sync([{ ...group, variant: 'dragon' }], positions, 0);
  assert.equal(activeIndex(), variantIndexFor(id, 0));

  // Resetting the context restores the unsalted hash (cache was cleared).
  batch.setLevelContext(7);
  batch.setLevelContext(0);
  batch.sync([group], positions, 0);
  assert.equal(activeIndex(), variantIndexFor(id, 0));
  batch.dispose();
});

test('sync compacts groups with missing positions and caps at maxCadets', () => {
  const parent = new THREE.Group();
  const batch = new CadetBatch(parent, 16);
  const byVariant = campaignIdsByVariant();
  const ids = [...byVariant.values()];
  const positions = makePositions([...ids, 'target']);
  const valid = (id, progress = 0.5) => ({ from: id, to: 'target', owner: 'player', count: 1, progress });

  batch.sync([valid(ids[0]), { from: 'ghost', to: 'target', owner: 'enemy', count: 1, progress: 0.5 }, valid(ids[1])], positions, 0);
  assert.equal(batch.variants.reduce((sum, variant) => sum + variant.count, 0), 2, 'invalid groups are skipped');

  // Compacted: the second valid cadet sits at index 0 of its own variant mesh.
  const second = batch.variants[variantIndexFor(ids[1], 0)];
  assert.equal(second.count, 1);
  const matrix = second.body.instanceMatrix.array;
  const from = positions.get(ids[1]);
  const to = positions.get('target');
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const L = Math.hypot(dx, dz);
  const curve = linkCurveParams(ids[1], 'target', from.x, from.z, to.x, to.z, batch.fortX, batch.fortZ, batch.fortCount, batch.fortIndex.get(ids[1]) ?? -1, batch.fortIndex.get('target') ?? -1);
  const off = evalLinkCurve(curve.arc, curve.sWave, 0.5);
  const expX = (from.x + to.x) / 2 + (dz / L) * off;
  assert.ok(Math.abs(matrix[12] - expX) < 0.15, 'no stale matrix gaps');

  const tiny = new CadetBatch(new THREE.Group(), 2);
  tiny.sync(ids.map((id) => valid(id)), positions, 0);
  assert.equal(tiny.variants.reduce((sum, variant) => sum + variant.count, 0), 2, 'maxCadets caps the army');
  batch.dispose();
  tiny.dispose();
});

test('reducedMotion freezes bob and rock; normal motion animates them', () => {
  const parent = new THREE.Group();
  const batch = new CadetBatch(parent, 4);
  const id = campaignIdsByVariant().get(0);
  const positions = makePositions([id, 'target']);
  const groups = [{ from: id, to: 'target', owner: 'player', count: 1, progress: 0.5 }];
  const variant = batch.variants[variantIndexFor(id, 0)];

  batch.reducedMotion = true;
  batch.sync(groups, positions, 0.05);
  const still = Array.from(variant.body.instanceMatrix.array.slice(0, 16));
  batch.sync(groups, positions, 0.97);
  assert.deepEqual(Array.from(variant.body.instanceMatrix.array.slice(0, 16)), still,
    'reduced motion must not animate with elapsed time');
  assert.ok(Math.abs(still[13] - (0.2 + 0.14)) < 1e-5, 'feet stay at path height');

  batch.reducedMotion = false;
  batch.sync(groups, positions, 0.05);
  const animated = Array.from(variant.body.instanceMatrix.array.slice(0, 16));
  assert.notDeepEqual(animated, still, 'normal motion bobs/rocks with elapsed time');
  batch.dispose();
});

test('dispose releases every geometry and material and detaches the group', () => {
  const parent = new THREE.Group();
  const batch = new CadetBatch(parent, 4);
  const states = [];
  const geometries = new Set();
  const materials = new Set();
  batch.group.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) materials.add(object.material);
  });
  assert.equal(geometries.size, 10, '5 variants x 2 geometries');
  assert.equal(materials.size, 2, '2 shared materials');
  for (const disposable of [...geometries, ...materials]) states.push(watchDispose(disposable));
  assert.equal(states.length, 12);
  batch.sync([{ from: 'a', to: 'b', owner: 'player', count: 1, progress: 0.5 }],
    makePositions(['a', 'b']), 0);
  assert.ok(batch.variantCache.size > 0);
  batch.dispose();
  for (const state of states) assert.ok(state.disposed, 'every geometry/material must be disposed');
  assert.equal(parent.children.length, 0, 'group detaches from its parent');
  assert.equal(batch.variantCache.size, 0);
});
