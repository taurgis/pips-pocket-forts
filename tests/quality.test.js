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

test('detectInitialTier classifies legacy iOS and low-capability WebGL GPUs as low without regressing modern devices', () => {
  // iPad Air 2 profile: 3 cores, Safari omits deviceMemory, touch/mobile screen
  const ipadAir2Tier = detectInitialTier({ hardwareConcurrency: 3, deviceMemory: undefined, mobile: true });
  assert.equal(ipadAir2Tier, 'low');

  // Verify iPad Air 2 (1024x768 @ 2x DPR) drawing-buffer load drops from 1.7695 MP (medium) to 0.7864 MP (low)
  const ipadGpu = renderer();
  const ipadMonitor = new QualityManager(ipadGpu, { mode: 'auto', initialTier: ipadAir2Tier, devicePixelRatio: 2 });
  assert.equal(ipadMonitor.tier, 'low');
  const lowPixels = (1024 * ipadGpu.ratio) * (768 * ipadGpu.ratio);
  assert.equal(lowPixels, 1024 * 768);
  const mediumPixels = (1024 * QUALITY_PRESETS.medium.pixelRatioCap) * (768 * QUALITY_PRESETS.medium.pixelRatioCap);
  assert.equal(mediumPixels, 1536 * 1152);
  assert.ok(lowPixels < mediumPixels);

  // Missing half-float render target support forces low
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8, hasHalfFloatRenderTarget: false }), 'low');
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8, hasHalfFloatRenderTarget: true }), 'high');

  // Small maxTextureSize (<= 4096) forces low; larger or unknown values do not
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8, maxTextureSize: 4096 }), 'low');
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8, maxTextureSize: 8192 }), 'high');
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8, maxTextureSize: undefined, hasHalfFloatRenderTarget: undefined }), 'high');
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: 8, maxTextureSize: null }), 'high');

  // Modern 6-core mobile (e.g. modern iPhone/iPad without deviceMemory) stays medium
  assert.equal(
    detectInitialTier({ hardwareConcurrency: 6, deviceMemory: undefined, mobile: true, hasHalfFloatRenderTarget: true, maxTextureSize: 8192 }),
    'medium',
  );

  // Desktop without deviceMemory keeps existing tier selection
  assert.equal(detectInitialTier({ hardwareConcurrency: 4, deviceMemory: undefined, mobile: false }), 'medium');
  assert.equal(detectInitialTier({ hardwareConcurrency: 8, deviceMemory: undefined, mobile: false }), 'high');
  assert.equal(detectInitialTier(), 'high');
});

test('launch downgrade triggers in 1 window below 30 FPS (15 and 20 FPS) and 2 windows at 30 FPS', () => {
  // 15 FPS: immediate single-window downgrade at ~2.53 s
  const at15 = new QualityManager(renderer(), { mode: 'auto', initialTier: 'medium', devicePixelRatio: 2 });
  for (let i = 0; i < 38; i++) at15.sample(1 / 15);
  assert.equal(at15.tier, 'low');
  assert.ok(at15.time >= 2.5 && at15.time <= 3.0);
  assert.equal(at15.cooldown, 8);

  // 20 FPS: immediate single-window downgrade at 2.5 s
  const at20 = new QualityManager(renderer(), { mode: 'auto', initialTier: 'medium', devicePixelRatio: 2 });
  sampleAt(at20, 20, 2.5);
  assert.equal(at20.tier, 'low');
  assert.ok(Math.abs(at20.time - 2.5) < 1e-6);
  assert.equal(at20.cooldown, 8);

  // 30 FPS: stays medium after 1 window (2.5 s), downgrades after 2nd window (5.0 s)
  const at30 = new QualityManager(renderer(), { mode: 'auto', initialTier: 'medium', devicePixelRatio: 2 });
  sampleAt(at30, 30, 2.5);
  assert.equal(at30.tier, 'medium');
  assert.equal(at30.badWindows, 1);
  sampleAt(at30, 30, 2.5);
  assert.equal(at30.tier, 'low');
  assert.ok(Math.abs(at30.time - 5.0) < 1e-6);
  assert.equal(at30.cooldown, 8);
});

test('launch downgrade respects 8s cooldown, mid-session hysteresis, and 5s upgrade gate', () => {
  // Post-change 8s cooldown prevents immediate second downgrade during launch
  const highDrop = new QualityManager(renderer(), { mode: 'auto', initialTier: 'high', devicePixelRatio: 2 });
  sampleAt(highDrop, 20, 2.5);
  assert.equal(highDrop.tier, 'medium');
  sampleAt(highDrop, 20, 7.5); // still inside 8s cooldown
  assert.equal(highDrop.tier, 'medium');

  // Mid-session (< 30 FPS after t >= 5) still requires 2 bad windows (no single-spike oscillation)
  const midSession = new QualityManager(renderer(), { mode: 'auto', initialTier: 'high', devicePixelRatio: 2 });
  midSession.time = 10;
  midSession.cooldown = 0;
  sampleAt(midSession, 20, 2.5);
  assert.equal(midSession.tier, 'high');
  assert.equal(midSession.badWindows, 1);
  sampleAt(midSession, 20, 2.5);
  assert.equal(midSession.tier, 'medium');

  // Upgrades remain gated at time >= 5: window 1 (2.5s) at 60 FPS does not count toward goodWindows
  const upgrader = new QualityManager(renderer(), { mode: 'auto', initialTier: 'low', devicePixelRatio: 2 });
  sampleAt(upgrader, 60, 2.5);
  assert.equal(upgrader.tier, 'low');
  assert.equal(upgrader.goodWindows, 0);
  sampleAt(upgrader, 60, 7.5); // 3 good windows at 5.0, 7.5, 10.0s
  assert.equal(upgrader.tier, 'low');
  assert.equal(upgrader.goodWindows, 3);
  sampleAt(upgrader, 60, 2.5); // 4th good window at 12.5s
  assert.equal(upgrader.tier, 'medium');
});
