import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { QualityManager, detectInitialTier, ParticleBudget, QUALITY_PRESETS, computeRenderScale, MIN_RENDER_SCALE } from '../src/render/QualityManager.js';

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

function installMinimalDomStub() {
  if (globalThis.document) return;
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

function makeMockEngine() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 200);
  return {
    scene,
    camera,
    setEnvironment() {},
    setSkyGradient() {},
  };
}

function snapshotGroupMatrices(group) {
  group.updateMatrixWorld(true);
  const out = [];
  group.traverse((obj) => {
    if (obj.isInstancedMesh) {
      out.push({
        type: 'InstancedMesh',
        count: obj.count,
        matrix: Array.from(obj.instanceMatrix.array.slice(0, Math.min(obj.count, 16) * 16)),
      });
    } else if (obj.isMesh) {
      out.push({
        type: 'Mesh',
        pos: obj.position.toArray(),
        rot: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
        scale: obj.scale.toArray(),
      });
    }
  });
  return out;
}

test('FortBatch lazily allocates glow/outlines, skips hidden glow uploads, and diffs receiveShadow', async () => {
  installMinimalDomStub();
  const { FortBatch } = await import('../src/render/board/FortBatch.js');

  const parent = new THREE.Group();
  const towers = [
    { id: 't1', owner: 'player', troops: 10 },
    { id: 't2', owner: 'enemy', troops: 8 },
  ];
  const positions = new Map([
    ['t1', new THREE.Vector3(-2, 0.2, 0)],
    ['t2', new THREE.Vector3(2, 0.2, 0)],
  ]);

  const batch = new FortBatch(parent, 8);
  batch.load(towers, positions);

  const versions = () => Object.fromEntries(
    Object.entries(batch.materials)
      .filter(([, mat]) => mat)
      .map(([key, mat]) => [key, mat.version]),
  );

  // Low tier startup: no glow, no outline hulls, only cream shadow flag toggles (true -> false).
  const beforeLow = versions();
  batch.setQuality(QUALITY_PRESETS.low);
  assert.equal(batch.glow, null);
  assert.equal(batch.materials.glow, null);
  assert.equal(batch.materials.outline, null);
  for (const habitat of batch.habitats) assert.equal(habitat.hull, null);

  const afterLow = versions();
  assert.equal(afterLow.cream, beforeLow.cream + 1, 'base receiveShadow changed true -> false');
  assert.equal(afterLow.habitatStructure, beforeLow.habitatStructure, 'habitat receiveShadow stayed false');
  for (const key of ['door', 'ring', 'flag', 'selection', 'contact', 'habitatAccent']) {
    assert.equal(afterLow[key], beforeLow[key], `${key} material must not be recompiled`);
  }

  // Sync on low works with null glow.
  assert.doesNotThrow(() => batch.sync(towers, 0.016, 0.5));

  // Upgrade low -> medium: outlines materialize, glow stays null, only cream & habitatStructure bump.
  batch.setQuality(QUALITY_PRESETS.medium);
  assert.equal(batch.glow, null);
  assert.ok(batch.materials.outline);
  for (const habitat of batch.habitats) {
    assert.ok(habitat.hull, 'hull created on medium');
    assert.equal(habitat.hull.parent, batch.group, 'hull attached to batch group');
    assert.equal(habitat.hull.visible, true);
  }
  const afterMedium = versions();
  assert.equal(afterMedium.cream, afterLow.cream + 1);
  assert.equal(afterMedium.habitatStructure, afterLow.habitatStructure + 1);
  for (const key of ['door', 'ring', 'flag', 'selection', 'contact', 'habitatAccent']) {
    assert.equal(afterMedium[key], afterLow[key], `${key} unchanged on low -> medium`);
  }

  // Upgrade medium -> high: glow materializes with count === states.length, zero shadow bumps.
  batch.setQuality(QUALITY_PRESETS.high);
  assert.ok(batch.glow);
  assert.ok(batch.materials.glow);
  assert.equal(batch.glow.visible, true);
  assert.equal(batch.glow.count, batch.states.length);
  const afterHigh = versions();
  for (const key of ['cream', 'habitatStructure', 'door', 'ring', 'flag', 'selection', 'contact', 'habitatAccent']) {
    assert.equal(afterHigh[key], afterMedium[key], `${key} unchanged on medium -> high`);
  }

  const glowMatBeforeSync = batch.glow.instanceMatrix.version;
  batch.sync(towers, 0.016, 1.0);
  assert.ok(batch.glow.instanceMatrix.version > glowMatBeforeSync, 'visible glow uploads on high');

  // Downgrade high -> low: glow & hulls hide, sync skips glow buffer uploads.
  batch.setQuality(QUALITY_PRESETS.low);
  assert.equal(batch.glow.visible, false);
  for (const habitat of batch.habitats) assert.equal(habitat.hull.visible, false);
  const glowMatHidden = batch.glow.instanceMatrix.version;
  const glowColHidden = batch.glow.instanceColor.version;
  batch.sync(towers, 0.016, 2.0);
  assert.equal(batch.glow.instanceMatrix.version, glowMatHidden, 'hidden glow skips matrix upload');
  assert.equal(batch.glow.instanceColor.version, glowColHidden, 'hidden glow skips color upload');
  batch.dispose();

  // Disposing a low-only batch with null glow/hulls does not throw.
  const lowOnly = new FortBatch(new THREE.Group(), 8);
  lowOnly.load(towers, positions);
  lowOnly.setQuality(QUALITY_PRESETS.low);
  assert.doesNotThrow(() => lowOnly.dispose());
});

test('BoardScene defers low-hidden assets, caps pools to active tier, and upgrades deterministically', async () => {
  installMinimalDomStub();
  const { BoardScene } = await import('../src/render/board/BoardScene.js');
  const { LEVELS } = await import('../src/levels/index.js');
  const { weatherForBiome } = await import('../src/render/biomes/biome-variants.js');
  const { getFeatureMinTier } = await import('../src/render/biomes/biome-features.js');

  // Level 200 (candy) has ambient.balloon, medium-tier features (candy-rocks, frosting), and high weather.
  const candyLevel = LEVELS.find((lvl) => lvl.id === 200) || LEVELS[LEVELS.length - 1];
  assert.equal(getFeatureMinTier('candy-rocks'), 'medium');
  assert.equal(getFeatureMinTier('lollipops'), 'low');
  assert.equal(getFeatureMinTier('unknown-feature'), 'medium');

  const board = new BoardScene(makeMockEngine(), QUALITY_PRESETS.low);
  board.resize(500, 800); // narrow menu viewport
  board.setMode('menu');
  board.loadLevel(candyLevel, QUALITY_PRESETS.low);

  // Low-tier startup: zero glow, outline hulls, balloon, halo, or medium-tier features.
  assert.equal(board.fortBatch.glow, null);
  assert.equal(board.fortBatch.materials.outline, null);
  for (const habitat of board.fortBatch.habitats) assert.equal(habitat.hull, null);
  assert.equal(board.balloon, null, 'balloon deferred on low');
  assert.equal(board.haloMesh, null, 'haloMesh deferred on low');
  assert.equal(board.haloMaterial, null, 'haloMaterial deferred on low');
  assert.ok(board.deferredFeatures.length > 0, 'medium-tier features deferred on low');
  for (const sys of board.featureSystems) {
    assert.equal(sys.minTier, 'low', `only low-tier features built on low (found ${sys.id})`);
  }

  // Effects and weatherMesh are sized to low-tier capacities.
  const lowWeatherCap = Math.max(
    1,
    Math.min(weatherForBiome(board.biome, { tier: 'low' }).count, QUALITY_PRESETS.low.weatherParticles),
  );
  assert.equal(board.effects.maxParticles, QUALITY_PRESETS.low.particles);
  assert.equal(board.effects.mesh.instanceMatrix.count, QUALITY_PRESETS.low.particles);
  assert.equal(board.weatherMesh.instanceMatrix.count, lowWeatherCap);

  // Count FortBatch.setQuality invocations across resize and tier transitions.
  let fortQualityCalls = 0;
  const origFortSetQuality = board.fortBatch.setQuality.bind(board.fortBatch);
  board.fortBatch.setQuality = (preset) => {
    fortQualityCalls += 1;
    return origFortSetQuality(preset);
  };

  // Portrait -> landscape resize rebuilds environment without re-calling FortBatch.setQuality.
  board.resize(1200, 800);
  assert.equal(fortQualityCalls, 0, 'resize must not re-invalidate FortBatch');

  // Switch back to narrow menu to verify balloon stays hidden during narrow menu on upgrade.
  board.resize(500, 800);
  board.setQuality(QUALITY_PRESETS.medium);
  assert.equal(fortQualityCalls, 1, 'tier change calls FortBatch.setQuality exactly once');
  assert.ok(board.haloMesh && board.haloMesh.visible, 'haloMesh materialized on medium');
  assert.ok(board.balloon, 'balloon materialized on medium');
  assert.equal(board.balloon.visible, false, 'balloon stays hidden in narrow menu mode');
  board.setMode('game');
  assert.equal(board.balloon.visible, true, 'balloon shows in game mode');
  assert.equal(board.deferredFeatures.length, 0, 'deferred medium features materialized');
  assert.equal(board.effects.maxParticles, QUALITY_PRESETS.medium.particles);
  assert.equal(board.effects.weatherMesh, board.weatherMesh, 'effects.weatherMesh rebound after weather rebuild');
  const medWeatherCap = Math.min(
    weatherForBiome(board.biome, { tier: 'medium' }).count,
    QUALITY_PRESETS.medium.weatherParticles,
  );
  assert.ok(board.weatherMesh.instanceMatrix.count >= medWeatherCap);

  // Compare deferred feature placement against a fresh medium load at the same viewport.
  const freshMedium = new BoardScene(makeMockEngine(), QUALITY_PRESETS.medium);
  freshMedium.resize(500, 800);
  freshMedium.loadLevel(candyLevel, QUALITY_PRESETS.medium);
  for (const update of board.featureUpdaters) update(0, true);
  for (const update of freshMedium.featureUpdaters) update(0, true);
  for (const freshSys of freshMedium.featureSystems) {
    const upgradedSys = board.featureSystems.find((s) => s.id === freshSys.id);
    assert.ok(upgradedSys, `upgraded board contains feature ${freshSys.id}`);
    assert.deepEqual(
      snapshotGroupMatrices(upgradedSys.group),
      snapshotGroupMatrices(freshSys.group),
      `feature ${freshSys.id} placement matches fresh medium load`,
    );
  }
  freshMedium.dispose();

  // Upgrade medium -> high: glow materializes, pools grow to high capacity.
  board.setQuality(QUALITY_PRESETS.high);
  assert.equal(fortQualityCalls, 2, 'medium -> high calls FortBatch.setQuality once');
  assert.ok(board.fortBatch.glow && board.fortBatch.glow.visible);
  assert.equal(board.fortBatch.glow.count, board.fortBatch.states.length);
  assert.equal(board.effects.maxParticles, QUALITY_PRESETS.high.particles);
  assert.equal(board.effects.weatherMesh, board.weatherMesh);
  const highWeatherCap = Math.min(
    weatherForBiome(board.biome, { tier: 'high' }).count,
    QUALITY_PRESETS.high.weatherParticles,
  );
  assert.ok(board.weatherMesh.instanceMatrix.count >= highWeatherCap);
  board.dispose();

  // Clean clearLevel/dispose on low tier with null deferred references.
  const lowBoard = new BoardScene(makeMockEngine(), QUALITY_PRESETS.low);
  lowBoard.loadLevel(candyLevel, QUALITY_PRESETS.low);
  assert.doesNotThrow(() => lowBoard.clearLevel());
  assert.doesNotThrow(() => lowBoard.dispose());
});

test('every tier targets 60 fps: no 30 fps cap that would bounce Auto between tiers', () => {
  for (const tier of ['low', 'medium', 'high']) assert.equal(QUALITY_PRESETS[tier].targetFps, 60, tier);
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

test('pixel budget (from PR #75): Balanced/Battery cap big screens, High stays sharp', () => {
  const { high, medium, low } = QUALITY_PRESETS;
  // 1180x820 iPad at DPR 2: High keeps its 2x, Balanced drops from 1.5 to the 1.2 MP budget.
  assert.equal(computeRenderScale(high, 2, 1180, 820), 2);
  const mediumRatio = computeRenderScale(medium, 2, 1180, 820);
  assert.ok(mediumRatio < 1.5 && mediumRatio > 1);
  assert.ok(Math.abs(1180 * 820 * mediumRatio ** 2 - 1_200_000) < 1000);
  // Small phone: under budget, so the normal DPR cap applies.
  assert.equal(computeRenderScale(medium, 3, 375, 812), 1.5);
  // Huge screen on Battery saver never drops below the floor.
  assert.equal(computeRenderScale(low, 1, 3840, 2160), MIN_RENDER_SCALE);
  // No viewport known yet: plain DPR cap.
  assert.equal(computeRenderScale(medium, 2, 0, 0), 1.5);
});

test('setViewport re-applies the budgeted render scale on resize', () => {
  const r = renderer();
  const q = new QualityManager(r, { mode: 'balanced', devicePixelRatio: 2, viewportWidth: 375, viewportHeight: 812 });
  assert.equal(r.ratio, 1.5);
  q.setViewport(1180, 820, 2);
  assert.ok(r.ratio < 1.5);
  q.setViewport(375, 812, 2);
  assert.equal(r.ratio, 1.5);
});
