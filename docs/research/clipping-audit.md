# Clipping audit — characters / forts / paths

Read-only audit of marching-cadet, fort and path geometry. No source files were modified;
the only repo write is this document. All numbers below are **code-derived** (real modules
executed in Node 26 from `/tmp/clipping-probe/`); **no browser run was performed** — visual
severity (px on screen) is estimated, not verified.

- Audit snapshot: 2026-12-20T09:05Z. File MD5s at snapshot: `CadetBatch.js 33e9c7b9…`,
  `cadet-spatial.js dfed0c8b…`, `PathBatch.js 1d6c7924…`, `FortBatch.js 9d6832c7…`,
  `BoardScene.js 9c7e0920…`, `animal-variants.js 0298e3dc…`, `engine.js 7ed3ef7a…`,
  `levels.js c0cea485…`, `levels-extra.js eb4d5458…`, `Engine.js 0ebc4352…`,
  `biome-variants.js 833bddda…`.
- **Concurrent-edit warning:** `PathBatch.js`, `BoardScene.js`, `FortBatch.js`, `CadetBatch.js`
  (and a new `cadet-spatial.js` + `tests/cadet-clipping.test.js`) changed *during* this audit.
  Findings are reported against the snapshot above; pre-fix measurements are kept because they
  document the original defect. Re-run the probes after any further edits.
- Test suite at snapshot: 203/203 pass, including the new `tests/cadet-clipping.test.js` (11/11).

## Summary

| # | Finding | Status at snapshot | Severity |
|---|---------|--------------------|----------|
| 1 | Cadets marched center-to-center through source/target/third forts (up to 0.75 u deep) | **Fixed mid-audit** by `cadet-spatial.js` clearance-scale (verified 0 penetration) — but see trade-off §4 | P0 → resolved, tune |
| 2 | Cadet feet clip the active-stream overlay tube (~40–48 % of the bob cycle) | **Open** — overlay was raised to y 0.40 mid-audit, which worsened it | P1 |
| 3 | Direction arrows vs forts / cadets | Arrow-vs-fort **fixed mid-audit**; residual cadet-vs-arrow ~7 % of visible placements | P2 |
| 4 | Roads pass through uninvolved third forts (generated levels 41–120) | **Open** (data constraint too weak) | P2 |
| 5 | Scenery clips: tree crowns overhang march lines; rocks overlap roads/forts/cadet path | **Open** | P2 |
| 6 | Link–link crossings: road tubes interpenetrate; cadets collide at crossings | **Open** (50 pairs / 22 levels) | P3 |
| 7 | Cadet-vs-cadet: head-on streams overlap; same-stream spacing < body length on short links | **Open** | P3 |
| 8 | Camera near/far, fog, weather, depth/render order, base plate, road tubes, UI overlap | **Checked — cleared or cosmetic** (§7) | — |

World units (u) throughout. Board: landscape 13 × 10.5, portrait 10.5 × 14.5
(`BoardScene.computePositions`, positions at y = 0.2). 120 levels, 1276 links per orientation.

## 1. Primary defect (pre-fix): center-to-center march with zero endpoint clearance

`CadetBatch.sync` placed each cadet at `lerpVectors(start, end, progress)` between the raw
tower centers (old line 125). Engine dispatches groups at `progress = 0` and removes them at
`progress >= 1` during `step()` **before** render (`main.js`: step line 371 → `board.update`
line 382), so cadets spawned *inside* the source fort and despawned *inside* the target fort
(last rendered progress ≈ 0.993 → ≈ 0.02–0.04 u from the target center).

Measured with the real geometry builders and real `sync()` (probe3, pre-fix build;
114 840 placements = 5 variants × 1276 links × 9 progress samples × 2 orientations):

- Fort solid envelopes (`FortBatch.js`): base cone r 1.02→0.91 over y 0–0.26; body r
  0.63→0.54 × 1.045 outline over y 0.26–1.16; roof cone r ≤ 0.81 over y ≈ 1.11–1.90.
  Cadet vertical span 0.366–1.93 (feet bottom 0.3655, tops incl. bob) → overlaps body and
  roof bands, **not** the base plate (height-separated by 0.105 u; verified 0 base penetration).
- **Max vertex penetration: 0.643 u into the fort body, 0.748 u into the roof cone**
  (worst: level 111 `m6-m3`, hedgehog, progress 0.05; target side level 75 `g10-g20`, p 0.95).
- Direction-aware clearance needed (cadet faces travel direction; tail toward source, face
  toward target): source end 0.97–1.25 u, target end 0.93–1.06 u depending on variant
  (fox worst: tail radius 0.59).
- Fraction of each march spent inside a fort envelope: **avg 48–66 %** depending on variant;
  42–76 % of links are majority-clipped; on the shortest links (min L = 1.99 u, e.g. level 56
  `q-z1` landscape, level 47 `b-extra7` portrait) the cadet is inside a fort envelope for
  **96–100 % of the journey** for every variant.
- Third-fort penetration (exact vertex test): 0 landscape, 0.078 u portrait (level 59 `p-m3`
  passes 0.888 u from `m0`).

## 2. Current fix (landed mid-audit) — verified, with a quantified trade-off

`cadet-spatial.js` + `CadetBatch.sync` now scale each cadet by
`scale = smoothstep(near, full, distToNearestFort)` with `near = 1.02 + 0.08 = 1.10`,
`full = near + 1.5 · cadetRadius` (radii incl. rock-tilt allowance: fox 0.642, squirrel 0.522,
hedgehog 0.460, owl 0.435, rabbit 0.390), checked against **all** fort positions; zero-scale
instances are skipped. Positions/progress/simulation are untouched.

- **Verification (probe3 re-run on the fixed build): 0.000 penetration** into base, body,
  roof, source, target and third forts across 28 435 placed cadets. The module's proof
  (`r·scale ≤ dist − near`, since `smoothstep(u) ≤ 1.5u`) holds; the single conservative fort
  circle r = 1.02 covers every solid part (body 0.66, roof 0.81, ring ≤ 1.015, habitats
  ≤ 0.663) at every height, and the cadet circle bounds all vertices at all heights, so
  horizontal separation implies no 3D intersection. Sound and conservative.
- **Trade-off (probe4, all 1276 links × 2 orientations):** cadets are hidden within 1.10 u of
  any fort and reach full size only beyond 1.69–2.06 u. Across a march: **avg visible fraction
  41–44 %, avg full-scale fraction 6–19 %, avg mean scale 0.19–0.30** (the typical cadet
  renders at ~¼ size). 6–8 links (L < 2.20) never show a cadet at all; **25–67 % of links never
  show a full-size cadet** (fox worst: 66.5 % landscape / 53.1 % portrait; median link
  L = 3.76–4.06 < 2·full for every variant).
- Tuning options (keep the proof, recover visibility):
  1. **Height-aware fort radius.** Cadet feet never go below 0.357 u (max rock tilt), while the
     base plate tops at 0.26 and the owner ring at 0.245 — both are below every cadet vertex.
     The largest solid radius *at cadet heights* is the roof, 0.81. Using
     `FORT_CLEARANCE_RADIUS = 0.85` (instead of 1.02) with a comment documenting the
     height-separation argument keeps the proof intact and shrinks `near` to 0.93,
     `full` to ≈ 1.5–1.9 — roughly halving the hidden/fade zones. (Risk: any future fort part
     wider than 0.85 between y 0.36 and 1.93 must re-raise it.)
  2. **Alternative: trim endpoints instead of scaling.** Lerp between `start + dir·c` and
     `end − dir·c` with `c = min(1.3, 0.45·L)` (mirrors `PathBatch.endpoints`). Cadets stay
     full-size for 100 % of the march; measured clearance success: 92–99 % of links fully clear
     per variant, worst residual penetration 0.35 u at the exact endpoint frames of the shortest
     links (fox) — hideable with a small spawn/despawn scale ramp on only those links. This
     preserves the "march to the gate" read better than shrink-to-zero.
  3. Reduce `CLEARANCE_MARGIN` 0.08 → 0.03 (faceting sagitta of the 32-segment base is only
     ~0.005) for a smaller but safe `near`.

## 3. Open finding (P1): cadet feet vs the active-stream overlay tube

`PathBatch` draws active streams as an opaque tube (r 0.065) on the link centerline — raised
mid-audit from y 0.34 to **y 0.40** (top 0.465). Cadet feet bottoms: 0.3655 (0.3570 under max
rock tilt; owl 0.385/0.3775). Foot inner edges sit 0.0375 u (fur) / 0.045 u (owl) from the
centerline — inside the 0.065 tube radius.

Measured with real `sync()` matrices over a full bob/rock cycle at full scale (probe5):

- **40.5 % of the animation cycle** a full-scale cadet has vertices inside the overlay tube
  (owl 47.5 %); max penetration **0.017 u** (fur variants) / **0.061 u** (owl — its feet are
  closer to the axis). Prevalence is high, depth is small (~1–5 px at default zoom).
- The y 0.34 → 0.40 raise made this worse: at y 0.34 the tube top (0.405) cleared the feet
  whenever bob > 0.04 (~71 % of the cycle); at y 0.40 the top (0.465) is above the feet even at
  max bob (0.4555) — no bob phase clears it vertically.
- Road tube (y 0.2, r 0.115, top 0.315): **0 hits in every probe** — feet always clear it.

Fix inequality: need `overlayY + overlayR ≤ 0.357 − margin` (feet bottom under max tilt).
E.g. `y = 0.29, r = 0.05` → top 0.34 (pokes 0.025 above the road top 0.315, still readable as a
colored stripe), or `y = 0.28, r = 0.065` → top 0.345. Alternatively narrow the tube to
r ≤ 0.035 at y 0.40 (clears the 0.0375 inner foot edge) or raise `GROUND_Y` (floaty — not
recommended). Note `tests/cadet-clipping.test.js` currently asserts feet clear only the *road*
tube; add an overlay-tube assertion.

## 4. Arrows (P2, mostly fixed mid-audit)

Old arrows (r 0.16, h 0.34, y 0.42, at `trim + 0.28` from the target) sat inside the fort body
envelope on the shortest links (1 landscape / 5 portrait) and were walked through by every
cadet. New arrows (r 0.1, h 0.28, y 0.59, at `0.98 + 0.14·scale` from the target, scale ramp
`clamp((L − 1.93)/0.28)`) are clear of fort body/base on all 1276 links (verified
analytically). Residual: **961 / 13 495 (7.1 %) landscape, 1160 / 14 940 (7.8 %) portrait** of
*visible* cadet placements still intersect an arrow cone — cadets in the fade zone (small but
visible) passing the arrow point near the target. Minor; optionally move arrows to
`near + 0.1` from the target so they sit inside the hidden zone, or accept.

## 5. Roads vs third forts (P2, open — data constraint)

`levels-extra.js` guarantees only `MIN_CLEARANCE = 0.08` normalized (≈ 0.84–1.04 u) between a
link and a third tower — less than the fort base radius 1.02 + road radius 0.115 = 1.135.
Measured (probe1, point-to-segment, world XZ):

- Min third-tower distance: **1.025 u landscape / 0.888 u portrait** (level 59 `p-m3` ~ `m0`).
- Roads clipping a third fort's base (d < 1.135): **9 links landscape / 7 portrait** — all in
  generated levels 41–120. Roads clipping a third fort's *body* (d < 0.773): 0.
- Hand-authored levels 1–40 have no guarantee but measure min 1.415 / 1.495 u → roads clear.
- Cadet-vs-third-fort clipping is **fixed** by the all-forts clearance (verified 0, §2).

Fix: raise `MIN_CLEARANCE` to ≥ 0.125 normalized (covers 1.248 u cadet envelope and 1.135 u
road envelope in the worst, portrait-vertical, direction), regenerate `EXTRA_LEVELS`
(deterministic seed → new layouts) and re-run `tools/verify-levels.mjs` + the level tests.

## 6. Scenery clipping (P2, open)

`BoardScene.buildScenery` rejection-samples tree candidates ≥ 1.65 u from towers and ≥ 0.65 u
from link centerlines, but (probe1, exact seeded layouts replicated):

- **Tree crowns overhang march lines:** crown radius up to 0.46·1.27 = 0.58 u vs the 0.65 u
  clearance → min crown-edge-to-link gap **0.111 u landscape / 0.087 u portrait**, smaller than
  every cadet's radius (0.39–0.64) → cadets clip crowns in **104/120 (landscape) and 105/120
  (portrait)** levels. Trees clear fort bases (min crown gap to tower 1.078 > 1.02). Biome tree
  styles added mid-audit vary crown size (pine ≈ 0.3 → less overhang; lollipop 0.46 → as
  measured).
- **Rocks are offset after validation:** `rockData` moves every 3rd candidate by (+0.45, −0.35)
  with no re-check → rock centers as close as **0.084–0.106 u** to a link axis; rock edge
  overlaps the road tube in **31/29 levels**, the cadet path in **70/72**, and comes within the
  fort base radius in **45/38** (min rock-edge-to-tower gap 0.645 < 1.02).
- Flowers: marginal (min gap −0.023 u; flower tops poke ~0.01 u through the road surface).

Fix: re-run the tower/link rejection on the *offset* rock/flower positions; raise the tree link
clearance to ≥ crownR + maxCadetR ≈ 1.2 (or shrink crowns near links).

## 7. Checked and cleared (or cosmetic only)

- **Base plate / owner ring / selection ring vs cadets:** cadet feet bottom 0.357–0.366 u >
  base top 0.26, ring top 0.245, selection top 0.245 → no intersection (verified 0
  penetration). The owner ring (r 0.96, tube 0.055, y 0.18) is ~half-buried in the base cone's
  sloped side (base radius 0.92–0.97 at that height) — cosmetic, constant on every fort.
- **Road tubes vs cadets:** 0 hits (feet clear the 0.315 top by ≥ 0.04 u even under max tilt).
- **Camera near/far (`Engine.js`):** orthographic near 0.1 / far 120; camera distance fixed at
  26.4 (menu) / 27.85 (play); pan limit ±(world/2 + 1). Min object distance at max pan ≈ 8.6 u
  ≫ 0.1 → **no near-plane clipping**; max ≈ 50.3 < 120 → no far clipping. Zoom (0.55–3)
  scales the frustum only, never moves the camera. Fog 32–68: farthest board points reach
  ~50 u at extreme pan → up to ~51 % fog wash on distant forts (cosmetic fade, not clipping).
- **Weather (wired mid-audit in `BoardScene.buildWeather`):** `MeshBasicMaterial`,
  `depthWrite: false`, `depthTest` default true, `renderOrder = 3` → particles are correctly
  occluded by opaque forts/cadets; rain/snow falling "through" roofs is conventional and not a
  depth bug. No action.
- **Depth/render order:** all gameplay solids (forts, cadets, roads, island) are opaque and
  depth-tested — the reported clipping was genuine geometric interpenetration, not ordering.
  Transparent overlays (contact shadow ro1, glow ro2, motes/weather ro3, selection ro4,
  effects ro8) keep `depthTest: true` and are correctly occluded. Troop-label sprites
  (`depthTest: false`, ro20) and the drag guideline (`depthTest: false`, ro30/31) intentionally
  draw on top of everything — labels of background forts can overlay foreground cadets; product
  decision, not a bug. `polygonOffset` added mid-audit to roads/overlays/ring mitigates
  depth-tie shimmer at tube/grass/base crossings.
- **Habitats:** `createHabitatGeometry` is still not wired into `FortBatch` (tests only).
  Measured bounds maxR 0.58–0.663, maxY 0.50–1.90 — all inside the 1.02 clearance radius, so
  the current cadet fix remains valid if habitats are later mounted at fort centers.
- **UI overlap (risk, not browser-verified):** the canvas is fullscreen behind fixed HTML HUD
  (top bar, bottom bar, right camera rail, z 4–5). Camera fit pads the board box by 1.17
  (play) / 1.22 (menu) with menu-only center offsets (lines 1125–1135) — there is **no HUD
  safe-area in play mode**, so edge towers (normalized 0.05–0.06 → world ∓5.7–5.9) and cadets
  near board edges can sit under the HUD pills, especially in portrait. Verify in browser;
  fix would be a play-mode bottom/top inset in `computeBaseFit`.

## 8. Lower-priority open items (P3)

- **Link–link crossings:** 50 proper mid-link crossing pairs in 22 of 120 levels (orientation-
  independent), including hand-authored **level 34 (`p1-m` × `a-b`)**; the rest are generated
  (48, 50, 52, 54, 57, 63, 67, …). Both road tubes sit at y 0.2 → they interpenetrate at the
  crossing (polygonOffset only hides shimmer); active overlays cross at y 0.40; cadets on
  crossing links collide at the crossing point. Fix data-side (add a no-crossing rule to
  `validateLayout` + fix level 34) or accept as junctions.
- **Cadet-vs-cadet:** opposite-direction streams share the centerline → head-on pass-through;
  same-stream cadets are 0.4·L apart (GROUP_SPEED 0.4 × STREAM_INTERVAL 1 s) → overlap when
  0.4·L < body length (fox 1.03 u): 47 links landscape / 42 portrait. Optional per-group
  lateral offset (±0.15–0.2 u, hashed from from/to/owner) baked into the instance matrix —
  visual only, instancing preserved.

## Reproduction (read-only; probes live outside the repo)

```bash
cd /tmp/clipping-probe
node probe.mjs  > results.json    # level/link geometry, third-tower clearance, crossings, scenery, cadet/habitat bounds
node probe2.mjs                   # direction-aware (front/rear) endpoint clearance + fix feasibility
node probe3.mjs > results3.json   # end-to-end penetration via real CadetBatch.sync + PathBatch.sync (run against pre-fix build)
node probe3.mjs > results3fix.json# same, re-run against the cadet-spatial fixed build (0 penetration)
node probe4.mjs                   # visibility trade-off of the clearance-scale law (per variant, all links)
node probe5.mjs                   # feet vs road/overlay/arrow tubes across a full bob/rock cycle
node --test tests/                # repo suite: 203/203 pass at snapshot
```

Probe method notes: cadet vertices come from the real `createCadetGeometries` builders;
placements from the real `CadetBatch.sync` instance matrices; path tubes/arrows from the real
`PathBatch.sync` matrices (point-vs-tube tested in tube-local space); fort volumes are analytic
envelopes from `FortBatch.js` constants (its constructor needs DOM canvas, so it was not
instantiated) with troopScale = 1.10 (worst-case roof; body radius is troopScale-independent).
Scenery layouts replicate `buildScenery`'s exact `seededRandom(level.id * 3571 + 19)` draw
sequence. Envelope-style estimates (probe1/2) are conservative upper bounds; exact vertex
penetration (probe3/5) is the authoritative number where both exist.

## Prioritized minimal fix plan (builds on work already landed by other agents)

1. **P1 — Overlay tube vs feet (§3):** lower the active-stream tube to y ≤ 0.29 (r 0.05) or
   y 0.28 (r 0.065) in `PathBatch.sync`, or narrow to r ≤ 0.035; add an overlay-tube assertion
   to `tests/cadet-clipping.test.js`. One-constant change, no rules/instancing impact.
2. **P2 — Recover cadet visibility (§2):** either set `FORT_CLEARANCE_RADIUS = 0.85` with the
   height-separation comment (base/ring are below all cadet vertices), or switch to the
   trim-endpoints lerp `c = min(1.3, 0.45·L)` + endpoint scale ramp on short links only.
   Re-run probe4 to confirm the visibility stats improve; keep the proof/tests green.
3. **P2 — Third-fort road clearance (§5):** raise `MIN_CLEARANCE` to ≥ 0.125 in
   `levels-extra.js`, regenerate, re-verify levels.
4. **P2 — Scenery (§6):** validate offset rock/flower positions against towers/links; raise
   tree link clearance to ≈ 1.2 or shrink crowns near links.
5. **P3 — Arrows residual (§4):** move arrows to `near + 0.1` from the target or accept ~7 %
   small-cone brushes in the fade zone.
6. **P3 — Crossings & cadet-cadet (§8):** data-side no-crossing rule + level 34 fix; optional
   hashed lateral offset per group.
7. **P3 — UI safe area (§7):** add play-mode HUD insets to `computeBaseFit` after a browser
   check confirms edge occlusion.

## Caveats

- No browser/GPU verification was performed; all results are deterministic Node measurements
  of the real modules. Pixel-severity estimates assume ~77 px/u at default zoom.
- Files changed concurrently during the audit (hashes above); level data (`levels.js`) also
  changed mid-audit, so link-level statistics may shift slightly on re-run. Re-run the probes
  after any further edits and before merging fixes.
- Fort envelopes use troopScale = 1.10 (max). Body radius is troop-independent; roof height/
  radius grow with troop count, so roof-band numbers are worst-case.
