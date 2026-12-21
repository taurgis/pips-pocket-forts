# Articulated cadets — clipping integration fixes (footOffsetY lift + swept envelope)

Date: 2025-12-20. Companion to `animal-animation-browser-evidence.md` (texture-upload
bug autopsy). All measurements: headless Chrome + SwiftShader unless stated otherwise.

## 1. Root-height fix (clipping-fix contract, coupling rule 3)

`CadetBatch.computePoses()` now delivers `pose.footOffsetY`, derived from the
registered clearance bands (`-min(h0)`). Rigs whose origin is not at their feet
(ALL five articulated rigs: min local y < 0) must place the root at
`groundY + footOffsetY * scale + bob`. `AnimalMotion.update()` now does exactly
that (`src/render/animals/animal-motion.js`); bob remains clamped to `[0, CADET_BOB_MAX]`,
so root y stays inside `[groundY + lift, groundY + lift + CADET_BOB_MAX]`.
Stance-foot planting is unchanged in root-local space (`footTarget` y = -bob),
so at scale 1 the world foot height during stance is the constant
`groundY + lift` — still an exact plant, just at the corrected height.

Tests updated so the old no-lift code CANNOT pass them:
- `tests/animal-motion.test.js`: new exact-equality test (first idle frame,
  bob = 0 → root.y must equal `groundY + footOffsetY*scale` for scales
  1/0.5/0.25 × lifts 0/0.043/0.0751/0.0917); bob-clamp and reduced-motion tests
  now use a nonzero footOffsetY and subtract the lift.
- `tests/articulated-cadet-batch.test.js`: per-pose bounds
  `[groundY + lift, groundY + lift + CADET_BOB_MAX]` on the actual instance
  matrices, with a teeth assertion (`footOffsetY > 0`); reduced-motion test
  subtracts the lift.

## 2. Vertex-swept motion envelope (replaces the blind 1.5x scale)

`src/render/animals/animal-envelope.js` drives the real `AnimalMotion` through
deterministic scenarios — every gait blend speed (long enough to cover >= 1.5
stride cycles at each speed), idle events (tail flick/sniff/tail sway/ear
twitch/owl scan), land + stop transitions, and a reduced-motion pass — and
transforms EVERY rig vertex with the exact CPU mirror of the vertex shader.
`tools/animation-envelope-sweep.mjs` bins the posed vertices into height bands
and generates the static `src/render/animals/animal-envelope-data.js` (zero runtime cost;
`tests/animal-envelope.test.js` fails on stale data after any GAITS/rig edit).

Two correctness details that a naive shrink would miss:
- **maxBob must match production** (`CADET_BOB_MAX = 0.09`): stance foot
  targets reach y = -bob, so an unclamped sweep would over-cover vertically.
- **h1 extension by the derived lift**: the clearance model evaluates band
  world heights as `[ORIGIN + s*h0, ORIGIN + BOB_MAX + s*h1]` and does not know
  about the root lift. The low end stays conservative, but the top would
  underestimate the actual top by up to `lift*s`; every registered h1 is
  therefore extended by the lift (proof in the module doc).

Measured per species (sweep vs old 1.5x rest-rig registration):

| species | minY swept | maxR swept | maxR 1.5x | lift swept | lift 1.5x |
|---|---|---|---|---|---|
| squirrel | -0.0915 | 0.5288 | 0.7623 | 0.1015 | 0.0452 |
| hedgehog | -0.0447 | 0.4435 | 0.6600 | 0.0547 | 0.0436 |
| fox | -0.1345 | 0.6249 | 0.9369 | 0.1445 | 0.0751 |
| rabbit | -0.1369 | 0.3772 | 0.5543 | 0.1469 | 0.0917 |
| owl | -0.0950 | 0.5524 | 0.6286 | 0.1050 | 0.0425 |

Key finding: the old registration was **too wide horizontally AND too shallow
vertically**. The deepest vertices are the hind shins/feet (rabbit -0.137):
rotating the stretched foot geometry dips it ~0.09 below the IK target, which
the rest-pose bands never covered. With the old lift (0.0917) AND the root fix,
rabbit feet would still have reached `0.34 + 0.0917 - 0.137 = 0.295` — below
the road top (0.315). The swept lift covers the true motion.

## 3. Canonical readability metrics (single source of truth)

`tools/animation-envelope-metrics.mjs` replicates the clipping-fix owner's
harness exactly (levels x 2 aspects x links x 5 variants x 11 progress steps;
short L<2.6, long L>=3.2) and records identity hashes with every run:
`datasetHash` (levels + aspects + sample grid) and `bandsHash` (the exact
registered clearance bands). Full output:
`docs/reference/animation-envelope-metrics.json`.

Canonical run — dataset `current-120`, selection `full`,
datasetHash `3e6f7a88`, envelopeDataHash `db460d69` (2025-12-20):

| config | bandsHash | hidden % | scale>=0.5 % | full % | short >=0.5 % (3 links) | short hidden % | long >=0.5 % |
|---|---|---|---|---|---|---|---|
| rest-1.0 | 478e07c7 | 0 | 99.8 | 93.0 | 80.0 | 0 | 100 |
| rest-1.15 | 242a42cd | 0 | 99.2 | 91.3 | 60.0 | 0 | 100 |
| rest-1.3 | c3002c18 | 0 | 98.6 | 89.3 | 53.3 | 0.61 | 100 |
| rest-1.5 | 7ddbcc0d | 0 | 97.5 | 85.2 | 37.0 | 0.61 | 100 |
| rig-1.5 (old production) | 8e8c849b | 0 | 96.8 | 83.5 | 33.3 | 0.61 | 100 |
| **production (swept, new default)** | **db710ad3** | 0 | 98.0 | 85.0 | **46.7** | **0** | 100 |

Before/after for production: short-link scale>=0.5 **33.3% → 46.7%** (+13.4 pp),
short-link hidden **0.61% → 0%**, overall full-scale 83.5% → 85.0%, long links
unchanged at 100%. No clipping was introduced: `tests/animal-envelope.test.js`
proves every freshly swept vertex fits inside the registered bands, and the
anti-sink test proves every posed vertex stays at/above groundY at scales 1
and 0.5 through the real root computation.

### Attribution: level changes vs sample selection (measured, not guessed)

- **Level/dataset changes are NOT the cause** of the gap with the previously
  reported 37.3/28.2/20.7/14.5% (rest-1.0/1.15/1.3/1.5). The original 40 levels
  (`tests/reference/original-levels.json`) are verbatim inside today's LEVELS
  (original-40 and current-1to40 produce identical results), and the 80 extra
  generated levels (ids 41..120) add **zero** short links: the short-link
  census is 3 landscape / 0 portrait in all three datasets, and all three give
  identical percentages (80.0 / 33.3 / 46.7 for rest-1.0 / rig-1.5 /
  production).
- **Sample selection within the current dataset is also NOT the cause.**
  full (11 steps), mid-link only, and 12-shortest-links grids all yield the
  same short-link percentages (80.0 / 46.7): only 3 natural short links exist
  (n=165 samples) and every grid includes all of them.
- **Remaining explanation:** the previously reported lower absolutes came from
  a different sample (e.g. synthetic/worst-case short links or a different
  length threshold) or from level data at that measurement time that differs
  from today's snapshot. The hashes make this checkable from now on: a rerun
  with the same datasetHash + bandsHash must reproduce these numbers exactly;
  a different hash explains a different absolute number by construction.

### Tooling input for the canonical clearance sweep (clipping-fix owner)

- `src/render/animals/animal-envelope-data.js` — generated production bands (do not edit;
  regenerate with `node tools/animation-envelope-sweep.mjs` after GAITS/rig
  changes; `tests/animal-envelope.test.js` fails on stale data).
- `registerProductionEnvelope()` from `src/render/animals/animal-envelope.js` — one call
  registers exactly what `ArticulatedCadetBatch` registers by default (locked
  together by test); returns `envelopeDataHash()`.
- `envelopeDataHash()` / `hashString()` — identity hashes to record next to
  your dataset hash. Production bandsHash above is `db710ad3`;
  envelopeDataHash is `db460d69`.
- No CadetBatch/cadet-spatial test files were modified.
The direction and ordering agree: larger envelope → lower short-link
readability, and the swept envelope recovers a large share without clipping.

## 4. Browser verification on real roads + active overlays

`tools/animation-lab.html?mode=road` builds a scene with the REAL `PathBatch`
(roads, active stream overlay strips, arrows) and REAL `FortBatch` forts
(tower variants pinned to the lane species on both batches, per the BoardScene
contract), with **3 cadets per species** (count >= 2, so the texture-upload bug
cannot mask). Evidence: `docs/reference/animation-road-overlay.png` (+ `.json`),
visually inspected.

Per species, across 1,890 poses each (every frame of every cadet, via the
batch's read-only `onPose` hook + CPU vertex mirror):

| species | min world vertex y | margin vs road top 0.315 | margin vs furniture top 0.336 | footOffsetY |
|---|---|---|---|---|
| squirrel | 0.3604 | +0.0454 | +0.0244 | 0.1015 |
| hedgehog | 0.3599 | +0.0449 | +0.0239 | 0.0547 |
| fox | 0.3626 | +0.0476 | +0.0266 | 0.1445 |
| rabbit | 0.3791 | +0.0641 | +0.0431 | 0.1469 |
| owl | 0.3592 | +0.0442 | +0.0232 | 0.1050 |

All species stay at/above `CADET_GROUND_Y = 0.34` (the contract floor), hence
above the overlay strip top (0.335), furniture top (0.336) and road top (0.315).
Per cell: 22.5k-36.8k exact cadet pixels (render with minus without cadets),
`glError = 0` everywhere, `errors = []`, motion diffs 23k-56k pixels between
checkpoints. `renderer.info` (40 cadets): 17 draw calls for both batches
(2 per active variant + lab scene), 19,938 vs 16,226 triangles (+23%).

## 5. What still must be tested in live BoardScene (integration owner)

1. **Constructor swap**: `new CadetBatch(this.levelRoot)` →
   `new ArticulatedCadetBatch(this.levelRoot)` in BoardScene (owned by the
   biome-integrator; API-compatible: attach/setLevelContext/sync/reducedMotion/
   dispose). Call `setLevelContext` with the SAME args on FortBatch and the
   articulated batch so habitats and clearance circles match.
2. **Real-level visual pass**: march cadets on the shortest real links
   (L<2.6) and past third forts; confirm scale dips look acceptable in motion
   (metrics say short-link >=0.5 share is 46.7%, hidden 0%).
3. **Foot contact in game camera**: the lab uses close side/3-4 cameras; the
   game camera is farther away — confirm the lifted root (up to +0.147 wu)
   does not read as "floating" at gameplay zoom, especially rabbit/fox.
4. **Reduced-motion setting** in the real settings menu (amplitude scale +
   disabled scans; planting stays exact — unit-tested, not game-tested).
5. **Level transitions / dispose**: `setLevelContext` per level and `dispose()`
   on scene teardown (unit-tested; not exercised by a real level load).
6. **Performance on a real mobile GPU**: draw calls are unchanged (2 per active
   variant), but the part-texture full upload is ~92KB x active variants per
   frame — measure on device; SwiftShader numbers say nothing about mobile GPU
   bandwidth. Optional future optimization: per-row update ranges (single-row
   ranges work in three r187; multi-row ones are broken — see the browser
   evidence doc).
7. **Perceptual gait quality** (ear secondary motion, owl glide pose above
   1.4-2.2 wu/s, tail counterbalance) needs actual playtesting; pixel diffs
   prove motion, not beauty.
