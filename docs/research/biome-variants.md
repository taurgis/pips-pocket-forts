# Biome & Weather Variants — Standalone Module

Part of the [research index](../research.md). Reference board: [biome-variants.svg](../reference/biome-variants.svg).

**Status:** standalone data module + tests + reference art only. **No existing file was modified** — integration into `BoardScene`/`QualityManager` is deliberately left to the main agent. Nothing here changes game rules: biomes and weather are cosmetic.

## 1. What was added

| File | Purpose |
| --- | --- |
| `src/render/biomes/biome-variants.js` | Zero-import data module: 8 frozen biome variants, deterministic selection, tier-bounded weather descriptors, allocation-free particle sampling. |
| `tests/biome-variants.test.js` | 10 focused Node tests (`node --test`). |
| `docs/reference/biome-variants.svg` | Original vector reference board showing all 8 themes (1440×1148). |
| `docs/research/biome-variants.md` | This document. |

The eight themes (stable string ids, order is part of the contract): `meadow` (sunny), `sunrise` (morning), `rain`, `winter`, `night`, `neon` (high-tech), `boss` (volcano crown), `candy` (magical). `neon` and `boss` differ in **silhouette, props and lighting**, not merely hue — neon = antenna spires + hologram + emissive grid + turquoise/magenta key light + rising data motes; boss = volcano + crown ridge + bare trees + lava cracks + warm under-lighting + embers + smoke.

## 2. Exports

| Export | Kind | Notes |
| --- | --- | --- |
| `BIOME_IDS` | frozen `string[]` | 8 ids; `biomeForLevel` base mapping is `(id - 1) % 8`. |
| `BIOME_VARIANTS` | frozen map | Per theme: `id`, `name`, core colors `sky/grass/grassLight/earth/rock/path/fog` (same fields as `palette.js` `BIOMES`), plus `light`, `weather`, `decorations`, `ambient` descriptors. |
| `WEATHER_KINDS` | frozen `string[]` | `none, motes, rain, snow, stars, embers, sparkles`. |
| `PRECIPITATION_KINDS` | frozen `string[]` | `rain, snow, embers` — removed under reduced motion. |
| `WEATHER_BUDGETS` | frozen map | Hard per-tier caps per kind; every cap ≤ `QUALITY_PRESETS[tier].particles` (180/90/36). Motes mirror BoardScene's 32/14/0. |
| `isBiomeId(v)`, `getBiomeVariant(id)` | functions | Id validation / lookup (`null` when unknown). |
| `biomeForLevel(levelOrId, variant?)` | pure function | Accepts numeric ids (1–40 campaign, 41+ extra), numeric strings, or level objects. `{ id, biome: 'winter' }` pins a theme. Optional `variant` (number/string) deterministically reshuffles. Invalid input → level 1 → `meadow`. |
| `weatherForBiome(biomeOrId, { tier, reducedMotion })` | pure function | Frozen, bounded descriptor: `count = min(desire, WEATHER_BUDGETS[tier][kind])`. Tier aliases `balanced`→medium, `battery`→low; unknown tiers → low (battery-safe). Reduced motion zeroes `speed/sway/twinkle`, sets `animated:false`, removes precipitation. |
| `createWeatherState(biomeOrId, { tier, reducedMotion, seed })` | factory | Pre-allocates `seeds` (stride 6) and `positions` (stride 4: x,y,z,scale) `Float32Array`s; layout is a pure function of `(biome id, seed)` via a local mulberry32 that mirrors `engine/procedural.js` `seededRandom`. |
| `sampleWeather(state, elapsed)` | pure update | Writes positions into the **same** buffer every frame — no per-frame allocations. All motion bounded by `descriptor.area + sway`. |

Determinism guard: the module contains no `Math.random` and no wall-clock reads (enforced by a source-scan test).

## 3. Integration needs (main agent)

1. **Selection** — in `BoardScene.loadLevel`, replace `biomeForLevel(level.id)` from `palette.js` with `biomeForLevel(level)` from this module (same call shape, richer result). Existing material code keeps working because the eight core color fields are preserved; `engine.setEnvironment(biome.sky)` is unchanged.
2. **Lighting** — apply `biome.light` where `setupLights`/`loadLevel` configure `hemi`, `sun`, `fill`: colors, intensities, `keyPosition`/`fillPosition`, and optional `emissive` accent for `neon`/`boss`.
3. **Decorations** — map `biome.decorations` (`tree`, `groundCover`, `prop`, `silhouette`, `clouds`) onto the existing instanced scenery in `buildScenery`/`buildClouds`; vocabularies are fixed strings so the renderer can switch on them. Counts stay bounded by the existing `preset.decorations`/`preset.clouds`.
4. **Weather** — create one `InstancedMesh` per level sized to `WEATHER_BUDGETS.high[kind]`; per quality tier and reduced-motion changes, recreate state via `createWeatherState(biome, { tier: preset.tier, reducedMotion, seed: level.id })` and set `mesh.count = state.count`. Per frame call `sampleWeather(state, elapsed)` and copy `state.positions` into instance matrices with a **cached** `THREE.Object3D` dummy (same pattern as `updateMotes`). Wire `setReducedMotion` through.
5. **Docs/locales** — biome display names are English data fallbacks; add locale entries if themes become player-facing text.

## 4. Verification actually run

- `node --test tests/biome-variants.test.js` — **10/10 pass** (stable ids/count, palette-compatible fields + valid hex colors, deterministic selection incl. pins/variant seeds/invalid input, no-randomness source scan, budgets ≤ QualityManager presets, reduced-motion behavior, sampling determinism + allocation-free buffers, particle bounds, neon-vs-boss distinctness).
- `npm test` (full suite) — **37/37 pass**, no regressions.
- SVG validated as well-formed XML; all 8 theme panels present.
- **Not** done: browser rendering/visual verification — the SVG and lighting values still need an in-game look during integration.
