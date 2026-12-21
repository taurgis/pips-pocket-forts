# Character & Fort Readability Glow-Up — Mobile Audit

Part of the [research index](../research.md) (proposed addition — this audit writes only this file). Marking: **[S#]** = sourced external fact (registry IDs) · **[M]** = measured in this audit from the reference screenshots (pixel sampling with PIL/ImageMagick — **not** browser runtime measurements) · **[Code]** = fact derived from the source files listed below · **[Rec]** = recommendation.

**Audit target:** a 7-year-old on a phone (390×844 class, @3x) — charming, clearly readable little marching characters ("ventjes"), tactile toy forts, vibrant but not washed-out graphics, stable mobile frame rate ([child-ux.md](child-ux.md), [visual-3d.md](visual-3d.md)).

> **Honesty note.** No browser session was run for this audit. FPS, `renderer.info` draw calls/triangles and real-device thermals were **not** measured. Every runtime figure below is a **code-derived estimate** marked [Code]; every pixel figure is a **measurement of the two reference PNGs** marked [M]. The baseline in [visual-3d.md](visual-3d.md) ("~31–38 draw calls, 17–22k triangles, 60fps in desktop Chrome") is that doc's own claim, not re-verified here.

**Files inspected:** `docs/reference/desktop-glowup-v2.png` (1440×900) and `docs/reference/mobile-glowup.png` (1170×2532 = 390×844 CSS @3x) — both menu/landing mode · `src/render/animals/CadetBatch.js`, `FortBatch.js`, `BoardScene.js`, `PathBatch.js`, `palette.js`, `Effects.js` · `src/render/PostFX.js`, `Engine.js`, `QualityManager.js`, `procedural.js` (troop labels) · `docs/research/visual-3d.md`, `child-ux.md`, `performance.md` · `docs/visual-direction.md` §8.

---

## 1. Visual issues found in the screenshots

### 1.1 Washed-out contrast — the dominant problem [M][Code]

The whole board renders as high-luminance, low-saturation pastel. Median-cut clustering of the board regions:

| Region | Dominant rendered clusters | Saturation | Luminance |
|---|---|---|---|
| Desktop board [M] | `#d0e0db` (20.5% of pixels), `#cbe5c9` (10.5%), `#e4e7df` (9.3%) | 0.03–0.12 | 0.72–0.79 |
| Mobile board [M] | `#c7e2c5` (16.4%), `#c7e6db`, `#c0e5d9`, `#cfe8dd` | 0.07–0.16 | 0.71–0.79 |

Palette vs. rendered (same hue families) [M]:

| Element | Palette [Code] | Rendered mobile [M] | Rendered desktop [M] |
|---|---|---|---|
| Grass | `#83cfa0` sat 0.37, lum 0.52 | `#c7e2c5` sat **0.13**, lum 0.71 | `#cbe5c9` sat **0.12**, lum 0.73 |
| Player cyan | `#19b8d0` sat 0.88 | `#57bed1` sat 0.58 | `#a4dadd` sat **0.26** |
| Enemy coral | `#ff6f61` sat 0.62, lum 0.34 | `#fba798` sat 0.39, lum 0.50 | `#fbb49c` lum 0.56 |

Rendered contrast against grass [M] (WCAG relative-luminance formula; 3:1 is the WCAG 1.4.11 non-text reference [S26]):

| Pair | Mobile | Desktop |
|---|---|---|
| Player roof vs grass | **1.56:1** | **1.14:1** |
| Enemy roof vs grass | **1.36:1** | **1.29:1** |
| Neutral roof vs grass | **1.45:1** | ~1.1–1.3:1 |
| Path vs grass | ~1.3:1 | ~1.2:1 |

Causes in code [Code]: `Engine.js:12-17` boots `ACESFilmicToneMapping` with `toneMappingExposure = 1.12`; `BoardScene.setupLights()` stacks **hemisphere 2.15 + sun 3.1 + fill 0.75** — a very hot key that pushes every material into ACES's desaturating highlight roll-off. `PostFX.js` adds bloom (strength 0.17, threshold 0.9) and a grade pass with only **saturation 1.07 / contrast 1.025**. The desktop reference looks more washed than mobile — consistent with the high-tier composer (bloom + ACES) vs. the mobile direct-render path, but that A/B was **not** measured; treat as inference.

Why it matters [Rec]: a 7-year-old reads game state from shape and color at arm's length ([child-ux.md](child-ux.md) §3). At 1.1–1.6:1, owner roofs, neutral forts and paths all blur into the grass; the only elements that pop are the **trees** (rendered saturation 0.28–0.37 [M]) — the visual hierarchy is inverted: decor outshines the gameplay pieces (§1.8).

### 1.2 Cadets are tiny specks [M][Code]

- Mobile [M]: a marching cadet measures ≈ **12×21 px @3x ≈ 4×7 CSS px** (dark-red helmet core alone: 3×16 px @3x). Desktop [M]: ≈ 20 px tall on a 1440×900 canvas.
- The cadet sits **on** the owner-colored stream and measures only ~1.3:1 against it [M]; the skin-tone head `#fff0d2` [Code] is nearly the same value as the cream path, so the head disappears and the cadet reads as "helmet dot + body dot".
- Code [Code]: `CadetBatch` builds body capsule r=0.075/len=0.13, head sphere r=0.082, helmet cone r=0.105/h=0.09 at world y 0.38/0.59/0.70 on a 10.5×14.5 (portrait) board — small world geometry, further shrunk by the menu camera fit (§1.9).

Why it matters [Rec]: the marching "ventjes" are the game's charm and its move-feedback. At ~7 CSS px they cannot be recognized as characters, let alone counted or owned.

### 1.3 Troop labels: too small, occluding, and color-only [M][Code]

- Mobile [M]: label pill ≈ **23×17 CSS px**; the troop digit ≈ **8.7 CSS px tall** — about half the project's own 16px absolute minimum for text ([child-ux.md](child-ux.md) §3 [Rec]). The owner symbol under the digit (25px font on the 256×160 canvas [Code]) renders as a **~2–3 CSS px dot** — unreadable, so ownership is effectively **color-only**.
- The pill is ≈ **56% of the fort roof width** (roof ≈ 41 CSS px [M]) — labels visually dominate the forts they annotate.
- Occlusion [M]: labels overlap their own flag/pole (the pole visibly runs into the pill), neighboring forts' roofs, and trees. Code cause [Code]: sprites use `depthTest: false, renderOrder: 20` and sit at `roofY + 1.65` while the flag spans ~`roofY+0.92…1.27` — the label bottom (~`roofY+1.07`) geometrically overlaps the flag top; with depthTest off, labels also draw **through** forts and trees behind them.
- Cost [Code]: each label is an individual `THREE.Sprite` with its own 256×160 `CanvasTexture` → **1 draw call + 1 texture per fort** (6 in the screenshots, up to `maxForts = 16+`). This is the low-tier budget risk in §2.

### 1.4 Balloon overlaps the HUD / touch targets on mobile [M][Code]

- Mobile [M]: balloon bbox (900,1130)–(1059,1228) @3x overlaps the navy "Uitleg" button bbox (850,1100)–(1109,1166) @3x — roughly the top ~12 CSS px of the balloon sits **under the button** (visually confirmed: the balloon hangs tucked beneath the button's bottom edge, between "Speel nu" and "Uitleg").
- Code [Code]: balloon parked at `(worldWidth·0.5, 4.8, −worldDepth·0.45)` with ±1.1 lateral drift, while `fitCamera()` frames a box only up to `max.y = 4.6` — the balloon lives **outside** the framed region and drifts into DOM HUD space. This violates the project's own rules: "never overlaps touch targets or the HUD" ([visual-3d.md](visual-3d.md) §5) and safe-area/touch-target guidance ([child-ux.md](child-ux.md) §1, §6).

### 1.5 Outline hulls render as dashed "stitching" [M][Code]

Zoomed crops show every fort's roof rim and body sides outlined by a **dotted/dashed dark line** with vertical "stitches" hanging down the body — not a clean storybook ink line. Code cause [Code]: `FortBatch` outlines are **scale-based** `BackSide` hulls (body ×1.035–1.045, roof ×1.06–1.065) on low-poly geometry (8-segment roof cone, 24-segment body cylinder with 8 merlon boxes); the hull only pokes through at scattered vertices/edges. [visual-3d.md](visual-3d.md) §1 already recommends the normal-offset, constant-screen-thickness hull trick [S19] — it is not what the code does.

### 1.6 Owner encoding is effectively color-only in 3D [Code][M]

`child-ux.md` §4 [Rec] requires color **+ shape + icon**: round helmets + star flags (player) vs spiky helmets + stripe pennants (enemy), differing merlon styles. The code [Code] gives every owner the **same** flag geometry, merlons, cadet capsule and cone helmet; only roof/ring/label **color** and the unreadable ~2–3px label symbol differ (§1.3). Computed colorblind check (Machado 2009 severity-1.0 matrices [S27], my own calculation on palette values [Code]):

| Check | Normal vision | Deuteranopia | Protanopia |
|---|---|---|---|
| Player vs enemy (luminance contrast) | **1.14:1** | 4.11:1 | **1.72:1** |
| Enemy vs Sunny crew | — | **1.23:1** (near-identical) | 2.36:1 |
| Sunny `#f6c94c` vs grass | 1.17:1 | 2.09:1 | **1.04:1 (invisible)** |
| Player vs Berry crew | — | 2.22:1 | **1.38:1** |

Even with perfect rendering, the palette separates owners mostly by **hue**, not luminance — fragile for kids and for colorblind users (WCAG 1.4.1 Use of Color, flagged pending verification in [child-ux.md](child-ux.md) §4).

### 1.7 Neutral forts, paths and base platforms blend into the grass [M]

Neutral grey-green roofs (`#82968f` palette [Code] → `#b0b9b1` rendered [M]) measure ~1.45:1 vs grass; cream paths ~1.2–1.3:1; the near-white fort base platforms blend into the cream paths. The dark door (`#173f45`) is currently the most readable fort feature — worth keeping and extending (§3, P1-6).

### 1.8 Visual hierarchy inverted [M]

Trees (bright `#78c70a`/`#55b988` crowns [Code], rendered saturation 0.28–0.37 [M]) are the highest-contrast objects on the board; forts, cadets and paths — the things a child must read — are the lowest. Decor should sit *behind* gameplay pieces in contrast, not ahead of them.

### 1.9 Board small on phone portrait [M][Code]

Mobile [M]: the island spans ~77% of screen width but only ~24% of screen height in menu mode, with large empty mint areas above/below. Code [Code]: `fitCamera()` uses padding 1.22 (menu) / 1.17 (play) and frames a box up to `max.y = 4.6` — mostly empty sky — which shrinks the board; portrait world is 10.5×14.5.

### 1.10 Reduced-motion gap [Code]

Most ambient motion is correctly gated (`reducedMotion` zeroes cadet bob, flag wave, glow/selection pulse, motes, balloon, clouds, menu sway). **Gap:** `BoardScene.capture()` fires `effects.burst()` unconditionally — only the confetti is gated. Interaction-triggered particle motion should be disable-able ([S12], [child-ux.md](child-ux.md) §7).

---

## 2. Code-derived cost inventory (estimates — **not** browser measurements)

Draw calls per frame, typical 8-fort level, gameplay mode, selection active [Code]:

| Subsystem | Draws | Notes |
|---|---|---|
| Island + scenery (`BoardScene`) | 14 | island base = 2 (multi-material) + grass, patches, crystals, trunks, crowns, rocks, flowers, clouds, motes ≤1, balloon ×3 |
| Forts (`FortBatch`) | 11 + 1 + **N** | 11 instanced meshes + selection ring + **N label sprites** (N = forts, up to 16+) |
| Cadets (`CadetBatch`) | 3 | body / head / helmet instanced |
| Paths (`PathBatch`) | 3 | base / active stream / arrows |
| Effects | 1 | pooled instanced boxes (180/90/36 per tier) |
| Drag guide | 2 | only while dragging |
| Shadow pass | +~9–10 | casters redrawn into the shadow map (high/medium tiers) |
| **Total** | **≈ 41 + shadow ≈ 50** (high/medium) | low tier: ≈ **30 + N labels** → 38 at N=8, **46 at N=16 — over the ≤40 low-tier budget** ([performance.md](performance.md) §4) |

This sits above [visual-3d.md](visual-3d.md)'s stated 31–38 baseline, plausibly because that baseline excludes label sprites and the shadow pass — **verify with `renderer.info` before quoting either number**.

Triangle estimates [Code] (from geometry parameters):

| Item | Tris | Notes |
|---|---|---|
| Per fort | **≈ 1.73k** | base 128 · body 192 · body outline 192 · door 28 · roof 16 · roof outline 16 · **ring torus 640** · pole 24 · flag ~8 · contact/glow 4 · **selection torus 480** — the two tori are **1,120 tris = 65% of fort cost** |
| 8 forts | ≈ 13.8k | |
| Per cadet | ≈ 194 | capsule ~98 + head sphere 80 + helmet cone 16; max 160 cadets ≈ 31k; typical 12–30 ≈ 2.3–5.8k |
| Clouds | 168 × 28 = **4.7k** (high) | sphere 12×8; medium ×16 = 2.7k, low ×8 = 1.3k |
| Flowers / motes / trees / rocks / crystals | 1.4k / 1.2k / 1.2k / 0.36k / 0.32k | high tier |
| Island + grass + patches | ~2–3k (est.) | extrude + bevel |
| Balloon / paths / effects | ~0.6k / ~1–3.6k / ≤2.2k | |
| **Typical high-tier scene** | **≈ 32–35k** | worst case (16 forts, 160 cadets, max links) ≈ **60k+** — vs. the doc baseline of 17–22k; verify |

Label textures [Code]: N × 256×160 canvas textures, re-uploaded only when the troop/owner key changes (key-gated — good), but troop ticks during marches cause frequent redraws.

---

## 3. Prioritized implementation plan [Rec]

All costs are code-derived estimates; tier gates follow [performance.md](performance.md) §4 (≤80/60/40 draws) and [visual-3d.md](visual-3d.md) §6–7.

### P0 — readability blockers (do first; all low-cost)

**P0-1 · Rebalance exposure, lights and grade — fix the washed-out look.** *Material/lighting, 0 draw calls.* [Code→Rec] hemi 2.15 → **1.15–1.35**, sun 3.1 → **2.0–2.4**, fill 0.75 → **0.4–0.5**, `toneMappingExposure` 1.12 → **0.95–1.0**; deepen biome palette values (Meadow grass `#83cfa0` → ~`#5fb377`, path `#fff0c7` → ~`#ffe9b8`); raise `GradeShader` saturation 1.07 → **1.15–1.25** and contrast 1.025 → **1.05–1.08**; keep bloom threshold **≥0.9**, strength **≤0.2** so only emissive accents bloom ([visual-3d.md](visual-3d.md) §2). *Target:* rendered owner-vs-grass contrast **≥3:1** (WCAG 1.4.11 reference [S26]), verified by re-running this audit's pixel sampling on new screenshots.

**P0-2 · Cadet glow-up — make the "ventjes" readable.** *Geometry, +1 draw call.* Scale cadets **~1.8–2×** (capsule r 0.075→~0.13, head r 0.082→~0.13, helmet cone r 0.105→~0.17/h 0.14) and add a **brim** (low-seg torus/disc r ~0.20, ~150–300 tris) so the silhouette reads as a little soldier, not a dot; add a contrasting belt band (merged into the body geometry with vertex colors — 0 extra draws); add a **soft shadow blob** per cadet reusing the `FortBatch` contact texture (new `InstancedMesh` in `CadetBatch`, **+1 draw**, 2 tris each); raise march height so feet clear the path. Keep the bob gated by `reducedMotion` (already [Code]). *Target:* **≥12–14 CSS px tall** on a 390px phone (from ~7 [M]).

**P0-3 · Label redesign — bigger digits, shape-coded owners, no occlusion, fewer draws.** *Labels, −N draws.* Digit **≥16 CSS px** on a 390px phone (from 8.7 [M]): scale sprites ~1.5× (1.85×1.16 → ~2.6×1.5 world units) and/or raise canvas font 76→~96px with a tighter pill. **Drop the unreadable 25px symbol row**; encode owner by **pill shape + color** (round pill = player, notched tag = enemy, etc.). Move the anchor **above the flag line** (`roofY+1.65` → ~`roofY+2.15`) or offset it horizontally. **Show labels only for interaction-relevant forts** (selected + valid targets + focus, ≤4 sprites; rest on tap) — this cuts sprite draws from N to ≤4, removes most label/flag/tree occlusion, and fixes the low-tier ≤40 budget risk (§2). Longer term: atlas all labels into **one instanced quad mesh (1 draw)**.

**P0-4 · Balloon placement — clear of HUD and inside the frame.** *Camera/scene, 0 draws.* Lower balloon y 4.8 → **~3.6** and/or extend the `fitCamera` box `max.y` 4.6 → **5.6** so it is framed; clamp drift so it never enters the top safe area or button zones **in any locale** (DE/FR text expansion, [child-ux.md](child-ux.md) §8); on portrait menu, park it top-left over empty sky or hide it behind the headline. Keep static under reduced motion and absent on low tier (already [Code]). Fixes the measured button overlap (§1.4).

**P0-5 · Owner encoding beyond color — implement child-ux §4 in 3D.** *Geometry/material, +1–2 draws.* Per-owner **flag shapes** (star pennant player / striped pennant enemy / square berry / sun sunny) and **helmet shapes** (round vs spiky) as 2–4 instanced variants or merged geometry groups; paint owner color onto **merlons + door frame + base rim** via `instanceColor` on existing meshes (**0 extra draws**); add **luminance separation** (deepen enemy coral toward ~`#e05244`; give sunny `#f6c94c` a navy outline/pattern — worst case 1.04:1 vs grass under protanopia [M-computed]). Glow/emissive must never be the sole ownership cue ([visual-3d.md](visual-3d.md) §1).

### P1 — charm and tactility

**P1-6 · Fort material pass.** *Material/geometry, −~1k tris/fort.* Add owner-color **emissive tint** (`emissiveIntensity` ~0.15–0.25 [S19]) so the bloom threshold catches only accents; replace the **ring torus (640 tris) + selection torus (480 tris)** with flat `RingGeometry` (~80–160 tris) → **−~1k tris/fort**; strengthen the contact shadow to navy 12–18% alpha per [visual direction](../visual-direction.md) §1; shrink the additive glow quad 3.5 → **2.6** world units and alpha 0.24 → **0.12–0.15** (less wash, less overdraw on tiled mobile GPUs [S21]).

**P1-7 · Outline fix.** *Geometry/shader, 0 draws.* Replace scale-based hulls with **normal-offset vertex-shader hulls** (constant screen-space thickness, the `OutlineEffect` trick [S19]) or raise roof cone segments 8→12–16 and body cylinder 24→32; use deep navy `#1C2B4A` ([visual-3d.md](visual-3d.md) §1). Keep outlines off on the low tier (already [Code]). Fixes the dashed-stitching artifact (§1.5).

**P1-8 · Portrait camera.** *Camera, 0 draws.* Play-mode padding 1.17 → **~1.08**; raise pitch (play cam `(8,18,20)` → ~`(7,20,17)`); shrink the empty-sky box (`max.y` 4.6 → ~3.2, balloon handled per P0-4); nudge the view center up ~4–6% to clear the thumb zone; optionally **+10–15% fort world scale** on portrait. *Target:* fort roof **≥48–55 CSS px** wide on a 390px phone (from 41 [M]), board filling ~85–90% of width.

### P2 — polish, tier-gated

**P2-9 · Cheap triangle savings.** Cloud spheres 12×8 → **8×6** (−~2.4k tris high tier); keep motes/flowers as-is; label atlas if N>8 (P0-3).

**P2-10 · Close the reduced-motion gap.** Gate `effects.burst()` in `BoardScene.capture()` behind `!reducedMotion` or convert it to a ≤150ms opacity fade ([S12]); keep essential cadet marches with shortened, non-overshooting paths ([child-ux.md](child-ux.md) §7).

---

## 4. Budget summary (code-derived estimates — verify with `renderer.info`)

| Metric | Now (est.) [Code] | After P0–P2 (est.) [Rec] | Budget [Code] |
|---|---|---|---|
| Draw calls, high/medium | ≈ 50 incl. shadow pass | ≈ 40–46 (labels ≤4, +1 cadet blob) | ≤80 / ≤60 |
| Draw calls, low | ≈ 30 + N labels → **46 at N=16** | ≈ 26–35 (labels ≤4 or 1 atlas) | **≤40** |
| Triangles, typical high | ≈ 32–35k | ≈ 20–25k (tori→rings −8k, clouds −2.4k) | 17–22k doc baseline — verify |
| Label textures | N × 256×160 | ≤4, or 1 shared atlas | — |

---

## 5. Reduced-motion & colorblind considerations

**Reduced motion** [S12] · [child-ux.md](child-ux.md) §7:
- Already gated [Code]: cadet bob, flag flutter, glow pulse, selection pulse, motes, balloon drift, cloud drift, menu island sway, confetti.
- Gap to close: capture particle burst (P2-10). Label number changes are color/text swaps, not motion — allowed.
- Essential motion (cadet marches) stays, with shortened non-overshooting paths under reduced motion.
- Canvas ambient motion is JS-driven every frame (not compositor-threaded [S7]) — on the low tier, pause ambient motion when the board is idle and render on state change only ([visual-3d.md](visual-3d.md) §5).

**Colorblind / low-vision** [S26] · [child-ux.md](child-ux.md) §4 · computed sims [S27] in §1.6:
- Owner identity must read from **shape + icon + color**, never color or glow alone (P0-5).
- Fix the worst pairs: sunny-vs-grass (1.04:1 protanopia) and coral-vs-sunny (1.23:1 deuteranopia) via luminance separation and patterns/outlines.
- Verify every screen in every locale with a deuteranopia/protanopia simulator before release; re-run after any palette change.

---

## 6. Before/after reference SVG (proposal)

Proposed file: `docs/reference/character-glowup-before-after.svg` (not created by this audit — inline proposal only). It should read at a glance on a phone: left = measured now, right = proposed, with the numbers annotated.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 400" font-family="sans-serif">
  <rect width="780" height="400" fill="#fffaf0"/>
  <text x="20" y="26" font-size="15" font-weight="700" fill="#173f45">Pip's Pocket Forts — character &amp; fort readability: before / after (proposal)</text>

  <!-- BEFORE panel -->
  <text x="20" y="52" font-size="12" font-weight="700" fill="#c94545">NOW — measured on 390×844 phone</text>
  <rect x="20" y="62" width="350" height="300" rx="14" fill="#cfe8dd"/>
  <ellipse cx="195" cy="290" rx="150" ry="60" fill="#c7e2c5"/>
  <!-- fort: washed cream body, grey-green roof, dashed outline artifact -->
  <ellipse cx="150" cy="288" rx="46" ry="12" fill="#f5efdd"/>
  <rect x="122" y="238" width="56" height="50" rx="6" fill="#f0ead2" stroke="#173f45" stroke-width="1.5" stroke-dasharray="3 3"/>
  <polygon points="112,238 188,238 150,198" fill="#b0b9b1" stroke="#173f45" stroke-width="1.5" stroke-dasharray="3 3"/>
  <rect x="142" y="262" width="16" height="26" rx="7" fill="#173f45"/>
  <line x1="150" y1="198" x2="150" y2="160" stroke="#173f45" stroke-width="2"/>
  <!-- label overlapping flag, tiny digit, unreadable symbol dot -->
  <rect x="112" y="128" width="76" height="34" rx="12" fill="#9aa5a1" stroke="#ffffff" stroke-width="3"/>
  <text x="150" y="152" font-size="15" font-weight="800" fill="#ffffff" text-anchor="middle">6</text>
  <circle cx="150" cy="158" r="1.5" fill="#ffffff"/>
  <!-- tiny cadet -->
  <g transform="translate(255,272)">
    <polygon points="-4,0 4,0 0,-6" fill="#fba798"/>
    <rect x="-3" y="0" width="6" height="8" rx="2" fill="#fba798"/>
  </g>
  <!-- balloon tucked under button -->
  <rect x="280" y="72" width="76" height="26" rx="10" fill="#173f45"/>
  <rect x="286" y="76" width="64" height="18" rx="7" fill="#fff3d6"/>
  <text x="318" y="89" font-size="10" font-weight="700" fill="#173f45" text-anchor="middle">Uitleg</text>
  <ellipse cx="330" cy="118" rx="14" ry="17" fill="#eddca1" stroke="#e3c56a"/>
  <rect x="326" y="133" width="8" height="6" fill="#9a6a47"/>
  <!-- annotations -->
  <g font-size="9.5" fill="#173f45">
    <text x="30" y="120">digit 8.7 CSS px (&lt; 16 min)</text>
    <line x1="118" y1="124" x2="140" y2="140" stroke="#c94545" stroke-width="1"/>
    <text x="30" y="200">label covers flag + trees</text>
    <text x="30" y="330">owner vs grass 1.4:1 · dashed outline</text>
    <text x="230" y="300">cadet ≈ 7 CSS px</text>
    <line x1="252" y1="292" x2="256" y2="282" stroke="#c94545" stroke-width="1"/>
    <text x="230" y="118">balloon under button</text>
  </g>

  <!-- AFTER panel -->
  <text x="410" y="52" font-size="12" font-weight="700" fill="#087f95">PROPOSED — targets, not yet implemented</text>
  <rect x="410" y="62" width="350" height="300" rx="14" fill="#bfe3d0"/>
  <ellipse cx="585" cy="290" rx="150" ry="60" fill="#7cc48f"/>
  <!-- fort: saturated owner roof, owner merlons, solid navy outline, contact shadow -->
  <ellipse cx="540" cy="290" rx="48" ry="13" fill="#173f45" opacity="0.15"/>
  <ellipse cx="540" cy="286" rx="46" ry="12" fill="#fff3d6"/>
  <rect x="512" y="236" width="56" height="50" rx="6" fill="#fff3d6" stroke="#1C2B4A" stroke-width="2.5"/>
  <rect x="516" y="230" width="10" height="8" fill="#ff6f61"/><rect x="535" y="230" width="10" height="8" fill="#ff6f61"/><rect x="554" y="230" width="10" height="8" fill="#ff6f61"/>
  <polygon points="502,236 578,236 540,194" fill="#ff6f61" stroke="#1C2B4A" stroke-width="2.5"/>
  <rect x="532" y="260" width="16" height="26" rx="7" fill="#173f45" stroke="#ff6f61" stroke-width="2"/>
  <line x1="540" y1="194" x2="540" y2="152" stroke="#173f45" stroke-width="2"/>
  <polygon points="540,152 566,158 540,166" fill="#ff6f61" stroke="#1C2B4A" stroke-width="1.5"/>
  <!-- bigger shape-coded label above flag -->
  <rect x="492" y="104" width="96" height="40" rx="14" fill="#ff6f61" stroke="#ffffff" stroke-width="3"/>
  <polygon points="508,116 512,124 520,124 514,130 516,138 508,133 500,138 502,130 496,124 504,124" fill="#ffffff"/>
  <text x="552" y="132" font-size="21" font-weight="800" fill="#ffffff" text-anchor="middle">6</text>
  <!-- bigger cadet with brim + shadow blob -->
  <g transform="translate(645,268)">
    <ellipse cx="0" cy="14" rx="12" ry="4" fill="#173f45" opacity="0.18"/>
    <rect x="-6" y="0" width="12" height="14" rx="5" fill="#ff6f61"/>
    <rect x="-6" y="6" width="12" height="3" fill="#fff3d6"/>
    <circle cx="0" cy="-3" r="5" fill="#fff0d2"/>
    <ellipse cx="0" cy="-7" rx="9" ry="2.5" fill="#c94545"/>
    <polygon points="-5,-7 5,-7 0,-15" fill="#c94545"/>
  </g>
  <!-- balloon parked clear of button -->
  <rect x="640" y="72" width="76" height="26" rx="10" fill="#173f45"/>
  <rect x="646" y="76" width="64" height="18" rx="7" fill="#fff3d6"/>
  <text x="678" y="89" font-size="10" font-weight="700" fill="#173f45" text-anchor="middle">Uitleg</text>
  <ellipse cx="740" cy="130" rx="14" ry="17" fill="#eddca1" stroke="#e3c56a"/>
  <rect x="736" y="145" width="8" height="6" fill="#9a6a47"/>
  <!-- annotations -->
  <g font-size="9.5" fill="#173f45">
    <text x="420" y="100">digit ≥16 CSS px · owner = shape + color</text>
    <text x="420" y="200">solid navy ink outline · owner merlons</text>
    <text x="420" y="330">owner vs grass ≥3:1 target · deeper grass</text>
    <text x="600" y="300">cadet ≥12–14 CSS px + shadow blob</text>
    <text x="600" y="118">balloon clear of HUD</text>
  </g>

  <text x="20" y="388" font-size="9" fill="#52676f">Proposal only. "Now" figures measured from docs/reference/desktop-glowup-v2.png + mobile-glowup.png pixel sampling (2026-12-20); no browser runtime measurements.</text>
</svg>
```

---

## 7. Verification checklist (browser measurements to run — **not** run in this audit)

- [ ] `renderer.info.render.calls` / `.triangles` per tier against ≤80/60/40 ([performance.md](performance.md) §4) — resolves the §2 discrepancy with the [visual-3d.md](visual-3d.md) baseline.
- [ ] Re-run this audit's pixel sampling on new screenshots: owner-vs-grass contrast ≥3:1; label digit ≥16 CSS px; cadet ≥12–14 CSS px tall on a 390px viewport.
- [ ] Rolling-FPS hysteresis still downgrades a struggling device with the composer forced on ([performance.md](performance.md) §3); real mid-tier Android + iPhone SE-class, portrait + landscape.
- [ ] Colorblind simulator pass (deuteranopia/protanopia) on every screen, every locale; owner readable by shape alone.
- [ ] `prefers-reduced-motion` + in-game toggle: burst, motes, balloon, bob, flutter disabled; fades ≤150ms ([S12]).
- [ ] Balloon/HUD overlap check across NL/FR/DE/EN (DE text expansion) and safe-area insets ([child-ux.md](child-ux.md) §6, §8).
- [ ] Memory counters return to baseline after tier switches and 10 restarts ([S20]).

---

## 8. Sources

Reused from the [master registry](../research.md) / [visual-3d.md](visual-3d.md) §10: **S7** [web.dev — Animations and performance](https://web.dev/articles/animations-and-performance) · **S12** [W3C WCAG 2.2 — SC 2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) · **S19** three.js toon/outline examples + `OutlineEffect.js`/`MeshToonMaterial.js` sources · **S20** [three.js manual — Cleanup](https://threejs.org/manual/pages/cleanup.html) · **S21** [MDN — WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) · **S22** three.js FXAA example + `OutputPass.js` · **S25** three.js `EffectComposer.js`/`WebGLRenderer.js` sources.

Declared here (proposed additions to the registry; this file's maintainer owns only this file):

| ID | Source | Access note |
|----|--------|-------------|
| S26 | [W3C WCAG 2.2 — Understanding SC 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) | Referenced at criterion-summary level (3:1 against adjacent colors for graphical objects) for the contrast targets in §1.1/§3; **full text not re-fetched during this audit** — verify wording before merging, same caution as child-ux.md's WCAG 1.4.1 flag |
| S27 | Machado, Oliveira & Fernandes (2009), *A Physically-Based Approach to Color Projection for Color-Vision Deficiency Simulation* (severity-1.0 simulation matrices) | Matrices applied as **the auditor's own computation** on palette values (§1.6); paper not fetched during this audit — treat simulated hex values as indicative, confirm with a standard simulator tool |

Internal evidence: measurements [M] from `docs/reference/desktop-glowup-v2.png` and `docs/reference/mobile-glowup.png` (PIL/ImageMagick pixel sampling, median-cut clustering, WCAG relative-luminance contrast, bounding-box size measurement); code facts [Code] from the files listed in the header.
