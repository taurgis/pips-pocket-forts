// Pip's Pocket Forts — island biome & weather variants.
// Standalone, data-driven and deterministic: this module imports nothing (not even three.js),
// so it runs unchanged in the browser, in Node tests, and in tooling.
//
// INTEGRATION API (main-agent wiring notes; full doc: docs/research/biome-variants.md,
// world designs: docs/research/biome-worlds.md)
//   import { biomeForLevel, weatherForBiome, createWeatherState, sampleWeather } from './biome-variants.js';
//
//   1. const biome = biomeForLevel(level, variant?);
//      `level` may be a numeric id (current campaign/extra levels), a numeric string, or a level
//      object. A level object may pin a theme with `{ id: 12, biome: 'winter' }`.
//      Returns a frozen variant: {
//        id, name,
//        sky, grass, grassLight, earth, rock, path, fog,   // same fields as palette.js BIOMES
//        light:       { hemiSky, hemiGround, hemiIntensity, keyColor, keyIntensity, keyPosition,
//                       fillColor, fillIntensity, fillPosition, emissive, emissiveIntensity },
//        weather:     { kind, count, colors, speed, sway, twinkle, size, rise, area },
//        decorations: { tree, groundCover, prop, silhouette, clouds },
//        ambient:     { balloon, mist, fireflies },
//        terrain:     { style, top, topAlt, base, baseAlt, rim },  // world terrain language
//        features:    [ ...feature system ids, built by biome-geometry.js ],
//      }
//      The eight core color fields mirror src/render/palette.js, so existing island/grass/path
//      material code and engine.setEnvironment(biome.sky) keep working untouched.
//   2. Apply biome.light where BoardScene.setupLights/loadLevel create hemi/sun/fill lights.
//   3. Weather is COSMETIC ONLY — it never touches simulation or game rules:
//        const state = createWeatherState(biome, { tier: preset.tier, reducedMotion, seed: level.id });
//      Per frame, allocation-free (writes into a pre-allocated Float32Array):
//        sampleWeather(state, elapsed);
//      Then map state.positions (x, y, z, scale per particle, stride 4) onto an InstancedMesh
//      with a cached THREE.Object3D dummy — the same pattern as BoardScene.updateWeather.
//      Recreate the state only when biome, tier, reducedMotion or seed changes.
//      Counts are capped by WEATHER_BUDGETS[tier][kind] and never exceed
//      QUALITY_PRESETS[tier].particles (high 180 / medium 90 / low 36).
//   4. Reduced motion: weatherForBiome(biome, { reducedMotion: true }) freezes all motion
//      (speed/sway/twinkle = 0, animated = false) and removes falling/rising/blowing
//      precipitation (rain, snow, embers, dust). Ambient kinds (stars, motes, sparkles,
//      spores, data) remain as a static field.
//   5. terrain.style selects the island language in biome-geometry.js ('island' keeps the
//      legacy rounded island; 'forest' | 'desert' | 'tech' | 'volcano' replace it), and
//      biome.features lists extra world systems (canopy, dunes, conduits, ...). Feature ids
//      are fixed strings; ambient.mist / ambient.fireflies auto-add their feature systems.
//
// Determinism: pure functions of their arguments — no Math.random, no wall-clock reads.
// The local PRNG below mirrors seededRandom() in src/render/canvas-textures.js (mulberry32).
//
// MAPPING CONTRACT: BIOME_IDS order is part of the contract: biomeForLevel maps
// (id - 1) % BIOME_IDS.length. The original eight themes keep ids 1..8 (levels 1..8 map
// exactly as before); 'forest' (level 9) and 'desert' (level 10) were appended, so the
// cycle length grew 8 -> 10 and levels >= 9 reshuffle. Level 1 is always 'meadow'.
//
// 'neon' (high-tech) and 'boss' (volcano crown) intentionally differ in silhouette, props and
// lighting — not merely hue: neon = modular platforms + antenna spires + holographic rings +
// energy conduits + cables + geometric skyline + ringed planet + rising data particles;
// boss = volcano + crown ridge + bare trees + lava-crack ground + lava pool + ruins +
// warm under-lighting + rising embers + smoke clouds. Reference board:
// docs/reference/biome-variants.svg and docs/reference/biome-worlds.svg.

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/** Stable theme ids. Order is part of the contract: biomeForLevel maps (id - 1) % length. */
export const BIOME_IDS = Object.freeze([
  'meadow',  // sunny meadow (level 1, tutorial world — kept legacy-stable)
  'sunrise', // morning sunrise
  'rain',    // rain
  'winter',  // winter snow
  'night',   // Firefly Constellation (crescent island + constellation arch)
  'neon',    // Circuit Stack (high-tech: cross-stack, conduits, hologram card)
  'boss',    // Basalt Kettle (cinder-cone kettle, basalt columns, lava channel)
  'candy',   // magical candy
  'forest',  // Rootstack Reach (level 9: root-trunk-crown stack, root bridges)
  'desert',  // Dune Step Mesa (level 10: step mesa, asymmetric dunes, mirage arcs)
  'coast',   // Crescent Tide (level 11: crescent rim, lighthouse, tide pools, dock)
  'crystal', // Echo Geode (level 12: geode bowl, crystal clusters, echo arch)
]);

export const WEATHER_KINDS = Object.freeze([
  'none', 'motes', 'rain', 'snow', 'stars', 'embers', 'sparkles', 'spores', 'dust', 'data', 'spray', 'shimmer',
]);

/** Kinds removed entirely under reduced motion (they fall, rise or blow). Ambient kinds freeze in place. */
export const PRECIPITATION_KINDS = Object.freeze(['rain', 'snow', 'embers', 'dust', 'spray']);

/**
 * Hard per-tier particle caps per weather kind. Every cap is <= the matching
 * QUALITY_PRESETS[tier].particles budget (high 180 / medium 90 / low 36) so weather always
 * fits inside the existing QualityManager frame budget. Motes mirror BoardScene's 32/14/0.
 */
export const WEATHER_BUDGETS = deepFreeze({
  high:   { none: 0, motes: 32, rain: 160, snow: 140, stars: 96, embers: 96, sparkles: 120, spores: 48, dust: 120, data: 64, spray: 48, shimmer: 24 },
  medium: { none: 0, motes: 14, rain: 80,  snow: 70,  stars: 48, embers: 48, sparkles: 60,  spores: 24, dust: 60,  data: 32, spray: 24, shimmer: 12 },
  low:    { none: 0, motes: 0,  rain: 32,  snow: 28,  stars: 24, embers: 20, sparkles: 24,  spores: 12, dust: 24,  data: 12, spray: 12, shimmer: 6 },
});

/** QualityManager mode names are accepted as tier aliases ('balanced' → medium, 'battery' → low). */
const TIER_ALIASES = { high: 'high', medium: 'medium', low: 'low', balanced: 'medium', battery: 'low' };

const DEFAULT_AREA = Object.freeze({ width: 17, height: 7, depth: 14.5 });

export const BIOME_VARIANTS = deepFreeze({
  meadow: {
    id: 'meadow',
    name: 'Sunny Meadow',
    // Core fields compatible with palette.js BIOMES entries (values match the original Meadow).
    sky: '#b9e3d7', grass: '#83cfa0', grassLight: '#a8e3b4', earth: '#f4d89b',
    rock: '#8f83c5', path: '#fff0c7', fog: '#b9e3d7', outlineInk: '#2b5258',
    light: {
      hemiSky: '#fff7df', hemiGround: '#7d70a8', hemiIntensity: 1.55,
      keyColor: '#fff0d2', keyIntensity: 2.35, keyPosition: [-7, 14, 9],
      fillColor: '#b9e8ff', fillIntensity: 0.45, fillPosition: [8, 6, -10],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      kind: 'motes', count: 32, colors: ['#fff3a6', '#ffffff', '#b8f3ef'],
      speed: 0, sway: 0.35, twinkle: 0.28, size: 0.035, rise: false,
      area: { width: 17, height: 4.2, depth: 14.5 },
    },
    decorations: {
      tree: 'lollipop', groundCover: 'flowers', prop: 'balloon', silhouette: 'round',
      clouds: { kind: 'puff', color: '#fffdf4', opacity: 0.68 },
    },
    ambient: { balloon: true, mist: false, fireflies: false },
    terrain: { style: 'island', top: '#83cfa0', topAlt: '#a8e3b4', base: '#f4d89b', baseAlt: '#8f83c5', rim: 'none' },
    features: [],
  },

  sunrise: {
    id: 'sunrise',
    name: 'Morning Sunrise',
    sky: '#f9dcc8', grass: '#a5d6a7', grassLight: '#c8e6b0', earth: '#f0cfa0',
    rock: '#b39ddb', path: '#fff3d6', fog: '#f9dcc8', outlineInk: '#4c3b4d',
    light: {
      hemiSky: '#fff1e0', hemiGround: '#8a7fb8', hemiIntensity: 1.4,
      // Low, warm morning key light — long soft shadows, pink sky fill.
      keyColor: '#ffd9a0', keyIntensity: 2.1, keyPosition: [-10, 7, 5],
      fillColor: '#ffc9de', fillIntensity: 0.5, fillPosition: [9, 5, -8],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      kind: 'motes', count: 26, colors: ['#fff3d6', '#ffd9e8', '#ffffff'],
      speed: 0, sway: 0.3, twinkle: 0.22, size: 0.03, rise: false,
      area: { width: 16, height: 3.6, depth: 13 },
    },
    decorations: {
      tree: 'lollipop', groundCover: 'flowers', prop: 'windmill', silhouette: 'round',
      clouds: { kind: 'puff', color: '#fff6ec', opacity: 0.6 },
    },
    ambient: { balloon: false, mist: true, fireflies: false },
    terrain: { style: 'island', top: '#a5d6a7', topAlt: '#c8e6b0', base: '#f0cfa0', baseAlt: '#b39ddb', rim: 'none' },
    features: ['crop-rows', 'fence'],
  },

  rain: {
    id: 'rain',
    name: 'Drizzle Cove',
    sky: '#aebfd4', grass: '#7fb8a4', grassLight: '#9ccab8', earth: '#d9b98a',
    rock: '#7d8aa8', path: '#e8e0c8', fog: '#aebfd4', outlineInk: '#2d3f54',
    light: {
      hemiSky: '#dfe8f2', hemiGround: '#6b7a99', hemiIntensity: 1.7,
      // Diffuse overcast key: soft, low-intensity, high angle.
      keyColor: '#e8ecf4', keyIntensity: 1.2, keyPosition: [-5, 16, 7],
      fillColor: '#b9c8e8', fillIntensity: 0.6, fillPosition: [8, 6, -10],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      kind: 'rain', count: 160, colors: ['#b9d4f2', '#dfeefc'],
      speed: 6.5, sway: 0.15, twinkle: 0, size: 0.03, rise: false,
      area: { width: 17, height: 8, depth: 14.5 },
    },
    decorations: {
      tree: 'lollipop', groundCover: 'puddles', prop: 'umbrella', silhouette: 'round',
      clouds: { kind: 'puff', color: '#e8ecf4', opacity: 0.85 },
    },
    ambient: { balloon: false, mist: false, fireflies: false },
    terrain: { style: 'island', top: '#7fb8a4', topAlt: '#9ccab8', base: '#d9b98a', baseAlt: '#7d8aa8', rim: 'none' },
    features: ['ripples'],
  },

  winter: {
    id: 'winter',
    name: 'Snowfall Summit',
    sky: '#dfe9f5', grass: '#d8e8f8', grassLight: '#e8f2fc', earth: '#c9d6e8',
    rock: '#8fa3c8', path: '#f4f8fd', fog: '#dfe9f5', outlineInk: '#395070',
    light: {
      hemiSky: '#ffffff', hemiGround: '#7d90b8', hemiIntensity: 1.5,
      keyColor: '#f4f8ff', keyIntensity: 1.6, keyPosition: [-6, 13, 8],
      fillColor: '#c8dcf5', fillIntensity: 0.55, fillPosition: [8, 6, -10],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      kind: 'snow', count: 140, colors: ['#ffffff', '#eef4fb'],
      speed: 1.6, sway: 0.5, twinkle: 0.1, size: 0.045, rise: false,
      area: { width: 17, height: 7, depth: 14.5 },
    },
    decorations: {
      tree: 'pine', groundCover: 'snowmounds', prop: 'lantern', silhouette: 'peaks',
      clouds: { kind: 'puff', color: '#ffffff', opacity: 0.7 },
    },
    ambient: { balloon: false, mist: false, fireflies: false },
    terrain: { style: 'island', top: '#d8e8f8', topAlt: '#e8f2fc', base: '#c9d6e8', baseAlt: '#8fa3c8', rim: 'none' },
    features: ['icicles', 'frozen-pond', 'snowman', 'aurora'],
  },

  night: {
    id: 'night',
    name: 'Firefly Constellation',
    sky: '#263550', grass: '#6f8fb0', grassLight: '#8fa8c8', earth: '#2f3d57',
    rock: '#1c2b4a', path: '#fff0c7', fog: '#263550', outlineInk: '#131d33',
    light: {
      // Readability rework: moonlit-blue bounce and fill lifted so the crescent
      // play surface, forts and animals read clearly; sky/fog stay deep night.
      hemiSky: '#93aed0', hemiGround: '#3d5478', hemiIntensity: 1.7,
      // Moon key from the opposite side of the meadow sun, lavender fill.
      keyColor: '#c8dcf5', keyIntensity: 1.85, keyPosition: [7, 12, -8],
      fillColor: '#9b7ede', fillIntensity: 1.1, fillPosition: [-8, 6, 10],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      // Fireflies drifting over the meadow terraces with fixed blink phases.
      kind: 'sparkles', count: 32, colors: ['#fff3a6', '#d7c5ff', '#fff3a6'],
      speed: 0.3, sway: 0.45, twinkle: 0.5, size: 0.05, rise: true,
      area: { width: 16, height: 3, depth: 13 },
    },
    decorations: {
      tree: 'lollipop', groundCover: 'none', prop: 'lantern', silhouette: 'round',
      clouds: { kind: 'puff', color: '#3a4a6f', opacity: 0.5 },
    },
    ambient: { balloon: false, mist: false, fireflies: true },
    terrain: { style: 'crescent', top: '#6f8fb0', topAlt: '#8fa8c8', base: '#2f3d57', baseAlt: '#1c2b4a', rim: 'none' },
    features: ['constellation', 'glow-mushrooms'],
  },

  neon: {
    id: 'neon',
    name: 'Circuit Stack',
    sky: '#1c2b4a', grass: '#526890', grassLight: '#667ea8', earth: '#2b2458',
    rock: '#1c2b4a', path: '#fffbf1', fog: '#1c2b4a', outlineInk: '#17193a',
    light: {
      // High-contrast futuristic holo-deck: deep slate-indigo tiles so cream/grey
      // brick roads, glowing cyan/coral teams and storybook huts pop razor-clear.
      hemiSky: '#c6d6ff', hemiGround: '#4a5585', hemiIntensity: 1.7,
      keyColor: '#f2f6ff', keyIntensity: 2.15, keyPosition: [-7, 12, 9],
      fillColor: '#ffe08a', fillIntensity: 0.95, fillPosition: [8, 5, -10],
      emissive: '#9b7ede', emissiveIntensity: 0.35,
    },
    weather: {
      // Rising data motes following the fixed conduit lanes, sharp flicker.
      kind: 'data', count: 32, colors: ['#9b7ede', '#f6c94c', '#19e6d2'],
      speed: 1.2, sway: 0.2, twinkle: 0.45, size: 0.04, rise: true,
      area: { width: 16, height: 6, depth: 13 },
    },
    decorations: {
      tree: 'antenna', groundCover: 'grid', prop: 'terminal', silhouette: 'round',
      clouds: null,
    },
    ambient: { balloon: false, mist: false, fireflies: false },
    terrain: { style: 'tech', top: '#526890', topAlt: '#647ca6', base: '#2b2458', baseAlt: '#7e63d6', rim: 'platforms' },
    features: ['circuit-stack', 'conduits', 'hologram-card', 'skyline-towers'],
  },

  boss: {
    id: 'boss',
    name: 'Basalt Kettle',
    sky: '#3d1f2e', grass: '#9c7a66', grassLight: '#b39480', earth: '#4a2c2a',
    rock: '#2e1a1f', path: '#fff0c7', fog: '#3d1f2e', outlineInk: '#2a141b',
    light: {
      // Readability rework: lighter warm bounce + stronger camera-side fill so the
      // play surface, forts and animals stay readable for young players; the dark
      // sky, backlight rim and basalt silhouette keep the boss mood.
      hemiSky: '#a8847a', hemiGround: '#4a3028', hemiIntensity: 1.75,
      // Warm under-lighting from behind the island: dramatic boss silhouettes.
      keyColor: '#ff6f61', keyIntensity: 2.05, keyPosition: [-4, 8, -10],
      fillColor: '#e6d3a8', fillIntensity: 1.3, fillPosition: [6, 4, 8],
      emissive: '#ff6f61', emissiveIntensity: 0.3,
    },
    weather: {
      kind: 'embers', count: 64, colors: ['#ff6f61', '#f6c94c', '#ff8f80'],
      speed: 1.8, sway: 0.4, twinkle: 0.25, size: 0.05, rise: true,
      area: { width: 16, height: 6, depth: 13 },
    },
    decorations: {
      tree: 'bare', groundCover: 'lava-cracks', prop: 'vent', silhouette: 'round',
      clouds: { kind: 'smoke', color: '#5c3a4a', opacity: 0.55 },
    },
    ambient: { balloon: false, mist: false, fireflies: false },
    terrain: { style: 'volcano', top: '#9c7a66', topAlt: '#b39480', base: '#2e1a1f', baseAlt: '#4a2c2a', rim: 'crags' },
    features: ['basalt-columns', 'lava-channel'],
  },

  candy: {
    id: 'candy',
    name: 'Sugarplum Sky',
    sky: '#f5d9f0', grass: '#a8e6cf', grassLight: '#d0f5e4', earth: '#f6cfa8',
    rock: '#c9a8e8', path: '#fff1cf', fog: '#f5d9f0', outlineInk: '#5c3b66',
    light: {
      hemiSky: '#ffeef8', hemiGround: '#b89ad8', hemiIntensity: 1.6,
      keyColor: '#fff0f6', keyIntensity: 2.0, keyPosition: [-7, 14, 9],
      fillColor: '#ffd9ec', fillIntensity: 0.5, fillPosition: [8, 6, -10],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      kind: 'sparkles', count: 110, colors: ['#ffd9ec', '#d7c5ff', '#fff3a6', '#b8f3ef'],
      speed: 0.7, sway: 0.35, twinkle: 0.4, size: 0.045, rise: true,
      area: { width: 16, height: 5.5, depth: 13 },
    },
    decorations: {
      tree: 'swirl', groundCover: 'gumdrops', prop: 'candy-cane', silhouette: 'swirl',
      clouds: { kind: 'puff', color: '#fff0f8', opacity: 0.7 },
    },
    ambient: { balloon: true, mist: false, fireflies: false },
    terrain: { style: 'island', top: '#a8e6cf', topAlt: '#d0f5e4', base: '#f6cfa8', baseAlt: '#c9a8e8', rim: 'none' },
    features: ['lollipops', 'candy-rocks', 'frosting'],
  },

  forest: {
    id: 'forest',
    name: 'Rootstack Reach',
    sky: '#b8d8c0', grass: '#4a7c59', grassLight: '#6f9f7f', earth: '#5a4632',
    rock: '#6b5d4f', path: '#fff0c7', fog: '#a8c8b0', outlineInk: '#243b2c',
    light: {
      hemiSky: '#e8f3d8', hemiGround: '#2f4a3a', hemiIntensity: 1.3,
      // Warm sun shafts filtering through the canopy, green bounce fill.
      keyColor: '#fff0c8', keyIntensity: 2.0, keyPosition: [-6, 12, 7],
      fillColor: '#a8d8b0', fillIntensity: 0.5, fillPosition: [8, 5, -9],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      // Spores/pollen drifting slowly upward through the understory.
      kind: 'spores', count: 48, colors: ['#d8f3a6', '#fff3a6', '#b8f3ef'],
      speed: 0.35, sway: 0.5, twinkle: 0.3, size: 0.04, rise: true,
      area: { width: 17, height: 5, depth: 14.5 },
    },
    decorations: {
      tree: 'emergent', groundCover: 'mushrooms', prop: 'stump', silhouette: 'round',
      clouds: { kind: 'puff', color: '#f4f8ec', opacity: 0.55 },
    },
    ambient: { balloon: false, mist: false, fireflies: true },
    terrain: { style: 'forest', top: '#4a7c59', topAlt: '#6f9f7f', base: '#5a4632', baseAlt: '#6b5d4f', rim: 'roots' },
    features: ['rootstack', 'root-bridges', 'logs', 'ferns'],
  },

  desert: {
    id: 'desert',
    name: 'Dune Step Mesa',
    sky: '#f5d9a8', grass: '#e8c07a', grassLight: '#f0d09a', earth: '#c68a4e',
    rock: '#a5683a', path: '#fff0c7', fog: '#eecf9a', outlineInk: '#593822',
    light: {
      hemiSky: '#fff0d0', hemiGround: '#c68a4e', hemiIntensity: 1.5,
      // Strong low warm sun, long shadows, warm bounce from the sand.
      keyColor: '#ffd9a0', keyIntensity: 2.6, keyPosition: [-9, 10, 6],
      fillColor: '#ffb88a', fillIntensity: 0.45, fillPosition: [7, 5, -9],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      // Sandstorm: fast horizontal wind-blown dust streaks near the ground.
      kind: 'dust', count: 64, colors: ['#e8c07a', '#f0d09a', '#d9a05b'],
      speed: 9, sway: 0.6, twinkle: 0, size: 0.035, rise: false,
      area: { width: 18, height: 4, depth: 15 },
    },
    decorations: {
      tree: 'cactus', groundCover: 'tufts', prop: 'arch', silhouette: 'round',
      clouds: null,
    },
    ambient: { balloon: false, mist: false, fireflies: false },
    terrain: { style: 'desert', top: '#e8c07a', topAlt: '#f0d09a', base: '#c68a4e', baseAlt: '#a5683a', rim: 'dunes' },
    features: ['mesa-landmark', 'mirage', 'tumbleweed'],
  },

  coast: {
    id: 'coast',
    name: 'Crescent Tide',
    sky: '#bfe3ea', grass: '#7fc8a0', grassLight: '#a8e0c0', earth: '#f0d9a8',
    rock: '#c8b08a', path: '#fffbf1', fog: '#bfe3ea', outlineInk: '#264e5c',
    light: {
      hemiSky: '#e8f6f8', hemiGround: '#c8b08a', hemiIntensity: 1.5,
      // Bright coastal sun, cool sky bounce off the water ribbons.
      keyColor: '#fff4d8', keyIntensity: 2.2, keyPosition: [-8, 13, 8],
      fillColor: '#a8dce8', fillIntensity: 0.5, fillPosition: [8, 6, -9],
      emissive: null, emissiveIntensity: 0,
    },
    weather: {
      // Sea spray whipped off the wave ribbons, low over the crescent rim.
      kind: 'spray', count: 48, colors: ['#ffffff', '#dff4f8', '#bfe3ea'],
      speed: 0.9, sway: 0.5, twinkle: 0.2, size: 0.04, rise: true,
      area: { width: 18, height: 3.5, depth: 15 },
    },
    decorations: {
      tree: 'palm', groundCover: 'tufts', prop: 'buoy', silhouette: 'round',
      clouds: { kind: 'puff', color: '#ffffff', opacity: 0.7 },
    },
    ambient: { balloon: false, mist: false, fireflies: false },
    terrain: { style: 'coast', top: '#7fc8a0', topAlt: '#a8e0c0', base: '#f0d9a8', baseAlt: '#c8b08a', rim: 'crescent' },
    features: ['lighthouse', 'tide-pools', 'wave-ribbons', 'dock'],
  },

  crystal: {
    id: 'crystal',
    name: 'Echo Geode',
    sky: '#2e2a4a', grass: '#9a8fc0', grassLight: '#b7abd8', earth: '#4a3f6e',
    rock: '#3a3158', path: '#fff0c7', fog: '#2e2a4a', outlineInk: '#221b3d',
    light: {
      // Readability rework: frosted-lavender bounce raised so geode floor, forts
      // and animals separate cleanly; deep purple sky and emissive cores remain.
      hemiSky: '#b0a3ec', hemiGround: '#544a7e', hemiIntensity: 1.75,
      // Cool lavender key with a soft blue fill; crystals carry a shared emissive core.
      keyColor: '#d7c5ff', keyIntensity: 1.95, keyPosition: [-6, 12, 8],
      fillColor: '#8fd8ff', fillIntensity: 1.1, fillPosition: [8, 5, 9],
      emissive: '#9b7ede', emissiveIntensity: 0.35,
    },
    weather: {
      // Shimmer motes drifting through the geode bowl with a sharp twinkle.
      kind: 'shimmer', count: 24, colors: ['#d7c5ff', '#8fd8ff', '#fff3a6'],
      speed: 0.4, sway: 0.35, twinkle: 0.5, size: 0.045, rise: true,
      area: { width: 15, height: 5, depth: 13 },
    },
    decorations: {
      tree: 'crystal', groundCover: 'none', prop: 'geode', silhouette: 'round',
      clouds: null,
    },
    ambient: { balloon: false, mist: false, fireflies: false },
    terrain: { style: 'geode', top: '#9a8fc0', topAlt: '#b7abd8', base: '#4a3f6e', baseAlt: '#3a3158', rim: 'bowl' },
    features: ['crystal-clusters', 'echo-arch', 'tunnels', 'glow-mushrooms'],
  },
});

export function isBiomeId(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BIOME_VARIANTS, value);
}

/** Returns the frozen variant for a valid id, or null. */
export function getBiomeVariant(id) {
  return isBiomeId(id) ? BIOME_VARIANTS[id] : null;
}

/** Returns the biome-harmonized outline ink hex color for a biome variant or id. */
export function outlineInkForBiome(biomeOrId) {
  const variant = resolveVariant(biomeOrId);
  return variant?.outlineInk || BIOME_VARIANTS.meadow.outlineInk;
}

function resolveVariant(biomeOrId) {
  if (isBiomeId(biomeOrId)) return BIOME_VARIANTS[biomeOrId];
  if (biomeOrId && typeof biomeOrId === 'object' && hasWeatherDescriptor(biomeOrId)) return biomeOrId;
  return BIOME_VARIANTS.meadow;
}

function hasWeatherDescriptor(value) {
  return typeof value.id === 'string' && value.weather && typeof value.weather.kind === 'string';
}

function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function mixSeed(id, variant) {
  const v = typeof variant === 'number' && Number.isFinite(variant) ? Math.floor(variant) : hashString(String(variant));
  let h = ((id >>> 0) ^ (v >>> 0) ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function resolveLevelId(levelOrId) {
  const value = levelOrId && typeof levelOrId === 'object' ? levelOrId.id : levelOrId;
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(numeric)) return 1;
  return Math.max(1, Math.floor(numeric));
}

/**
 * Deterministic theme selection. Pure function of (levelOrId, variant):
 *  - level object with a known `biome` string pins that theme (future level data),
 *  - otherwise base mapping is (id - 1) % BIOME_IDS.length — level 1 is always 'meadow',
 *  - an optional variant (number or string) deterministically reshuffles the mapping,
 *    e.g. for daily challenges or per-save variety. Same inputs always give the same biome.
 * Accepts numeric ids (1..120 campaign), numeric strings, and level objects.
 * Invalid input falls back to level 1 ('meadow'). Never changes game rules — cosmetic only.
 */
export function biomeForLevel(levelOrId = 1, variant = 0) {
  if (levelOrId && typeof levelOrId === 'object' && isBiomeId(levelOrId.biome)) {
    return BIOME_VARIANTS[levelOrId.biome];
  }
  const id = resolveLevelId(levelOrId);
  const hasVariant = variant !== 0 && variant !== undefined && variant !== null && variant !== '';
  const index = hasVariant
    ? mixSeed(id, variant) % BIOME_IDS.length
    : (id - 1) % BIOME_IDS.length;
  return BIOME_VARIANTS[BIOME_IDS[index]];
}

function normalizeTier(tier) {
  return TIER_ALIASES[tier] || 'low'; // unknown tiers get the battery-safe budget
}

/**
 * Bounded, tier-aware weather descriptor for a biome (id or variant object).
 * count = min(biome desire, WEATHER_BUDGETS[tier][kind]); reduced motion zeroes all motion
 * parameters, sets animated = false, and removes precipitation kinds entirely.
 * The returned descriptor is frozen and safe to share.
 */
export function weatherForBiome(biomeOrId, { tier = 'high', reducedMotion = false } = {}) {
  const variant = resolveVariant(biomeOrId);
  const weather = variant.weather;
  const tierName = normalizeTier(tier);
  const kind = WEATHER_KINDS.includes(weather.kind) ? weather.kind : 'none';
  const reduced = Boolean(reducedMotion);
  let count = Math.max(0, Math.min(weather.count, WEATHER_BUDGETS[tierName][kind]));
  if (reduced && PRECIPITATION_KINDS.includes(kind)) count = 0;
  return deepFreeze({
    kind,
    count,
    colors: weather.colors,
    size: weather.size,
    rise: Boolean(weather.rise),
    area: weather.area || DEFAULT_AREA,
    speed: reduced ? 0 : weather.speed,
    sway: reduced ? 0 : weather.sway,
    twinkle: reduced ? 0 : weather.twinkle,
    animated: !reduced && count > 0 && kind !== 'none',
    tier: tierName,
    reducedMotion: reduced,
  });
}

// --- Allocation-free weather sampling -------------------------------------
// createWeatherState pre-allocates two Float32Arrays once; sampleWeather writes positions
// into the same buffer every frame (stride 4: x, y, z, scale). Recommended renderer pattern:
//   const state = createWeatherState(biome, { tier, reducedMotion, seed: level.id });
//   // per frame:
//   sampleWeather(state, elapsed);
//   for (let i = 0; i < state.count; i++) {
//     dummy.position.set(state.positions[i * 4], state.positions[i * 4 + 1], state.positions[i * 4 + 2]);
//     dummy.scale.setScalar(state.positions[i * 4 + 3]);
//     dummy.updateMatrix();
//     mesh.setMatrixAt(i, dummy.matrix);
//   }
//   mesh.instanceMatrix.needsUpdate = true;

const SEED_STRIDE = 6; // x0, y0, z0, phase, sizeFactor, freqFactor
const POSITION_STRIDE = 4; // x, y, z, scale

/** mulberry32 — mirrors seededRandom() in src/render/canvas-textures.js. */
function mulberry32(seed) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let result = value;
    result = Math.imul(result ^ (result >>> 15), result | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

function wrap(value, span) {
  return ((value % span) + span) % span;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Pre-allocates deterministic particle seed data and the position buffer for a biome's weather.
 * `seed` (number) combined with the biome id fixes the layout; same inputs → same layout.
 */
export function createWeatherState(biomeOrId, { tier = 'high', reducedMotion = false, seed = 1 } = {}) {
  const variant = resolveVariant(biomeOrId);
  const descriptor = weatherForBiome(variant, { tier, reducedMotion });
  const count = descriptor.count;
  const seeds = new Float32Array(count * SEED_STRIDE);
  const positions = new Float32Array(count * POSITION_STRIDE);
  const random = mulberry32(((Number.isFinite(seed) ? Math.floor(seed) : 1) >>> 0) ^ hashString(variant.id));
  const { width, height, depth } = descriptor.area;
  for (let i = 0; i < count; i++) {
    const o = i * SEED_STRIDE;
    seeds[o] = (random() - 0.5) * width;
    // Stars live in the upper sky band, dust stays near the ground; everything else
    // spawns through the full height. (Branch adds no extra random() draws, so existing
    // kinds keep their exact legacy layouts.)
    seeds[o + 1] = descriptor.kind === 'stars'
      ? height * (0.3 + random() * 0.7)
      : descriptor.kind === 'dust' || descriptor.kind === 'spray'
        ? height * random() * 0.55
        : random() * height;
    seeds[o + 2] = (random() - 0.5) * depth;
    seeds[o + 3] = random() * Math.PI * 2;
    seeds[o + 4] = 0.6 + random() * 0.8; // sizeFactor
    seeds[o + 5] = 0.7 + random() * 0.6; // freqFactor (per-particle speed/twinkle variance)
  }
  const state = { descriptor, seeds, positions, count };
  sampleWeather(state, 0);
  return state;
}

/**
 * Advances the weather to `elapsed` seconds, writing x/y/z/scale into state.positions.
 * Pure function of (state, elapsed); allocates nothing and never grows the buffers.
 * Motion per kind (all bounded by descriptor.area + sway):
 *  rain/snow  fall and wrap; snow sways on two axes
 *  embers     rise and wrap, flicker scale
 *  sparkles   rise slowly, sway, twinkle scale
 *  stars      fixed positions, twinkle scale (speed = twinkle frequency)
 *  motes      gentle 3-axis drift (BoardScene-style), or rise+wrap when rise = true (neon)
 *  spores     slow rise + wide sway (forest pollen)
 *  dust       fast horizontal wind streaks that wrap across the width, low to the ground
 *  data       straight rising columns with a sharp flicker (high-tech)
 * Under reduced motion speed/sway/twinkle are 0, so output is a static field.
 * Returns the number of particles written (state.count).
 */
export function sampleWeather(state, elapsed) {
  const { descriptor, seeds, positions, count } = state;
  const { kind, speed, sway, twinkle, size, rise, area } = descriptor;
  const t = Number.isFinite(elapsed) ? elapsed : 0;
  const { width, height } = area;
  for (let i = 0; i < count; i++) {
    const s = i * SEED_STRIDE;
    const p = i * POSITION_STRIDE;
    const x0 = seeds[s];
    const y0 = seeds[s + 1];
    const z0 = seeds[s + 2];
    const phase = seeds[s + 3];
    const sizeFactor = seeds[s + 4];
    const freq = seeds[s + 5];
    let x = x0;
    let y = y0;
    let z = z0;
    let scale = size * sizeFactor;
    switch (kind) {
      case 'rain':
        y = wrap(y0 - t * speed * freq, height);
        x = x0 + Math.sin(t * 0.5 + phase) * sway;
        break;
      case 'snow':
        y = wrap(y0 - t * speed * freq, height);
        x = x0 + Math.sin(t * 0.8 + phase) * sway;
        z = z0 + Math.cos(t * 0.6 + phase) * sway * 0.6;
        scale = size * sizeFactor * (1 + Math.sin(t + phase) * 0.1 * twinkle);
        break;
      case 'embers':
        y = wrap(y0 + t * speed * freq, height);
        x = x0 + Math.sin(t * 0.9 + phase) * sway;
        scale = size * sizeFactor * (1 + Math.sin(t * 3 + phase) * twinkle);
        break;
      case 'sparkles':
        y = wrap(y0 + t * speed * freq, height);
        x = x0 + Math.sin(t * 0.4 + phase) * sway;
        z = z0 + Math.cos(t * 0.35 + phase) * sway * 0.7;
        scale = size * sizeFactor * (1 + Math.sin(t * 2 * freq + phase) * twinkle);
        break;
      case 'stars':
        scale = size * sizeFactor * (1 + Math.sin(t * speed * freq + phase) * twinkle);
        break;
      case 'motes':
        if (rise) {
          y = wrap(y0 + t * speed * freq, height);
          x = x0 + Math.sin(t * 0.5 + phase) * sway;
        } else {
          x = x0 + Math.sin(t * 0.32 + phase) * sway;
          y = clamp(y0 + Math.sin(t * 0.78 + phase) * sway * 0.7, 0, height);
          z = z0 + Math.cos(t * 0.27 + phase) * sway * 0.8;
        }
        scale = size * sizeFactor * (1 + Math.sin(t * 2.2 * freq + phase) * twinkle);
        break;
      case 'spores':
        y = wrap(y0 + t * speed * freq, height);
        x = x0 + Math.sin(t * 0.25 + phase) * sway;
        z = z0 + Math.cos(t * 0.2 + phase) * sway * 0.8;
        scale = size * sizeFactor * (1 + Math.sin(t * 1.4 * freq + phase) * twinkle);
        break;
      case 'dust':
        // Wind-blown streaks wrap horizontally across the full width, hugging the ground.
        x = wrap(x0 + t * speed * freq + width / 2, width) - width / 2;
        y = clamp(y0 + Math.sin(t * 1.2 + phase) * sway * 0.3, 0, height);
        z = z0 + Math.cos(t * 0.7 + phase) * sway * 0.5;
        break;
      case 'data':
        y = wrap(y0 + t * speed * freq, height);
        x = x0 + Math.sin(t * 0.6 + phase) * sway * 0.4;
        scale = size * sizeFactor * (1 + Math.sin(t * 4 * freq + phase) * twinkle);
        break;
      case 'spray':
        // Sea spray: low rise off the wave line with a wide sway.
        y = wrap(y0 + t * speed * freq, height);
        x = x0 + Math.sin(t * 0.7 + phase) * sway;
        z = z0 + Math.cos(t * 0.5 + phase) * sway * 0.6;
        scale = size * sizeFactor * (1 + Math.sin(t * 2.6 * freq + phase) * twinkle);
        break;
      case 'shimmer':
        // Crystal shimmer: slow float with a sharp twinkle.
        y = wrap(y0 + t * speed * freq, height);
        x = x0 + Math.sin(t * 0.3 + phase) * sway * 0.7;
        z = z0 + Math.cos(t * 0.25 + phase) * sway * 0.5;
        scale = size * sizeFactor * (1 + Math.sin(t * 3.4 * freq + phase) * twinkle);
        break;
      default:
        break; // 'none' — count is 0, loop never runs
    }
    positions[p] = x;
    positions[p + 1] = y;
    positions[p + 2] = z;
    positions[p + 3] = scale;
  }
  return count;
}
