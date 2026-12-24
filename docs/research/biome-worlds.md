# Biome Worlds — Implementation & Browser Evidence

Implementation record for the seven full worlds specified in
[island-design-directions.md](island-design-directions.md) (companion board:
[`../reference/island-design-directions.svg`](../reference/island-design-directions.svg)).
Supersedes the "ten biomes" state described in [biome-variants.md](biome-variants.md).

Status: **all seven worlds implemented, tested (33/33 biome tests), built, and
browser-verified** on desktop 1280×800 and mobile 390×844. The four dark worlds
(night/neon/boss/crystal) received a **gameplay-layer readability rework** (§9)
with before/after pixel-luminance evidence captured on **immutable production
dist snapshots** (no HMR, real levels, per-shot manifest). Label scaling is
wired through the LabelBatch camera/viewport hook (§10). Screenshot proof in
[`../reference/biome-worlds/`](../reference/biome-worlds/) with
[`manifest.json`](../reference/biome-worlds/manifest.json) logging biome/sky/
renderer/level per shot. Research/implementation date: 2026-12-20.

Owned files: `src/render/board/BoardScene.js`, `src/render/biomes/biome-variants.js`,
`src/render/biomes/biome-geometry.js` (terrain + helpers), `src/render/biomes/biome-features.js`
(feature builders + registry), `tests/biome-variants.test.js`,
`tests/biome-geometry.test.js`, `tests/biome-integration.test.js`.
Not touched: FortBatch/animal-variants, CadetBatch/PathBatch, ArticulatedCadetBatch
(consumed as-is), levels/AI generator.

## 1. World mapping (intentional changes)

`BIOME_IDS` grew from 10 → **12**, append-only so existing level pins never move:

| Level | Biome | World | Terrain style |
|---:|---|---|---|
| 1–8 | meadow, sunrise, rain, winter, night, neon, boss, candy | unchanged ids | island (legacy) except night/neon/boss below |
| 9 | forest | Rootstack Reach | `forest` |
| 10 | desert | Dune Step Mesa | `desert` |
| 11 | coast | Crescent Tide | `coast` |
| 12 | crystal | Echo Geode | `geode` |
| 13+ | wraps to meadow | | |

Deliberate rework of existing ids (all cosmetic-only, simulation untouched):

- **night (5)**: terrain `island` → `crescent`; weather `stars` → `sparkles`
  (fireflies, count 32); features `constellation` + `glow-mushrooms` + `fireflies`.
- **neon (6)**: restyled dark-neon → powder-coated toy-tech (cream/lavender deck,
  soft key light); terrain `island` → `tech`; legacy features `platforms`,
  `holo-rings`, `cables`, `planet`, `beacons` **removed**, replaced by
  `circuit-stack`, `conduits`, `hologram-card`, `skyline-towers`; prop `pylon` →
  `terminal`; weather `data` count 64 → 32.
- **boss (7)**: terrain `island` → `volcano`; features `lava-pool`, `obsidian`,
  `ruins`, `moon` removed, replaced by `basalt-columns` + `lava-channel`; prop
  `volcano` → `vent`; weather `embers` count 96 → 64.
- Legacy silhouette backdrop meshes for forest/desert/neon/boss **removed** — the
  worlds' own terrain + feature systems now carry the silhouette (verified in
  grayscale screenshots). Winter `peaks` and candy `swirl` silhouettes remain.

## 2. Per-world implementation

Each world replaces (not stacks on) the default scenery: `buildIsland` delegates
non-`island` styles to `createTerrain` (biome-geometry.js) and `buildFeatures`
instantiates the variant's feature list via `createFeatureSystem` (biome-features.js).
Play surface stays flat at y≈0.13 on every world; relief lives on rim/landmark/
background so pathing and clipping rules are untouched.

| World | Terrain silhouette | Dominant landmark | Feature systems | Weather (high tier) | Trees / ground / prop |
|---|---|---|---|---|---|
| Forest | layered root-base rim, rolling canopy | giant emergent rootstack | `rootstack`, `root-bridges`, `logs`, `ferns`, `fireflies` | spores ×48 | emergent / mushrooms / stump |
| Desert | stepped dune rim, mesa strata | flat-top mesa butte | `mesa-landmark`, `mirage`, `tumbleweed` | dust ×64 | cactus / tufts / arch |
| High-tech | modular deck slab, panel seams | circuit stack + skyline towers | `circuit-stack`, `conduits`, `hologram-card`, `skyline-towers` | data ×32 | antenna / grid / terminal |
| Coast | crescent sandbar + wave ribbon | striped lighthouse | `lighthouse`, `tide-pools`, `wave-ribbons`, `dock` | spray ×48 | palm / tufts / buoy |
| Crystal | geode bowl rim | echo arch | `crystal-clusters`, `echo-arch`, `tunnels`, `glow-mushrooms` | shimmer ×24 | crystal / none / geode |
| Volcano | kettle rim with crags | basalt colonnade + lava channel | `basalt-columns`, `lava-channel` | embers ×64 | bare / lava-cracks / vent |
| Night | crescent isle, dark pines | firefly constellation | `constellation`, `glow-mushrooms`, `fireflies` | sparkles ×32 | lollipop(pine-tinted) / none / lantern |

Feature `minTier` gates visibility in `setQuality` (draw-call lever): e.g.
`skyline-towers`, `mirage`, `tumbleweed` are medium-gated; signature features stay
visible on low. Updaters are allocation-free `(elapsed, reducedMotion)` and freeze
under reduced motion. Weather is one InstancedMesh per level with preallocated
buffers; count = `min(variant desire, tier budget)`; precipitation kinds drop to 0
under reduced motion, ambient kinds freeze in place.

## 3. Measured renderer.info (headless Chrome, hardware GPU — environment below)

### 3.1 Measurement environment (verifiable)

All biome measurements and screenshots in this document came from **one** browser
session: agent-browser session `worlds-4ced0035f14d` against the Vite dev server
on `http://localhost:5173`, on **2026-12-20**. The exact GL identity of that
session, read live from the running game via `WEBGL_debug_renderer_info`:

| Property | Value |
|---|---|
| `UNMASKED_VENDOR_WEBGL` | `Google Inc. (Apple)` |
| `UNMASKED_RENDERER_WEBGL` | `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)` |
| `VERSION` | `WebGL 2.0 (OpenGL ES 3.0 Chromium)` |
| `SHADING_LANGUAGE_VERSION` | `WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)` |
| `navigator.userAgent` | `… HeadlessChrome/159.0.0.0 …` → **headless** |
| `navigator.platform` / cores / memory | `MacIntel` / 14 / 32 GB |
| Renderer class | **Hardware** (ANGLE over Metal on the Apple M4 Pro GPU) — **not** SwiftShader or any other software rasterizer |

Reproduce in the same session (game exposes `window.__PIP__.getBoard()`; open the page with `?pip-proof=1` — since the 2026-12-20 diagnostics lockdown the mutable proof API is opt-in only):

```js
const gl = window.__PIP__.getBoard().engine.renderer.getContext();
const ext = gl.getExtension('WEBGL_debug_renderer_info');
gl.getParameter(ext.UNMASKED_VENDOR_WEBGL);   // "Google Inc. (Apple)"
gl.getParameter(ext.UNMASKED_RENDERER_WEBGL); // "ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)"
navigator.userAgent;                          // contains "HeadlessChrome" → headless mode
```

**Evidence-environment separation — do not mix.** These biome numbers were
produced on the **hardware** ANGLE/Metal renderer above. The separate
animation-lab session explicitly runs on **SwiftShader** (software rendering), as
reported by the main agent; that is a different evidence environment. Shader
compatibility results and renderer.info counters from one environment say nothing
about the other, and no conclusion in this document is based on the animation-lab
session. The main agent's own agent-browser session reports the same
`ANGLE … Apple M4 Pro` string as this session (same machine GPU), but it is still
a separate browser session; only the session id above is the source of every
number and screenshot here.

**"Real GPU" qualification.** The measurements did run on a hardware GPU (Apple
M4 Pro via ANGLE/Metal), so "real GPU" is accurate in the hardware-vs-software
sense. They did **not** run on a real mobile device: Chrome was **headless** on a
desktop Mac, and the "mobile 390×844" rows are **viewport emulation** in that same
desktop browser, not device emulation of a phone GPU, thermals, or display.

**Draw calls ≠ FPS.** Every number in §3 is a `renderer.info.render` counter
(draw calls / triangles, max of 10 frames). These are workload counters, **not**
frame-rate or frame-time measurements; no FPS measurement was performed in this
session. Real-device FPS, thermals, throttling and battery behavior remain
**untested**.

> **Evidence class note:** the §3 tier tables were measured on the Vite dev
> server earlier in the session. The authoritative readability before/after
> evidence is §9, captured on **immutable production dist snapshots** (static
> servers, no HMR, real levels, per-shot manifest) after an HMR incident
> invalidated earlier dev-server captures (§9.6).

### 3.2 Method

Dev server :5173, `window.__PIP__` demo-level clone per world (page opened with `?pip-proof=1`), max of 10
consecutive frames per cell, postFX enabled on high only. Headless Chrome
WebGL2 on the hardware renderer identified in §3.1.

**Desktop 1280×800** (calls / triangles):

| World | High | Medium | Low |
|---|---|---|---|
| meadow (baseline) | 69 / 26 776 | 52 / 20 512 | 36 / 11 340 |
| forest | 75 / 35 702 | 58 / 27 690 | 40 / 14 580 |
| desert | 67 / 25 722 | 50 / 22 804 | 36 / 12 914 |
| neon | 63 / 22 104 | 46 / 18 366 | 36 / 12 896 |
| coast | 66 / 30 329 | 49 / 23 449 | 36 / 12 344 |
| crystal | 67 / 22 530 | 50 / 20 529 | 36 / 12 483 |
| boss | 64 / 26 190 | 47 / 19 304 | 37 / 12 910 |
| night | 65 / 23 441 | 48 / 19 269 | 38 / 10 932 |

**Mobile 390×844** (calls / triangles):

| World | High | Medium | Low |
|---|---|---|---|
| meadow | 65 / 24 252 | 48 / 19 396 | 36 / 12 748 |
| forest | 75 / 35 702 | 58 / 27 690 | 40 / 13 108 |
| desert | 67 / 25 722 | 50 / 20 032 | 36 / 10 142 |
| neon | 63 / 19 332 | 46 / 16 980 | 36 / 11 510 |
| coast | 66 / 28 910 | 49 / 22 030 | 36 / 12 344 |
| crystal | 67 / 22 530 | 50 / 20 529 | 36 / 12 483 |
| boss | 64 / 26 190 | 47 / 19 304 | 37 / 12 910 |
| night | 65 / 23 441 | 48 / 19 269 | 38 / 10 932 |

**Budget verdict:** absolute ceilings (≤80/60/40 calls) hold on every world, tier
and viewport — worst case is forest at 75/58/40 (low tier exactly at the ceiling).
Net world layer vs meadow baseline: +4…+6 calls high (guideline ≤+12 ✓), +4…+6
medium (≤+8 ✓), 0…+4 low (guideline ≤+2 — forest/coast/night slightly over on
low). Triangle deltas exceed the +6k/+3k/+1k *design guideline* on forest
(+8.9k high) and coast (+3.6k high); the guideline is reported as exceeded here
rather than silently met — absolute call ceilings were treated as the hard
constraint. Pre-rework forest measured 78/61/44 (over ceiling); the rework brought
it to 75/58/40.

## 4. ArticulatedCadetBatch & setLevelContext (audit R6)

- `BoardScene` constructs cadets through `createCadetBatch(parent)`:
  `ArticulatedCadetBatch` by default (`BoardScene.articulatedCadets = true`), with
  try/catch fallback to legacy `CadetBatch`. attach/setLevelContext/sync/
  reducedMotion/dispose preserved; fallback covered by an integration test.
- After batch creation, **both** batches receive identical arguments:
  `fortBatch.setLevelContext(level.id, towerVariants)` and
  `cadetBatch.setLevelContext(level.id, towerVariants)` with the same `Map`
  instance (`towerVariants` derived with animal-variants' own `variantIndexFor`).
- **Browser verdict (honest):** the articulated shader compiles and runs on the
  §3.1 measurement session (headless Chrome 159, WebGL2 on hardware ANGLE/Metal
  Apple M4 Pro — **not** on the animation-lab's SwiftShader software renderer):
  52 shader programs, 0 non-runnable, zero console errors/warnings across all
  world loads. Marching cadets render live
  (screenshot `species-marching-zoom.png`: two species mid-march with scarves and
  articulated posture). Live variant match verified in-browser: for all 6 towers
  fort variant == cadet variant == explicit map value, same Map instance.
  No other browser/GPU was tested; the legacy fallback remains one flag away.

## 5. Label heights (audit item — measured, then fixed by the label agent)

Fort label sprites (world scale 1.85×1.16, texture 256×160) projected to:

- Desktop 1280×800: **37.7 CSS px** sprite height.
- Mobile 390×844: **15.3 CSS px** sprite height (camera fits island width, so the
  whole scene scales down ~2.5×). Digit glyphs occupy only part of the sprite, so
  effective digit height on mobile was roughly 8–10 px — below the 16 px
  accessibility minimum.

**Update:** the label agent replaced the per-fort sprites with `LabelBatch`
(one shared atlas, 1 draw call, screen-aligned quads). With the BoardScene
camera/viewport hook wired (§10), `predictedDigitPx()` measures **16.0 CSS px**
on both desktop and mobile in the immutable after-snapshot (see
`manifest.json` → `labelHook` per shot). The old sprite measurements above are
kept as the audit baseline.

## 6. Balloon narrow-menu rule (verified live)

At 390×844: menu mode → balloon `visible = false`; game mode → `visible = true`.
Desktop-width menu keeps the balloon. Matches the required
`menu && width < 700` hide rule; Node integration test pins the same matrix.

## 7. Test revisions (intentional)

- `biome-variants.test.js`: 10 → 12 ids; append-order locks (1–8 unchanged,
  9–12 new, 13 wraps); signature features updated to the new ids; coast/crystal
  added; night weather stars → sparkles; neon-vs-boss silhouette assertion moved
  from `decorations.silhouette` (both now `round`) to terrain style + feature
  sets; neon/boss `fillColor` assertion replaced by hemi/emissive checks (both
  legitimately share the sunflower fill `#f6c94c`).
- `biome-geometry.test.js`: feature imports moved to `biome-features.js`;
  determinism/wall-clock source scan now covers both geometry modules; terrain
  test generically covers every non-island style declared by any biome.
- `biome-integration.test.js`: weather-count assertions use
  `min(variant desire, tier budget)` (desert dust 64 ≠ budget 120, neon data 32 ≠
  64); forest/desert/neon silhouette assertions replaced by feature-system
  assertions; high-tech feature ids updated; setLevelContext test is
  articulated-aware (`.legacy` accessors, `variants[i].body.count`) and asserts
  the live constructor + fallback; new coast/crystal world test; twelve-biome
  finiteness sweep.
- No performance or determinism checks were weakened; all 33 biome tests pass,
  `npm run build` passes. Full `npm test`: 309/311 — the 2 failures are
  `tests/levels-extra.test.js` AI-cadence/aiStyle band checks (levels/AI
  generator domain, concurrent agent's mid-edit state; that file imports none of
  the biome modules).
- Added regression test `dark worlds keep gameplay-layer readability minimums
  while skies stay dark` (biome-variants.test.js): locks play-surface albedo
  luminance ≥ 0.15, hemi ≥ 1.5, fill ≥ 0.7, non-black ground bounce for
  boss/night/crystal, neon deck clearly below cream path luminance with lifted
  key/fill, and sky/fog ≤ 0.06 luminance for all four dark worlds (atmosphere
  lock). The pre-rework values fail these floors.

## 8. Open points (honest)

1. **Low-tier particle ideal vs practice:** the design doc's low-tier ideal is
   0 particles with a static painted cue; existing per-kind low budgets
   (e.g. rain 32, dust 24) were kept to avoid regressing legacy worlds. New-world
   low counts: spores 12, dust 24, data 12, spray 12, shimmer 6, embers 20,
   sparkles 24.
2. **Low-tier call pressure:** forest low sits exactly at the 40-call ceiling.
   Roughly ~20 of the baseline calls are fort label sprites (FortBatch-owned);
   further low-tier headroom requires that owner's label atlasing work.
3. **Triangle guideline exceeded** on forest/coast high (see §3); accepted as a
   design-guideline tradeoff, absolute ceilings hold.
4. **Mirage arcs** are static on all tiers (no high-only bob); **wave ribbons**
   animate via whole-mesh translation, not per-vertex waves.
5. **Browser coverage:** one headless Chromium/WebGL2 session on one hardware
   GPU (exact identity in §3.1); articulated shader behavior on other
   GPUs/browsers — including the animation-lab's SwiftShader software renderer —
   is unverified (fallback flag exists). Draw calls are workload counters, not
   FPS; real-device FPS/thermals remain untested (§3.1).
6. Night trees reuse the lollipop geometry with night tinting (pine silhouettes
   come from the crescent terrain rim + constellation feature), not a bespoke
   night-tree mesh.

## 9. Gameplay-layer readability rework (dark worlds) — immutable-snapshot evidence

### 9.1 What changed (data-only, cosmetic; no geometry, no new lights, no new draw calls)

Light rigs, play-surface albedo and tree colors in `biome-variants.js` +
`TRUNK_COLORS`/`CROWN_COLORS` in `BoardScene.js`. **Skies and fog are unchanged**
(night stays `#263550`, boss `#3d1f2e`, neon `#1c2b4a`, crystal `#2e2a4a`) — only
gameplay-layer contrast was improved, atmosphere preserved. No bloom added; all
surfaces remain matte (roughness 1, metalness 0).

| World | Key changes (old → new) |
|---|---|
| night | terrain.top `#3e5c76`→`#6f8fb0`; hemi `#5a6b8c`/`#1c2b4a`@1.2 → `#93aed0`/`#3d5478`@1.55; key 1.1→1.5; fill 0.35→1.1; tree crowns/trunk lightened |
| boss | terrain.top `#5c3a3a`→`#9c7a66`; hemi `#7a3b4a`/`#1c0f1a`@1.1 → `#a8847a`/`#4a3028`@1.65; fill `#f6c94c`@0.4 → `#e6d3a8`@1.3 (desaturated after a first pass read too orange); emissive 0.45→0.3; backlight key untouched |
| crystal | terrain.top `#6a5f8a`→`#9a8fc0`; hemi `@1.3`→`#b0a3ec`/`#544a7e`@1.6; key 1.5→1.7; fill moved to camera side `[8,5,-9]`→`[8,5,9]` @0.5→1.1; emissive 0.5→0.35 |
| neon | deck `#e8e0f0`→`#d9cdea` (deeper, so cream paths separate); hemiGround `#1c2b4a`→`#3d4472`@1.25→1.45; key 1.5→1.7; fill 0.5→0.8; emissive 0.5→0.35 |

A regression test locks the floors (§7). Owner colors, fort trims and silhouettes
were not touched (FortBatch/LabelBatch/PathBatch own those).

### 9.2 Evidence method (immutable production snapshots)

- **Two immutable dist snapshots**, each copied out of `dist` and served by a
  static `python3 -m http.server` — **no Vite dev server, no HMR, no mid-session
  reloads**: `before` (port 4301, tree sha256 `96cefcae8a5f391e`) = current code
  with **only** the §9.1 values reverted to their pre-rework originals via
  targeted patches; `after` (port 4302, tree sha256 `84efb79d4d6b7081`) = current
  source. Restore after the before-build was verified byte-identical by `diff`.
- **Real levels** via `window.__PIP__.startLevel(index)` with the store unlocked —
  page opened with `?pip-proof=1` (proof-mode opt-in) —
  no demo clone, no `DEMO_LEVEL` biome pin. Targets: night = level 5 (index 4),
  neon = 6 (5), boss = 7 (6), crystal = 12 (11).
- **Per-shot manifest** ([`../reference/biome-worlds/manifest.json`](../reference/biome-worlds/manifest.json)):
  every shot logs `board.biome.id`, sky, fog, level id, camera pose, quality,
  renderer strings, cadet/label-hook state and luminance; `biomeOk` is true for
  all 22 shots.
- **Renderer (exact, both snapshots):** `UNMASKED_VENDOR_WEBGL` =
  `Google Inc. (Apple)`; `UNMASKED_RENDERER_WEBGL` =
  `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)`;
  WebGL 2.0; headless Chrome 159 (`HeadlessChrome/159.0.0.0`); **hardware GPU**,
  not SwiftShader — a different evidence environment from the animation-lab
  software renderer (§3.1).
- **Luminance:** WCAG relative luminance from `gl.readPixels` immediately after a
  forced raw `renderer.render` (postFX off for measurement, re-enabled for
  screenshots). Play-area stats sample the inner flat surface; surface/path are
  7×7 px point samples at projected world positions; fortRegion is a disc mean
  (r = 0.9 world units) per fort. Screenshots use postFX on; grayscale variants
  via canvas CSS filter.
- **Draw calls are workload counters, not FPS/thermal measurements**; real-device
  FPS/thermals remain untested (§3.1).

### 9.3 Measured before → after (same real levels, same method, same GPU)

**Desktop 1280×800** (WCAG relative luminance; C = contrast ratio):

| World | play mean | % pixels < 0.10 | surface | path | fort region | C(path/surface) | C(fort/surface) |
|---|---|---|---|---|---|---|---|
| night | 0.033 → **0.135** | 92.2 → **31.9** | 0.014 → **0.108** | 0.066 → **0.217** | 0.059 → **0.177** | 1.81 → 1.69 | 1.70 → 1.43 |
| neon | 0.301 → **0.318** | 20.2 → **17.7** | 0.279 → 0.294 | 0.243 → **0.271** | 0.242 → 0.269 | 1.13 → 1.07 | 1.13 → 1.08 |
| boss | 0.031 → **0.099** | 91.6 → **81.7** | 0.007 → **0.063** | 0.066 → **0.262** | 0.056 → **0.157** | 2.02 → **2.77** | 1.85 → 1.84 |
| crystal | 0.082 → **0.206** | 80.0 → **23.6** | 0.068 → **0.208** | 0.218 → **0.416** | 0.131 → **0.257** | 2.27 → 1.81 | 1.54 → 1.19 |

**Mobile 390×844:**

| World | play mean | % pixels < 0.10 | surface | path | fort region | C(path/surface) | C(fort/surface) |
|---|---|---|---|---|---|---|---|
| night | 0.047 → **0.162** | 88.6 → **20.4** | 0.013 → **0.116** | 0.107 → **0.292** | 0.070 → **0.197** | 2.50 → 2.06 | 1.91 → 1.49 |
| neon | 0.332 → **0.350** | 14.0 → **12.3** | 0.312 → 0.324 | 0.267 → **0.303** | 0.246 → 0.281 | 1.14 → 1.06 | 1.22 → 1.13 |
| boss | 0.047 → **0.126** | 87.1 → **75.4** | 0.011 → **0.073** | 0.098 → **0.268** | 0.058 → **0.173** | 2.45 → **2.59** | 1.79 → 1.82 |
| crystal | 0.107 → **0.236** | 76.3 → **13.4** | 0.044 → **0.186** | 0.241 → **0.418** | 0.170 → **0.277** | 3.09 → 1.98 | 2.34 → 1.38 |

Screenshot pairs: `before-{desktop,mobile}-{night,neon,boss,crystal}.png` vs
`after-…` (color + `-gray` silhouette variants); canonical `desktop-*`/`mobile-*`
refreshed from the after snapshot. Marching proof: `after-mobile-boss-marching.png`.

### 9.4 Interpretation (honest)

- Absolute luminance of play surface, paths and fort regions rose **2–9×** on
  night/boss/crystal; the dark-pixel share collapsed (night 92→32% desktop,
  89→20% mobile; crystal 80→24% / 76→13%). Boss remains the darkest world by
  design (91.6→81.7% desktop; its sample bbox includes dark sky/rim).
- WCAG-style **contrast ratios compress toward 1** when lifting a near-black
  floor — the readability gain is absolute luminance + dark-pixel reduction +
  hue separation, not a higher ratio. Boss path-vs-surface ratio did improve
  (2.02→2.77 desktop, 2.45→2.59 mobile).
- **Neon** was already the lightest world; its deck brightened slightly and the
  path/deck luminance ratio stays ≈1.1 — separation there is carried by hue
  (cream vs lavender), panel seams and dark grid strips, visible in the
  screenshots. Reported as-is, not claimed as a ratio win.
- Fort-region disc means include immediate surroundings and understate local
  edge contrast (neon forts are dark-on-light).
- **Draw calls unchanged** by this rework: controlled same-method comparison
  shows identical raw-render calls per world+viewport before/after (43/46/42/44
  for boss/crystal/neon/night); only colors/intensities changed. (A later re-run
  of the §3 tier tables showed a uniform −5 calls across *all* worlds including
  untouched ones — attributed to demo simulation state, not to this rework.)

### 9.5 Joint verification on the after snapshot (one immutable build, all systems at once)

Real level 7 (boss), 390×844 game mode, after `stepSimulation(25)`
(`manifest.json` → `jointVerification`):

- **PORTRAIT_\* branch active:** `camera.position.x == 0` at 390×844 game mode
  (portrait pose) vs `x == 8` at 1280×800 (landscape `GAME_CAMERA_POS`); the
  portrait composition fills the tall safe area (`after-mobile-boss-marching.png`).
- **Dark biomes readable:** §9.3 numbers + before/after screenshot pairs.
- **ArticulatedCadetBatch live in production** (minified ctor `E9`): 37 shader
  programs, **0 non-runnable**, WebGL2; 2 marchers active across 2 sim groups.
- **setLevelContext:** fort variant == cadet variant for every tower, same Map
  instance, context level id == fort level id == 7 — true in all 22 manifest shots.
- **Label hook:** `predictedDigitPx == 16.0` CSS px on desktop and mobile;
  `labelFitExtents()` feeds the PORTRAIT safe-area fit from the live atlas layout.
- **Final-source reverification (§11 wiring included):** re-measured night on a
  fresh immutable snapshot of the newest source (tree sha256 `23471eaf745292a0`):
  playAreaMean 0.1359 vs manifest 0.1354, %<0.10 31.9 vs 31.9, surfaceMean
  0.1083 vs 0.1083 — the §9 readability evidence carries over unchanged; the
  ParticleBudget/label wiring does not alter weather counts (asserted by tests).

### 9.6 Evidence-hygiene incident (correction)

Earlier `after-*.png`/`before-*.png` captured on the Vite dev server (:5173)
were **invalidated** when concurrent agents' HMR reloaded the page mid-capture
(some frames showed the menu/demo or a different biome). The bright "after-night"
image from that session **must not be cited as night evidence**. All 16
before/after files were re-captured on the immutable snapshots above and
overwrite the invalid ones; `species-marching-zoom.png` (dev server) was removed
and superseded by `after-mobile-boss-marching.png`. Night evidence to cite:
`after-desktop-night.png` / `after-mobile-night.png` (manifest-verified
biome=night, sky=`#263550`, levelId=5) — matching the independent
BoardScene.loadLevel test.

## 10. Label hook contract (BoardScene ↔ LabelBatch/FortBatch)

The label agent owns `LabelBatch.js` and `FortBatch.js`; the BoardScene agent
owns only the wiring below (per the integration API in the `LabelBatch.js`
header). No LabelBatch/FortBatch files were modified for this contract.

- **FortBatch exposes:** `setCameraProvider(fn)`, `setViewport(w, h)`,
  `setLabelMode('sprites'|'atlas')`; it owns the `LabelBatch` instance
  (`labels: 'atlas'` default, 1 draw call for all labels).
- **BoardScene wires (this repo):**
  - `loadLevel`, right after `new FortBatch(...)`:
    `this.fortBatch.setCameraProvider?.(() => this.engine.camera)`,
    `this.fortBatch.setViewportProvider?.(() => this)` (dynamic provider per
    `label-camera-integration.md` §2 — LabelBatch reads width/height from the
    returned object each sync, no per-frame allocation), and, when sized,
    `this.fortBatch.setViewport?.(this.width, this.height)`.
  - `resize(width, height)`: `this.fortBatch?.setViewport?.(width, height)`
    (static fallback; does not detach the dynamic provider).
  - Label fit constants are **imported from `LabelBatch.js`**
    (`FORT_TOP_Y` 3.91, `LABEL_ANCHOR_Y` 10.0, `LABEL_HALF_W` 2.1,
    `LABEL_VIEW_H` 1.25 — the updated `LABEL_CAMERA_CONTRACT` values); the old
    local duplicates (3.5/7.4/2.4/1.4) were removed per the integration doc.
  - `portraitContentBounds()`: label extents come from `this.labelFitExtents()`
    — live atlas layout (max `bottomY`, `width/2`, `quadH/2` + margins) with the
    imported contract constants as fallback before the first sync or in sprite
    mode. The PORTRAIT safe-area fit therefore uses the **actual atlas extents**.
- **Why this is sufficient for orbit/zoom:** `LabelBatch.sync()` recomputes
  `quadH = fitQuadHeight()` every sync from the live camera provider + viewport,
  so labels rescale after camera-fit/resize/orbit/zoom without further
  BoardScene calls.
- **Verified on the after snapshot:** `predictedDigitPx == 16.0` CSS px desktop
  and mobile; `labelFitExtents()` returns live layout values in every manifest
  shot; optional chaining keeps sprite-mode/older FortBatch and node tests safe
  (33/33 biome tests pass).

## 11. Caller-owned ParticleBudget (performance-postfx §7)

BoardScene-side integration of the shared `ParticleBudget` from
`src/render/QualityManager.js` (owned by the performance-postfx agent;
`Effects.js` and `QualityManager.js` were **not** modified here — the legacy
`findLegacyWeatherMesh` renderOrder/toneMapped detection remains in Effects for
legacy callers but is never exercised on the live route).

### 11.1 Exact API (also the contract for main.js)

- **`new BoardScene(engine, preset, particleBudget = null)`** — adopts the
  caller's budget (throws on tier mismatch with the initial preset) or creates
  one for the initial preset. The instance is stored as `this.particleBudget`
  and **preserved across level loads**; only a tier change or an explicit swap
  replaces it.
- **`board.setQuality(preset, budget = null)`** — validates a provided budget's
  tier, then chooses the active budget **before** `effects.setQuality`:
  provided budget → current budget when the tier is unchanged → fresh
  `new ParticleBudget(preset)` on a tier change. Calls
  `effects.setQuality(preset, activeBudget)` with that instance, so Effects
  never runs its legacy self-budget path. One-argument calls (the old main
  shape) remain valid.
- **`board.setParticleBudget(budget)`** (public) — validates shape + tier
  against the active preset (throws otherwise), stores the budget, updates
  effects via `effects.setParticleBudget(budget)` and re-registers weather via
  `refreshWeather()`.
- **`loadLevel`** keeps the budget tier in sync before constructing
  `new Effects(this.levelRoot, QUALITY_PRESETS.high.particles, { budget: this.particleBudget })`
  (pool capacity = high-tier total, same pattern as the weather mesh capacity).
- **`refreshWeather()`** — after create/read of `weatherState`:
  `budget.setWeather(descriptor.count)` (the frozen request from
  `weatherForBiome`; using it instead of the previously clamped `state.count`
  prevents downward drift on same-tier budget swaps), then
  `weatherState.count = budget.weather`, `weatherMesh.count = budget.weather`,
  `effects.weatherMesh = this.weatherMesh` (+ `explicitWeatherMesh = true`),
  `effects.setParticleBudget(budget)` — **all before `updateWeather()`** writes
  matrices. Weather capacities and allocation-free updates are unchanged:
  `budget.weather ≤ descriptor.count ≤ mesh capacity` always holds.
- **main.js (owner: main agent)** creates a fresh `ParticleBudget` per
  quality-onChange before `board.setQuality(preset, particleBudget)` and passes
  it as the third constructor argument; `__PIP__.getRenderInfo()` exposes
  `effects`/`weather`/`particleBudget` diagnostics. Verified compatible without
  any main.js change on our side.

### 11.2 Tests

- Two integration tests in `tests/biome-integration.test.js`: level loads
  (budget instance preserved), capture/celebrate worst case, all tier switches
  (fresh budget, no stale reference), explicit provided/swapped budgets,
  tier-mismatch throws, and reduced motion — asserting
  `weatherMesh.count + effects.mesh.count <= preset.particles`,
  `budget.tier == preset.tier`, `effects.sharedBudget === board.particleBudget`,
  explicit `effects.weatherMesh`, and weather within pre-allocated capacity.
- Focused run: 54/54 (biome-integration + particle-budget + label-batch +
  fort-habitats). Full `npm test`: **287/287 pass**. `npm run build` passes.

### 11.3 Immutable browser check (rain worst-case + tier switches)

Snapshot port 4303, tree sha256 `20aa85363c7b1260`, static server (no HMR),
real levels via `startLevel`, real presets via a verbatim statically-served
`QualityManager.js`. Full data:
[`../reference/biome-worlds/particle-budget-check.json`](../reference/biome-worlds/particle-budget-check.json).
Renderer: `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro)`, headless Chrome
159, hardware GPU (not SwiftShader). Draw calls are workload counters, not FPS.

- **Rain worst case (high, real level 3):** weather 160 + effects 20 →
  `combinedActive 180 == preset.particles 180`; 304 effect requests honestly
  reported as `dropped`; board budget stats == main's budget stats; same
  instance shared with Effects; explicit weather mesh.
- **Boot route per tier (real main.js route via `store.qualityMode` + reload):**
  low 32+4=36≤36, medium 80+10=90≤90, high 160+20=180≤180.
- **Mid-session switches:** provided budget instances adopted; one-arg tier
  change creates a fresh budget; every phase within preset with the same shared
  instance; reduced motion drops rain weather to 0 (effects limit rises to the
  full 180) and restores to 160; tier-mismatch `setParticleBudget` throws.

### 11.4 Open UX risk: low-tier effects = 4 (measured, needs owner decision)

On low (battery) with rain: weather 32 + **effects limit 4**; capture(26) +
celebrate confetti(160) yield **4 active effect particles with 352 requests
dropped** — capture/celebrate feedback is nearly invisible for a 7-year-old on
battery-saver (medium gives 10, high 20). **Recommendation, to coordinate with
the performance owner before any preset change** (QualityManager is outside
BoardScene scope; not changed unilaterally): option A keeps the low total at 36
and shifts `weatherParticles` 32→24 / `minEffectParticles` 4→12 (feedback 3×
stronger; rain 32→24 streaks on low, visible via `budget.weatherDropped`);
option B raises the low total 36→48 (weather 32 + effects 16) at a perf cost on
low-end devices. Data in `particle-budget-check.json` → `lowEquals4UxRisk`.

## 12. The world below the island (added 2026-12)

**What was found.** The island was as rich as intended, but round it lay one
flat colour (a gradient dome) with a few grey see-through ovals.

**What changed.** A painted world far below the island (sea and isles, woods,
dunes, night village, night city, lava), one unlit mesh with light, haze and our
island's shade painted into its corners. The sky dome is gone. Puff clouds are
solid, with a lit top; smoke over the volcano is as it was. The halo round the
island is half as strong.

**Why this way.**
- It fills the screen and never moves, so it is drawn once and kept as a
  picture (`render/backdrop.js`). While the camera moves the mesh is drawn
  directly.
- Its colours are deliberately dull. `tests/world-below.test.js` holds all
  twelve landscapes to one luminance contrast of 3:1 (clouds included) and asks
  the island's top or side to differ clearly from what surrounds it. The city,
  the lava and the snow were the loudest in the first sketch; a pink sunrise sea
  read as skin and became gold with a path of light.

**Measured** (headless Chromium, software drawing, 1024x768, level 9, old and
new in turns; not a real iPad): Balanced standing still 115 ms a frame against
131 before, moving the camera 133 against 138; Battery saver 44 against 45
standing, 46 against 49 moving. Draw calls 89 against 90; while the camera moves
the world adds about 27,000 triangles. All 1,473 numbers of the 200 levels at
375x667 have the same pixels with and without the world below (913 of them lie
partly over it, on their own opaque plate).

**Not measured.** A real iPad and Safari 15. The High tier tone-mapped the whole
frame here, as it did the old sky; that changed afterwards
(`performance-postfx.md` section 10).

