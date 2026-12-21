/**
 * @file Graphics quality presets, shared particle budget, and adaptive FPS scaler.
 *
 * Starts from a conservative hardware-based tier (`low` / `medium` / `high`) and
 * adjusts at most one step at a time with cooldowns so visuals stay smooth on phones.
 */

function particleCount(value) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/**
 * One total particle budget shared by weather and gameplay effects.
 * By default weather is capped so the tier's minimum effect allocation survives.
 * Set capWeather=false only for a read-only legacy observer that cannot apply
 * the weather allocation itself; current BoardScene weather stays within maxWeather.
 */
export class ParticleBudget {
  constructor(preset) {
    if (!preset || !Number.isFinite(preset.particles)) throw new Error('ParticleBudget requires a quality preset');
    this.tier = preset.tier;
    this.total = particleCount(preset.particles);
    this.minEffects = Math.min(this.total, particleCount(preset.minEffectParticles));
    const reserve = particleCount(preset.weatherParticles ?? this.total - this.minEffects);
    this.maxWeather = Math.max(0, Math.min(this.total - this.minEffects, reserve));
    this.weatherRequested = reserve;
    this.weather = this.maxWeather;
    this.effects = this.total - this.weather;
    this.weatherDropped = reserve - this.weather;
    this.capWeather = true;
  }

  /** Updates numbers only (no objects); returns true when an allocation changed. */
  setWeather(requested, capWeather = true) {
    const nextRequested = particleCount(requested);
    const nextWeather = Math.min(nextRequested, capWeather ? this.maxWeather : this.total);
    const changed = nextRequested !== this.weatherRequested
      || nextWeather !== this.weather || capWeather !== this.capWeather;
    this.weatherRequested = nextRequested;
    this.weather = nextWeather;
    this.effects = this.total - nextWeather;
    this.weatherDropped = nextRequested - nextWeather;
    this.capWeather = capWeather;
    return changed;
  }

  getStats() {
    return {
      tier: this.tier,
      total: this.total,
      minEffects: this.minEffects,
      maxWeather: this.maxWeather,
      weatherRequested: this.weatherRequested,
      weather: this.weather,
      effects: this.effects,
      weatherDropped: this.weatherDropped,
      capWeather: this.capWeather,
    };
  }
}

export const MIN_RENDER_SCALE = 0.65;

export const QUALITY_PRESETS = Object.freeze({
  high: Object.freeze({ tier: 'high', label: 'High', targetFps: 60, outlines: 'all', pixelRatioCap: 2, minPixelRatio: 1.25, maxPixelCount: 2_500_000, shadows: true, shadowMapSize: 2048, particles: 180, weatherParticles: 160, minEffectParticles: 20, decorations: 30, clouds: 7 }),
  medium: Object.freeze({ tier: 'medium', label: 'Balanced', targetFps: 60, outlines: 'forts', pixelRatioCap: 1.5, maxPixelCount: 1_200_000, shadows: true, shadowMapSize: 1024, particles: 90, weatherParticles: 80, minEffectParticles: 10, decorations: 16, clouds: 4 }),
  low: Object.freeze({ tier: 'low', label: 'Battery saver', targetFps: 60, outlines: 'none', pixelRatioCap: 1, maxPixelCount: 800_000, shadows: false, shadowMapSize: 512, particles: 36, weatherParticles: 24, minEffectParticles: 12, decorations: 7, clouds: 2 }),
});

const MODE_TIER = { high: 'high', balanced: 'medium', battery: 'low' };
const ORDER = ['low', 'medium', 'high'];

export function detectInitialTier({
  hardwareConcurrency = 8,
  deviceMemory,
  mobile = false,
  hasHalfFloatRenderTarget,
  maxTextureSize,
} = {}) {
  const memoryMissing = deviceMemory == null;
  const memory = memoryMissing ? 8 : deviceMemory;
  if (hasHalfFloatRenderTarget === false) return 'low';
  if (Number.isFinite(maxTextureSize) && maxTextureSize <= 4096) return 'low';
  if (mobile && memoryMissing && hardwareConcurrency <= 4) return 'low';
  if (hardwareConcurrency <= 2 || memory <= 2) return 'low';
  if (mobile || hardwareConcurrency <= 4 || memory <= 4) return 'medium';
  return 'high';
}

function capTier(tier, ceiling = 'high') {
  const safeTier = QUALITY_PRESETS[tier] ? tier : 'medium';
  const safeCeiling = QUALITY_PRESETS[ceiling] ? ceiling : 'high';
  return ORDER.indexOf(safeTier) > ORDER.indexOf(safeCeiling) ? safeCeiling : safeTier;
}

/** Resolves the boot quality tier from saved mode, device ceiling, and hardware signals. */
export function resolveInitialTier(options = {}) {
  const mode = options.mode || 'auto';
  if (MODE_TIER[mode]) return MODE_TIER[mode];
  const candidate = QUALITY_PRESETS[options.initialTier] ? options.initialTier : detectInitialTier(options);
  return capTier(candidate, options.ceiling);
}

/**
 * Boot-time WebGL2 MSAA selection:
 * - `medium`: direct rendering without PostFX, so keep MSAA on.
 * - `high`: PostFX runs FXAA, avoiding a redundant default-framebuffer MSAA buffer.
 * - `low`: disable MSAA to save fill rate and memory bandwidth.
 */
export function shouldUseBootAntialias(tier) {
  return tier === 'medium';
}

/** Computes the effective render scale from DPR, tier bounds, and total pixel budget. */
export function computeRenderScale(preset, dpr = 1, viewportWidth = 0, viewportHeight = 0) {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const baseRatio = Math.min(Math.max(safeDpr, preset.minPixelRatio || 1), preset.pixelRatioCap);
  const hasViewport = Number.isFinite(viewportWidth) && viewportWidth > 0
    && Number.isFinite(viewportHeight) && viewportHeight > 0;
  if (!hasViewport || !Number.isFinite(preset.maxPixelCount) || preset.maxPixelCount <= 0) {
    return baseRatio;
  }
  const pixelCapRatio = Math.sqrt(preset.maxPixelCount / (viewportWidth * viewportHeight));
  return Math.max(MIN_RENDER_SCALE, Math.min(baseRatio, pixelCapRatio));
}

/** Measures real frame delivery and changes one bounded step at a time. */
export class QualityManager {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.mode = options.mode || 'auto';
    this.dpr = options.devicePixelRatio || globalThis.devicePixelRatio || 1;
    this.viewportWidth = Number.isFinite(options.viewportWidth) && options.viewportWidth > 0 ? options.viewportWidth : 0;
    this.viewportHeight = Number.isFinite(options.viewportHeight) && options.viewportHeight > 0 ? options.viewportHeight : 0;
    this.onChange = options.onChange || (() => {});
    // Auto never climbs above the ceiling (older iPhones/iPads: battery saver).
    this.ceiling = QUALITY_PRESETS[options.ceiling] ? options.ceiling : 'high';
    this.tier = resolveInitialTier({ ...options, mode: this.mode, ceiling: this.ceiling });
    this.fps = this.preset.targetFps;
    this.suspended = false;
    this.time = 0;
    this.windowTime = 0;
    this.windowFrames = 0;
    this.goodWindows = 0;
    this.badWindows = 0;
    this.cooldown = 1.5;
    this.apply();
  }

  get preset() { return QUALITY_PRESETS[this.tier]; }

  setSuspended(suspended) {
    const next = Boolean(suspended);
    if (this.suspended === next) return;
    this.suspended = next;
    if (next) {
      this.windowTime = 0;
      this.windowFrames = 0;
    }
  }

  capped(tier) {
    return capTier(tier, this.ceiling);
  }

  setMode(mode) {
    if (!['auto', 'high', 'balanced', 'battery'].includes(mode)) return;
    this.mode = mode;
    this.goodWindows = 0;
    this.badWindows = 0;
    this.cooldown = 3;
    if (MODE_TIER[mode]) this.setTier(MODE_TIER[mode]);
    else this.setTier(this.capped(this.tier));
  }

  setTier(tier) {
    if (!QUALITY_PRESETS[tier] || tier === this.tier) return;
    const prevTarget = this.preset.targetFps || 60;
    const nextTarget = QUALITY_PRESETS[tier].targetFps || 60;
    this.tier = tier;
    // Stepping down to a lower FPS cap uses a longer hysteresis cooldown so a
    // struggling device does not rapidly oscillate between 30 fps and 60 fps.
    this.cooldown = nextTarget < prevTarget ? 20 : 8;
    this.goodWindows = 0;
    this.badWindows = 0;
    this.apply();
  }

  /** Updates CSS viewport dimensions (and optional DPR) and reapplies the pixel-budgeted render scale. */
  setViewport(width, height, dpr) {
    const nextWidth = Number.isFinite(width) && width > 0 ? width : 0;
    const nextHeight = Number.isFinite(height) && height > 0 ? height : 0;
    const nextDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : this.dpr;
    this.viewportWidth = nextWidth;
    this.viewportHeight = nextHeight;
    this.dpr = nextDpr;
    return this.updateRenderScale();
  }

  updateRenderScale() {
    const ratio = computeRenderScale(this.preset, this.dpr, this.viewportWidth, this.viewportHeight);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    return ratio;
  }

  apply() {
    const preset = this.preset;
    const ratio = computeRenderScale(preset, this.dpr, this.viewportWidth, this.viewportHeight);
    this.renderer.setPixelRatio(ratio);
    this.renderer.shadowMap.enabled = preset.shadows;
    this.onChange(preset, this.tier);
  }

  sample(dt) {
    if (this.suspended || !Number.isFinite(dt) || dt <= 0 || dt > 0.5) return;
    this.time += dt;
    this.windowTime += dt;
    this.windowFrames += 1;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.windowTime < 2.5 - 1e-6) return;

    this.fps = this.windowFrames / this.windowTime;
    this.windowTime = 0;
    this.windowFrames = 0;
    if (this.mode !== 'auto' || this.time < 2.5 - 1e-6 || this.cooldown > 0) return;

    const inLaunch = this.time < 5 - 1e-6;
    const targetFps = this.preset.targetFps || 60;
    const downgradeFps = targetFps * (43 / 60);
    const upgradeFps = targetFps * (57 / 60);
    const severeLaunchFps = targetFps * (30 / 60);

    if (this.fps < downgradeFps) {
      this.badWindows += 1;
      this.goodWindows = 0;
    } else if (!inLaunch && this.fps > upgradeFps) {
      this.goodWindows += 1;
      this.badWindows = 0;
    } else {
      this.goodWindows = 0;
      this.badWindows = 0;
    }

    const index = ORDER.indexOf(this.tier);
    const severeLaunchDrop = inLaunch && this.fps < severeLaunchFps - 1e-6;
    if ((severeLaunchDrop || this.badWindows >= 2) && index > 0) this.setTier(ORDER[index - 1]);
    else if (!inLaunch && this.goodWindows >= 4 && index < ORDER.indexOf(this.ceiling)) this.setTier(ORDER[index + 1]);
  }

  getStats() {
    return {
      tier: this.tier,
      mode: this.mode,
      ceiling: this.ceiling,
      targetFps: this.preset.targetFps,
      fps: Math.round(this.fps),
      pixelRatio: this.renderer.getPixelRatio(),
      maxPixelCount: this.preset.maxPixelCount,
    };
  }
}
