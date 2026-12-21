import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QualityManager,
  detectInitialTier,
  resolveInitialTier,
  shouldUseBootAntialias,
  computeRenderScale,
  MIN_RENDER_SCALE,
  ParticleBudget,
  QUALITY_PRESETS,
} from '../src/render/QualityManager.js';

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

test('boot tier resolution and MSAA selection enable MSAA only on medium tier', () => {
  assert.equal(resolveInitialTier({ mode: 'battery', hardwareConcurrency: 8, deviceMemory: 8 }), 'low');
  assert.equal(resolveInitialTier({ mode: 'auto', hardwareConcurrency: 2, deviceMemory: 2 }), 'low');
  assert.equal(resolveInitialTier({ mode: 'balanced', hardwareConcurrency: 8, deviceMemory: 8 }), 'medium');
  assert.equal(resolveInitialTier({ mode: 'auto', hardwareConcurrency: 8, deviceMemory: 8, mobile: true }), 'medium');
  assert.equal(resolveInitialTier({ mode: 'auto', hardwareConcurrency: 8, deviceMemory: 8, ceiling: 'medium' }), 'medium');
  assert.equal(resolveInitialTier({ mode: 'high', hardwareConcurrency: 2, deviceMemory: 2 }), 'high');
  assert.equal(resolveInitialTier({ mode: 'auto', hardwareConcurrency: 8, deviceMemory: 8 }), 'high');

  assert.equal(shouldUseBootAntialias('low'), false);
  assert.equal(shouldUseBootAntialias('medium'), true);
  assert.equal(shouldUseBootAntialias('high'), false);
});

test('maxPixelCount caps drawing-buffer load across phone, tablet, and desktop viewports', () => {
  assert.equal(QUALITY_PRESETS.high.maxPixelCount, 2_500_000);
  assert.equal(QUALITY_PRESETS.medium.maxPixelCount, 1_200_000);
  assert.equal(QUALITY_PRESETS.low.maxPixelCount, 800_000);

  const bufferPixels = (width, height, ratio) => Math.floor(width * ratio) * Math.floor(height * ratio);

  // Simulated iPad Air 2: 1024x768 DPR 2 in medium -> <= 1.2 MP (down from 1.7695 MP).
  const ipadAirGPU = renderer();
  const ipadAir = new QualityManager(ipadAirGPU, {
    mode: 'balanced',
    devicePixelRatio: 2,
    viewportWidth: 1024,
    viewportHeight: 768,
  });
  assert.ok(ipadAirGPU.ratio < 1.5, 'iPad Air 2 medium should clamp below 1.5x DPR cap');
  assert.ok(bufferPixels(1024, 768, ipadAirGPU.ratio) <= 1_200_000);
  assert.equal(ipadAir.getStats().maxPixelCount, 1_200_000);

  // 12.9-inch iPad Pro: 1366x1024 DPR 2 in medium -> sub-1.0 scale, <= 1.2 MP (down from 3.15 MP).
  const ipadProGPU = renderer();
  new QualityManager(ipadProGPU, {
    mode: 'balanced',
    devicePixelRatio: 2,
    viewportWidth: 1366,
    viewportHeight: 1024,
  });
  assert.ok(ipadProGPU.ratio < 1.0, '12.9-inch iPad Pro medium should scale below 1.0');
  assert.ok(ipadProGPU.ratio >= MIN_RENDER_SCALE);
  assert.ok(bufferPixels(1366, 1024, ipadProGPU.ratio) <= 1_200_000);

  // Low-end laptop 1366x768 DPR 1 in low -> sub-1.0 scale, <= 0.8 MP.
  const laptopScale = computeRenderScale(QUALITY_PRESETS.low, 1, 1366, 768);
  assert.ok(laptopScale < 1.0 && laptopScale > MIN_RENDER_SCALE);
  assert.ok(bufferPixels(1366, 768, laptopScale) <= 800_000);

  // 1920x1080 DPR 1 in low -> scales below 1.0 and enforces the 0.65 readability floor.
  const desktopLowGPU = renderer();
  const desktopLow = new QualityManager(desktopLowGPU, {
    mode: 'battery',
    devicePixelRatio: 1,
    viewportWidth: 1920,
    viewportHeight: 1080,
  });
  assert.equal(desktopLowGPU.ratio, MIN_RENDER_SCALE);
  assert.equal(desktopLow.getStats().maxPixelCount, 800_000);

  // Extreme 4K viewport in low still respects the 0.65 readability floor.
  assert.equal(computeRenderScale(QUALITY_PRESETS.low, 2, 3840, 2160), MIN_RENDER_SCALE);

  // High-tier phone 390x844 DPR 1 keeps 1.25 supersampling (487x1055 = 0.514 MP << 2.5 MP).
  const phoneHighGPU = renderer();
  const phoneHigh = new QualityManager(phoneHighGPU, {
    mode: 'high',
    devicePixelRatio: 1,
    viewportWidth: 390,
    viewportHeight: 844,
  });
  assert.equal(phoneHighGPU.ratio, 1.25);
  assert.equal(Math.floor(390 * phoneHighGPU.ratio), 487);
  assert.equal(Math.floor(844 * phoneHighGPU.ratio), 1055);
  assert.equal(phoneHigh.getStats().maxPixelCount, 2_500_000);

  // High-tier 1080p DPR 2 caps to <= 2.5 MP instead of 8.29 MP.
  const highDesktopScale = computeRenderScale(QUALITY_PRESETS.high, 2, 1920, 1080);
  assert.ok(highDesktopScale < 2 && highDesktopScale > 1);
  assert.ok(bufferPixels(1920, 1080, highDesktopScale) <= 2_500_000);
});

test('viewport resize and mode switches recalculate render scale without spurious tier rebuilds', () => {
  const gpu = renderer();
  let changes = 0;
  const monitor = new QualityManager(gpu, {
    mode: 'balanced',
    devicePixelRatio: 2,
    viewportWidth: 390,
    viewportHeight: 844,
    onChange: () => { changes += 1; },
  });
  assert.equal(changes, 1);
  assert.equal(gpu.ratio, 1.5);

  // Grow viewport to 1366x1024 -> render scale drops below 1.0 without firing onChange.
  const nextScale = monitor.setViewport(1366, 1024);
  assert.equal(changes, 1, 'viewport resize must not trigger a full tier rebuild');
  assert.equal(gpu.ratio, nextScale);
  assert.ok(gpu.ratio < 1.0);
  assert.ok(Math.floor(1366 * gpu.ratio) * Math.floor(1024 * gpu.ratio) <= 1_200_000);

  // Switching to high recalculates against the active 1366x1024 viewport and fires onChange.
  monitor.setMode('high');
  assert.equal(changes, 2);
  assert.ok(gpu.ratio > 1.0 && gpu.ratio < 1.5);
  assert.ok(Math.floor(1366 * gpu.ratio) * Math.floor(1024 * gpu.ratio) <= 2_500_000);
  assert.equal(monitor.getStats().maxPixelCount, 2_500_000);

  // Switching to battery recalculates against the active 1366x1024 viewport.
  monitor.setMode('battery');
  assert.equal(changes, 3);
  assert.ok(gpu.ratio < 1.0 && gpu.ratio >= MIN_RENDER_SCALE);
  assert.ok(Math.floor(1366 * gpu.ratio) * Math.floor(1024 * gpu.ratio) <= 800_000);
  assert.equal(monitor.getStats().maxPixelCount, 800_000);
});
