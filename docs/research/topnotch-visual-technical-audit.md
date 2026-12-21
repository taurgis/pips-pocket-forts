# Top-notch visual & technical audit — Pip's Pocket Forts (read-only)

Audit snapshot: **2026-12-20T09:30Z**. Read-only: no source files were modified; the only repo writes are this document and `docs/reference/topnotch-audit-evidence.svg`. Marking: **[S#]** = sourced external fact · **[Run]** = actually executed in this session (command + result in §7) · **[M]** = measured from repo artifacts (screenshots, dist build, CSS) · **[Code]** = derived from source files · **[Rec]** = recommendation.

> **Honesty note / evidence boundary.** No browser session was run. FPS, `renderer.info` draw calls/triangles, GPU fill cost and real-device thermals were **not** measured; every runtime figure is a **code-derived estimate** [Code] or a **Node-executed probe on the real modules** [Run]. `tests/browser-input.test.js` drives GameInput through a **mock canvas** (Node EventTarget + spy board), not a browser [Code: tests/browser-input.test.js:1-6]. Concurrent-edit warning: `docs/research/` grew from 18 to 19 files during this audit (`habitat-design-directions.md` appeared); findings are against the snapshot above.

**Scope covered:** habitats/forts, animals & animations, biomes, camera/input, UI/i18n, clipping, postFX/materials, performance, tests, documentation.

---

## 1. Severity summary

| # | Finding | Severity | Evidence |
|---|---|---|---|
| C1 | Test suite is **red**: stale test assumes "level 99 = unknown" while the campaign has 120 levels | **Critical** | [Run] §7.1 |
| C2 | **3 of 120 levels unwinnable** vs the live AI by every scripted profile (71, 109, 116); quality gate short-circuits | **Critical** | [Run] §7.2 |
| C3 | README.md / docs/architecture.md / docs/goal-and-requirements.md describe the **legacy Canvas2D product** ("no build step, no dependencies", "single 2D canvas and no libraries", "all 10 levels", Tower-War clone reference) and claim an **in-browser fps probe that does not exist** in the repo | **Critical** | [Code] §2.3 |
| C4 | **854 lines of dead legacy code** unwired from `main.js` + a **dead duplicate biome system** in `palette.js` | **High** | [Run] §7.3 |
| C5 | Draw-call growth likely **exceeds the medium (≤60) and low (≤40) budgets**; `visual-3d.md` still claims "current build ~31–38" | **High** (estimate — verify) | [Code] §2.4 |
| H1 | Troop-label digits still **~8.7–9.8 CSS px** (own minimum: 16px); labels still overlap flags; **no test can see label pixels** (canvas 2D stubbed to no-ops) | **High** | [Run] §7.4, [Code] §2.5 |
| H2 | Cadet scale-up side effects: 1.7–2.9× taller (doc claims 1.6–2×), ~400 tris each (160 max ≈ **64k tris**), and **52.6% of links** too short for a fox to reach full scale mid-march | **High** | [Run] §7.5–7.6 |
| H3 | Known **open clipping**: cadet feet graze the active-stream overlay tube (0.357–0.378 vs tube 0.335–0.465) — documented open in `clipping-audit.md` #2, deliberately **not asserted** in the test | **High** | [Run] §7.5, [Code] §2.6 |
| H4 | Animal-variant **per-level salt is unwired** (`setLevelContext` never called; `engine.js` never sets `group.variant`) → same tower ids get the same animals in all 120 levels; fort↔cadet match rests on an implicit shared default | **High** | [Run] §7.7 |
| H5 | Cluster of **doc-code contradictions** (misleading claims): "no pinch", `speechSynthesis`, "IndexedDB", "64px/88px targets", "16px min text", "render on demand", "CI smoke test", bloom params, "chapters 3–6 not wired" | **High** | [Code] §2.7 |
| H6 | PostFX bloom threshold **1.05 > 1.0** → effectively a no-op, while the high-tier composer still pays ~2 full-res half-float buffers + ~12 half-res passes + grade + FXAA | **High** | [Code] §2.8 |
| M1 | `docs/research.md` index lists **4 of 19** research docs | Medium | [Run] §7.8 |
| M2 | Weather + Effects particle budgets **stack** (high: 160 + 180 = 340 instances vs preset "particles: 180") | Medium | [Run] §7.9 |
| M3 | Balloon still outside the camera fit box (y 4.8 vs box max.y 4.6); narrow-menu hide is a band-aid | Medium | [Code] §2.9 |
| M4 | Two-finger pan/pinch/rotate gesture ships despite child-ux "one finger only" — accidental-second-finger UX risk for 7-year-olds | Medium | [Code] §2.10 |
| M5 | `window.__PIP__` test/debug hook (incl. `startLevel`, `stepSimulation`) ships in the production bundle | Medium | [Code] §2.11 — **resolved 2026-12-20**: default production now exposes only frozen read-only snapshot diagnostics; the mutable API requires explicit `?pip-proof=1` (`src/platform/diagnostics.js`, `tests/diagnostics.test.js`) |
| M6 | Unused font subsets (cyrillic/greek/vietnamese ≈ 50KB) precached for NL/FR/DE/EN | Low | [M] §7.10 |
| M7 | Selection torus still 480 tris/fort; outline hulls still scale-based on 8-segment cones (dashed-artifact class persists) | Low | [Run] §7.11 |

---

## 2. Findings in detail

### 2.1 C1 — Red test suite caused by a stale assumption (literally "tests confirming old assumptions")

[Run] `node --test tests/*.test.js` → **220 tests, 219 pass, 1 fail** (~2.0s). The failure is `tests/level-cli.test.js:202` ("usage errors exit 2 with a JSON envelope when --json is passed"), which asserts `['run', '99']` is an *unknown level*. [Run] `node tools/level-cli.mjs run 99 --json` → **exit 0** with a normal result envelope, because [Run] `LEVELS.length === 120` and level 99 exists (levels.js:815 exports the merged 1..120 array). The test hardcodes an old content boundary (pre-120 campaign). Either the test or the CLI contract is wrong; today the suite is red and `npm run verify` (which runs tests first) never reaches the level verifier — see C2.

### 2.2 C2 — Three unwinnable levels; the gate that should catch them is bypassed

[Run] `node tools/verify-levels.mjs` → **147 PASS / 3 FAIL**:
- level 71 "Brave Maze Garden" — lost, no profile won (sim 183.3s)
- level 109 "Legendary Tiara Isle" — lost (sim 143.5s)
- level 116 "Fierce Worm Cove" — lost (sim 129.8s)

The tool itself exits 1 on failures ([Code: tools/verify-levels.mjs:373 `process.exit(failures === 0 ? 0 : 1)`]), but `npm run verify` = `npm run test && node tools/verify-levels.mjs` short-circuits on the red unit test (C1), so in practice **level-winnability regressions are invisible**. For a 7-year-old these are potential hard-stuck levels. Note the verifier's own evidence boundary ([Code: tools/level-runner.js:1-8]): scripted profiles are proxies, not proof a child cannot win — but the project's own gate says FAIL.

### 2.3 C3 — Front-door documentation describes a different product + a non-existent verification

- `README.md` [Code]: "plays and feels like *Tower War: Tactical Conquest* (`games.vaveda.militaryoverturn`)", "your **blue fort**… enemy (**red**)", "**No build step, no dependencies**. Vanilla ES modules + 2D canvas", "proves all **10 levels** winnable". The shipped product is Vite + three.js WebGL, turquoise/coral crews, **120 levels**, npm build. The README matches the **dead** Canvas2D stack (§2.4), not the live game. It also references an external lookalike domain — worth removing on legal/hygiene grounds alone.
- `docs/architecture.md` [Code]: documents `motion.js`/`ParticlePool`/`lineDashOffset`/offscreen-cached grass — all part of the dead Canvas2D renderer — and claims *"Frame budget: 60 fps… **verified in-browser with an rAF fps probe ≥ 55 avg** during confetti + bursts"*. [Run] No such probe exists: no playwright/puppeteer in `package.json`, no `.github/` directory, no browser test files; `tests/browser-input.test.js` explicitly uses a mock canvas "so no browser or WebGL is needed".
- `docs/goal-and-requirements.md` [Code]: NFR "60 fps on mid-range phones via **a single 2D canvas and no libraries**" — contradicted by the actual three.js WebGL stack.
- `docs/research/burrow-mechanic.md` [Code]: claims "chapters 3–6 are **not yet wired** into the live game ([Repo: src/main.js:4] imports LEVELS only)". [Run] `main.js` imports `LEVELS` from `levels.js`, which merges ids 1..120 (levels.js:815); `ui.showLevelSelect` and unlock logic use `LEVELS.length` — chapters 3–6 **are** live. The citation (an import statement) does not support the claim.

### 2.4 C4 — Dead code and duplicate sources of truth

[Run] Import-graph probe from `src/main.js` (static + dynamic imports): **854 lines unwired** — `src/game/render.js` (580, legacy Canvas2D renderer with its own conflicting COLORS, e.g. player `#5ea2f5` vs live `#19b8d0`), `src/game/ai.js` (100, legacy opportunist AI; live game uses `adaptive-ai.js`), `src/game/audio.js` (70, legacy WebAudio synth; live uses `engine/AudioManager.js`), `src/game/input.js` (45) + `src/game/board.js` (22, legacy 2D input/layout), `src/game/motion.js` (37, imported only by dead render.js). `src/core/level-runner.js` (389) is wired only to tests/tools (by design, but its friction-metric proxies must not be quoted as UX measurements). Additionally `src/render/palette.js` still exports `BIOMES` (4 entries: Meadow/Bubblegum/Sunset/Moonlight) and `biomeForLevel(levelId)` with **zero importers** [Run: grep] — a dead duplicate of the live 8-biome system in `biome-variants.js` (meadow/sunrise/rain/winter/night/neon/boss/candy). Two biome sources of truth invite divergence.

### 2.5 C5 + H1 — Draw calls, triangles, and the label problem that tests cannot see

Code-derived draw-call estimate per frame (gameplay, 8-fort level, selection active) [Code]:
- Environment: island base 2 + grass + patches + crystals + trunks + crowns + rocks + groundCover + silhouette + prop (2–4 meshes, `BoardScene.buildProp`) + clouds + weather + balloon 3 (meadow/candy only) ≈ **15–18**
- FortBatch: 11 instanced + ≤5 habitat meshes + 1 selection + **N label sprites** (N = towers, max 10/level) = **17+N**
- CadetBatch: ≤10 (5 variants × body+accent, visible variants only); PathBatch 3; Effects 1; drag 2 (while dragging)
- Shadow pass: +~9–10 casters (high/medium)

**Total ≈ 54–67 (high/medium), ≈ 42–52+N (low)** vs budgets **≤80/≤60/≤40** ([Code: performance.md §4]). Medium and low are likely **over budget**; `visual-3d.md` line 5 still states "Baseline (current build): ~31–38 scene draw calls, 17–22k triangles, 60fps in desktop Chrome" — stale relative to the habitat/animal/weather additions. **Verify with `renderer.info` (not run here)**; `window.__PIP__.getRenderInfo()` exists for exactly this.

Triangles [Run: real geometry in Node]: cadets 375–452 tris each (avg 400 → 30 marchers ≈ 12k, 160 max ≈ **64k**); habitats 68–326 tris (avg ~184/fort); fort ≈ 1.0–1.5k incl. habitat, of which the **selection torus is still 480 tris** (the owner ring was successfully replaced: 640→64 tris; contact/glow planes became 80-tri annuli to fix z-fighting — good fixes, [Code: FortBatch.js:183-197]).

Labels [Code + Run]: sprite still `scale 1.85×1.16` at `roofY+1.65` (FortBatch.js:238,335) while the flag spans ~`roofY+0.92…1.27` → label bottom (~`roofY+1.07`) still overlaps the flag; digit font still 76px on a 256×160 canvas (procedural.js:62). Replicating `computeBaseFit` exactly in Node (three.js OrthographicCamera, 390×844, portrait world 10.5×14.5) gives **15.8 CSS px/world-unit (menu) / 17.8 (game)** → label pill ≈ 29×18 / 33×21 CSS px and **digit ≈ 8.7 / 9.8 CSS px** — below the project's own 16px minimum (child-ux.md §3) and matching my previous screenshot measurement (8.7px). Critically, **no test can catch this**: `tests/biome-integration.test.js` and `tests/fort-habitats.test.js` stub `document.createElement('canvas').getContext('2d')` with a Proxy whose drawing calls are **all no-ops** — label pixels are never rendered or asserted anywhere.

### 2.6 H2/H3 — Animals & clipping: real measurements

[Run: real modules executed in Node] Cadet world sizes (geometry includes `CADET_SCALE=1.5`, animal-variants.js:443): squirrel H=1.23/r=0.522, hedgehog 1.11/0.460, fox 1.26/0.642, rabbit **1.47**/0.390, owl 0.87/0.435 world units — radii match the `cadet-spatial.js` claims **exactly** (good), but heights are **1.7–2.9× the old ~0.5-unit cadet** while the code comment claims "~1.6–2x" (animal-variants.js:24) — the rabbit is 2.9×. Feet absolute Y = **0.357–0.378** (positions y 0.2 + GROUND_Y 0.14 + tilt swing): clears the base road top (0.315) by ≥0.042 ✓, but **grazes the active-stream overlay tube (center 0.4, r 0.065 → 0.335–0.465)** — independently confirming `clipping-audit.md` finding #2 (status: **Open**, "overlay was raised to y 0.40 mid-audit, which worsened it") and the deliberately non-asserted note in `tests/cadet-clipping.test.js:532-538` ("lowering/thinning the overlay belongs to the PathBatch owner"). The handoff is unresolved at snapshot.

Link-length probe over all 1276 links × 120 levels (portrait world 10.5×14.5) [Run]: only **8 links (0.6%)** are shorter than 2×near (2.20w) → cadet hidden the entire march (the documented short-link behavior is rare — good); but **671 links (52.6%)** are shorter than 2×fullFox (4.13w) → on **half of all marches a fox cadet never reaches full scale** mid-link (mid-link scale ≈ 0.37 at 3w). The clipping fix (scale-to-zero near forts) trades away visibility on half the board — a design tension, not a bug, but it undercuts the scale-up's purpose.

### 2.7 H4/H5 — Invisible integration and misleading claims (doc vs code)

- **Variant salt unwired** [Run]: `variantIndexFor('p1', 0)` → rabbit, `variantIndexFor('p1', 7)` → owl (the salt works), but `BoardScene.js` **never calls `setLevelContext`** (grep: no matches) and `engine.js` contains **no** `variant` (grep empty) → in the shipped game `levelId` is always 0, so tower ids (`p1`, `n1`, `e1`… recur in every level) map to the **same animals in all 120 levels**. The fort↔cadet animal match holds only because *both* batches independently default to `levelId 0` — an implicit contract with no test asserting it in an integrated scene.
- **"No multi-touch, no pinch"** (child-ux.md §2) vs `GameInput.js:97-99,155-195`: two-finger pan + pinch-zoom (clamped 0.8–1.25/move) + two-finger rotate are implemented.
- **Read-aloud**: child-ux.md §3 and visual-direction.md §76 say `speechSynthesis`; code plays **pre-recorded MP3s** (`speech.js`: `audio/guide-${locale}.mp3`), and all three read buttons (`ui.js:38,39,339`) call the **same** `onRead` → one generic guide recording per locale, not per-line read-aloud.
- **"Persisted in IndexedDB"** (child-ux.md §7, pwa.md §32, adaptive-ai.md §17) vs `store.js`: `localStorage` (`pip-pocket-forts.v2`, legacy `towertactics.v1`).
- **Touch targets**: child-ux.md §1 claims "64px minimum targets, 88px primary actions"; measured CSS [M]: `.primary/.secondary-button` min-height **60px**, `#play-button` **78px** (68px under 700px), `.language-picker button` **38×38px** (font 12px), `.segmented button` **44px**, `.toast` font **14px** — also below the §3 "16px absolute minimum".
- **"Render on demand"** (performance.md §1, visual-3d.md §5, animal-animation.md §107) vs `Engine.js`: unconditional continuous rAF loop; no idle detection anywhere.
- **"CI smoke test asserts budgets and flat memory counters"** (performance.md §4) vs [Run] no `.github/`, no CI config, no budget-asserting test in `tests/`.
- **Bloom params**: visual-3d.md §2 recommends threshold 0.85–0.95 / strength 0.2–0.4; code has **threshold 1.05, strength 0.045, radius 0.18** (PostFX.js) — see H6.
- **PostFX cost with ~no effect** [Code]: with threshold 1.05 (>1.0) and strength 0.045, bloom picks up almost nothing after ACES; yet the high tier still pays the composer's 2 full-res half-float buffers + ~12 half-res blur passes + grade + FXAA every frame. Either retune to the doc values (with emissive accents to catch) or drop the composer on phones — currently it is cost without benefit (invisible integration).

### 2.8 What is genuinely good (evidence-based credit)

- **i18n is solid** [Run]: 244 keys per locale with **exact parity** across nl/fr/de/en; all **120 level names** translated in all four locales; all 77 statically-used keys present. (~47 dictionary keys are not statically referenced — minor hygiene.)
- **Clearance math is rigorous**: proof-backed scale law, radii measured from real geometry and matching claims exactly; habitat clearance contract verified [Run]: placed extents 0.623–0.977 ≤ `FORT_CLEARANCE_RADIUS` 1.02 for all five variants (raw max 0.663 = fox-den, as claimed).
- **Z-fighting fixes are real**: owner ring torus→cone band (640→64 tris), contact/glow planes→annuli, `polygonOffset` on path materials, flag geometry no longer cuts the pole.
- **Weather budgets respected** [Run]: every `WEATHER_BUDGETS` cap ≤ the matching tier particle cap (high rain 160 ≤ 180, low rain 32 ≤ 36); per-frame weather update is allocation-free as documented.
- **Reduced motion is broadly wired**: weather refresh on toggle, camera tween snaps, cadet bob/rock zeroed, balloon/clouds/motes gated.
- **Honest audit culture**: `clipping-audit.md`, `verification-oracle.md`, `animal-animation.md` use explicit [Repo]/[Run]/evidence-boundary markers and admit open issues — the problem is not dishonest audit docs, it is the **product docs** (README/architecture/goal/child-ux/performance) drifting from code.
- **Input hardening**: `lostpointercapture` cleanup, contextmenu/drag/select prevention, full keyboard access (WASD/QE/+/−/R, arrows + Enter), stream-drag never stolen by camera gestures.

---

## 3. Ambitious redesign options [Rec] (full redesigns explicitly allowed)

1. **R1 — Repo truth redesign (highest leverage, low cost):** delete the 854 dead lines + dead `palette.js` biome table; rewrite README/architecture/goal-and-requirements to the actual Vite+three.js product; add `.github/workflows/ci.yml` running `node --test` **and** `tools/verify-levels.mjs` with real exit codes; fix the stale test by deriving "unknown level" from `LEVELS.length + 1` instead of hardcoding 99.
2. **R2 — Label system redesign:** replace N per-fort sprites with **one instanced label atlas** (1 draw call, 1 texture); digit ≥16 CSS px (≈1.8× current sprite scale); owner encoded by **tag shape** + color; anchor above the flag line; show labels only for interaction-relevant forts. Add a **numeric label-metrics test** (font size × sprite scale × camera math → assert ≥16 CSS px at 390px) since canvas pixels are stubbed everywhere today.
3. **R3 — Cadet routing instead of scale-fade:** replace scale-to-zero near forts with **path-aware routing** (arc/offset lane around fort circles) or per-part solid radii, targeting <10% of links affected (today 52.6% never-full for the fox). Keeps the clipping guarantee *and* the readability gain.
4. **R4 — PostFX decision:** either retune bloom to the doc values (0.9 / 0.25 / 0.4) with real emissive accents, or remove the composer from phone tiers entirely (direct render) and spend the fill budget on DPR. Measure on a real device first — no browser claims without one.
5. **R5 — Content pipeline:** fix levels 71/109/116 (retune `aiCadence`/troop counts or regenerate via `levels-extra.js` seeds); make `verify-levels` a blocking CI step; add the "kid zero-loss guard" for early chapters as an automated test (docs reference it; no test found).
6. **R6 — Wire the variant salt:** one line in `BoardScene.loadLevel` — `fortBatch.setLevelContext(level.id); cadetBatch.setLevelContext(level.id);` — activates per-level animal variety; add an integration test asserting fort habitat == cadet animal for every tower of a loaded level.
7. **R7 — Kid-input redesign:** remove or gate the two-finger gesture (child-ux says one finger; accidental second fingers currently zoom/rotate the board mid-play); keep one-finger pan + the existing on-screen camera buttons; raise language-picker to ≥44px (WCAG 2.5.5) and buttons to the doc's own 64/88px.

---

## 4. Evidence appendix — commands actually run [Run]

| # | Command | Result |
|---|---|---|
| 7.1 | `node --test tests/*.test.js` | 220 tests, **219 pass / 1 fail** (~2.0s); fail = `tests/level-cli.test.js:202` |
| 7.1b | `node tools/level-cli.mjs run 99 --json` | **exit 0**, normal result envelope (level 99 exists) |
| 7.2 | `node tools/verify-levels.mjs` | **147 PASS / 3 FAIL** (levels 71, 109, 116 lost vs all profiles); completed within 240s |
| 7.3 | Node import-graph probe from `src/main.js` | 8 files unwired; 854 dead lines listed in §2.4; `PostFX.js` wired via dynamic `import()` (main.js:279) |
| 7.4 | Node camera-math replication (`computeBaseFit` algorithm, three.js, 390×844) | 15.8/17.8 CSS px per world unit; label digit **8.7/9.8 CSS px**; island 202/226 CSS px wide (52%/58% of 390) |
| 7.5 | Node geometry probe (`animal-variants.js`, `cadet-spatial.js`) | cadet H 0.87–1.47w, r 0.390–0.642w (claims exact); feet 0.357–0.378 vs overlay tube 0.335–0.465; habitat extents 0.623–0.977 ≤ 1.02 |
| 7.6 | Node link-length probe over `LEVELS` (1276 links) | 0.6% hidden-entire-march; **52.6% < 4.13w** (fox never full-scale mid-link) |
| 7.7 | `variantIndexFor` probe + greps | salt changes mapping (p1: rabbit@0 vs owl@7); `setLevelContext` absent from BoardScene; `variant` absent from engine.js |
| 7.8 | `ls docs/research/*.md` vs `docs/research.md` contents table | **19 docs, 4 indexed** |
| 7.9 | `WEATHER_BUDGETS` vs `QUALITY_PRESETS` | all caps within tier limits; but Effects adds a separate 180/90/36 on top |
| 7.10 | `dist/` inspection (build of 2026-12-20 10:11) | index js 776,681 B raw / **202,328 B gzip**; css 31,450/9,594; PostFX chunk 26,586/6,387; dist 5.1MB incl. 3.59MB sourcemap (not precached); sw.js precaches 4 guide MP3s (~367KB) + unused cyrillic/greek/vietnamese font subsets (~50KB) |
| 7.11 | Node triangle probe | cadet 375–452 tris (avg 400); habitat 68–326; selection torus 480; owner ring 64 (was 640) |
| 7.12 | i18n probe (locales + code key usage) | 244 keys × 4 locales, exact parity; 120/120 level names per locale; 77/77 used keys present |
| 7.13 | Static probes | no TODO/FIXME/placeholder in `src/`; only 2 legitimate `console.*` (main.js:284,410); no hardcoded UI strings in `ui.js` |

**Not run (no claims made):** any browser session, `renderer.info`, FPS measurement, real-device testing, playtests, Lighthouse. Draw-call/triangle totals in §2.5 are estimates from code reading + geometry probes, pending `window.__PIP__.getRenderInfo()` on a real device.

---

## 5. Reference artifact

`docs/reference/topnotch-audit-evidence.svg` — original evidence graphic created with this audit: (a) code-derived draw-call estimates per tier vs the ≤80/60/40 budgets, (b) the cadet clearance fade curve with the 52.6%-of-links statistic, (c) label digit size now vs the 16px minimum. All numbers trace to §4.

## 6. Sources

Internal: all files listed in §2 with path:line references; measurements per §4. External registry IDs reused: **S7** (web.dev animations), **S9** (WCAG 2.5.8), **S12** (WCAG 2.3.3), **S17/S19/S21/S22/S25** (three.js/MDN, via visual-3d.md §10). No new external sources were fetched for this audit; WCAG 2.5.5 (44px) is referenced at criterion level only, consistent with child-ux.md's pending-verification caution.
