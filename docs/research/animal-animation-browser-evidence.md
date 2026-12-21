# Browser evidence: articulated cadets — bug autopsy and visibility proof

Date: 2026-12-20. Renderer: headless Chrome + SwiftShader (software GL, WebGL2).
Reproduce: `python3 -m http.server 8123` at repo root, then open the URLs below
(or run Chrome headless with `--enable-unsafe-swiftshader --use-angle=swiftshader`).

## 1. The earlier proof was invalid — explicitly

The first contact sheet (`animation-contact-sheet.png`, since replaced) showed
only beige/green planes and **no animals**. The accompanying "proof" was
`errors: []` plus `renderer.info` triangle counts. Both are meaningless for
visibility:

- `renderer.info.render.triangles` counts **submitted** triangles, including
  degenerate (collapsed) or clipped geometry.
- `console.error` stays clean when a GL call is rejected: WebGL sets an error
  flag (`gl.getError()`) instead of throwing, and three.js wraps
  `texSubImage2D` in try/catch that never fires.

## 2. Root cause: a real rig bug (texture upload), not (only) a lab setup bug

`ArticulatedCadetBatch.sync()` uploaded the per-instance part-transform
`DataTexture` with `texture.addUpdateRange(0, count * width * 4)`. In three
r187, `updateTexture()` collapses a multi-row range into **one**
`texSubImage2D` row (`width = pixelCount`, `height = 1`). For any variant with
**count ≥ 2** that row is wider than the texture, GL rejects the upload with
`INVALID_OPERATION` (1282), and the texture keeps its initial all-zero content.
All-zero part data means `gPartScale = (0,0,0)` in the vertex shader, so
`(transformed - pivot) * 0 = 0`: **every vertex collapses onto its pivot** →
degenerate triangles → zero pixels, no errors, triangles still counted.

A/B measurement (minimal fox lane, exact `gl.readPixels` counts; full data in
`docs/reference/animation-diag-texture-upload-ab.json`):

| variant count | before: glError / art pixels | after: glError / art pixels |
|---|---|---|
| 1 | 0 / 48 328 | 0 / 48 328 |
| 2 | **1282 / 0** | 0 / 104 475 |
| 4 | **1282 / 0** | 0 / 138 437 |

CPU-side data (scratch, texture array) was correct in every run — only the GPU
upload failed. **Fix** (`src/render/animals/ArticulatedCadetBatch.js`): full
`texture.needsUpdate = true` upload every frame (1 `texSubImage2D` per active
variant, ~92 KB at maxCadets=160), no updateRanges. Regression test added in
`tests/articulated-cadet-batch.test.js` (47/47 tests pass). A warning is also
recorded in `createPartTexture` (`src/render/animals/animal-rig.js`).

**The main agent's minimal probe** (one fox, endpoints x=-3/+3, progress 0.5,
owner player) rendered correctly *with the bug present* because count = 1: a
single-row range fits the texture width and uploads fine. That probe and the
broken 8-per-species lab are both consistent with this root cause.

## 3. Lab setup bugs found and fixed separately

The original `tools/animation-lab.html` also had genuine setup bugs (these
explained the beige blobs, independent of the rig bug):

1. **Fort markers blocked the camera.** Cream fort cylinders sat at x=0, z=0 —
   directly between the camera and three of the five lanes, and exactly at the
   lookAt point of a fourth. The "beige planes" were these forts up close.
   Now forts sit at lane endpoints only.
2. **Labels were vertically mirrored** (2D overlay canvas is top-down, GL
   viewports bottom-up; the old code used one y for both).
3. **Camera too far** (cadets ~34 px tall) and aimed at analytic positions
   instead of actual poses. Now the camera follows `legacy.poses[…]` (real
   `pose.x/z/groundY`) at ~2.3 wu.
4. First diag revision had a species-filter bug in `layout=minimal` (lane
   always spawned variant 0); fixed — minimal now spawns the requested species.

**Clearance question (posed by the main agent): answered with data.**
`pose.scale` (from `CadetBatch.clearanceAt`) was **1.0 at every checkpoint for
every species in BOTH the dense original layout (5 lanes 1.1 wu apart, 10 fort
positions) and the sparse layout (4 wu apart)** — see
`docs/reference/animation-verify-sparse.json` and the dense run recorded in
the session transcript. The habitat clearance circles do **not** dwarf the lab;
`poseCount` matched group count and pixels are visible at scale 1.

## 4. Evidence files (all regenerated after the fix)

- `docs/reference/animation-contact-sheet.png` + `.json` — 5 species × 6
  checkpoints, 3/4 view. Per cell: render with cadets minus render without =
  **exact cadet pixel count** (7 587–9 188 px per cell); `motionDiff` =
  pixels changed vs previous checkpoint (2 257–11 115) → motion is demonstrable.
- `docs/reference/animation-contact-sheet-side.png` + `.json` — same, near-pure
  side view for gait readability (squirrel bound extension/gather, fox diagonal
  pairs, rabbit crouch→push-off→tuck→land, owl alternating feet with a stable
  head). Visually inspected after rendering.
- `docs/reference/animation-verify-sparse.json` — per species × checkpoint:
  exact non-background pixels on a magenta void for articulated **and** legacy
  on identical poses, bbox, centroid, poseScale, and consecutive-frame diffs.
  Articulated 24 214–29 423 px; legacy 25 403–30 336 px (same order; the rig
  adds leg/tail geometry). Dense-layout legacy counts are inflated by bystander
  lanes (legacy renders all variants); sparse is the clean comparison.
- `docs/reference/animation-lab-measurements.json` — `renderer.info`: 40 cadets,
  **17 draw calls for both batches** (10 cadet draws = 2 per active variant +
  lab scene), triangles 19 938 articulated vs 16 226 legacy (+23 %, the price
  of 2-bone legs and separable parts). `glError: 0`.
- `docs/reference/animation-diag-texture-upload-ab.json` — the A/B table above.

Lab modes: `?mode=measure|diag|verify|sheet|frame`, `?layout=minimal|dense|sparse`,
`?species=fox`, `?per=N`, `?speed=`, `?view=side|threequarter`, `?t=`.

## 5. Honest limits

- Follow-up round (2025-12-20, same date): the `footOffsetY` root-lift fix and
  the vertex-swept motion envelope are documented in
  `animal-animation-clipping-integration.md`, with road/overlay browser
  verification (`animation-road-overlay.png/.json`) and before/after
  readability metrics (`animation-envelope-metrics.json`). The contact sheets
  and verify/measure JSONs in `docs/reference/` were regenerated after those
  fixes.
- SwiftShader is software GL; real-GPU and real-game (BoardScene) rendering are
  **not yet verified**. No perceptual-quality claims are made.
- Pixel diffs prove that geometry moves between checkpoints; they do not prove
  the motion *looks right*. Rabbit ear secondary motion and owl wing/glide
  poses are the least readable elements at sheet resolution and need close-up
  or in-game review. Owl glide only blends in above its speed threshold
  (walk→glide 1.4–2.2 wu/s); the sheets run at ~1 wu/s, so glide is not shown.
- Gait blend thresholds are calibrated to `GROUP_SPEED = 0.4` link-fraction/s ×
  segment length and still need in-game calibration.
- BoardScene integration is deliberately **not** done here (owned by the
  biome-integrator); `ArticulatedCadetBatch` exposes the CadetBatch-compatible
  API and is only exercised by the lab and node tests so far.
