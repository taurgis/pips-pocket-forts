# PathBatch A/B flicker proof — immutable production, real Chromium/GPU

Answer to the requirements-audit follow-up: targeted **before/after browser evidence** for the
user-reported flickering / dashed / incomplete lines around the toy houses and paths, measured
on **real rendered framebuffer pixels** (gl.readPixels after every rendered frame), not on code
inspection alone.

> **Current follow-up status (FortBatch).** Sections 1–6 and their tables are retained below as
> **historical PathBatch A/B evidence**. The later FortBatch A/B refined the original attribution:
> the flag effect was direct geometric occlusion, **not** a shadow-map effect (the before flag
> already had `castShadow = false`). The selection torus, flag transform and glow scale pulse have
> since been fixed in `src/game/FortBatch.js`. See §7 and
> [`fort-flicker-report.md`](./fort-flicker-report.md) for the current root causes, measurements,
> measured viewports and honestly reported residual animation. The original “out of scope” status
> in the verdict below is therefore historical, not the current state.

**Historical PathBatch verdict (original round)**

1. The originally reported artifact **reproduces in the `before` arm and is fixed in the `after`
   arm**, quantified on 4 biomes × 3 camera modes × desktop + emulated-mobile (see §4): the active
   stream overlay used to end **on top of the target fort's platform** (0.819–0.898 world units
   from the fort center, platform top radius 0.91) with 26–91 overlay-colored pixels inside fort
   platform hulls; after the fix it ends **outside the base rim** (1.077–1.118, contract inset
   1.06) with 0–27 residual classifier pixels.
2. **No residual PathBatch line-rendering artifact reproduces in the `after` arm.** Controlled
   ablations (§5) prove that all remaining frame-to-frame variance on road/overlay pixels comes
   from **FortBatch animations**, identical in both arms — the original round called the flag
   effect “waving flag shadows”; the follow-up corrected that attribution to **direct geometric
   occlusion** (the before flag already had `castShadow = false`) — with fort animations removed,
   line-pixel temporal std drops to noise level (≤ 0.51 max,
   mean ≤ 0.17, 0 pixels above std 12) in **both** arms. `src/game/PathBatch.js` was therefore
   **not modified** in this round; the burrow contract is untouched.
3. Two FortBatch-side observations were documented as **exact hooks** in the original §7
   (out of scope in that round). That status is superseded by the current §7 above.

---

## 1. Environment (what this evidence is and is not)

| | |
|---|---|
| Browser | Real Google Chrome/Chromium via `agent-browser` 0.45.0 (CDP), headless session on the host |
| GPU | `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro)` — WebGL 2.0, **hardware GPU** |
| Host | macOS, node v26.15.1 |
| Desktop viewport | 1152×720 CSS, renderer pixelRatio 1.25 (QualityManager `high` preset `minPixelRatio`) → 1440×900 buffer |
| Mobile viewport | 390×844 CSS at **deviceScaleFactor 2** (set at session start) → 780×1688 buffer @ pixelRatio 2 — **emulated viewport only, NOT a physical phone** |
| Dist arms | Immutable production builds, `chmod a-w`, sha256-pinned; every scenario records the exact dist hash it ran against (`env-*.json`) |
| Build snapshot | before `0816ca4d365c5164c868150bdc74eabb2c315b3a70e36bc9f0f877b0d01578e7`, after `e9f259ca42b09e3ec95fa0d38288b3e3bf427e604832b5676eebf4f849841ff6` (both arms built back-to-back from one src snapshot; build integrity check: only JS chunks/index.html/sw.js differ between arms) |
| PathBatch sources | after = `src/game/PathBatch.js` sha `fbc55a6b…` (untouched this round, mtime 10:39); before = verbatim pre-fix fixture `tools/proof/fixtures/PathBatch.before.js` sha `31f843de…` |

**Not claimed:** real-device (phone) FPS or thermals, child-friendliness, or physical-mobile GPU
behavior. readPixels stalls the pipeline, so no FPS numbers are reported anywhere.

## 2. Method

- **Arms.** `tools/path-ab-build.mjs` builds `dist-after` (root vite config, current
  `PathBatch.js`) and `dist-before` (proof config redirecting only the `PathBatch.js` module to
  the verbatim pre-fix fixture: raised tube overlays y 0.34, cone arrows, no polygonOffset, no
  third-fort splitting). Every other module is byte-identical between arms (integrity-checked).
- **Probe.** `tools/proof/path-probe.js` is injected into the live page; it hooks
  `engine.render`, calls `gl.readPixels` after **every** rendered frame, and projects world
  samples with the **live camera matrices** (column-major P×V). Road samples sit at the tube axis
  height, overlay samples at the strip/tube center; bands are widened by the projected radius.
  Color classification uses **rendered reference colors calibrated per arm at frame 0** (median
  RGB of mid-link pixels) — lighting/ACES-invariant, not albedo.
- **Frozen sim, live render.** The runner replaces `engine.onFrame` (which is `main.js frame()`:
  game stepping + `board.update`) with a closure that only calls `board.update(dt, t, game, {})`.
  Game state is frozen; rendering and board animations stay live. `engine.render` runs outside
  `onFrame`, so the probe keeps capturing.
- **Streams** are opened with **real mouse drags** (projected fort positions). A drag that lands
  on the wrong fort can *sever* an existing stream (`toggleStream` semantics); the runner records
  per-drag before/after counts (`real-drag` / `real-drag-severed` / `real-drag-noop`) and guarantees
  ≥ 1 active stream via an explicitly flagged `debug-push` fallback (used on L102 only).
- **Modes.** `static` (camera fixed; temporal std of luminance on the same buffer pixels across
  40 frames), `orbit` (yaw +0.006 rad/frame) and `zoom` (×1.004/frame) — moving modes use
  **world-anchored samples** with per-frame fort-hull occlusion and are **reported separately**
  (§6) because motion resampling dominates their variance.
- **Temporal-std masks exclude fort hulls** (platform + body envelope) so capture-pulse animation
  of the fort itself cannot leak into line-pixel variance; platform-overlap evidence uses the
  platform hull separately.
- **Ablations** (§5) re-run the same scenario with fort animations selectively disabled via
  `--setup-eval` (hide flag mesh, disable probe-triggered pulses, freeze `fortBatch.sync`) to
  attribute every variance source.

## 3. Reproduction

```bash
node tools/path-ab-build.mjs                       # builds + pins both immutable dists
node tools/path-ab-proof.mjs --out docs/reference/path-ab                       # 24 desktop scenarios
node tools/path-ab-proof.mjs --arm both --levels 84 --modes static,orbit,zoom --frames 40 \
  --width 390 --height 844 --scale 2 --out docs/reference/path-ab/mobile        # 6 mobile@2x scenarios
node tools/path-ab-proof.mjs --arm both --levels 37 --modes static --frames 40 --pulse-every 0 \
  --out docs/reference/path-ab/ablations/pulse0                                  # + noflag / fortfrozen variants
node tools/path-ab-proof.mjs --merge --out docs/reference/path-ab               # result.json + summary.md
```

Levels: L37 meadow (15 links), L76 winter (15, 2 streams), L29 night (15), L102 neon (14) —
densest per biome; L84 crystal (18 links, 2 streams) for mobile. 40 frames per scenario.

## 4. Reproduced artifact and its fix (the core before/after evidence)

**Overlay end distance from the target fort center** (where overlay color last appears walking
back from the target; platform top radius 0.91, base radius 1.02, contract inset 1.06) and
**overlay-colored pixels inside fort platform hulls** (static mode, frame 0):

| level (biome) | before: end from target | after: end from target | before: platform px colored/total | after: platform px colored/total |
|---|---|---|---|---|
| L37 meadow | **0.819** (on platform) | **1.079** (outside rim) | **43/315** | **1/318** |
| L29 night | **0.819** | **1.079** | **43/317** | **0/326** |
| L102 neon | **0.878** | **1.097** | **26/322** | **0/321** |
| L76 winter (2 streams) | **0.898 / 0.858** | **1.097 / 1.077** | **84/587** | **27/602** |
| L84 crystal mobile@2x (2 streams) | **0.878 / 0.900** | **1.078 / 1.080** | **91/717** | **24/621** |

Identical contrasts hold in orbit and zoom modes (see `summary.md`). The `before` overlay tube
visibly floats over the target fort's platform and ends in a large flat chevron on the platform;
the `after` strip lies flat on the road and stops outside the base rim, with the small flat
chevron on the strip before the rim.

**Screenshots** (first/last frame per scenario): `docs/reference/path-ab/shots/<arm>-L<level>-<biome>-<mode>-<first|last>.png`
and `docs/reference/path-ab/mobile/shots/…`. Visual crop evidence (8–10× nearest upscale) was
inspected for L37 static both arms: before = raised solid tube ending on the platform; after =
continuous flat strip on the road ending before the rim (pixel-row scan of the strip centerline
shows an unbroken cyan run, e.g. RGB ≈ (80,196,209) across x 367–388 at y 416, then the pale
chevron, then the short strip segment to the inset end — no internal cream gaps).

**Centerline continuity (dash metric)** — color-classified match fraction / transition rate along
the line (lower transitions = more continuous), static mode:

| level | before overlay match/trans | after overlay match/trans | before road match/trans | after road match/trans |
|---|---|---|---|---|
| L37 | 0.440 / 0.038 | 0.259 / 0.025 | 0.628 / 0.034 | 0.629 / 0.033 |
| L29 | 0.431 / 0.026 | 0.259 / 0.025 | 0.550 / 0.048 | 0.547 / 0.048 |
| L102 | 0.605 / 0.021 | 0.523 / 0.029 | 0.524 / 0.035 | 0.524 / 0.034 |
| L76 | 0.600 / 0.021 | 0.517 / 0.021 | 0.642 / 0.023 | 0.644 / 0.024 |

Transition rates are comparable between arms (the after strip is thinner, so its absolute match
fraction against the calibrated reference is lower — a sampling/calibration effect of the 0.07-wide
strip, not a continuity regression; the pixel-row scan above shows the strip itself is unbroken).
Road geometry is identical in both arms, as expected (only overlays/arrows changed).

## 5. Temporal variance: attribution by ablation (L37 meadow, static, 40 frames)

Mean/max temporal std of luminance on road and overlay mask pixels:

| arm | condition | overlay mean/max | road mean/max | road pixels std>12 |
|---|---|---|---|---|
| before | baseline (pulses every 10 frames, flags waving) | 0.197 / 1.27 | 1.19 / 40.16 | 3.95 % |
| before | no probe pulses | 0.165 / 0.32 | 0.20 / 40.11 | 0.47 % |
| before | no pulses + **flag hidden** | 0.165 / 0.32 | **0.062 / 0.51** | **0 %** |
| before | no pulses + **fortBatch.sync frozen** | 0.165 / 0.32 | **0.061 / 0.32** | **0 %** |
| after | baseline | 1.204 / 13.28 | 1.22 / 40.11 | 4.09 % |
| after | no probe pulses | 0.102 / 0.96 | 0.20 / 40.11 | 0.47 % |
| after | no pulses + **flag hidden** | 0.102 / 0.96 | **0.060 / 0.51** | **0 %** |
| after | no pulses + **fortBatch.sync frozen** | **0.098 / 0.36** | **0.059 / 0.36** | **0 %** |

Attribution, established by controlled ablation (not guesswork):

- **Road hotspot (std ≈ 40, byte-identical in both arms):** the **waving flag** — hiding only
  `fortBatch.flag` drops road max std 40.11 → 0.51 in both arms. Mechanism: the flag waves
  continuously (`sin(elapsed*3.2 + phase)*0.18`, FortBatch.sync) and its shadow/occlusion sweeps
  across road pixels near the fort (hot-pixel mean RGB alternates between lit road ≈ (220,221,198)
  and shadowed road ≈ (186,188,156)). This is normal scene animation, identical in both arms —
  not a line-rendering defect.
- **Overlay-mask variance in the after arm (baseline 1.20 → 0.10 without probe pulses):** caused by
  **capture pulses** (probe triggers `fortBatch.pulse` every 10 frames): the habitat spring scale
  (≤ 1.16) and the contact ring sweep animate geometry that enters the widened overlay mask bands
  near forts. Per-frame RGB series dumps (hot-pixel diagnostics) showed ~8-frame color blocks
  consistent with the pulse spring, not per-frame z-fight noise.
- **With all fort animation removed, both arms are at noise level** (≤ 0.51 max std, 0 pixels above
  std 12): the road tube and the overlay strip/tube themselves are **temporally stable** — no
  line z-fighting flicker in either arm. The after arm's higher *baseline* overlay variance is a
  visibility effect: the thin flat strip does not occlude the animated fort elements behind it the
  way the old fat raised tube did.

Ablation scenarios: `docs/reference/path-ab/ablations/{pulse0,pulse0-noflag,pulse0-fortfrozen}/`.

## 6. Moving camera (reported separately, as required)

World-anchored sample std under orbit/zoom (motion resampling dominates; coverage = fraction of
frames a sample is visible and unoccluded). Before vs after are within noise of each other, as
expected once §5 attributes the static variance to fort animation:

| scenario | before std all/near/mid | after std all/near/mid | coverage |
|---|---|---|---|
| L37 orbit | 9.06 / 9.13 / 9.03 | 9.49 / 10.28 / 9.16 | 0.298 |
| L37 zoom | 2.78 / 3.77 / 2.32 | 3.00 / 4.22 / 2.43 | 0.286 |
| L29 orbit | 9.57 / 7.39 / 10.54 | 10.17 / 7.86 / 11.17 | 0.290 |
| L76 orbit | 10.35 / 6.34 / 10.83 | 9.93 / 6.87 / 10.30 | 0.501 |
| L102 orbit | 10.17 / 13.64 / 9.51 | 10.42 / 14.07 / 9.72 | 0.444 |
| L84 mobile@2x orbit | 6.27 / 1.77 / 6.61 | 6.43 / 2.04 / 6.76 | 0.566 |

A static camera gives a deterministic depth buffer, so pure z-fighting would appear as *stable*
spatial dashes (caught by the dash metric + pixel-row scans, §4) rather than temporal variance;
the temporal flicker signal therefore comes from the moving modes plus the animation ablations.

## 7. FortBatch follow-up — root causes fixed (current status)

The follow-up immutable-production A/B changed only `src/game/FortBatch.js` in production code;
both arms use the same current `PathBatch.js`. The final measurements, exact viewport metadata,
immutable hashes and residual variance are in
[`fort-flicker-report.md`](./fort-flicker-report.md) and [`fort-flicker/integrity.json`](./fort-flicker/integrity.json).

1. **Selection torus × road tube — fixed.** The before arm used
   `TorusGeometry(1.14, 0.045)` at **y = 0.2**, with scale pulsing ±7%. That center plane is the
   road-tube center plane, so the intersecting/emerging tube boundary could crawl across road
   pixels. The after arm uses a flat `RingGeometry(1.14, 1.24)` at **y = 0.135**, unit scale,
   `depthTest = true`, `depthWrite = false`, polygon offset −0.5/−0.5 and renderOrder 4. Selection
   feedback remains visible as a colour pulse; reduced motion fixes the tint.
2. **Flag wave — fixed as direct geometric occlusion, not as a shadow-map bug.** The before flag
   already had `castShadow = false`; changing shadow policy alone would therefore not address the
   measured cause. Its animated yaw/scale moved the opaque silhouette over nearby road samples.
   The after arm keeps the flag visible with fixed yaw −0.35 and unit scale between intentional
   capture pulses, normal `depthWrite = true`, and explicit `castShadow = receiveShadow = false`.
   The capture spring still moves pole/habitat/flag; no flag or character is hidden.
3. **Glow footprint pulse — fixed.** The before glow changed geometric scale by ±3.5%, so its
   annulus edge moved continuously. The after arm keeps a static footprint and uses only a subtle
   matte owner-tint pulse (0.9–1.0). The RawShader/NormalBlending matte material is unchanged.
   Source diff + unit matrices prove the transform change; the aggregate browser A/B does **not**
   isolate a standalone glow pixel contribution, and the browser JSON has no glow-matrix diagnostic.
4. **Owner band — preserved, not misreported as a new fix.** The before fixture already contained
   the conical, parallel-offset owner band (`CylinderGeometry(0.926, 0.969, 0.1, 32, 1, true)`)
   at unit scale. It remains unchanged in the after arm; this A/B does not claim credit for an
   earlier owner-band correction.

The controlled weather-out/no-capture ablations isolate the before/after FortBatch effect. With
all animations enabled, residual variance is **not zero**: weather, intentional capture springs,
selection tint and other time-driven ambient animation remain measurable and are reported
separately from the fixed geometric intersection/occlusion. Moving-camera orbit/zoom metrics are
world-anchored and motion-resampling dominated; they are not presented as same-pixel static
flicker measurements. Mobile evidence is an emulated 390×844 CSS viewport on the host GPU, not a
physical phone, and no real-device FPS claim is made.

## 8. Tooling changed in the historical PathBatch round

- `tools/proof/path-probe.js`: hot-pixel diagnostics (top-10 std pixels with coords + mean RGB),
  opt-in per-frame RGB series dump for overlay-mask pixels (`dumpSeries`, base64), result now
  carries the probe viewport (bufferW/bufferH/pixelRatio).
- `tools/path-ab-proof.mjs`: preserves `probeViewport` (was overwritten by the runner viewport —
  data loss that initially mis-mapped hot pixels); stream opening records per-drag
  before/after and falls back on the **actual** stream count (fixes L102 where a second drag
  severed the first stream); `--scale` applied at session start (mid-session viewport changes do
  not change devicePixelRatio — QualityManager captures dpr at boot; `--mobile-level` now defaults
  to off to avoid silently mislabeled mobile evidence); `--pulse-every`, `--setup-eval`,
  `--dump-series` options; merge summary fixed (correct dash fields, colored/total platform
  pixels, static-vs-moving separation, overlay-end distances).

## 9. Tests

- Focused: `node --test tests/cadet-clipping.test.js tests/cadet-clearance-sweep.test.js
  tests/fort-habitats.test.js tests/repo-hygiene.test.js` → **46/46 pass**.
- Full `npm test`: **313/321 pass; 8 fail**, all in the level-verification domain
  (`tests/verify-levels.test.js`, level-cli tests). Those tests import `tools/verify-levels.mjs`,
  `src/levels.js`, `src/game/level-runner.js` — files modified by **concurrent sessions** during
  this work (levels.js 12:14, levels-extra.js 11:43, level-runner.js 10:28); no test imports the
  proof tools changed here, and no src file was modified in this round.

## 10. Limitations

- **Not a physical phone.** Mobile evidence is an emulated 390×844 @2x viewport on the host GPU
  (Apple M4 Pro). No real-device FPS, thermals, or touch-latency claims; readPixels stalls the
  pipeline, so no FPS numbers exist anywhere in this evidence.
- **Concurrent sessions edited src/ during collection** (FortBatch 12:25, AudioManager/levels
  12:14, LabelBatch 12:51). Mitigation: both arms were built back-to-back from one snapshot, all
  scenarios in this package ran against that single pinned build (verified: every `env-*.json`
  dist hash matches `dist-hashes.json`), and `PathBatch.js` itself was untouched (sha `fbc55a6b…`
  before and after). Re-running the commands in §3 reproduces the package against a fresh build.
- **Color classifier limits:** in low-contrast biomes some residual "overlay-colored" pixels
  remain inside platform hulls after the fix (L76 winter 27/602, L84 crystal mobile 24/621 vs
  before 84/587 and 91/717) — classifier/edge-antialiasing effects at hull boundaries, not
  overlay geometry on the platform (the overlay-end distances, which are geometric, are clean:
  ≥ 1.077 vs contract 1.06).
- **Moving-mode variance is motion-resampling dominated** (§6); it is reported separately and not
  used for before/after conclusions.
- Single GPU, single browser engine; 40 frames per scenario.

No git commit was made.
