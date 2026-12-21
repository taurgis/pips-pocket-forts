# Evidence index — measured results and curation map

**Date:** 2026-12-20 · **Scope:** `docs/reference/` · **Verify:** `node tools/reference-curation.mjs`

This index is the compact, committed summary of the measurement evidence behind
**Pip's Pocket Forts**. It captures the important measured results, links to the
committed reports/metrics/curated visuals, and lists which raw matrices, traces
and screenshot dumps stay local-only (gitignored) with the exact reproduction
command for each class. No evidence was deleted or overwritten to produce this
curation; only `.gitignore` rules and new index files were added.

## Policy in four rules

1. **Committed:** readable reports (`.md`), compact metrics (aggregated JSON),
   immutable-build hash records, viewport/DPR evidence, manifests, and curated
   reference visuals (SVG + selected PNG/WAV).
2. **Local-only (gitignored):** reproducible raw per-frame matrices, traces and
   screenshot dumps. They remain on this machine and are regenerated with the
   tools listed below.
3. **A gitignored raw file is not evidence on its own.** Every claim must be
   readable in a committed report or compact metrics file. Reports may *name*
   local-only raw files as their machine-readable source (established pattern,
   e.g. `label-screen-report.md`); the results themselves live in the report.
4. **Browser claims require an immutable production `dist`** (no dev-HMR build).
   Draw calls are workload counters, never FPS measurements.

## Budget (point-in-time; re-measure with the script)

Measured 2026-12-20 ~23:05 local (UTC+1) via `git ls-files` (nothing staged, nothing deleted):

| | Files | Bytes |
|---|---:|---:|
| On disk in `docs/reference/` | ~1,252 | ~380 MB |
| **Would be committed** | ~439 | **~57 MB** |
| Stays ignored (local-only raw) | ~813 | ~322 MB |

Before curation the would-commit set was ~174 MB / 640 files in `docs/reference`
(whole repo ~178 MB / 833 files); after curation the whole repo would commit is
~61 MB / 635 files (of which ~4 MB is source/tests/tools outside `docs/reference`).
Active proof sessions were still writing during curation (three new ~1.6 MB
`label-geometry*` matrices appeared mid-measurement), so exact counts drift;
`node tools/reference-curation.mjs` always reports the current numbers and exits
non-zero if any required keep-file is missing or ignored.

## Measured results by area

| Area | Key measured result | Committed report | Committed compact metrics | Curated visuals | Local-only raw (reproduce) |
|---|---|---|---|---|---|
| Label readability (P0) | Targeted matrix: frames with issues **84/84 → 0/84** per arm/viewport; digit cap **17 → 26–27 px**; inter-digit layout gap **2.4 → 0 px**; contrast **7.9–9.6 → 9.6–10.3:1**; all-level **480/480 frames green** on mobile 390×844 and desktop 1280×800; gallery cap **26–31 px** for every owner incl. MAX; **1 label draw call**, max 55 total unchanged | [label-readability-report.md](label-readability-report.md) | `label-final-all-levels.json` (aggregate `badCount: 0`), `label-readability-final-before/after-gallery.json`, `label-readability-before-meta.json`, `label-target-eval-after.json`, `label-readability-*-build.json` | `label-readability-before-*.png` / `label-readability-after-*.png` (v1 set, both viewports) | `label-standard-alllevel-after-*.json`, `label-readability-{before,before-v2,final-before,final-after,after-v2}-{desktop,mobile}.json` → `tools/label-proof.readability.mjs` |
| Label leaders & precise anchors (v8) | Standard route **3 × 960/960 frames green** (high/medium/low; 120 levels × 2 viewports × 4 actions); **32/32** high+PostFX targeted; **40/40** precise-anchor targeted; 7 standard-union dots **9.16–48.31 px outside** the combined hull → precise dots **0–1.14e-13 px** on their own component hull; pixel-diffs **byte-identical** (`changedPixels: 0`) for after vs standard/independent | [label-screen-report.md](label-screen-report.md), [label-precise-handoff.md](label-precise-handoff.md) | `label-leader-summary.json`, `label-leader-pixel-diffs.json`, `label-precise-mesh-validation.json`, `label-leader-source-comparison.json`, `label-leader-final-build.json` | `label-leader-l*-*.png` (set named by the report) | `label-leader-final-{high,medium,low}.json`, `label-leader-*-all.json`, `label-leader-medium-pre-repair.json`, `label-leader-precise-targeted.json`, `label-leader-{final-}postfx.json`, `label-leader-screenshots.json`, `label-precise-screenshots.json` → `tools/label-proof.matrix.mjs` / `tools/label-proof.capture.mjs` |
| Label camera integration | **28 configs, 0 errors**; 16 CSS px digit target holds under resize/orbit/zoom via the live camera/viewport hook | [../research/label-camera-integration.md](../research/label-camera-integration.md) | `label-camera-metrics.json`, `label-camera-all-levels.json` | `label-camera-*.png` (6) | — |
| Animal vibration | Two **confirmed** root causes (convoy shared-state identity; 120 Hz zero-tick speed-sample oscillation) with fixes in `src/game/animal-motion.js`; **86/100** complete run records byte-identical before/after, all **14 changes at 120 Hz**, **no 30/60 Hz run changed**; 60 Hz fox screenshots before/after **byte-identical** | [../research/animal-vibration-fix.md](../research/animal-vibration-fix.md) | `animal-vibration-metrics.json`, `animal-open-points-metrics.json`, `animal-open-points-{before,after}-metrics.json`, `vibration-*-1280x800/390x844.json` run records | designated `vibration-*.png` set (see `evidenceFiles` in the metrics JSON), `browser-high-refresh-*-fox-trace.json` | superseded vibration screenshot iterations → `tools/vibration-probe.html` + `tools/vibration-evidence-compact.mjs` |
| Animal open points / traces | Curated trace compaction: all retained tick/progress routes + lifecycle frames + every 12th zero-tick sample kept; full part-arrays deliberately omitted (**3.6 MB instead of 30 MB**); before/after traces are **not frame-aligned** (different tool revisions) | [../research/animal-vibration-fix.md](../research/animal-vibration-fix.md) | `animal-open-points-traces.json` (curated), `animal-open-points-metrics.json` | — | full un-compacted traces → `tools/animation-open-points.mjs --traces-out /tmp/...` |
| Animal spacing | Dataset hashes pinned: dynamic/static/balance `396f3d65`, fullscale `40358a33`, envelope `db460d69`, bands `db710ad3`; superseded hashes listed with reasons; raw inputs hashed in the manifest (45.9 MB fullscale + 13.1 MB dynamic in `/tmp`) | [../research/animal-spacing-analysis.md](../research/animal-spacing-analysis.md) | `animal-spacing-evidence-manifest.json`, `animal-spacing-metrics.json`, `animal-spacing-fullscale-layout.json`, `animal-spacing-balance-alternatives.json` | — | raw `/tmp` inputs → `tools/spacing-fullscale-layout.mjs`, `tools/spacing-metrics.mjs`, `tools/spacing-balance-alternatives.mjs`, `tools/spacing-evidence-compact.mjs` |
| Animal proportions | Per-species geometry + `sourceHashes`/`datasetHash`/`bandsHash` recorded for before/after; scale-sweep limitations documented in-file | [../research/animal-animation.md](../research/animal-animation.md) | `animal-proportion-before.json`, `animal-proportion-after.json` | — | `animal-proportion-*-browser/` (per-scenario JSON+PNG traces) → `tools/proportion-browser-run.mjs` |
| Fort flicker (FortBatch A/B) | Controlled static road max temporal std **40.59–81.14 → 3.19–6.55** (selection on) and **24.38–59.92 → 0.36–4.85** (selection off); **0 %** of road/overlay mask pixels with std > 12 in all eight after records; production all-on **not** flicker-free (L102 road max **61.10 → 61.95**, honestly reported); immutable dists verified (`integrity.json` pass, executables byte-identical) | [fort-flicker-report.md](fort-flicker-report.md), [fort-flicker/metrics.md](fort-flicker/metrics.md) | `fort-flicker/integrity.json`, `fort-flicker/build-comparison.json`, `fort-flicker/cadet-clearance-metrics.json`, per-condition `summary.md` | `fort-flicker/visual/*.png` (5) | `fort-flicker/*/result.json`, `*/shots/`, `*/scenarios/` → `tools/fort-flicker-build.mjs` + `tools/fort-flicker-run.mjs` (+ `fort-flicker-verify.mjs` after regenerating) |
| Path overlay A/B (historical PathBatch round) | Overlay end **0.819–0.898** (on the platform, top radius 0.91) **→ 1.077–1.118** (outside base rim, contract inset 1.06); platform pixels **26–91 → 0–27**; with fort animations removed, line-pixel temporal std **≤ 0.51 max** in both arms | [path-ab-proof.md](path-ab-proof.md) | `path-ab/summary.md`, `path-ab/mobile/summary.md`, `path-ab/result.json` | — | `path-ab/shots/`, `path-ab/mobile/shots/`, `path-ab/ablations/*/shots/` → `tools/path-ab-proof.mjs` |
| Render interpolation | Phase 1 implemented and green (**25/25** tests); fixed-timestep presentation measured at 30/60/120/144 Hz; **phase 2 live integration pending** (separate owner) — not claimed as live-fixed | [render-interpolation-measurements.md](render-interpolation-measurements.md) | — | — | deterministic frame series → `tests/render-interpolation.test.js` |
| Audio mix | Music bed measured **−38.6…−42.1 LUFS** before tuning → retuned into the documented band (`MUSIC_LEVELS` 0.32/0.24/0.36 → 1.9/1.75/1.9, `SFX_BUS_GAIN` 0.9 → 3.2); speech target **−16 LUFS ± 1 LU**, true peak **≤ −1 dBTP**; all machine checks true | [audio-proof.md](audio-proof.md) | `audio-metrics.json`, `audio-proof-result.json`, `audio-dist-sha256.txt` | `audio-renders/` (8 WAV excerpts + 1 WebM live record) | — |
| Performance / PostFX | Bloom bypass **pixel-identical** (0 of 513,785 pixels changed, same raw-pixel SHA-256); **57 → 44 draw calls**, 19,409 → 19,396 triangles, textures **19 → 8**; particle low tier **32 weather + 4 effects → 24 + 12** (active effects 4 → 12, dropped 352 → 328) | [../research/performance-postfx.md](../research/performance-postfx.md) | `performance-allocation-{before,after,comparison}.json` | `performance-*.png` (set named by the report) | unreferenced `performance-rain-*.png` → `tools/particle-budget-ab.mjs` |
| Campaign balance | Oracle default **624/720 W → 720/720 W** (0 L · 0 S · 0 slow); seeds 3/10/20/30 all-win (**21,600/21,600** at seeds 30); bot-proxy evidence only — not human fun | [../research/campaign-balance-final.md](../research/campaign-balance-final.md) | `campaign-balance-final.json` | — | full matrices → `tools/verify-levels.mjs` |
| CLI parity | Player-only script replay is the default; `--allow-script-owners` tapes are labeled DEBUG and can never serve as `--expect` winner proof | [cli-parity-flags.md](cli-parity-flags.md) | — | — | — |
| Biome worlds | **7 worlds** implemented, **33/33** biome tests, browser-verified on immutable dists at 1280×800 + 390×844; dark-world readability rework with per-shot manifest | [../research/biome-worlds.md](../research/biome-worlds.md) | `biome-worlds/manifest.json`, `biome-worlds/particle-budget-check.json` | `biome-worlds/*.png` (63, manifest-logged) | — |

## Evidence that must remain committed (keep-set)

`tools/reference-curation.mjs` enforces this list and exits non-zero if any entry
is missing or ignored:

- **Immutable-build hashes:** all `label-*-build.json` (13 files), `audio-dist-sha256.txt`,
  `fort-flicker/build-comparison.json`, `fort-flicker/integrity.json`,
  `label-leader-summary.json` (manifest hash + source verification).
- **Viewport/DPR evidence:** `anatomy-camera-{desktop-1280x800,mobile-390x844}-level1.json`
  (fetched at runtime by `tools/live-anatomy-runtime.js`), `label-final-dpr2.json`,
  `label-final-safe-insets.json`, plus the `environment` blocks inside the kept metrics.
- **Manifests:** `animal-spacing-evidence-manifest.json` (raw-input sha256 + reproduction),
  `biome-worlds/manifest.json`.
- **Compact metrics:** the per-area JSONs listed in the table above.
- **Reports:** all `.md` under `docs/reference/` and `docs/research/`.
- **Tool inputs:** `vibration-before/after-desktop.json` + `vibration-before/after-mobile.json`
  (legacy viewports) stay unignored because `tools/vibration-evidence-compact.mjs`
  reads two of them as input for its superseded-evidence record.

## Local-only raw evidence (gitignored) and reproduction

| Class | Examples | Approx. bytes | Reproduce with |
|---|---|---:|---|
| Label per-frame browser matrices | `label-final2-alllevel-*.json`, `label-standard-alllevel-*.json`, `label-final2/3-targeted-*.json`, `label-leader-precise-targeted.json`, `label-leader-{final-}postfx.json`, `label-improve-ab.json`, `label-leader-final-*.json`, `label-leader-*-all.json` | ~95 MB | `tools/label-proof.build.mjs` + `tools/label-proof.matrix.mjs` (immutable dist + `AGENT_BROWSER_SESSION`/`LABEL_PROOF_URL`) |
| Label readability matrices | `label-readability-{before,before-v2,final-before,final-after,after-v2}-{desktop,mobile}.json`, superseded `*-gallery.json` | ~29 MB | `tools/label-proof.readability.mjs` |
| Label capture/smoke dumps | `label-leader-screenshots.json`, `label-precise-screenshots.json`, `label-precise-smoke.json`, `label-final-screenshots.json`, `label-final2-shots.json` | ~2.8 MB | `tools/label-proof.capture.mjs` |
| Redundant label screenshot dumps | `label-screen-*.png`, `label-final-*.png` (byte-identical pairs), `label-proof-*.png` | ~3.5 MB | same capture tools |
| Superseded readability screenshot generations | `label-readability-*-v2-*.png`, `label-readability-final-precise-*.png` | ~9.4 MB | `tools/label-proof.readability.mjs` |
| Animal proportion browser traces | `animal-proportion-before-browser/`, `animal-proportion-after-browser/` | ~28 MB | `tools/proportion-browser-run.mjs` |
| Fort-flicker raw dumps | `fort-flicker/*/result.json`, `*/shots/`, `*/scenarios/` | ~114 MB | `tools/fort-flicker-build.mjs` + `tools/fort-flicker-run.mjs` |
| Path-ab shot dumps | `path-ab/shots/`, `path-ab/mobile/shots/`, `path-ab/ablations/*/shots/` | ~28 MB | `tools/path-ab-proof.mjs` |
| Superseded vibration iterations | 12 non-designated `vibration-*.png` | ~2 MB | `tools/vibration-probe.html` + `tools/vibration-evidence-compact.mjs` |
| Unreferenced performance shots | `performance-rain-baseline/after-390x844.png` | ~0.3 MB | `tools/particle-budget-ab.mjs` |

## Honest limitations (consolidated from the reports)

- **No physical device testing:** mobile evidence is CDP emulation (390×844 CSS viewport,
  DPR 2 or 3 depending on the run), not a physical iPhone; no physical 120/144 Hz display.
- **No FPS claims anywhere.** Draw calls/triangles are workload counters; `gl.readPixels`
  stalls the GPU pipeline; rAF samples are vsync-bound.
- **No human or child study:** readability, fun and child-friendliness are bot-proxy and
  pixel-metric evidence only.
- **Render interpolation phase 2** (live `main.js`/`BoardScene`/`CadetBatch` integration)
  is pending; phase 1 is module + tests only.
- **Respawn/arrival visible lifecycle pop** remains an open visual question; same-pid
  metrics do not prove its absence.
- **Production all-on scene still shows measurable time-driven variance** (fort-flicker
  report); no universal flicker-free claim is made.
- **200 % label mode is not claimed**: L100 @ 390×844 honestly reports 2 strict
  unresolved + 1 leader conflict.
- **Audio evidence is sample/meter-level only**; no perceptual or real-device listening claims.
- **`label-screen-report.md` (v8) recorded 345/353 `npm test`** with 8 out-of-scope level
  failures at that time; the readability closure later recorded 393/393. Both statements
  are kept as written, with their timestamps.
- **Pre-existing broken references** (not caused by this curation): `character-glowup-before-after.svg`,
  `biome-worlds.svg`, `label-leader-matrix.json` and `label-leader-repro-medium.json` are
  named in docs but do not exist on disk.

## Curation decisions and open questions

1. **`animal-proportion-*-browser/` (28 MB) is ignored** although a test comment
   (`tests/animal-anatomy.test.js`) points at it and the after-arm was written minutes
   before curation. The compact `animal-proportion-before/after.json` stays committed.
   *Open:* keep selected multi-angle PNGs? Restore by deleting two `.gitignore` lines.
2. **Label-readability screenshots:** the report-referenced **v1 before/after set**
   (20 PNGs, ~7 MB) is committed; the **v2** and **final-precise** generations
   (~9.4 MB) are ignored as superseded. *Open:* if the latest visual state
   (final-precise) should be committed instead, swap the patterns in `.gitignore`.
3. **Reports naming local-only raw files:** 10 markdown link targets resolve to ignored
   raw matrices (5 pre-existing, 5 added by this curation) — see the script output.
   Their results live in the committed reports/compact metrics. *Open:* repoint those
   report references at the compact counterparts (not done: reports are active evidence).
4. **`path-ab/result.json` + `scenarios/` (~1 MB) stay committed** while
   `fort-flicker/*/result.json` (7 MB) is ignored: every fort-flicker condition has an
   auto-generated `summary.md`, the path-ab ablation arms do not. *Open:* unify.
5. **Legacy vibration JSONs** (4 × ~295 KB) stay unignored because
   `tools/vibration-evidence-compact.mjs` reads two as input. *Open:* the two
   not-read `after` files could be ignored (~590 KB).
6. **`biome-worlds/` (8.9 MB, 63 PNGs)** is committed whole as the manifest-logged
   curated set referenced by `biome-worlds.md`; it contains byte-identical before/after
   pairs (that identity is itself a finding). *Open:* trim duplicate pairs if desired.
7. **`mobile-framing/` (1.7 MB)** is committed as a curated viewport-framing set
   although no markdown references it. *Open:* keep or ignore.
8. **Active-session note:** label proof files were still being written during this
   curation (e.g. `label-geometry*.json`, `label-final3-*`, `label-improve-ab.json`).
   New files matching the ignored families are ignored automatically; new small files
   stay committed. **Three new raw per-frame geometry matrices appeared minutes before
   this index was written and are deliberately left unignored pending the active label
   owner:** `label-geometry-sim.json`, `label-geometry-sim-badge44.json`,
   `label-geometry-after-anchor-fb.json` (~1.6 MB each, mode
   `fortbatch-only-approximate-camera`, 120-level per-frame sweeps from
   `tools/label-proof.geometry.mjs`). If they should be local-only, add:
   `docs/reference/label-geometry-sim*.json` and `docs/reference/label-geometry-after-*.json`
   (the small targeted `label-geometry.json`, 29 KB, stays committed).
   Re-run `node tools/reference-curation.mjs` for current numbers before committing.
9. **`.thinkrail/`** is now explicitly ignored (it was only self-ignored via a nested
   `.gitignore`); it is agent session context, not research evidence.
