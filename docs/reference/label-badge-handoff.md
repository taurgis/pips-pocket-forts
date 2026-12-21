# Compact-badge WIP handoff (verified facts only)

Status: 2026-12-20. Production `src/game/LabelBatch.js` was restored by parent to the
pre-badge baseline; **do not edit production further**. A fresh agent evaluates the
compact badge in a disposable copy. Everything below was verified by measurement;
provisional items are marked.

## 1. Current production state (verified on disk)

- `src/game/LabelBatch.js`: 0 badge markers; the pre-badge improvements SURVIVED the
  restore: silhouette-top screen anchor (Part A) + `_improvePlacements` (4 markers),
  `anchorCacheKeyFor` (2 markers). `src/game/FortBatch.js`: precise-anchor cache
  intact (5 markers).
- Tests: `node --test tests/label-batch.test.js tests/fort-habitats.test.js` = **65/65
  pass** (verified). Badge-specific test additions were removed (0 "compact badge"
  markers); the Part A + improvement-pass tests survived (5 markers). Parent reports
  full suite 417/417 green.
- No commits were ever made (repo has only the empty initial commit).

## 2. WIP backup (complete)

`/tmp/label-wip-before-baseline-restore/` contains:
- `src/game/LabelBatch.js` — **badge v4 WIP** (32 BADGE/drawBadge markers), incl. Part A
  + improvement pass + precise-anchor hook.
- `src/game/FortBatch.js`, `tests/label-batch.test.js` (with the 3 compact-badge tests),
  `tests/fort-habitats.test.js`.
- `tools/label-proof.geometry.mjs` (adds `--levels-module=`, `--fortbatch-only`,
  `--sim-units=`), `tools/label-proof.improve-ab.mjs`,
  `tools/label-proof.build.mixed.mjs` (disposable build with resolveId shim plugin).
- `campaign-mixed-label-proof-v1.js` + `levels-mixed-shim-v1.js` (frozen campaign copy).
The same tools also still exist in repo `tools/` (untouched by the restore).

## 3. Badge v4 design (as backed up)

One atlas quad per label replaces chip+plate; digit quads unchanged (60u tabular cells,
INK #173f45 on HALO #fffaf0, cap fraction 0.56, zero layout gap). Atlas 2048×384
(existing cell coords untouched; 15 badge cells at y=192/288). Widths owner-independent:
`BADGE_PAD_X*2 + BADGE_ICON_W + digits` = **120/180/276u** (TILE_H=96 basis) vs old
148.8/208.8/304.8u (−19%/−14%/−9%). `BADGE_H = TILE_H` (96u, full height).
Owner encoding: shape on the LEFT end only (pill=semicircle r=h/2, tag=left chevron
depth 14u, square=r5 corners, hex=left bevel depth 30u, cloud=6 scallops r=8u on
baseline x=8u), right end uniform rounded r=14u; outer edge PLATE_BORDER #d8cfc0 3u;
owner colour ONLY on the icon disc (cx=30u, r=18u, spans 12..48u; digits start at 54u).
Why: shaped RIGHT ends exposed biome inside digit rects (band coverage 0.56→0.32);
saturated-colour outlines over dark biomes can pass the proof ink classifier
(r<110,g<130,b<140) and pollute cap/warm metrics. Left-end shapes + disc-only colour
keep all colour/shape AA blending with warm plate or clear of digit rects.

## 4. Verified browser evidence (immutable dists, agent-browser)

- **mixed2** (badge v4, frozen campaign v1, dist
  `41aadd4935b944d8c660c4d46c0a8efb4fcb250134c241ab01a6c48f37ba8ec9`, true mobile
  390×844 DPR3, medium tier, precise anchors ON, levels 1,6,30,60,90,120 × 4 actions =
  24 frames, `docs/reference/label-mixed2-targeted-mobile.json`):
  green=true, **issueFrames=0, warningFrames=0**, strictLabelUnresolved=0,
  leaderLabel/CrossFort/Terminal conflicts=0, leaderLeaderCrossings=0,
  productProofMismatch=0, minDigitPx=**25**, capMax=**27–28** (no inflation),
  plateBandCoverageMin=**0.537–0.639**, contrastInkVsWarm=**9.9–10.4:1**,
  maxLabelCalls=**1**, leaders=**0 on every default frame sampled** (L1 0/4, L6 0/6,
  L30 0/5, L60 0/5, L90 0/6), 33 leaders over all 24 frames (zoom-out/pan/orbit),
  mean 48.2px, max 144.2px. chipOwnerColorFractionMin 0.07–0.13 (disc-only; reported
  data, no gate). **PROVISIONAL** (see §6).
- mixed1 (badge v3, same campaign, dist `8110c78f…`): warningFrames 20/24,
  band 0.32–0.59, capMax up to 36 — evidence of the right-end-shape problem that v4
  fixed. Superseded; kept for the record.
- Old dense campaign, pre-badge baseline with Part A + improvement + precise
  (`label-final3-targeted-precise-mobile.json`, dist `4c921f47…`): green, 0 issues,
  minDigitPx 26, 1 draw call, leaders 134/20 frames, mean 71.5px.
- Desktop (1280×800) browser runs for the badge were **not yet done** (remaining work).

## 5. Node real-route sims (BoardScene real fit; NOT browser proof)

- Frozen mixed campaign, badge widths 120/180/276u (= v4 widths; painting does not
  affect placement), `docs/reference/label-geometry-mixed-badge3-realroute.json`:
  mobile/default **90.6% natural-feasible, leaders 67/693 = 9.7%**, mean 37.1px,
  max 112.9px; desktop/default **75.6% feasible, leaders 175/693 = 25.3%**, mean 51.4px,
  max 177.4px; mobile/zoom-out 33.5% feasible; desktop/zoom-out 51.4%.
  693 labels = sum of towers (4×4 + 5×19 + 6×97).
- Old dense campaign at v1 widths 116/176/272u (NOT v4 widths — do not quote as v4):
  `docs/reference/label-geometry-badge-real-route.json`: mobile/default 63.1% feasible,
  42.4% leaders; desktop/default 54.3% / 47%.
- Part A root cause (pre-fix): `docs/reference/label-geometry.json` — own-fort obstacle
  binding 16/16 labels on the L7+L120 sample (tilted-camera AABB far-top corner projects
  7–16px above the anchor point; fixed 0.15-world clearance cannot clear it). After
  Part A: own=0 everywhere (fortbatch-only all-level run).

## 6. Campaign freeze + provisional status

- Frozen copy: `/tmp/cadet-analysis/frozen/campaign-mixed-label-proof-v1.js`
  (module sha256 `9ae4113f5243cdd2dcdf371f8f5bd5aaf2cce4cc2c7cff649302d7871df02ef2`),
  shim `/tmp/cadet-analysis/frozen/levels-mixed-shim-v1.js`; copies also in the WIP
  backup. Record: `docs/reference/label-mixed-campaign-freeze-v1.json` (per-level
  towers/links sha256 + aggregate `dc35be4c8d47053e6d21200a4e7b5359817c912c1ecf3ab4925fca55bc518ac1`,
  120 levels, tower histogram {4:4, 5:19, 6:97}).
- **All mixed-campaign label results are PROVISIONAL**: the spacing owner is correcting
  lane/gate tables and runtime formulas; layout-only corrections change gates/roads and
  therefore label obstacles/leaders. Rerun final label evidence on the corrected atomic
  module before acceptance. Production levels were never edited.

## 7. Rerun procedure (disposable copy)

1. Apply the backed-up `src/game/LabelBatch.js` (+ badge tests) in the disposable copy.
2. Node sim: `node tools/label-proof.geometry.mjs --levels-module=<corrected-module>`
   (real BoardScene route; add `--fortbatch-only` only while BoardScene is unbuildable).
3. Browser: `LABEL_PROOF_OUT=/tmp/<dist> LABEL_PROOF_LEVELS_SHIM=<shim-pointing-at-corrected-module>
   node tools/label-proof.build.mixed.mjs`, verify with `tools/label-proof.verify.mjs`,
   serve statically, then `tools/label-proof.matrix.mjs` with `LABEL_PROOF_MANIFEST=<dist
   hash>`, `LABEL_PROOF_READABILITY=1`, `LABEL_PROOF_FORT_PRECISE=1`, viewports 390x844
   (agent-browser `set device "iPhone 12"`) and 1280x800 (`set viewport 1280 800`),
   targeted levels first, then all 120 (`LABEL_PROOF_LEVELS=all`, `LABEL_PROOF_CHUNK=5`).
4. Freeze the corrected module the same way (module sha + per-level towers/links hashes)
   and record the new dist hash before quoting any numbers.

## 8. Known limits (honest)

- Zoom-out remains density-bound (labels are screen-space constant-size by design while
  fort spacing shrinks with zoom): mixed sim 33.5% (mobile) / 51.4% (desktop) feasible
  at zoom 0.55. Physical reason: min label width ~54px vs fort spacing ~38–46px at min
  zoom on mobile.
- Owner colour area is smaller than the legacy chip (disc-only; fraction 0.07–0.13
  reported, no gate). Shape+icon+color all preserved; icon at legacy absolute radius.
- `meshHullAnchors=0` on mobile targeted runs (precise anchors do not change mobile
  selections; alternates are safeBounds) — do not claim precise anchoring solved mobile.
- interDigitGapPxMax ≈ 11px is ink-to-ink typographic side bearing; layout gap is 0
  (asserted). Reported, not hidden.
- `plate-band-coverage-low` is a soft warning (<0.5 warm share in the digit band); with
  badge v4 on the frozen mixed campaign it was 0/24 frames, but bold-digit ink share
  can still trip it on dense old-campaign frames (final3 baseline: 9/20).
