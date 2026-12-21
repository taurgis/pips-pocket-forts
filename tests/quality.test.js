import test from 'node:test';
import assert from 'node:assert/strict';
import { QualityManager, detectInitialTier, ParticleBudget, QUALITY_PRESETS } from '../src/render/QualityManager.js';

function renderer() {
  return {
    ratio: 1,
    shadowMap: { enabled: true },
    setPixelRatio(value) { this.ratio = value; },
    getPixelRatio() { return this.ratio; },
  };
}

function sampleAt(monitor, fps, seconds = 2.5) {
  const frames = Math.round(fps * seconds);
  for (let i = 0; i < frames; i++) monitor.sample(1 / fps);
}

test('initial tier uses capability signals with a mobile-aware default', () => {
  assert.equal(detectInitialTier({ hardwareConcurrency: 2, deviceMemory: 2 }), 'low');
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8, mobile: true }), 'medium');
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8 }), 'high');
});

test('manual quality modes apply bounded DPR and shadow presets', () => {
  const gpu = renderer();
  const monitor = new QualityManager(gpu, { mode: 'battery', devicePixelRatio: 3 });
  assert.equal(monitor.tier, 'low');
  assert.equal(gpu.ratio, 1);
  assert.equal(gpu.shadowMap.enabled, false);
  monitor.setMode('high');
  assert.equal(monitor.tier, 'high');
  assert.equal(gpu.ratio, 3 > QUALITY_PRESETS.high.pixelRatioCap ? 2 : 3);
  assert.equal(gpu.shadowMap.enabled, true);
});

test('low rain shifts eight particles to feedback while total and other tiers stay fixed', () => {
  const allocation = (tier) => {
    const preset = QUALITY_PRESETS[tier];
    return { total: preset.particles, weather: preset.weatherParticles, effects: preset.minEffectParticles };
  };
  assert.deepEqual(allocation('high'), { total: 180, weather: 160, effects: 20 });
  assert.deepEqual(allocation('medium'), { total: 90, weather: 80, effects: 10 });
  assert.deepEqual(allocation('low'), { total: 36, weather: 24, effects: 12 });

  const budget = new ParticleBudget(QUALITY_PRESETS.low);
  budget.setWeather(32);
  assert.equal(budget.weather, 24);
  assert.equal(budget.effects, 12);
  assert.equal(budget.weatherDropped, 8);
  assert.equal(budget.weather + budget.effects, 36);

  budget.setWeather(0);
  assert.equal(budget.weather, 0);
  assert.equal(budget.effects, 36);
  assert.equal(budget.weatherDropped, 0);
  budget.setWeather(32);
  assert.equal(budget.weather, 24, 'same-tier requests must not drift downward');
  assert.equal(budget.effects, 12);
  assert.equal(budget.weatherDropped, 8);
});

test('high supersamples standard displays while balanced caps high-DPI mobile screens', () => {
  const highGPU = renderer();
  const high = new QualityManager(highGPU, { mode: 'high', devicePixelRatio: 1 });
  assert.equal(highGPU.ratio, 1.25);
  const mobileGPU = renderer();
  const mobile = new QualityManager(mobileGPU, { mode: 'balanced', devicePixelRatio: 3 });
  assert.equal(mobileGPU.ratio, 1.5);
  assert.equal(high.tier, 'high');
  assert.equal(mobile.tier, 'medium');
});

test('auto quality downgrades after sustained slow frames with hysteresis', () => {
  const monitor = new QualityManager(renderer(), { mode: 'auto', initialTier: 'high', devicePixelRatio: 2 });
  monitor.time = 10;
  monitor.cooldown = 0;
  sampleAt(monitor, 30);
  assert.equal(monitor.tier, 'high');
  sampleAt(monitor, 30);
  assert.equal(monitor.tier, 'medium');
  assert.equal(monitor.badWindows, 0);
});

test('auto quality upgrades only after sustained fast frames and respects cooldown', () => {
  const monitor = new QualityManager(renderer(), { mode: 'auto', initialTier: 'low', devicePixelRatio: 2 });
  monitor.time = 10;
  monitor.cooldown = 0;
  for (let window = 0; window < 3; window++) {
    sampleAt(monitor, 60);
    monitor.cooldown = 0;
  }
  assert.equal(monitor.tier, 'low');
  sampleAt(monitor, 60);
  assert.equal(monitor.tier, 'medium');
  const tier = monitor.tier;
  sampleAt(monitor, 60);
  assert.equal(monitor.tier, tier);
});

test('long background gaps are ignored rather than triggering a downgrade', () => {
  const monitor = new QualityManager(renderer(), { mode: 'auto', initialTier: 'high' });
  monitor.sample(2);
  assert.equal(monitor.windowFrames, 0);
  assert.equal(monitor.tier, 'high');
});

test('quality presets define 30 fps target for low tier and 60 fps for medium and high', () => {
  assert.equal(QUALITY_PRESETS.low.targetFps, 30);
  assert.equal(QUALITY_PRESETS.medium.targetFps, 60);
  assert.equal(QUALITY_PRESETS.high.targetFps, 60);
});

test('auto quality on low tier recovers cleanly under 30 fps pacing without false downgrades', () => {
  const monitor = new QualityManager(renderer(), { mode: 'auto', initialTier: 'low', devicePixelRatio: 2 });
  monitor.time = 10;
  monitor.cooldown = 0;

  // Steady 30 fps pacing should count as good windows and not trap the user on low.
  for (let window = 0; window < 3; window++) {
    sampleAt(monitor, 30);
    monitor.cooldown = 0;
  }
  assert.equal(monitor.tier, 'low');
  assert.equal(monitor.badWindows, 0);
  assert.equal(monitor.goodWindows, 3);

  sampleAt(monitor, 30);
  assert.equal(monitor.tier, 'medium');
  assert.equal(monitor.preset.targetFps, 60);

  // Respect ceiling when hardware is capped at low.
  const capped = new QualityManager(renderer(), { mode: 'auto', initialTier: 'low', ceiling: 'low', devicePixelRatio: 2 });
  capped.time = 10;
  capped.cooldown = 0;
  for (let window = 0; window < 5; window++) {
    sampleAt(capped, 30);
    capped.cooldown = 0;
  }
  assert.equal(capped.tier, 'low');
});

test('quality sampling is skipped while the render loop is suspended', () => {
  const monitor = new QualityManager(renderer(), { mode: 'auto', initialTier: 'high', devicePixelRatio: 2 });
  monitor.time = 10;
  monitor.cooldown = 0;
  monitor.sample(1 / 60);
  assert.equal(monitor.windowFrames, 1);

  monitor.setSuspended(true);
  assert.equal(monitor.windowFrames, 0);
  assert.equal(monitor.windowTime, 0);

  sampleAt(monitor, 15, 6);
  assert.equal(monitor.windowFrames, 0);
  assert.equal(monitor.badWindows, 0);
  assert.equal(monitor.tier, 'high');

  monitor.setSuspended(false);
  sampleAt(monitor, 30);
  sampleAt(monitor, 30);
  assert.equal(monitor.tier, 'medium');
});
