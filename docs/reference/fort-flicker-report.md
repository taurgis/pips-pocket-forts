# FortBatch flicker fix — immutable-production A/B evidence

## Verdict

- **Production code changed only in `src/game/FortBatch.js`.** `PathBatch.js`, BoardScene, LabelBatch, main, levels, animal/audio code and build config were not edited. Both A/B arms use the same current PathBatch; this round isolates FortBatch, while the earlier PathBatch overlay fix remains documented separately in [`path-ab-proof.md`](./path-ab-proof.md).
- **Actual causes addressed:** the animated selection torus intersecting the road-tube plane, the idle flag yaw/scale wave causing direct geometric occlusion, and the geometric glow-footprint pulse. The conical owner band was already present in the before fixture and is **preserved**, not claimed as a new fix.
- **Controlled static evidence improves substantially.** With weather hidden for diagnosis, probe capture pulses off, and selection on, road max temporal std falls from **40.5871–81.1375 before** to **3.1874–6.5450 after** across L29/L37/L76/L102; with selection off it falls from **24.3797–59.9220** to **0.3585–4.8522**. In all eight of those after records, **0% of road/overlay mask pixels have std > 12**. Fixed-clock controls are also low in both arms (road max **0.3050–0.3585**, 0% > 12).
- **The production all-on scene is not flicker-free.** Weather, probe-triggered capture springs, selection/glow tint and other time-driven animation remain measurable. Some individual all-on maxima get slightly worse, including true-desktop L102 road max **61.0999 → 61.9472** and emulated-mobile-high overlay max **46.8167 → 47.0643**. These results are reported in full below and in [`fort-flicker/metrics.md`](./fort-flicker/metrics.md); no universal or flicker-free claim is made.
- Evidence comes from **real Chromium on the host Apple M4 Pro GPU**, immutable read-only production dists, 40 rendered frames per scenario and `gl.readPixels` after every frame. Mobile is an **emulated 390×844 CSS viewport, not a physical phone**. `readPixels` stalls the GPU pipeline: **no FPS, thermal, real-device or child-usability claim is made**.

## 1. Evidence types and limits

| Evidence | What it establishes here | What it does not establish |
|---|---|---|
| Actual `InstancedMesh.instanceMatrix` arrays, first/last frame | Every expected road/overlay instance and sub-segment exists in PathBatch write order; both world-space endpoints match the clipping contract | Color visibility through every possible occluder; physical-device performance |
| Temporal luminance std from raw framebuffer pixels | Frame-to-frame variation on the same road/overlay buffer pixels with a static camera; world-anchored variation for moving cameras is reported separately | A single screenshot cannot prove flicker; temporal std alone does not rule out stable spatial dashes/aliasing |
| Controlled ablations | Selection on/off, capture on/off, weather out, fixed clock and reduced motion help attribute time-driven sources | Weather-out is diagnostic only; production does not hide weather, roads, flags, characters or selection |
| Source diff + focused unit tests | Exact geometry/material/transform policy, static idle matrices, capture/reduced-motion behavior, API and clearance contracts | By itself, not rendered-pixel proof |
| Screenshots/montages | Layout and visibility inspection of roads, overlays, habitats, flags and selection in the final runs | Not standalone temporal-flicker evidence |

Root-cause attribution is therefore based on **code/matrix evidence plus controlled A/B**, not on pixel variance alone. In particular, the final browser JSON has selection/flag/owner-ring diagnostics but **no glow-matrix diagnostic** and no standalone glow-only pixel ablation. The glow transform change is proven by source and unit matrices; its independent pixel contribution is not quantified.

## 2. Environment and reproducible method

| Item | Final recorded environment |
|---|---|
| Browser driver | Real Chromium via `agent-browser 0.45.0` (CDP), headless host session |
| GPU / WebGL | `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)`; WebGL 2.0 |
| Host | macOS 27.2.1, arm64, Apple M4 Pro; node v26.15.1 |
| Arms | Read-only `dist-before` (verbatim pre-fix FortBatch fixture) and `dist-after` (current FortBatch), built back-to-back from one pinned source snapshot |
| Common code | Both arms use current PathBatch SHA `fbc55a6bbe8250c34c6356e610b24273b318de150a9b0a816252ab0b5d55c5fe` |
| Frames | 40 per scenario; first/last matrix evidence and first/last PNGs; `gl.readPixels` after every rendered frame |
| Simulation | Game stepping frozen; `board.update` and rendering stay live. Unless a condition explicitly says otherwise (`no-selection`, `no-capture`, `fixed-clock`, `reduced-motion` or weather-out), all-on means weather live, selection on and a probe-triggered capture pulse every 10 frames cycling through forts |
| Static camera | Fixed rig; temporal std on identical raw-buffer pixel coordinates |
| Orbit / zoom | Orbit yaw +0.006 rad/frame; zoom ×1.004/frame through BoardScene APIs; world-anchored samples with coverage/occlusion handling, reported separately |
| Levels | L37 meadow (15 links/10 forts), L76 winter (15/9, two streams), L29 night (15/10), L102 neon (14/9), L84 crystal (18/10, two streams, mobile) |
| Tiers | high, balanced and battery; true desktop 1280×800 high plus 1152×720 high/ablations; emulated mobile high/balanced/battery |

Reproduce the evidence package with:

```bash
node tools/fort-flicker-build.mjs --out /tmp/pip-fort-flicker
node tools/fort-flicker-run.mjs
node tools/fort-flicker-verify.mjs
node --test tests/fort-habitats.test.js tests/cadet-clipping.test.js \
  tests/cadet-clearance-sweep.test.js tests/repo-hygiene.test.js
node tools/cadet-clearance-sweep.mjs \
  --out docs/reference/fort-flicker/cadet-clearance-metrics.json
npm run build
```

The final full matrix was rerun after strengthening the geometry probe: **19 run chunks, exit 0**. Arms run sequentially with the same initial rig/interaction and `t=0`, but normal frame-delivery jitter can change temporal decimals on a rerun. The setup is reproducible; bit-identical temporal metrics are not promised. Geometry and dist hashes are pinned.

## 3. Unambiguous viewport record

`viewport` is the **requested** CSS size/DPR. `pageViewport` is the **measured** `innerWidth`/`innerHeight`/`devicePixelRatio` (plus outer/screen values in JSON). `rawBuffer`/`probeViewport` is the **actual WebGL drawing buffer** used by `readPixels`. PNG capture size is listed separately because agent-browser desktop PNGs are CSS-sized even when the WebGL buffer is larger.

| Requested CSS / DPR | Measured inner CSS / DPR | Raw WebGL buffer @ renderer ratio | PNG capture | Records | Condition group |
|---|---|---|---|---:|---|
| 390×844 @ 2 | **390×844 @ 2** | **390×844 @ 1** | 780×1688 | 4 | mobile battery |
| 390×844 @ 2 | **390×844 @ 2** | **585×1266 @ 1.5** | 780×1688 | 4 | mobile balanced |
| 390×844 @ 2 | **390×844 @ 2** | **780×1688 @ 2** | 780×1688 | 8 | mobile high + geometry supplement |
| 1152×720 @ 1 | **1152×720 @ 1** | **1152×720 @ 1** | 1152×720 | 16 | desktop balanced/battery |
| 1152×720 @ 1 | **1152×720 @ 1** | **1440×900 @ 1.25** | 1152×720 | 116 | desktop high + ablations/geometry |
| 1280×800 @ 1 | **1280×800 @ 1** | **1600×1000 @ 1.25** | 1280×800 | 24 | true desktop high, static/orbit/zoom, four biomes |

Thus the old high-all-on record is **1152×720 CSS with a 1440×900 raw buffer**, not a 1440×900 CSS viewport. The new desktop run is genuinely **1280×800 CSS**, and the mobile high run is genuinely **390×844 CSS at DPR 2 with a 780×1688 raw buffer**. No other viewport is relabeled. All **172/172** records have measured page/buffer metadata; legacy requested-only records: **0**. See [`fort-flicker/integrity.json`](./fort-flicker/integrity.json) for outer/screen values and condition membership.

## 4. Actual FortBatch root causes and changes

| Item | Before arm | After arm | Evidence / attribution limit |
|---|---|---|---|
| Selection | `TorusGeometry(1.14, 0.045)` at **y=0.2**, the road-tube center plane; scale pulse ±7% | Flat `RingGeometry(1.14, 1.24)` at **y=0.135**, unit scale, `depthTest=true`, `depthWrite=false`, polygon offset **−0.5/−0.5**, renderOrder 4; color-only pulse | Direct geometry/matrix change plus selection-on/off pixel ablations. The flat static ring removes the crawling torus emergence boundary; roads remain visible through the explicit depth/offset layering |
| Flag | Animated yaw and x-scale (`wave = sin(elapsed*3.2+phase)*0.18`) moved the opaque silhouette | Fixed yaw **−0.35**, unit scale and stable owner tint between capture pulses; visible matte opaque material, `depthWrite=true`, explicit `castShadow=receiveShadow=false` | **Direct geometric occlusion, not a shadow-map bug:** the before flag already had `castShadow=false`. The earlier hide-flag ablation and the transform/source evidence support this attribution; the final aggregate A/B is not a new flag-only ablation |
| Glow | Geometric scale pulse ±3.5% moved the annulus edge | Static footprint; subtle matte owner-tint pulse **0.9–1.0**; RawShader and NormalBlending unchanged | Source diff and unit tests prove static idle matrices. No standalone browser glow contribution is claimed |
| Owner band | Conical open cylinder `(0.926, 0.969, 0.1, 32, 1, true)`, parallel-offset from the base, unit scale | **Unchanged** | Already present in the before fixture; preserved rather than misreported as a new correction |
| Capture / reduced motion | Habitat/contact/pole/flag capture spring; selection scale feedback | Capture spring retained on habitat/contact/pole/flag; selection and glow use tint feedback; reduced motion freezes idle transforms and tint pulses | Focused tests explicitly verify capture still moves the flag/habitat and reduced motion freezes feedback. Intentional animation was not removed |
| Matte / instancing / API | Instanced habitats, owner kit, matte materials and existing BoardScene/GameInput API | Preserved | Public API test, habitat instancing tests, material tests and renderer draw-call comparison pass. Existing contact annulus and matte roughness/metalness remain |

The selection outer diameter is **2.48** world units. The closest shipped fort pair is **2.52** (L11 `n1`/`n2`, landscape), leaving **0.04** clearance; the focused test checks the closest pair across all 120 levels in both aspect ratios. No line, flag, habitat or character is hidden by the production fix.

## 5. Geometry, overlays and draw calls

### 5.1 Strengthened final integrity

The first proof version used a nearest-center instance assignment. At the L102 road crossing it incorrectly assigned two instances to `p→e2` and zero to `q→e1`; the old verifier then skipped zero-segment items. That was a **measurement artifact**, not evidence of a missing production road. The final probe instead reproduces PathBatch's link/sub-segment write order with `linkSegments` and compares **both actual matrix endpoints of every expected instance**. The v3 verifier no longer skips zero segments: it requires exact instance counts, at least one expected segment per input link, actual=expected segment counts, zero missing/unassigned instances, finite endpoints and deviation ≤0.0001.

Final [`integrity.json`](./fort-flicker/integrity.json) is **schema v3, PASS, 0 failures**:

| Check | Final result |
|---|---:|
| Scenarios / paired arms | **172 / 86** |
| Matrix frame records (first/last per scenario) | **344** |
| Missing segments / unassigned instances | **0 / 0** |
| Maximum recorded matrix/endpoint deviation | **0.000000** (six-decimal records; verifier tolerance 0.0001) |
| Road endpoint distance | **0.88..0.88** |
| Overlay endpoint distance | **1.06..1.06** |
| L102 `q→e1` crossing records / bad records | **68 / 0** |
| Draw-call delta, absolute max over 86 pairs | **0** |
| Triangle delta range | **−1614..0** |
| ReadPixels errors / dist mismatches | **0 / 0** |

Direct totals over those 344 frame records:

| Kind | Link records | Expected / actual instances | Expected / actual segments | Missing | Endpoint min..max |
|---|---:|---:|---:|---:|---:|
| Road | 5,188 | **5,188 / 5,188** | **5,188 / 5,188** | 0 | 0.88..0.88 |
| Active overlay | 460 | **460 / 460** | **460 / 460** | 0 | 1.06..1.06 |

All browser-sampled links happened to need one segment. Third-fort splitting is tested separately by `PathBatch splits roads and overlays around third forts` and the canonical sweep over every real link in all 120 levels; it is not falsely claimed as exercised by these particular browser records.

### 5.2 Stream setup and classifier diagnostics

- Every scenario has at least one active stream. Across the 172 scenario records there are **230 successful real-drag entries, 34 real-drag-severed entries, 0 noop entries and 34 explicitly flagged debug-push fallbacks**. All 34 fallbacks are L102: a second real drag severed the first stream under `toggleStream` semantics, after which the runner pushed the first candidate to guarantee overlay evidence. These L102 records are not presented as two successful real drags.
- Direct matrix endpoints, not color classification, determine the geometry pass/fail contract. The minimum color-classified overlay end is **1.058**, slightly inside the direct **1.06** contract. Sampling/occlusion/antialiasing are possible classifier explanations, not separately proven here; the value is retained as `overlayColorEndMinDiagnosticOnly`, not hidden or used as geometric proof.
- Residual overlay-colored pixels inside projected platform hulls remain in low-contrast cases (for example L76 **27/602**, mobile-high L84 **27/717**, identical in these FortBatch arms). They are classifier/hull-edge diagnostics, not proof of overlay geometry on the platform.
- Across 15 static all-on records **per arm**, road transitionMean ranges are **0.0211..0.0497 before** and **0.0212..0.0497 after**; overlay ranges are **0.0215..0.0490** in both arms. Match/transition color metrics are diagnostic only; the direct per-segment matrix check above is the continuity contract.
- Renderer `info.render.calls` has **delta 0 in every pair**, including mobile tiers. Triangle delta is **−1614..0**. This is a draw-call regression check, not an FPS benchmark.

## 6. Static same-pixel temporal measurements

Entries below are **mean / max / % of mask pixels with std > 12**, in 8-bit luminance units over 40 frames. `n` is the after-arm road/overlay mask size. Full capture/selection ablations, hot pixels and every moving-camera max are in [`fort-flicker/metrics.md`](./fort-flicker/metrics.md).

### 6.1 Controlled weather-out / fixed-clock evidence

| Condition | Level | Road before → after | Overlay before → after | after n road / overlay |
|---|---|---:|---:|---:|
| weather out, no capture, selection | L29 night | 1.6296 / 81.1375 / 3.50% → **0.0670 / 3.1874 / 0.00%** | 1.1777 / 51.3771 / 2.28% → **0.1050 / 0.4544 / 0.00%** | 6404 / 219 |
| weather out, no capture, selection | L37 meadow | 0.6544 / 50.2802 / 1.96% → **0.0693 / 4.8066 / 0.00%** | 0.4085 / 6.7654 / 0.00% → **0.1123 / 1.3961 / 0.00%** | 6628 / 220 |
| weather out, no capture, selection | L76 winter | 0.3858 / 40.5871 / 1.03% → **0.0772 / 4.9777 / 0.00%** | 0.1339 / 2.7625 / 0.00% → **0.1223 / 2.0089 / 0.00%** | 15159 / 853 |
| weather out, no capture, selection | L102 neon | 0.5635 / 60.1726 / 1.64% → **0.0703 / 6.5450 / 0.00%** | 0.1759 / 7.8123 / 0.00% → **0.1081 / 0.4176 / 0.00%** | 11406 / 546 |
| weather out, no capture, no selection | L29 night | 0.3942 / 59.9220 / 0.80% → **0.0603 / 3.0443 / 0.00%** | 0.1009 / 0.3512 / 0.00% → **0.0978 / 0.3512 / 0.00%** | 6404 / 219 |
| weather out, no capture, no selection | L37 meadow | 0.2296 / 39.1968 / 0.56% → **0.0593 / 0.3585 / 0.00%** | 0.1024 / 1.1637 / 0.00% → **0.1012 / 0.9222 / 0.00%** | 6628 / 220 |
| weather out, no capture, no selection | L76 winter | 0.1515 / 36.0233 / 0.24% → **0.0683 / 0.4010 / 0.00%** | 0.1183 / 1.2034 / 0.00% → **0.1136 / 0.3232 / 0.00%** | 15159 / 853 |
| weather out, no capture, no selection | L102 neon | 0.1312 / 24.3797 / 0.29% → **0.0667 / 4.8522 / 0.00%** | 0.1056 / 0.3176 / 0.00% → **0.1056 / 0.3176 / 0.00%** | 11406 / 546 |
| fixed clock, no capture, no selection | L29 / L37 / L76 / L102 | road max **0.3512 / 0.3585 / 0.3232 / 0.3050** in both arms; 0.00% >12 | same low range; exact means in metrics appendix | — |
| fixed clock, no capture, selection | L37 meadow | 0.0592 / 0.3585 / 0.00% → **0.0592 / 0.3585 / 0.00%** | 0.0965 / 0.3585 / 0.00% → **0.0965 / 0.3585 / 0.00%** | 6628 / 220 |
| reduced motion | L37 meadow | 0.0593 / 0.3585 / 0.00% → **0.0592 / 0.3585 / 0.00%** | 0.0969 / 0.3585 / 0.00% → **0.0959 / 0.3585 / 0.00%** | 6628 / 220 |

The fixed-clock result supports a **time-driven** explanation for the measured temporal residual; it does not rule out stable spatial aliasing. The small live-clock weather-out/no-selection remainder on L29 (**3.0443**) and L102 (**4.8522**) is not fully attributed per object and remains a limitation.

Selection tint is intentional and still measurable: after road max with selection versus without selection in the weather-out/no-capture runs is **4.8066 vs 0.3585** (L37), **4.9777 vs 0.4010** (L76), **3.1874 vs 3.0443** (L29), and **6.5450 vs 4.8522** (L102). This is not mislabeled as z-fighting.

### 6.2 All-on static — 1152×720 high and true 1280×800 high

| Condition | Level | Road before → after | Overlay before → after | after n road / overlay |
|---|---|---:|---:|---:|
| high-all-on, 1152×720 CSS | L29 night | 2.3624 / 80.4882 / 5.62% → **0.8093 / 50.0392 / 2.22%** | 1.8289 / 53.4017 / 2.74% → **0.7698 / 15.8706 / 0.91%** | 6404 / 219 |
| high-all-on, 1152×720 CSS | L37 meadow | 1.5863 / 50.2381 / 5.49% → **1.0423 / 38.5464 / 3.41%** | 1.4209 / 13.2821 / 1.82% → **1.1655 / 13.2821 / 1.82%** | 6628 / 220 |
| high-all-on, 1152×720 CSS | L76 winter | 2.4243 / 63.5236 / 7.32% → **2.1779 / 63.5236 / 6.52%** | 1.5666 / 31.7340 / 4.22% → **1.5551 / 31.7323 / 4.22%** | 15159 / 853 |
| high-all-on, 1152×720 CSS | L102 neon | 2.5227 / 59.0455 / 8.26% → **2.0246 / 58.9500 / 6.74%** | 5.5267 / 49.0119 / 16.48% → **5.5601 / 49.3148 / 16.12%** | 11406 / 546 |
| desktop-1280-high-all-on | L29 night | 2.2507 / 81.4683 / 5.25% → **0.7706 / 52.4594 / 2.11%** | 1.2708 / 15.7620 / 1.22% → **0.7775 / 15.4874 / 0.81%** | 7691 / 246 |
| desktop-1280-high-all-on | L37 meadow | 1.5106 / 52.1153 / 5.26% → **0.8845 / 38.5780 / 2.79%** | 1.2186 / 12.4534 / 0.40% → **0.9602 / 10.9331 / 0.00%** | 7951 / 247 |
| desktop-1280-high-all-on | L76 winter | 2.2214 / 64.7293 / 6.56% → **1.9641 / 64.7293 / 5.67%** | 1.4695 / 34.5297 / 4.12% → **1.4588 / 34.5297 / 4.12%** | 18219 / 971 |
| desktop-1280-high-all-on | L102 neon | 3.4241 / 61.0999 / 11.10% → **2.9436 / 61.9472 / 9.89%** | 9.0483 / 60.3598 / 21.63% → **8.9967 / 61.9472 / 21.30%** | 13716 / 615 |

### 6.3 All-on static — quality tiers and emulated mobile

| Condition | Level | Road before → after | Overlay before → after | after n road / overlay |
|---|---|---:|---:|---:|
| balanced-all-on | L37 meadow | 2.7924 / 101.2255 / 7.02% → **2.0025 / 97.1111 / 4.31%** | 1.6120 / 21.9139 / 5.99% → **1.0562 / 14.8591 / 2.99%** | 4529 / 167 |
| balanced-all-on | L76 winter | 3.1483 / 92.3108 / 8.00% → **2.8041 / 92.3108 / 6.79%** | 2.5332 / 87.3425 / 6.51% → **2.4827 / 87.3577 / 6.51%** | 10336 / 661 |
| battery-all-on | L37 meadow | 2.6665 / 101.2335 / 6.36% → **1.8804 / 97.0946 / 3.69%** | 0.6393 / 22.9389 / 1.80% → **0.1824 / 2.0377 / 0.00%** | 4529 / 167 |
| battery-all-on | L76 winter | 3.0909 / 92.3108 / 8.09% → **2.7665 / 92.3108 / 6.95%** | 2.2378 / 87.3571 / 5.45% → **2.1950 / 87.3425 / 5.45%** | 10336 / 661 |
| mobile-high-all-on, 390×844 CSS @2 | L84 crystal | 2.3132 / 88.8275 / 6.18% → **2.2627 / 88.7959 / 6.02%** | 1.5930 / 46.8167 / 4.20% → **1.5328 / 47.0643 / 4.20%** | 24403 / 880 |
| mobile-balanced-all-on, 390×844 CSS @2 | L84 crystal | 3.4691 / 112.2716 / 7.22% → **3.3974 / 112.2716 / 6.91%** | 3.1440 / 90.9060 / 6.06% → **3.1440 / 90.9662 / 6.06%** | 15172 / 578 |
| mobile-battery-all-on, 390×844 CSS @2 | L84 crystal | 3.4478 / 111.7804 / 7.21% → **3.2788 / 111.7813 / 6.68%** | 3.3664 / 83.0907 / 8.24% → **2.9497 / 83.1402 / 5.85%** | 8206 / 376 |

These all-on results are **not uniformly better at every maximum**. L102 high overlay mean is **5.5267 → 5.5601**, true-desktop L102 road/overlay max both end at **61.9472**, and mobile-high overlay max is **46.8167 → 47.0643**. Capture/weather/ambient animation and run jitter remain plausible contributors; the tables do not justify claiming that every residual pixel has been root-caused.

For separation of intentional sources, the complete weather-live capture/selection ablations are in the metrics appendix. For example, after road max with capture pulses on versus off (selection on, weather live) is **38.5464 vs 5.1063** on L37 and **63.5236 vs 19.8883** on L76; on L29 it is **50.0392 vs 51.5419**, so even that comparison is not monotonic at every maximum. Probe pulses every 10 frames are a stress condition, not a claimed natural gameplay capture rate.

## 7. Moving camera — reported separately

These are **world-anchored** std means; coverage is identical between paired arms. Motion resampling dominates, so these values are not same-pixel static flicker measurements and are not used to claim the fix works or fails. Full mean/**max** tables, including balanced/battery, are in [`fort-flicker/metrics.md`](./fort-flicker/metrics.md).

| Condition | Level | Orbit mean before → after | Zoom mean before → after | Coverage orbit / zoom |
|---|---|---:|---:|---:|
| high-all-on | L29 | 9.8140 → **9.9693** | 4.7290 → **4.7465** | 0.290 / 0.278 |
| high-all-on | L37 | 10.2834 → **10.2713** | 2.9789 → **3.0125** | 0.298 / 0.285 |
| high-all-on | L76 | 9.9849 → **9.9277** | 4.8389 → **4.8458** | 0.501 / 0.494 |
| high-all-on | L102 | 10.2829 → **10.3140** | 4.8928 → **4.8656** | 0.444 / 0.443 |
| desktop-1280-high-all-on | L29 | 9.6344 → **9.7950** | 4.3620 → **4.3587** | 0.290 / 0.278 |
| desktop-1280-high-all-on | L37 | 9.6276 → **9.5871** | 2.4534 → **2.4436** | 0.298 / 0.286 |
| desktop-1280-high-all-on | L76 | 9.4570 → **9.3851** | 5.5988 → **5.6123** | 0.500 / 0.493 |
| desktop-1280-high-all-on | L102 | 12.4615 → **12.4257** | 7.2952 → **7.2011** | 0.444 / 0.443 |
| mobile-high-all-on | L84 | 9.0252 → **8.9935** | 6.9088 → **7.0248** | 0.565 / 0.566 |

Some moving means/maxima increase slightly; the honest conclusion is that camera-motion variance remains dominated by resampling and live animation, not that the FortBatch fix eliminates it.

## 8. Final screenshots inspected

The following montages were regenerated from the **final** run PNGs and visually inspected for layout/visibility. Roads, active overlays, habitats, owner/selection rings and flags remain visible in the inspected L29/L37/L76/L102 desktop and L84 emulated-mobile captures. No obvious missing flag or road was seen in these stills; **no temporal conclusion is drawn from them**.

- [L37 + L76 selection/roads](./fort-flicker/visual/selection-L37-L76.png)
- [L29 + L102 selection/roads](./fort-flicker/visual/selection-L29-L102.png)
- [True desktop 1280×800 L37](./fort-flicker/visual/desktop-1280-L37.png)
- [Emulated mobile 390×844 CSS @2 L84](./fort-flicker/visual/mobile-high-L84.png)
- [L37 before/after detail crop](./fort-flicker/visual/L37-selection-detail.png)

Every scenario also retains its own first/last PNG under `fort-flicker/<condition>/shots/`; desktop PNG size and raw WebGL buffer size are deliberately different in the high tiers, as documented in §3.

## 9. Focused tests, clearance sweep, build and hashes

### 9.1 Tests and sweep

```text
node --test tests/fort-habitats.test.js tests/cadet-clipping.test.js \
  tests/cadet-clearance-sweep.test.js tests/repo-hygiene.test.js
# tests 49, pass 49, fail 0
```

This includes the public FortBatch API, static idle flag/glow/selection matrices, capture movement, reduced motion, matte materials, quality-tier visibility/shadow policy, closest-fort selection clearance, actual PathBatch third-fort splitting and repo hygiene.

Additional recorded coverage:

- Canonical dataset `40e8a02795344d75fe01b3d5ab8e76b854f91f624474e05e99cea6353bc342ba`: **120 levels, 1,133 links, 870 towers**.
- Normal swept envelope: **124,630 poses, 0 hidden**, scale≥0.5 **98.2%**, full scale **85.6%**, **0 violations**.
- Actual-matrix vertex sweep: **6,050 poses / 2,417,580 vertices**.
- Separate scale-1.5 stress envelope: **124,630 poses, 1 actual hidden pose** (landscape 1, portrait 0). The JSON records total `hiddenPct: 0` after rounding, `shortHiddenPct: 0.6`, `maxHiddenLinkLength: 2.52`, **0 fully hidden links and 0 violations**; `registeredBandsMatchEnvelopeData` is false for this explicit enlarged-envelope comparison. The rounded console line “hidden 0%” is therefore not reported as zero actual hidden poses, and no further cause is inferred from the aggregate fields. See [`cadet-clearance-metrics.json`](./fort-flicker/cadet-clearance-metrics.json).

### 9.2 Build and dist comparison

`npm run build` passed with the existing non-module `unsupported.js` warning and chunk-size warning. The final repo `dist` was compared with immutable `dist-after`:

- **All non-map/executable files are byte-identical**; file sets match.
- Four maps differ only in `sources` paths: `PostFX-*.js.map`, `index-*.js.map`, `workbox-window-*.js.map`, `sw.js.map`.
- Their `sourcesContent`, `mappings` and source-basename order match. **The whole dist is not claimed byte-identical.** See [`build-comparison.json`](./fort-flicker/build-comparison.json).

### 9.3 Immutable hashes

Combined dist hashes are SHA-256 over the sorted relative-path/file-SHA map in `/tmp/pip-fort-flicker/dist-hashes.json`; both directories were rehashed read-only by the v3 verifier.

| Artifact | SHA-256 |
|---|---|
| Immutable before dist | `c21efc8e48ba754b5c6c6126fc7b6b22e5b4b50ece5034fe0c7f287fdaf145bb` |
| Immutable after dist | `185cc4a55cc76b6245c65585442ced0a9cbf743ca17bca962248d9056dac786c` |
| Pinned source snapshot | `43c2c1feecd5772bfc6147d6635b329bf167fbe0b47efd6b17227beddf504119` |
| Current/fixed `src/game/FortBatch.js` | `293469bb6dfea0414c56180ac90779b1c41988a19a8f913debbfb270a87308eb` |
| Unchanged `src/game/PathBatch.js` | `fbc55a6bbe8250c34c6356e610b24273b318de150a9b0a816252ab0b5d55c5fe` |
| Unchanged `src/game/BoardScene.js` | `12ab4d13072ec158b95254192f72aeddc06a76adacd71baa2402ac6e05e67da3` |
| Unchanged `src/game/LabelBatch.js` | `db4c4508e3b54f0d530cf5be28d3f009981a13bdf092d6f2c2c1c85533ff3ee0` |
| Unchanged `src/levels.js` | `6b11f1bb0669f1310376cfbe4d403dcb898f00f5397481b62698e79b7a4ab9d8` |
| Pre-fix FortBatch fixture | `ab4b3d05121018a8e21ee2b73f3558c47077348b76803e1875b882fdcf499fb4` |
| Final crossing-safe probe | `8b802dc0df315ccd68a49005edacdafb4ea0f00103a887d15816f68e1bd74810` |
| Final proof runner | `3a3ed2457f08daf2a4a5622d8589b049dec961c1be44ce4c55a57e7a4f986b52` |
| Final v3 verifier | `31aeb6ffc6e9ea0a23e62ca19c08689912dc889d5853dd5e432fb8f803c32165` |

Working-tree scope note: **45 of 46** entries in the pinned source snapshot still match the current tree. The exception is `src/game/level-runner.js`, changed outside this task after the dists were pinned: pinned `bc9204d342dc1ce9b2784dc6e4ba9446a45654fc4b459f401411f746271e0aa5`, current `9fb680abf3051304ae4557329134bd493952a0f1661515b221d9f0ebd6edc09e`. It was not edited here. The measured FortBatch/PathBatch/BoardScene/LabelBatch/levels/cadet-spatial files match the pinned snapshot, and the final repo build's non-map files match immutable after. The A/B conclusions apply to the **pinned immutable dists**, not to an unrecorded rebuild of every possible concurrent working-tree state.

## 10. Remaining limitations and verification still needed

1. **Residual all-on flicker/variance remains.** It is substantial in several biomes/tiers and some maxima increase. Intentional capture/selection feedback is retained; weather and other ambient animation remain live. The small live-clock L29/L102 remainder is not fully per-object attributed, and glow has no standalone browser pixel ablation.
2. **Temporal std is not a complete spatial-continuity proof.** Stable dashes/aliasing can have low temporal std. Direct matrices, focused splitting tests and inspected stills complement it, but every possible camera/occluder/level is not exhaustively rendered.
3. **Browser split coverage is limited.** All sampled browser links needed one segment; third-fort splitting is covered by focused/canonical tests across all shipped links rather than by a dedicated split browser scenario in this matrix.
4. **Classifier limits remain.** Color endpoints, platform-hull colored pixels and dash transitions are diagnostics, not geometric pass/fail evidence. L102 requires the explicitly recorded debug-push stream fallback after a real drag severs a stream.
5. **Single engine/GPU and 40 frames per scenario.** Arms are sequential and frame-delivery jitter affects temporal decimals. No cross-browser, physical-phone GPU, thermal, touch-latency or FPS conclusion is available.
6. **Mobile is emulated.** A real iOS/Android device, real-time interactive orbit/zoom/capture without `readPixels` stalls, and independent human visual review remain the next verification step. No child-friendliness or real-device performance claim is made.

No git commit was made.
