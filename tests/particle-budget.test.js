import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Effects } from '../src/render/board/Effects.js';
import { ParticleBudget, QUALITY_PRESETS } from '../src/render/QualityManager.js';
import { BIOME_VARIANTS, weatherForBiome } from '../src/render/biomes/biome-variants.js';

function harness(preset, weatherCount) {
  const root = new THREE.Group();
  const environment = new THREE.Group();
  root.add(environment);
  const weather = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.1, 0.1, 0.1),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
    Math.max(1, weatherCount),
  );
  weather.renderOrder = 3;
  weather.count = weatherCount;
  environment.add(weather);
  const effects = new Effects(root);
  effects.setQuality(preset);
  return { root, weather, effects };
}

function disposeHarness({ root, weather, effects }) {
  effects.dispose();
  weather.dispose();
  weather.geometry.dispose();
  weather.material.dispose();
  root.clear();
}

test('every biome and tier applies exact weather caps without erasing minimum gameplay effects', () => {
  for (const [tier, preset] of Object.entries(QUALITY_PRESETS)) {
    assert.equal(preset.weatherParticles + preset.minEffectParticles, preset.particles);
    for (const biome of Object.values(BIOME_VARIANTS)) {
      const descriptor = weatherForBiome(biome, { tier });
      const expectedWeather = Math.min(descriptor.count, preset.weatherParticles);
      const budget = new ParticleBudget(preset);
      budget.setWeather(descriptor.count);
      assert.equal(budget.weather, expectedWeather, `${tier}/${biome.id} exact weather allocation`);
      assert.equal(budget.effects, preset.particles - expectedWeather, `${tier}/${biome.id} exact effects allocation`);
      assert.equal(budget.weather + budget.effects, preset.particles, `${tier}/${biome.id} total`);
      assert.ok(budget.effects >= preset.minEffectParticles, `${tier}/${biome.id} effects minimum`);
      assert.equal(budget.weatherDropped, descriptor.count - expectedWeather, `${tier}/${biome.id} visible weather cap`);
      if (tier === 'low' && biome.id === 'rain') {
        assert.equal(descriptor.count, 32);
        assert.equal(budget.weather, 24);
        assert.equal(budget.effects, 12);
        assert.equal(budget.weatherDropped, 8);
      }
    }
  }
});

test('legacy observer preserves an already allocated weather count and reports dropped effect requests', () => {
  for (const [tier, preset] of Object.entries(QUALITY_PRESETS)) {
    // The live BoardScene applies the shared cap before this legacy read-only
    // path sees the mesh. The observer itself must never rewrite weather.count.
    const context = harness(preset, preset.weatherParticles);
    const { effects, weather } = context;
    assert.equal(effects.limit, preset.minEffectParticles, tier);
    effects.confetti({ x: 0, y: 0, z: 0 }, preset.particles);
    effects.update(0);
    const stats = effects.getStats();
    assert.equal(weather.count, preset.weatherParticles, 'legacy observer must not silently cap weather');
    assert.equal(stats.active, preset.minEffectParticles);
    assert.equal(stats.combinedActive, preset.particles);
    assert.equal(stats.combinedLimit, preset.particles);
    assert.equal(stats.dropped, preset.particles - preset.minEffectParticles);
    assert.equal(stats.budget.weather, preset.weatherParticles);
    assert.equal(stats.budget.weatherDropped, 0);
    assert.equal(stats.budget.capWeather, false);
    disposeHarness(context);
  }
});

test('low weather demand releases its unused reservation to gameplay effects', () => {
  const context = harness(QUALITY_PRESETS.high, 32);
  const { effects } = context;
  assert.equal(effects.limit, 148);
  effects.confetti({ x: 0, y: 0, z: 0 }, 160);
  effects.update(0);
  const stats = effects.getStats();
  assert.equal(stats.active, 148);
  assert.equal(stats.weather, 32);
  assert.equal(stats.combinedActive, 180);
  assert.equal(stats.dropped, 12);
  disposeHarness(context);
});

test('tier transition is conservative before refreshWeather and exact on the next update', () => {
  const context = harness(QUALITY_PRESETS.high, 32);
  const { effects, weather } = context;
  assert.equal(effects.limit, 148);

  // BoardScene.setQuality calls Effects before refreshWeather changes the count.
  effects.setQuality(QUALITY_PRESETS.medium);
  assert.equal(effects.limit, 10, 'old high count must not over-allocate during transition');
  weather.count = 14;
  effects.update(0);
  assert.equal(effects.limit, 76);
  assert.equal(effects.getStats().combinedLimit, 90);

  weather.count = 80;
  effects.update(0);
  assert.equal(effects.limit, 10);
  assert.equal(effects.getStats().combinedLimit, 90);
  weather.count = 0;
  effects.update(0);
  assert.equal(effects.limit, 90);
  disposeHarness(context);
});

test('an explicit shared budget caps and reports weather, then releases effects dynamically', () => {
  const context = harness(QUALITY_PRESETS.high, 160);
  const { effects, weather } = context;
  const budget = new ParticleBudget(QUALITY_PRESETS.high);
  budget.setWeather(200);
  assert.equal(budget.weather, 160);
  assert.equal(budget.effects, 20);
  assert.equal(budget.weatherDropped, 40);

  effects.setQuality(QUALITY_PRESETS.high, budget);
  weather.count = budget.weather; // BoardScene owner applies the shared allocation.
  effects.confetti({ x: 0, y: 0, z: 0 }, 180);
  effects.update(0);
  assert.equal(effects.getStats().shared, true);
  assert.equal(effects.getStats().combinedActive, 180);

  budget.setWeather(32);
  weather.count = budget.weather;
  effects.update(0);
  assert.equal(effects.limit, 148);
  assert.equal(effects.getStats().combinedLimit, 180);
  assert.throws(() => effects.setQuality(QUALITY_PRESETS.medium, budget), /does not match/);
  disposeHarness(context);
});

test('shrinking the ring retires out-of-budget particles and a zero budget is safe', () => {
  const context = harness(QUALITY_PRESETS.high, 32);
  const { effects, weather } = context;
  effects.cursor = 140;
  effects.confetti({ x: 0, y: 0, z: 0 }, 148);
  effects.update(0);
  assert.equal(effects.mesh.count, 148);

  const lowBudget = new ParticleBudget(QUALITY_PRESETS.low);
  lowBudget.setWeather(32);
  weather.count = lowBudget.weather;
  effects.setQuality(QUALITY_PRESETS.low, lowBudget);
  assert.equal(weather.count, 24);
  assert.equal(lowBudget.weatherDropped, 8);
  assert.equal(effects.limit, 12);
  assert.equal(effects.cursor, 0);
  effects.confetti({ x: 0, y: 0, z: 0 }, 26);
  effects.update(0);
  assert.equal(effects.mesh.count, 12);
  assert.equal(effects.getStats().combinedActive, 36);
  assert.equal(effects.getStats().shared, true);
  assert.ok(effects.retired > 0);
  disposeHarness(context);

  const zeroPreset = { ...QUALITY_PRESETS.low, particles: 0, weatherParticles: 0, minEffectParticles: 0 };
  const zero = harness(zeroPreset, 0);
  assert.equal(zero.effects.limit, 0);
  assert.equal(zero.effects.spawn(new THREE.Vector3(), '#ffffff'), false);
  zero.effects.confetti({ x: 0, y: 0, z: 0 }, 10);
  zero.effects.update(0);
  assert.equal(zero.effects.mesh.count, 0);
  assert.equal(zero.effects.getStats().dropped, 10);
  disposeHarness(zero);
});

test('idle updates do not upload instance buffers and dispose releases the instanced mesh', () => {
  const context = harness(QUALITY_PRESETS.high, 32);
  const { effects } = context;
  const version = effects.mesh.instanceMatrix.version;
  effects.update(0);
  assert.equal(effects.mesh.instanceMatrix.version, version);
  effects.confetti({ x: 0, y: 0, z: 0 }, 1);
  effects.update(0);
  assert.ok(effects.mesh.instanceMatrix.version > version);

  let disposeEvents = 0;
  effects.mesh.addEventListener('dispose', () => { disposeEvents++; });
  effects.dispose();
  assert.equal(disposeEvents, 1);
  assert.equal(effects.mesh.parent, null);
  context.weather.dispose();
  context.weather.geometry.dispose();
  context.weather.material.dispose();
  context.root.clear();
});

test('Effects defaults to 180 for legacy callers and grows lazily on tier upgrades without reallocating on downgrade', () => {
  const root = new THREE.Group();
  const legacy = new Effects(root);
  assert.equal(legacy.maxParticles, 180);
  assert.equal(legacy.mesh.instanceMatrix.count, 180);
  legacy.dispose();

  const lowBudget = new ParticleBudget(QUALITY_PRESETS.low);
  lowBudget.setWeather(0);
  const effects = new Effects(root, QUALITY_PRESETS.low.particles, { budget: lowBudget });
  assert.equal(effects.maxParticles, QUALITY_PRESETS.low.particles);
  assert.equal(effects.pool.length, QUALITY_PRESETS.low.particles);
  assert.equal(effects.mesh.instanceMatrix.count, QUALITY_PRESETS.low.particles);

  effects.confetti({ x: 0, y: 0, z: 0 }, 10);
  effects.update(0.016);
  assert.equal(effects.mesh.count, 10);
  const lowMesh = effects.mesh;
  let lowDisposed = 0;
  lowMesh.addEventListener('dispose', () => { lowDisposed += 1; });

  const medBudget = new ParticleBudget(QUALITY_PRESETS.medium);
  medBudget.setWeather(0);
  effects.setQuality(QUALITY_PRESETS.medium, medBudget);
  assert.equal(lowDisposed, 1, 'old low mesh disposed on growth');
  assert.notEqual(effects.mesh, lowMesh);
  assert.equal(effects.maxParticles, QUALITY_PRESETS.medium.particles);
  assert.equal(effects.pool.length, QUALITY_PRESETS.medium.particles);
  assert.equal(effects.mesh.instanceMatrix.count, QUALITY_PRESETS.medium.particles);
  assert.equal(effects.mesh.count, 10, 'active particles survive growth');

  const highBudget = new ParticleBudget(QUALITY_PRESETS.high);
  highBudget.setWeather(0);
  effects.setQuality(QUALITY_PRESETS.high, highBudget);
  assert.equal(effects.maxParticles, QUALITY_PRESETS.high.particles);
  assert.equal(effects.mesh.instanceMatrix.count, QUALITY_PRESETS.high.particles);
  const highMesh = effects.mesh;

  effects.setQuality(QUALITY_PRESETS.low, lowBudget);
  assert.equal(effects.mesh, highMesh, 'downgrade keeps allocated buffer');
  assert.equal(effects.maxParticles, QUALITY_PRESETS.high.particles);
  assert.equal(effects.limit, QUALITY_PRESETS.low.particles);
  effects.dispose();
  root.clear();
});
