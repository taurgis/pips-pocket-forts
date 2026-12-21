import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// biome-geometry.js builds canvas textures for some features (lollipop swirls).
// Stub just enough DOM for Node, same pattern as tests/biome-integration.test.js.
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

const {
  createTerrain, tierRank,
} = await import('../src/render/biomes/biome-geometry.js');
const {
  createFeatureSystem, FEATURE_IDS,
} = await import('../src/render/biomes/biome-features.js');
const { BIOME_VARIANTS, BIOME_IDS } = await import('../src/render/biomes/biome-variants.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { seededRandom } = await import('../src/render/canvas-textures.js');

function makeCtx(biomeId, seed = 42, preset = QUALITY_PRESETS.high) {
  return {
    random: seededRandom(seed),
    level: { id: 5, towers: [], links: [] },
    biome: BIOME_VARIANTS[biomeId],
    worldWidth: 13,
    worldDepth: 10.5,
    positions: new Map(),
    preset,
  };
}

/** Snapshot every instanced matrix, plain-mesh transform + material opacity under a group. */
function snapshot(group) {
  const matrices = [];
  const transforms = [];
  const opacities = [];
  group.traverse((object) => {
    if (object.isInstancedMesh) matrices.push(Array.from(object.instanceMatrix.array));
    else if (object.isMesh) {
      transforms.push([
        ...object.position.toArray(), ...object.rotation.toArray().slice(0, 3), ...object.scale.toArray(),
      ]);
    }
    const list = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of list) opacities.push(material.opacity);
  });
  return { matrices, transforms, opacities };
}

function assertFiniteGeometry(group, label) {
  let meshes = 0;
  group.traverse((object) => {
    if (!object.geometry) return;
    meshes += 1;
    for (const name of ['position', 'normal']) {
      const attribute = object.geometry.attributes[name];
      if (!attribute) continue;
      assert.ok(attribute.count < 200000, `${label}: ${name} vertex count bounded`);
      for (let i = 0; i < attribute.array.length; i++) {
        assert.ok(Number.isFinite(attribute.array[i]), `${label}: finite ${name}[${i}]`);
      }
    }
  });
  assert.ok(meshes > 0, `${label}: builds at least one mesh`);
}

function disposeGroup(group) {
  group.traverse((object) => {
    if (object.geometry) object.geometry.dispose();
    const list = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
    for (const material of list) {
      for (const value of Object.values(material)) if (value && value.isTexture) value.dispose();
      material.dispose();
    }
  });
}

test('biome geometry sources avoid Math.random and wall-clock APIs', () => {
  for (const file of ['../src/render/biomes/biome-geometry.js', '../src/render/biomes/biome-features.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.equal(code.includes('Math.random'), false, `no Math.random in ${file}`);
    assert.equal(/new Date|Date\.now|performance\.now/.test(code), false, `no wall-clock reads in ${file}`);
  }
});

test('every feature system builds finite, bounded, disposable geometry', () => {
  assert.ok(FEATURE_IDS.length >= 25, 'broad feature vocabulary');
  for (const id of FEATURE_IDS) {
    const system = createFeatureSystem(id, makeCtx('forest'));
    assert.ok(system, `feature ${id} builds`);
    assert.ok(system.group.isObject3D, `${id} returns a group`);
    assert.ok(['low', 'medium', 'high'].includes(system.minTier), `${id} has a valid minTier`);
    assertFiniteGeometry(system.group, id);
    assert.doesNotThrow(() => disposeGroup(system.group), `${id} disposes cleanly`);
  }
  assert.equal(createFeatureSystem('no-such-feature', makeCtx('forest')), null, 'unknown ids return null');
});

test('feature systems are deterministic for the same seed', () => {
  for (const id of FEATURE_IDS) {
    const a = createFeatureSystem(id, makeCtx('neon', 99));
    const b = createFeatureSystem(id, makeCtx('neon', 99));
    assert.deepEqual(snapshot(a.group), snapshot(b.group), `${id} is deterministic`);
    disposeGroup(a.group);
    disposeGroup(b.group);
  }
});

test('feature updaters animate when active and freeze under reduced motion', () => {
  for (const id of FEATURE_IDS) {
    const system = createFeatureSystem(id, makeCtx('winter', 7));
    if (!system.update) {
      disposeGroup(system.group);
      continue;
    }
    // Active motion changes the snapshot between two times…
    system.update(1, false);
    const t1 = snapshot(system.group);
    system.update(2.5, false);
    const t2 = snapshot(system.group);
    assert.notDeepEqual(t2, t1, `${id} animates when motion is allowed`);
    // …and reduced motion freezes it completely (same output at any elapsed).
    system.update(3, true);
    const calmA = snapshot(system.group);
    system.update(99, true);
    const calmB = snapshot(system.group);
    assert.deepEqual(calmB, calmA, `${id} is static under reduced motion`);
    disposeGroup(system.group);
  }
});

test('applyQuality scales instance counts within capacity on every tier', () => {
  for (const id of FEATURE_IDS) {
    const system = createFeatureSystem(id, makeCtx('boss', 3));
    if (!system.applyQuality) {
      disposeGroup(system.group);
      continue;
    }
    for (const tier of ['high', 'medium', 'low']) {
      system.applyQuality(QUALITY_PRESETS[tier]);
      system.group.traverse((object) => {
        if (!object.isInstancedMesh) return;
        assert.ok(object.count >= 0, `${id}/${tier}: non-negative count`);
        assert.ok(object.count <= object.instanceMatrix.count, `${id}/${tier}: count within capacity`);
      });
    }
    disposeGroup(system.group);
  }
});

test('replacement terrains build finite geometry for every non-island style', () => {
  // Every biome's declared terrain style is buildable ('island' is BoardScene's legacy path).
  for (const id of BIOME_IDS) {
    const style = BIOME_VARIANTS[id].terrain.style;
    if (style === 'island') continue;
    const group = createTerrain(style, makeCtx(id, 5));
    assertFiniteGeometry(group, `${id}:${style}`);
    disposeGroup(group);
  }
});

test('fallback slabs preserve vertical offset, mesh count, shading, and shadow flags when island is absent', () => {
  const cases = [
    { style: 'forest', biomeId: 'forest', meshCount: 4, flatShading: false, castShadow: true, topYs: [0.13] },
    { style: 'volcano', biomeId: 'boss', meshCount: 4, flatShading: true, castShadow: true, topYs: [0.13] },
    { style: 'crescent', biomeId: 'night', meshCount: 3, flatShading: false, castShadow: true, topYs: [0.13] },
    { style: 'coast', biomeId: 'coast', meshCount: 3, flatShading: false, castShadow: true, topYs: [0.135, 0.14] },
    { style: 'geode', biomeId: 'crystal', meshCount: 3, flatShading: true, castShadow: false, topYs: [0.13] },
  ];

  for (const { style, biomeId, meshCount, flatShading, castShadow, topYs } of cases) {
    const group = createTerrain(style, makeCtx(biomeId, 5));
    assert.equal(group.children.length, meshCount, `${style}: expected ${meshCount} child meshes`);
    const base = group.children[0];
    assert.equal(base.position.y, -0.12, `${style}: base slab offset y = -0.12`);
    assert.equal(base.castShadow, castShadow, `${style}: base slab castShadow`);
    assert.equal(base.receiveShadow, true, `${style}: base slab receiveShadow`);
    assert.equal(Boolean(base.material.flatShading), flatShading, `${style}: base slab flatShading`);
    topYs.forEach((expectedY, i) => {
      const top = group.children[1 + i];
      assert.equal(top.position.y, expectedY, `${style}: top surface #${i} y = ${expectedY}`);
      assert.equal(top.receiveShadow, true, `${style}: top surface #${i} receiveShadow`);
    });
    disposeGroup(group);
  }
});

test('tierRank orders the quality tiers for feature visibility gating', () => {
  assert.ok(tierRank('high') > tierRank('medium'));
  assert.ok(tierRank('medium') > tierRank('low'));
  assert.equal(tierRank('unknown-tier'), 0, 'unknown tiers fall back to low');
});
