# Troop-number readability — before/after evidence (P0)

**Date:** 2026-12-20
**Trigger:** user report "de aantallen zijn zeer onduidelijk leesbaar" (the troop numbers are very hard to read).
**Acceptance baseline:** `docs/research/readable-numbers.md` — W3C SC 1.4.3 / technique G18 (S1/S2: contrast minimum 4.5:1, images of text, immediate-background halo/shading), Apple HIG Typography + Accessibility (S3/S4: readable sizes/weights, test on every platform, enlargement ideally toward 200%), tabular figures (S5/S6: fixed digit widths). Stricter product targets (our choice for young players, not WCAG law): **≥ 24 CSS px actual rasterized glyph height**, **opaque warm-white rounded plate behind the complete number group**, **no inter-digit layout gap**, **contrast ≥ 7:1 where achievable and never < 4.5:1** (INK `#173f45` on HALO `#fffaf0` calculates to 11.01:1 by the WCAG formula — a color calculation, verified here against actual rendered pixels).

## What changed (src/game/LabelBatch.js only; FortBatch untouched by this fix)

| Aspect | Before | After |
|---|---|---|
| Target digit cap height | `targetDigitPx = 16` | `targetDigitPx = 24` (number or `function(viewport)`) |
| Glyph raster size in atlas | 60 px font, cap fraction constant 0.40 | 84 px font (`DIGIT_FONT_PX`), measured min digit ascent 55.44 px → constant `DIGIT_CAP_FRACTION = 0.56` (conservative) |
| MAX cap label | 42 px font → **measured 11–12 px rendered cap** | 84 px font (`CAP_FONT_PX`) → cap-height parity with digits |
| Digit background | none — INK digits with a 6 px light HALO stroke (hollow/outlined look over dark biomes) | opaque warm-white rounded plate behind the whole number group (`drawPlate`, `PLATE_CELLS` plate:1/plate:2/plate:max, exact widths, never stretched), solid INK fill + same-color emboldening stroke |
| Inter-digit gap | explicit `quadH * 0.06` layout gap + wide empty cells | **zero layout gap** — fixed tabular cells (`DIGIT_W = 60`) touch on one continuous plate |
| Digit widths | proportional font figures in fixed cells | fixed tabular cells enforced manually (font's default figures are proportional — measured advance '1' 30.2 px vs '0' 56.3 px at 84 px; canvas 2D cannot select OpenType `tnum`, documented limitation) |
| Fit clamp | `maxQuadH = 8` | `maxQuadH = 16` — at the rig's min zoom (0.55) on the smallest supported viewport the needed quad height is ~3.2 world units at a 28 px target, so supported zoom-out cannot silently clamp below target; `fitClamped` still reports honestly beyond the supported range |
| Atlas | 768×192 | 1024×192 (same texture count, same **one draw call**) |
| Quads per label | chip + digits + leaders | +1 plate quad; `quadsPerLabelCapacity = maxLeaderSegments + 5` |
| Owner chip | shape + icon + color | **unchanged** (atlas chip cells byte-identical before/after — sha256 verified) |
| Plate edge | — | opaque warm gray `#d8cfc0` (a semi-transparent ink edge would read as digit-ink pixels in readback metrics) |

The detached no-camera legacy route is unchanged (tools-only fallback; the real game always attaches camera + viewport via BoardScene).

## Evidence base (immutable production dists, verified sourcemaps)

- **BEFORE dist** `24735a8e8bba4b09a5a7076210237e0a571af6147bb9aa725be238a1dbe37b18` — original `LabelBatch.js` (sha `db4c4508…`, extracted from the verified before-build sourcemap) + final measurement tooling.
- **AFTER dist** `965d9ca4181e1c2d705d342f8c42ae19352cda912e3608f7fb13e8093768ae8d` — redesigned `LabelBatch.js` (sha `68caea76…`) + identical tooling. FortBatch.js/BoardScene.js byte-identical between the two dists.
- Build records: `label-readability-before3-build.json`, `label-readability-after3-build.json` (manifest + per-file sha256 + embedded-source verification).
- True mobile: `agent-browser set device "iPhone 12"` → innerWidth/innerHeight **390×844**, **DPR 3**, touch 5, mobile UA; drawing buffer **585×1266** at medium tier (renderer pixel ratio 1.5 — QualityManager tier cap applied to DPR 3 exactly like the real game), 780×1688 high, 390×844 low.
- Desktop: viewport **1280×800**, DPR 1, drawing buffer 1280×800, non-mobile UA (fresh session).

## Measured results (actual rendered pixels via readRenderTargetPixels, not constants)

### Targeted matrix — 7 levels (1 meadow-light, 5 night-dark, 7 boss-dark, 12 crystal-dark, 30 neon-dark, 100 winter-light, 120 crystal-dark) × 2 viewports × 3 tiers (high/medium/low) × 4 camera actions (default, zoom-orbit, zoom-out, pan) = 84 frames per arm per viewport

| Metric (min across labels per frame, aggregated) | BEFORE mobile | AFTER mobile | BEFORE desktop | AFTER desktop |
|---|---|---|---|---|
| Frames with issues | 84/84 (`digit-under-target`, `inter-digit-layout-gap`) | **0/84** | 84/84 | **0/84** |
| Actual digit cap height | 17 px | **26–27 px** | 17 px | **26–27 px** |
| Inter-digit **layout** gap | 2.4 px | **0.0 px** | 2.4 px | **0.0 px** |
| Ink-to-ink gap (tabular side bearings, reported as data) | 11–15 px | 4–11 px | 11–16 px | 4–11 px |
| Plate band coverage (warm fraction of number band) | 0.06–0.09 | **0.47–0.57** | 0.06–0.09 | **0.48–0.57** |
| Contrast INK vs plate/halo (WCAG, rendered pixels) | 7.9–9.6 (thin halo) | **9.6–10.3** | 7.9–9.5 | **9.6–10.3** |
| Contrast INK vs biome behind (expanded window) | **down to 1.48:1** | see note | **down to 1.56:1** | see note |
| Strict AABB unresolved / outside viewport / outside safe area | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Leader conflicts (label/cross-fort/terminal/leader-leader) | 0 | 0 | 0 | 0 |
| Label draw calls | 1 | 1 | 1 | 1 |
| Max total draw calls | 55 | 55 (unchanged) | 55 | 55 |
| fitClamped frames | 0 | 0 | 0 | 0 |

Note on "contrast vs biome": after the fix the immediate background of every digit is the opaque plate (measured by plate band coverage + INK-vs-plate contrast); the expanded-window metric still samples biome pixels around the plate and is reported for transparency, not as the digit/plate contrast.

### All-level standard matrix — all 120 levels × 4 actions × medium tier, AFTER dist

- Mobile 390×844 (true device emulation): **480/480 frames green** — `label-standard-alllevel-after-mobile.json`
- Desktop 1280×800: **480/480 frames green** — `label-standard-alllevel-after-desktop.json`
- Zero strict/leader/terminal/crossing conflicts, zero outside viewport/safe area, 1 label draw call, dot pixels 39/39 (mobile) and 148/148 (desktop), cap 26–27 px, contrast 9.5–10.4:1, 0 clamped frames.

### Gallery — every owner × {1-digit, 2-digit, MAX} through the real LabelBatch.sync path, light + dark biomes, both viewports (60 label measurements per arm)

- BEFORE: cap 11–18 px (**MAX 11–12 px**), layout gap 2.4 px, plate band 0.07–0.08.
- AFTER: cap **26–31 px for every owner and value including MAX**, layout gap 0, plate band 0.52–0.58, contrast 10.0–10.6:1, owner-color fraction ≥ 0.33 and icon pixels present on every chip, 0 unresolved, 1 draw call.
- Gallery JSONs: `label-readability-final-before-gallery.json`, `label-readability-final-after-gallery.json`. Screenshots: `label-readability-before-*.png` / `label-readability-after-*.png` (gallery + real levels L7/L100/L120, both viewports).
- The gallery is a synthetic 15-label stress case, **not** live gameplay; real-level screenshots and the all-level matrix are the gameplay evidence.

### Owner shape + icon + color preservation

- Atlas chip cell sha256 per owner **identical before/after** (player `797743e366…`, enemy `6c3bfcaa47…`, enemy2 `2628092c14…`, enemy3 `7edb6f00fb…`, neutral `bbe2100218…`) — 5 distinct silhouettes/icons, byte-identical pixels.
- Rendered-pixel evidence per label: owner-color fraction and icon pixel counts in `*_gallery.json` (`chipOwnerColorFractionMin`, `chipIconPixelsMin`).

### Locales NL/FR/DE/EN

- The label atlas is built from digits + the cap label only; no locale strings exist for labels. Real-pixel proof: atlas ImageData sha256 **identical across nl/fr/de/en within each arm** (before `c159a794f38c…`, after `8477700919bd…`), capLabel `MAX` in all four. Claim: labels are locale-independent, verified by pixel hash; no locale-specific label rendering exists to test.

### Workload (measured separately from FPS)

- Warm label sync mean 0.03–0.07 ms (before) vs 0.04–0.06 ms (after); cold sync 1.8–19 ms both arms (first placement + atlas upload).
- Draw calls identical (max 55 total, 1 label call); quads +1 plate per label.
- FPS observed ~62 on this machine in both arms (`measureFps`, rAF-based) — reported separately and **not** used as a workload or device claim.

### Target-size evaluations (evaluation evidence, not feature claims)

- **28 px on small screens:** 30/30 targeted runs honest (0 strict/leader/outside conflicts, cap 30–31 px, contrast 9.9–10.3:1) — `label-target-eval-after.json`. Feasible on the tested set (5 levels × 2 viewports × 3 actions, medium tier); **not** adopted as default and **not** all-level verified.
- **200% mode (48 px):** cap 52–53 px achieved, but L100 @ 390×844 default honestly reports **2 strict unresolved + 1 leader conflict** (product metrics agree) — the strict route reports rather than hides. **200% is not claimed**; canvas labels do not inherit Dynamic Type, and a settings toggle remains a candidate only after layout + real-device tests pass (research doc §3.6).

## Tests

- `npm test`: **393/393 pass** at readability closure (includes new tests: plate painter, readability defaults/target function, atlas plate cells, updated glyph-painter and refit tests). Full-suite animal-test failures observed during the session came from a concurrent animals-owner edit burst (animal-rig/animal-envelope files modified mid-session) and returned to green; no label/fort/camera test failed at any point after the fix.

## Remaining limits (honest)

- **No real-device or child readability testing yet.** Emulated iPhone 12 (DPR 3, touch) is not a physical device; no human/child study was performed. No "child-friendly proven" claim is made from code or screenshots.
- Ink-to-ink gaps of 4–11 px remain for narrow digits (notably '1') — inherent to fixed tabular cells (S5/S6); the continuous plate unifies the group. Reported as data, not hidden.
- `plate-band-coverage-low` warning fires on 24/84 targeted frames (min label band coverage 0.47–0.50 vs the 0.5 tripwire; the band contains digit ink, AA edges, rounded corners and the plate edge). Before/after contrast is 0.06–0.09 → 0.47–0.57.
- Long leader lines on dense zoomed-out mobile levels are a separate association-quality issue — addressed in the precise-anchor work (see `label-precise-handoff.md` update and `label-final2-*` evidence).
- Concurrent repo edits by the animals/spacing owner (animal-rig*, engine.js) flowed into some dists; label-relevant sources (LabelBatch, FortBatch, BoardScene, animal-variants, levels) were verified byte-identical between compared dists via sourcemaps.
