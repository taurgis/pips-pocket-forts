// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BIOME_IDS,
  BIOME_VARIANTS,
  WEATHER_KINDS,
  WEATHER_BUDGETS,
  PRECIPITATION_KINDS,
  isBiomeId,
  getBiomeVariant,
  biomeForLevel,
  weatherForBiome,
  createWeatherState,
  sampleWeather,
} from '../src/render/biomes/biome-variants.js';
import { QUALITY_PRESETS } from '../src/render/QualityManager.js';
import { FEATURE_IDS } from '../src/render/biomes/biome-features.js';

const TERRAIN_STYLES = ['island', 'forest', 'desert', 'tech', 'volcano', 'crescent', 'coast', 'geode'];

const TIERS = ['high', 'medium', 'low'];
const HEX = /^#[0-9a-fA-F]{6}$/;
const CORE_FIELDS = ['name', 'sky', 'grass', 'grassLight', 'earth', 'rock', 'path', 'fog'];

test('exports twelve stable, unique, frozen biome ids with matching variants', () => {
  assert.equal(BIOME_IDS.length, 12);
  assert.equal(new Set(BIOME_IDS).size, 12);
  assert.ok(Object.isFrozen(BIOME_IDS));
  assert.ok(Object.isFrozen(BIOME_VARIANTS));
  for (const id of BIOME_IDS) {
    assert.ok(isBiomeId(id), `${id} should be a known biome id`);
    const variant = BIOME_VARIANTS[id];
    assert.equal(variant.id, id);
    assert.ok(Object.isFrozen(variant), `${id} variant should be frozen`);
    assert.equal(getBiomeVariant(id), variant);
  }
  assert.equal(isBiomeId('lava'), false);
  assert.equal(isBiomeId(3), false);
  assert.equal(getBiomeVariant('lava'), null);
  // Required theme coverage: the original eight plus the four full worlds.
  for (const id of ['meadow', 'sunrise', 'rain', 'winter', 'night', 'neon', 'boss', 'candy', 'forest', 'desert', 'coast', 'crystal']) {
    assert.ok(BIOME_IDS.includes(id), `missing theme ${id}`);
  }
  // Append-only mapping: the original eight keep positions (levels 1..8 unchanged),
  // then forest/desert (9/10), then coast/crystal (11/12).
  assert.deepEqual([...BIOME_IDS.slice(0, 8)], ['meadow', 'sunrise', 'rain', 'winter', 'night', 'neon', 'boss', 'candy']);
  assert.deepEqual([...BIOME_IDS.slice(8)], ['forest', 'desert', 'coast', 'crystal']);
});

test('every variant keeps palette.js-compatible core fields with valid colors', () => {
  for (const id of BIOME_IDS) {
    const variant = BIOME_VARIANTS[id];
    for (const field of CORE_FIELDS) {
      assert.ok(variant[field], `${id} missing core field ${field}`);
    }
    for (const field of CORE_FIELDS.slice(1)) {
      assert.match(variant[field], HEX, `${id}.${field} should be a #rrggbb color`);
    }
    const { light, weather, decorations } = variant;
    for (const key of ['hemiSky', 'hemiGround', 'keyColor', 'fillColor']) {
      assert.match(light[key], HEX, `${id}.light.${key} should be a #rrggbb color`);
    }
    for (const key of ['keyPosition', 'fillPosition']) {
      assert.equal(light[key].length, 3, `${id}.light.${key} needs 3 components`);
      assert.ok(light[key].every(Number.isFinite), `${id}.light.${key} must be finite`);
    }
    assert.ok(Number.isFinite(light.hemiIntensity) && light.hemiIntensity > 0);
    assert.ok(Number.isFinite(light.keyIntensity) && light.keyIntensity > 0);
    assert.ok(Number.isFinite(light.fillIntensity) && light.fillIntensity >= 0);
    if (light.emissive !== null) assert.match(light.emissive, HEX);
    assert.ok(WEATHER_KINDS.includes(weather.kind), `${id} has unknown weather kind`);
    assert.ok(Number.isInteger(weather.count) && weather.count >= 0);
    assert.ok(weather.colors.length > 0, `${id} weather needs colors`);
    for (const color of weather.colors) assert.match(color, HEX, `${id} weather color`);
    assert.ok(weather.area.width > 0 && weather.area.height > 0 && weather.area.depth > 0);
    for (const key of ['tree', 'groundCover', 'prop', 'silhouette']) {
      assert.equal(typeof decorations[key], 'string', `${id}.decorations.${key}`);
    }
    if (decorations.clouds !== null) {
      assert.match(decorations.clouds.color, HEX, `${id} cloud color`);
      assert.ok(decorations.clouds.opacity >= 0 && decorations.clouds.opacity <= 1);
    }
  }
});

test('every variant declares a known terrain style and known feature systems', () => {
  for (const id of BIOME_IDS) {
    const variant = BIOME_VARIANTS[id];
    assert.ok(variant.terrain, `${id} missing terrain descriptor`);
    assert.ok(TERRAIN_STYLES.includes(variant.terrain.style), `${id} has unknown terrain style ${variant.terrain.style}`);
    for (const key of ['top', 'topAlt', 'base', 'baseAlt']) {
      assert.match(variant.terrain[key], HEX, `${id}.terrain.${key} should be a #rrggbb color`);
    }
    assert.ok(Array.isArray(variant.features), `${id} features should be an array`);
    for (const feature of variant.features) {
      assert.ok(FEATURE_IDS.includes(feature), `${id} references unknown feature system '${feature}'`);
    }
    assert.equal(new Set(variant.features).size, variant.features.length, `${id} has duplicate features`);
  }
  // The seven headline worlds carry their signature systems (island-design-directions.md).
  for (const feature of ['rootstack', 'root-bridges', 'logs', 'ferns']) {
    assert.ok(BIOME_VARIANTS.forest.features.includes(feature), `forest missing ${feature}`);
  }
  for (const feature of ['mesa-landmark', 'mirage', 'tumbleweed']) {
    assert.ok(BIOME_VARIANTS.desert.features.includes(feature), `desert missing ${feature}`);
  }
  for (const feature of ['circuit-stack', 'conduits', 'hologram-card', 'skyline-towers']) {
    assert.ok(BIOME_VARIANTS.neon.features.includes(feature), `neon missing ${feature}`);
  }
  for (const feature of ['lighthouse', 'tide-pools', 'wave-ribbons', 'dock']) {
    assert.ok(BIOME_VARIANTS.coast.features.includes(feature), `coast missing ${feature}`);
  }
  for (const feature of ['crystal-clusters', 'echo-arch', 'tunnels', 'glow-mushrooms']) {
    assert.ok(BIOME_VARIANTS.crystal.features.includes(feature), `crystal missing ${feature}`);
  }
  for (const feature of ['basalt-columns', 'lava-channel']) {
    assert.ok(BIOME_VARIANTS.boss.features.includes(feature), `boss missing ${feature}`);
  }
  for (const feature of ['constellation', 'glow-mushrooms']) {
    assert.ok(BIOME_VARIANTS.night.features.includes(feature), `night missing ${feature}`);
  }
  assert.equal(BIOME_VARIANTS.forest.decorations.tree, 'emergent');
  assert.equal(BIOME_VARIANTS.desert.decorations.tree, 'cactus');
  assert.equal(BIOME_VARIANTS.coast.decorations.tree, 'palm');
  assert.equal(BIOME_VARIANTS.crystal.decorations.tree, 'crystal');
  assert.equal(BIOME_VARIANTS.forest.weather.kind, 'spores');
  assert.equal(BIOME_VARIANTS.desert.weather.kind, 'dust');
  assert.equal(BIOME_VARIANTS.neon.weather.kind, 'data');
  assert.equal(BIOME_VARIANTS.coast.weather.kind, 'spray');
  assert.equal(BIOME_VARIANTS.crystal.weather.kind, 'shimmer');
});

test('biomeForLevel is deterministic across numeric ids, strings and level objects', () => {
  assert.equal(biomeForLevel(1).id, 'meadow');
  assert.equal(biomeForLevel(1), biomeForLevel(1), 'same input → same frozen variant');
  assert.equal(biomeForLevel({ id: 1 }), biomeForLevel(1), 'level object matches numeric id');
  assert.equal(biomeForLevel('3'), biomeForLevel(3), 'numeric string matches numeric id');
  // Levels 1..8 keep the ORIGINAL eight-theme mapping exactly (append-only change).
  const original = ['meadow', 'sunrise', 'rain', 'winter', 'night', 'neon', 'boss', 'candy'];
  for (let id = 1; id <= 8; id++) {
    assert.equal(biomeForLevel(id).id, original[id - 1], `level ${id} mapping changed`);
  }
  // Base mapping covers all twelve themes across levels 1..12.
  const spread = new Set();
  for (let id = 1; id <= 12; id++) spread.add(biomeForLevel(id).id);
  assert.equal(spread.size, 12);
  assert.equal(biomeForLevel(9).id, 'forest');
  assert.equal(biomeForLevel(10).id, 'desert');
  assert.equal(biomeForLevel(11).id, 'coast');
  assert.equal(biomeForLevel(12).id, 'crystal');
  assert.equal(biomeForLevel(13).id, 'meadow', 'cycle wraps after 12');
  // Current campaign (1..40) and generated extra levels (41..120) all resolve.
  for (const id of [1, 17, 40, 41, 77, 120]) {
    assert.ok(isBiomeId(biomeForLevel(id).id), `level ${id} should map to a known biome`);
  }
  // Invalid input falls back to level 1 without throwing.
  for (const bad of [undefined, null, NaN, {}, -5, 'abc', 0]) {
    assert.equal(biomeForLevel(bad).id, 'meadow', `input ${String(bad)} should fall back to meadow`);
  }
  // Future level objects can pin a theme explicitly.
  assert.equal(biomeForLevel({ id: 5, biome: 'winter' }).id, 'winter');
  assert.equal(biomeForLevel({ id: 5, biome: 'unknown-theme' }).id, biomeForLevel(5).id);
});

test('an optional variant seed reshuffles selection deterministically', () => {
  assert.equal(biomeForLevel(3, 7), biomeForLevel(3, 7));
  assert.equal(biomeForLevel({ id: 3 }, 'season-x'), biomeForLevel(3, 'season-x'));
  assert.equal(biomeForLevel(3, 0).id, biomeForLevel(3).id, 'variant 0 keeps the base mapping');
  let changed = 0;
  for (let id = 1; id <= 12; id++) {
    const base = biomeForLevel(id).id;
    const seeded = biomeForLevel(id, 99).id;
    assert.ok(isBiomeId(seeded));
    if (seeded !== base) changed++;
  }
  assert.ok(changed > 0, 'a variant seed should reshuffle at least some levels');
  // Explicit pins win over any variant seed.
  assert.equal(biomeForLevel({ id: 2, biome: 'boss' }, 99).id, 'boss');
});

test('module source avoids Math.random and wall-clock APIs', () => {
  const source = readFileSync(new URL('../src/render/biomes/biome-variants.js', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.equal(code.includes('Math.random'), false, 'no Math.random in module code');
  assert.equal(/new Date|Date\.now|performance\.now/.test(code), false, 'no wall-clock reads in module code');
});

test('weather counts stay within tier budgets and QualityManager presets', () => {
  for (const tier of TIERS) {
    for (const kind of WEATHER_KINDS) {
      const cap = WEATHER_BUDGETS[tier][kind];
      assert.ok(Number.isInteger(cap) && cap >= 0, `budget ${tier}/${kind}`);
      assert.ok(cap <= QUALITY_PRESETS[tier].particles, `${tier}/${kind} cap ${cap} exceeds preset particle budget`);
    }
    for (const id of BIOME_IDS) {
      const weather = weatherForBiome(id, { tier });
      assert.equal(weather.tier, tier);
      assert.ok(Number.isInteger(weather.count) && weather.count >= 0);
      assert.ok(weather.count <= WEATHER_BUDGETS[tier][weather.kind], `${id}/${tier} count exceeds kind cap`);
      assert.ok(weather.count <= QUALITY_PRESETS[tier].particles, `${id}/${tier} count exceeds preset budget`);
      assert.ok(Object.isFrozen(weather), 'descriptor should be frozen');
    }
  }
  // QualityManager mode names work as tier aliases; unknown tiers are battery-safe.
  assert.equal(weatherForBiome('rain', { tier: 'balanced' }).count, weatherForBiome('rain', { tier: 'medium' }).count);
  assert.equal(weatherForBiome('rain', { tier: 'battery' }).count, weatherForBiome('rain', { tier: 'low' }).count);
  assert.equal(weatherForBiome('rain', { tier: 'warp-drive' }).tier, 'low');
  // Desired counts actually reach the high-tier caps (weather is visible on high).
  assert.equal(weatherForBiome('rain', { tier: 'high' }).count, 160);
  assert.equal(weatherForBiome('meadow', { tier: 'high' }).count, 32);
  assert.equal(weatherForBiome('meadow', { tier: 'low' }).count, 0, 'motes mirror BoardScene low tier = 0');
});

test('reduced motion freezes animation and removes precipitation only', () => {
  for (const id of BIOME_IDS) {
    const calm = weatherForBiome(id, { tier: 'high', reducedMotion: true });
    assert.equal(calm.animated, false, `${id} should not animate under reduced motion`);
    assert.equal(calm.speed, 0);
    assert.equal(calm.sway, 0);
    assert.equal(calm.twinkle, 0);
    assert.equal(calm.reducedMotion, true);
    const kind = BIOME_VARIANTS[id].weather.kind;
    if (PRECIPITATION_KINDS.includes(kind)) {
      assert.equal(calm.count, 0, `${id} (${kind}) precipitation should be removed`);
    } else {
      const full = weatherForBiome(id, { tier: 'high' });
      assert.equal(calm.count, full.count, `${id} (${kind}) ambient field keeps its count`);
      assert.ok(calm.count > 0);
    }
  }
  const full = weatherForBiome('rain', { tier: 'high' });
  assert.equal(full.animated, true);
  assert.ok(full.speed > 0);
  assert.equal(full.reducedMotion, false);
});

test('weather state sampling is deterministic and allocation-free', () => {
  const a = createWeatherState('winter', { tier: 'high', seed: 42 });
  const b = createWeatherState('winter', { tier: 'high', seed: 42 });
  assert.deepEqual([...a.seeds], [...b.seeds], 'same seed → same layout');
  assert.equal(a.count, a.descriptor.count);
  assert.equal(a.positions.length, a.count * 4);

  const positionsRef = a.positions;
  const seedsRef = a.seeds;
  const seedsSnapshot = [...a.seeds];
  sampleWeather(a, 2.5);
  const first = [...a.positions];
  sampleWeather(a, 2.5);
  assert.deepEqual([...a.positions], first, 'same elapsed → same positions');
  for (let frame = 0; frame < 120; frame++) sampleWeather(a, frame / 60);
  assert.equal(a.positions, positionsRef, 'position buffer is never reallocated');
  assert.equal(a.seeds, seedsRef, 'seed buffer is never reallocated');
  assert.deepEqual([...a.seeds], seedsSnapshot, 'seed data is read-only during sampling');

  const c = createWeatherState('winter', { tier: 'high', seed: 43 });
  assert.notDeepEqual([...c.seeds], [...a.seeds], 'different seeds → different layouts');
  // Reduced-motion states are static: sampling later changes nothing.
  const calm = createWeatherState('night', { tier: 'high', reducedMotion: true, seed: 7 });
  sampleWeather(calm, 0);
  const frozen = [...calm.positions];
  sampleWeather(calm, 99);
  assert.deepEqual([...calm.positions], frozen, 'reduced motion output is static');
});

test('sampled particles stay inside the descriptor bounds', () => {
  for (const id of BIOME_IDS) {
    const state = createWeatherState(id, { tier: 'high', seed: 11 });
    const { area, sway, size, count } = state.descriptor;
    for (const elapsed of [0, 1.7, 12.3, 61.9, 3600]) {
      sampleWeather(state, elapsed);
      for (let i = 0; i < count; i++) {
        const [x, y, z, scale] = state.positions.slice(i * 4, i * 4 + 4);
        assert.ok(Math.abs(x) <= area.width / 2 + sway + 1e-4, `${id} x out of bounds at t=${elapsed}`);
        assert.ok(Math.abs(z) <= area.depth / 2 + sway + 1e-4, `${id} z out of bounds at t=${elapsed}`);
        assert.ok(y >= -1e-4 && y <= area.height + 1e-4, `${id} y out of bounds at t=${elapsed}`);
        assert.ok(scale > 0 && scale <= size * 2.5, `${id} scale out of bounds at t=${elapsed}`);
      }
    }
  }
});

test('neon and boss differ in terrain, features, props and lighting — not merely hue', () => {
  const neon = BIOME_VARIANTS.neon;
  const boss = BIOME_VARIANTS.boss;
  assert.notEqual(neon.decorations.tree, boss.decorations.tree);
  assert.notEqual(neon.decorations.groundCover, boss.decorations.groundCover);
  assert.notEqual(neon.decorations.prop, boss.decorations.prop);
  // Silhouette distinction now lives in terrain style + feature systems (legacy
  // backdrop meshes were removed for these two worlds).
  assert.equal(neon.terrain.style, 'tech');
  assert.equal(boss.terrain.style, 'volcano');
  assert.ok(neon.features.includes('skyline-towers') && neon.features.includes('circuit-stack'));
  assert.ok(boss.features.includes('basalt-columns') && boss.features.includes('lava-channel'));
  assert.notEqual(neon.weather.kind, boss.weather.kind);
  assert.notEqual(neon.light.keyColor, boss.light.keyColor);
  assert.notEqual(neon.light.keyIntensity, boss.light.keyIntensity);
  assert.notEqual(neon.light.hemiSky, boss.light.hemiSky);
  assert.notEqual(neon.light.emissive, boss.light.emissive);
  assert.notDeepEqual(neon.light.keyPosition, boss.light.keyPosition);
  assert.equal(neon.decorations.clouds, null, 'neon has no clouds');
  assert.equal(boss.decorations.clouds.kind, 'smoke', 'boss has smoke clouds');
  // Every theme has a distinct weather/prop signature from every other theme.
  const signatures = BIOME_IDS.map((id) => {
    const v = BIOME_VARIANTS[id];
    return `${v.weather.kind}/${v.decorations.prop}/${v.decorations.tree}`;
  });
  assert.equal(new Set(signatures).size, BIOME_IDS.length, 'each theme needs a unique weather/prop/tree signature');
});

// WCAG relative luminance of a #rrggbb color (0 = black, 1 = white).
function relLum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

test('dark worlds keep gameplay-layer readability minimums while skies stay dark', () => {
  // Regression lock for the readability rework (browser-measured in
  // docs/research/biome-worlds.md §9): play-surface albedo and light rigs must
  // stay above these floors, while sky/fog stay dark so night/boss/high-tech
  // keep their atmosphere. Old values (boss top L≈0.06, night ≈0.10,
  // crystal ≈0.13, hemi 1.1–1.3, fill 0.35–0.5) fail these floors.
  for (const id of ['boss', 'night', 'crystal']) {
    const v = BIOME_VARIANTS[id];
    assert.ok(relLum(v.terrain.top) >= 0.15, `${id}: play-surface albedo luminance >= 0.15 (got ${relLum(v.terrain.top).toFixed(3)})`);
    assert.ok(v.light.hemiIntensity >= 1.5, `${id}: hemi intensity >= 1.5`);
    assert.ok(v.light.fillIntensity >= 0.7, `${id}: camera-side fill >= 0.7`);
    assert.ok(relLum(v.light.hemiGround) >= 0.03, `${id}: ground bounce not near-black`);
  }
  // Neon is the inverse case: light deck, so the deck must stay clearly below
  // the cream path color in luminance and the fill must lift the forts.
  const neon = BIOME_VARIANTS.neon;
  assert.ok(relLum(neon.terrain.top) < relLum(neon.path) - 0.15, 'neon: deck clearly darker than cream paths');
  assert.ok(neon.light.fillIntensity >= 0.7 && neon.light.keyIntensity >= 1.7, 'neon: key/fill lifted for fort readability');
  // Atmosphere lock: all four dark worlds keep a deep sky and fog.
  for (const id of ['boss', 'night', 'crystal', 'neon']) {
    const v = BIOME_VARIANTS[id];
    assert.ok(relLum(v.sky) <= 0.06, `${id}: sky stays dark (got ${relLum(v.sky).toFixed(3)})`);
    assert.ok(relLum(v.fog) <= 0.06, `${id}: fog stays dark`);
  }
});
