# Interaction & Graphics — Reference-App Research (Touch + Desktop Mouse)

Part of the [research index](../research.md). Compiled **2026-12-20** (all URLs below accessed that date).

**How to read this file — four kinds of statements, clearly separated:**

- **[S#] Sourced fact** — traceable to the source registry (§7). Existing IDs S1–S25 are shared with the other research files; **S26–S35 are declared in §7 of this file** (proposed for merge into the master registry — this file's maintainer owns only this file).
- **[Obs]** Direct observation of a reference app/page on 2026-12-20 (via automated browser + fetch). What was actually seen, nothing more.
- **[Calc]** Computed from our own current code/palette (contrast ratios, projected target sizes). Deterministic math, but **verify on real devices** before shipping decisions.
- **[Rec]** Recommendation — our design decision for Pip's Pocket Forts, not a source claim.
- **[Hyp]** Hypothesis that requires playtests with real 7-year-olds before it is treated as true.

**Copyright note:** reference apps were used to extract **broad UX patterns only**. No art, code, names, characters, or assets are copied. Observation screenshots were kept outside the repo (`/tmp`) and are not redistributed. The companion board [`../reference/interaction-patterns.svg`](../reference/interaction-patterns.svg) is an original diagram set drawn for this project.

**In-repo baseline inspected:** `src/input/GameInput.js`, `BoardScene.js`, `FortBatch.js`, `CadetBatch.js`, `PathBatch.js`, `palette.js`, `src/render/canvas-textures.js` (troop labels), `src/main.js` (event wiring), `src/styles.css`, `index.html`, `docs/research/child-ux.md`, `visual-3d.md`, `performance.md`, and the latest screenshots in `docs/reference/` (`desktop-glowup-v2.png`, `mobile-glowup.png`, `desktop-game-initial.png`, `desktop-stream.png`).

---

## 1. Reference comparison table

| Reference | Exact URL | Access on 2026-12-20 | What was actually observed | Broad patterns worth borrowing |
|---|---|---|---|---|
| **Khan Academy Kids** [S28] | https://www.khanacademy.org/kids · https://www.khanacademy.org/kids/download | Full text + full-page screenshot | Ages 2–8; "100% free… no ads or in-app purchases"; five whimsical characters incl. narrator Kodi Bear; personalized learning path; Stanford/Head Start alignment; award badges (Common Sense Media 5-star, Parents' Choice Gold, Apple Editors' Choice); App Store/Google Play/Amazon badges | Character-guided narration; trust/award badges for parents; icon-first feature rows; store-badge row |
| **PBS Kids Games** [S29] | https://pbskids.org/games · game shell: https://pbskids.org/games/play/snow-scavenger-hunt/2590779 | Live pages + in-game shell screenshots | Featured carousel with large rounded PLAY button; show strip with large circular prev/next arrows; category tiles (Winter/Building/Adventure/All Topics) as big saturated rounded cards; in-game shell: full-bleed art, large circular navy back button, icon+label "Games"/"Videos" chips, persistent red settings gear, huge yellow circular play/arrow buttons, story screens advanced by one big button, minimal text | Huge circular icon buttons; icon+label chips; persistent settings gear; one-big-button flow; full-bleed illustration |
| **Scratch editor** [S31] | https://scratch.mit.edu/ · https://scratch.mit.edu/projects/editor/ (⚠️ `/about/` returns 404) | Live editor + real mouse-drag test | Color-coded category rail (Motion blue, Looks purple, Events yellow…); jigsaw-shaped blocks with white oval inputs; dotted-grid code area; stage with green-flag/red-stop circular buttons; sprite pane with x/y/size/direction; **mid-drag: dragged block lifts with a drop shadow; drop in empty area leaves the block; palette keeps its original (drag = copy)** | Color **and** shape coding; drag-lift elevation feedback; snap affordance via shape; copy-semantics dragging; dotted work-surface |
| **Toca Boca** [S30] | https://www.tocaboca.com/ · https://www.tocaboca.com/apps | ⚠️ Partial — browser render JS-heavy (blank hero + cookie banner); marketing copy retrieved via fetch | "We create playful safe places where kids can have fun and feel free to be themselves"; Toca Boca World: "Build a world, create characters and tell stories!"; Toca Boca Jr: "One app, tons of fun!"; heritage list incl. discontinued Toca Boca Days | Open-ended, no-fail "digital toy" framing; creation/storytelling over winning |
| **Monument Valley** (ustwo) [S32] | https://www.monumentvalleygame.com/ (redirects to `/mv3`) | ⚠️ Marketing page only | Minimal four-title nav; huge thin wordmark over soft pastel isometric impossible-geometry art; description: "meditative puzzle games by manipulating monuments and **creating evolving paths**" | Meditative pacing; minimal chrome; path-centric framing; negative space |
| **Thinkrolls (Avokiddo)** [S34] | https://www.avokiddo.com/ | Full text + screenshots | "Award-winning learning app for kids aged 2-8"; "3,000+ interactive games"; logic-puzzle platform; mission "fall in love with coding, math and logic"; bold saturated color-block sections; coral "Let's play" pill button | Logic-puzzle positioning for young kids; bold color blocking; single big pill CTA |
| **Two Dots** [S33] | https://www.twodots-game.com/ | ⚠️ Store page only | Gold packs/boosters store content; search snippet "connect colorful dots". Drag-to-connect mechanic **not** directly observed | (Unverified — see [Hyp] H7) |
| **Kingdom Rush (Ironhide)** [S35] | https://ironhidegames.com/ | ⚠️ Studio homepage only | Indie studio page listing Kingdom Rush titles; tower-defense interaction **not** observed | (Unverified — see [Hyp] H7) |

---

## 2. Interaction patterns — findings and recommendations

### 2.1 Hover / focus / pressed states

**Sourced facts**
- WCAG 2.2 SC 1.4.11: visual information needed to identify UI components **and their states** must reach **3:1** against adjacent colors. [S27]
- Our own DOM buttons already implement a tactile state trio: hover lift `translateY(-2px)` + shadow growth, `:active` press `translateY(3–4px)` + shadow collapse, `:focus-visible` 4px yellow outline (`src/styles.css`). [Calc: code inspection]

**Observed**
- Scratch: draggable blocks **lift with a drop shadow while dragged** — elevation is the pressed/dragging state cue. [Obs][S31]
- PBS Kids: buttons are big flat shapes with strong fill contrast; state changes are large and obvious rather than subtle. [Obs][S29]

**Current gap [Calc]**
- On the 3D board, mouse hover changes **only the CSS cursor** (`grab`/`pointer`/`default`, `GameInput.js` §pointerMove). The fort itself gives **no visual hover response** — no ring, lift, or glow change.

**Recommendations [Rec]**
- Add a **hover state on the board**: when a mouse hovers a fort, show a subtle ink-keylined ring (or slight emissive lift) on that fort. Extend the `interaction` object passed to `FortBatch.syncSelection()` with a `hoverId`, rendered through the existing instanced selection-ring mesh (+0 draw calls if it reuses the same mesh).
- Keep the DOM tactile trio as-is; it matches the reference pattern of large, obvious state changes [Obs][S29].
- Every state color must pass 3:1 against its background or carry an **ink keyline** (§2.12). [S27]

**Hypotheses [Hyp]**
- H1: A visible hover ring reduces mis-taps on desktop; measure mis-tap rate with/without in playtests.

### 2.2 Drag versus tap-tap

**Sourced facts**
- WCAG 2.2 **SC 2.5.7 Dragging Movements (Level AA)**: "All functionality that uses a dragging movement for operation can be achieved by a single pointer without dragging, unless dragging is essential." Dragging demands press-hold-reposition-release, which many users cannot perform precisely. [S26]
- MDN: all features must be reachable through any input method — touch, stylus, keyboard, mouse. [S6]

**Observed**
- Scratch's core interaction is drag-and-drop, but blocks also **snap** (shape affordance) and the palette keeps its copy — dragging is forgiving and reversible. [Obs][S31]

**Current state [Calc]**
- `GameInput.js` already supports **both**: one-finger drag from a player fort to a target fort, **and** tap-tap (tap source → tap destination). A 7px movement threshold disambiguates tap vs drag; a cancelled drag never triggers a move; a simple tap keeps the source selected. Keyboard arrows + Enter mirror tap-tap. This satisfies SC 2.5.7's intent. ✅

**Recommendations [Rec]**
- Keep drag as an accelerator, never the only path (already true — preserve it).
- Consider raising the drag threshold from 7px to **~10px** on touch (child-ux.md §2 suggests ~10px); 7px risks accidental drags from shaky 7-year-old fingers. Make the threshold pointer-type-dependent (`event.pointerType`).
- Never require long-press or multi-touch (already true — preserve).

**Hypotheses [Hyp]**
- H2: Most 7-year-olds will discover tap-tap before drag; the coach card should teach **tap-tap first**, drag second. Test which is discovered first.

### 2.3 Touch target size

**Sourced facts**
- WCAG 2.2 SC 2.5.8 (AA): targets ≥ **24×24 CSS px** (with spacing exceptions); SC 2.5.5 (AAA): **44×44**. [S9]
- Our child-ux.md §1 recommendation: **64px minimum**, 88px primary actions, 24px hit-slop. [Rec of child-ux.md]

**Computed from current code [Calc]** — replicating `BoardScene.fitCamera()` (orthographic, game mode) with the `FortBatch` hit sphere (r = 1.34 world units):

| Viewport | px per world unit | Hit-target diameter | Visible fort body width |
|---|---|---|---|
| iPhone 14 portrait 390×844 | 17.8 | **~48px** | ~22px |
| iPhone SE portrait 375×667 | 17.1 | **~46px** | ~22px |
| Phone landscape 844×390 | 19.5 | ~52px | ~25px |
| iPad landscape 1024×768 | 38.4 | ~103px | ~48px |
| Desktop 1280×800 | 40.0 | ~107px | ~50px |

**Findings [Calc]**
- Hit targets on phones (~46–48px) pass WCAG 24px/44px but **miss our own 64px child recommendation**.
- The **visible fort body is only ~22px wide on a phone** while the invisible hit sphere is ~48px — a 2× mismatch between what the child sees and what is tappable. The selection ring (torus r = 1.14) projects to ~41px.

**Recommendations [Rec]**
- Enlarge the hit sphere on small screens (e.g. r = 1.34 → **1.8–2.0** when `pxPerWorldUnit < 25`), or scale the whole board layout up on portrait phones. Verify no overlap between adjacent forts' hit spheres after enlarging (nearest-neighbor distance check in `FortBatch.hitTest`).
- Make the **visible** affordance match the target better: a persistent subtle base ring (the existing owner-colored `ring` torus) already helps; consider a faint dashed "tap me" halo on player forts during the first level (child-ux.md §1 concept).
- DOM controls: current 50px icon buttons (46px mobile, 43px on <390px screens) are below the 64px child recommendation — raise to ≥56–64px on touch devices via `@media (pointer: coarse)`.

**Hypotheses [Hyp]**
- H3: 64px fort targets reduce mis-taps enough to matter for 7-year-olds; validate with a mis-tap count per session on real phones.

### 2.4 Direct manipulation

**Sourced facts**
- Apple HIG: direct manipulation — content responds immediately under the finger/pointer — is a core iOS principle (layout/direct-manipulation guidance). [S10]

**Observed**
- Scratch: the dragged block tracks the pointer continuously and lifts visually; the object under manipulation is always visible. [Obs][S31]
- PBS Kids game shell: every screen advances via one large button directly under the child's thumb zone (bottom-right). [Obs][S29]

**Current state [Calc]**
- Dragging shows a guideline (yellow cylinder + dot, `BoardScene.setDrag`) that follows the pointer's ground-plane projection — good direct manipulation. ✅

**Recommendations [Rec]**
- **Snap the drag dot to the hovered fort** when the pointer is over a valid/invalid target (magnetic snap within the hit sphere), so the child sees exactly what will be affected.
- Add a slight **lift/scale-up of the source fort** while dragging (reuse the `pulse` spring mechanism in `FortBatch.sync`) — mirrors Scratch's drag-lift. [Obs][S31]
- Keep the dragged element visible at all times (current `depthTest: false` on the drag line already does this ✅).

### 2.5 Valid / invalid drop feedback

**Sourced facts**
- WCAG 1.4.1 Use of Color: color must not be the sole carrier of information (flagged in child-ux.md §4 as pending verification; SC 1.4.11 [S27] additionally requires 3:1 for state indicators).
- web.dev: press feedback should feel instant; long tasks make UI feel broken. [S8]

**Observed**
- Scratch: invalid drops simply leave the block where dropped — no error scolding; valid snaps give a satisfying click-into-place. [Obs][S31]
- PBS Kids: no harsh fail states observed; big friendly buttons dominate. [Obs][S29]

**Current state [Calc]**
- Valid targets are shown as **white rings** (`FortBatch.syncSelection`, `#ffffff`); selected = `#fff3a6`; keyboard focus = `#ffcf4a`.
- Invalid attempt feedback (`main.js` §428) = `audio.click()` + toast + coach text reset. **No board-level visual** (no shake, no red flash on the target, no drag-line color change).
- The drag guideline stays **yellow `#fff3a6` regardless of validity** (`BoardScene.setDrag`).

**Recommendations [Rec]**
- **Color the drag line/dot by validity in real time**: teal-dark (valid, linked) vs coral-dark (invalid) vs neutral ink (no target), each with an ink keyline (§2.12). Implement in `BoardScene.setDrag` by swapping `dragLine.material.color` (material is per-scene, +0 draw calls).
- **Invalid drop**: add a short board-level "nope" cue — target fort shake (±0.05 world units, 200ms, transform-only) + coral X ring flash + existing toast/sound. Never shame; keep the encouraging tone (child-ux.md §5). Gate the shake behind reduced-motion (opacity-only flash instead).
- **Valid drop**: brief teal ring bloom + the existing capture pulse; keep haptic `navigator.vibrate?.(25)` pattern (already used for captures in `main.js`).
- Use **shape + color** for valid/invalid (check vs cross iconography in the ring or label), not color alone.

**Hypotheses [Hyp]**
- H4: Real-time validity coloring of the drag line reduces invalid-drop attempts; measure invalid attempts per level with/without.

### 2.6 Path preview

**Sourced facts**
- None of the fetched sources cover path preview directly; Monument Valley's official description frames its puzzles as "creating evolving paths" [S32] — path-centricity is a recognized puzzle-game pattern, mechanism details unobserved.

**Observed**
- Scratch's jigsaw shapes **preview compatibility before the drop** (only matching shapes snap). [Obs][S31]

**Current state [Calc]**
- No path preview exists: selecting a fort shows rings on valid targets, but hovering a target (mouse) or dragging near one shows **no preview of the stream path** that would be created. `PathBatch` renders only committed streams.

**Recommendations [Rec]**
- Add a **ghost path preview**: when a source is selected and the pointer hovers a valid target (mouse) or the drag dot snaps to one (touch), render a dashed/semi-transparent owner-colored cylinder along that link + a small arrowhead, using one extra instanced mesh in `PathBatch` (+1 draw call, pooled, tier-gated like other effects per performance.md §4).
- Preview must be distinct from a committed stream (e.g. 50% opacity + dashed texture vs solid) so kids can tell "would happen" from "is happening".

**Hypotheses [Hyp]**
- H5: Path preview increases first-try success rate for new players; A/B in playtests.

### 2.7 Selection and deselection

**Sourced facts**
- SC 1.4.11 [S27]: selected/state indicators are "visual information required to identify … states" → 3:1.

**Current state [Calc]**
- Selection model is sound: tap selects, tap elsewhere deselects, Escape deselects (else pauses), drag-off-empty deselects, successful move auto-deselects (`GameInput.js`). ✅
- **Contrast problem [Calc]:** selected ring `#fff3a6` on cream fort base = **1.02:1**; valid ring `#ffffff` on cream = **1.10:1**, on meadow grass = **1.84:1**; keyboard focus `#ffcf4a` on grass = **1.25:1**. All far below 3:1 [S27]. On the cream fort bases the rings are effectively invisible.

**Recommendations [Rec]**
- Give every interaction ring an **ink keyline**: render a slightly larger `#173f45` torus behind each colored ring (ink on cream = 10.39:1, on grass = 6.22:1 [Calc]) — consistent with the existing storybook-ink outline style (visual-3d.md §1). Cost: +1 instanced draw call (share one keyline mesh across all ring instances).
- Alternatively/additionally use dark variants that pass 3:1 on all biomes: ink `#173f45` (≥6.2:1 everywhere) or lavender-dark `#6550a5` (≥3.51:1 everywhere) [Calc]. Teal-dark `#087f95` and coral-dark `#c94545` pass on cream/path (~4.2–4.3:1) but **fail on grass (~2.5:1)** — do not use them bare on grass.
- Differentiate states by **shape as well as color**: selected = solid double ring; valid target = dashed ring; keyboard focus = ring + small floating arrow/chevron above the fort; invalid = cross-marked ring.
- Announce selection changes via the existing `aria-live` coach region (`onSelection` already updates coach text ✅); extend it to announce focus-target changes for keyboard users.

### 2.8 Mouse cursor and keyboard equivalents

**Sourced facts**
- MDN: every feature reachable by keyboard and mouse as well as touch. [S6]
- WCAG 2.5.7 [S26] requires a non-drag single-pointer path (tap-tap ✅, keyboard ✅).

**Current state [Calc]**
- Cursor logic exists: `grab` over player forts, `pointer` over other forts, `grabbing` while dragging, `default` otherwise (`GameInput.js` §pointerMove). ✅
- Keyboard: arrows cycle valid targets, Enter/Space commits, Escape deselects/pauses; canvas is `tabindex="0"` with an aria-label explaining drag + arrow keys + Enter (`index.html`). ✅
- Gaps: focus ring color `#ffcf4a` is low-contrast (§2.7); no `not-allowed` cursor over invalid targets during drag; arrow-key cycling order is link-list order, not spatial (a child pressing "right" may get a target that is visually left).

**Recommendations [Rec]**
- Add `not-allowed` cursor when dragging over an invalid target, `copy`/`pointer` over a valid one — cursor as a second channel beside the recolored drag line (§2.5).
- Make keyboard cycling **spatial**: sort `validIds` by angle/direction relative to the selected fort so ArrowRight picks the rightmost target (`GameInput.updateValidTargets` + `keyDown`).
- Give keyboard focus a distinct high-contrast style (ink-keylined ring + chevron, §2.7) and keep the DOM `:focus-visible` yellow outline for HUD buttons (already present ✅).

### 2.9 Reduced motion

**Sourced facts**
- WCAG 2.2 SC 2.3.3 (AAA): interaction-triggered motion must be disable-able; `prefers-reduced-motion` or a toggle are sufficient techniques; opacity/color fades that don't move things are not "motion animation". [S12]
- web.dev: maintain 60fps when animating. [S7]

**Current state [Calc]**
- Good coverage already: `BoardScene.setReducedMotion` gates island bob, flag flutter, cloud drift, motes, balloon, confetti; `CadetBatch` bob disabled; selection-ring pulse disabled; CSS kills animations under `prefers-reduced-motion` and `body.calm-motion`; `main.js` gates `flashCapture()` behind `calmMotion()`. ✅

**Recommendations [Rec]**
- Any **new** feedback from §2.4–2.6 (drag lift, shake, path preview pulse, ring bloom) must respect both `prefers-reduced-motion` and the in-game `calm-motion` toggle: under reduced motion use opacity-only fades ≤150ms, no shake/lift/pulse. [S12]
- Essential motion (cadet marches conveying game state) stays, shortened and non-overshooting (child-ux.md §7 ✅ already specified).

### 2.10 Haptics and audio

**Sourced facts**
- None of the fetched reference pages document haptics; `navigator.vibrate` support is best-effort (no iOS Safari support) — treat haptics as reinforcement, never the sole channel. (Marked [Rec]-level knowledge; no source retrieved.)

**Current state [Calc]**
- Haptics exist for captures: `navigator.vibrate?.(25)` on player capture, `?(45)` on fort lost (`main.js` §129/135). Audio is procedural WebAudio (`audio.click/drag/capture/lost`). Invalid moves get `audio.click()` + toast. ✅ baseline

**Recommendations [Rec]**
- Add a light **press tick** haptic (`vibrate?.(10)`) on fort selection and a double-pulse on successful stream open; keep visual+audio equivalents always present (haptics are enhancement only).
- Add a distinct soft "nope" sound for invalid drops (current generic `click` is ambiguous with selection ticks) — two-tone descending, quiet, never harsh (child-ux.md §5).
- Reference pattern [Obs][S28][S29]: character narration (Kodi Bear; PBS characters) carries instructions — our Pip coach card + read-aloud button already matches this; keep audio never the sole carrier of meaning.

### 2.11 Readable characters and forts

**Sourced facts**
- Apple HIG: order content by importance; progressive disclosure. [S10]
- WCAG 1.4.1: owner identity must not be color-only (child-ux.md §4).

**Observed**
- Khan Academy Kids: five distinct whimsical characters anchor the brand; PBS Kids: large character art on every screen. [Obs][S28][S29]
- Scratch: categories are distinguished by **color + position + label**, blocks by **shape** (jigsaw). [Obs][S31]

**Current state [Calc]**
- Forts are chunky with ink outlines (good silhouette ✅); troop labels carry the owner **symbol** (● ▲ ■ ★ ◆ from `palette.js`, rendered in `updateTroopLabel`) — shape encoding exists **in the label only**.
- On the 3D models themselves, owners differ **only by color**: same cone roof, same flag shape, same cone helmet for all cadets (`FortBatch.js`, `CadetBatch.js`). child-ux.md §4 wants round-vs-spiky helmets etc.
- [Calc] Visible fort body ≈ **22px wide on a 390px phone** (§2.3) — small for arm's-length readability; cadet capsules (r = 0.075) project to ~2–3px — effectively dots.

**Recommendations [Rec]**
- Add **shape redundancy on the models**: e.g. player forts get a round flag pennant + round merlons, enemy forts a triangular pennant + spiky merlons; cadet helmets round (player) vs cone/spike (enemy). Implement as 1–2 extra instanced meshes per variant in `FortBatch`/`CadetBatch` (+2–4 draw calls, tier-gated; budget check per performance.md §4: High ≤80 / Medium ≤60 / Low ≤40).
- Consider a modest **board scale-up on portrait phones** (or fewer, larger forts per screen) so the visible fort approaches ~32–40px — pair with the enlarged hit sphere (§2.3).
- Keep troop labels always-on-top (`depthTest: false` ✅) and consider a slight scale-up on small screens.

**Hypotheses [Hyp]**
- H6: Shape-coded owners let colorblind kids play without assistance; validate with colorblind-simulation + kid playtests (child-ux.md §4 checklist).

### 2.12 Contrast and visual hierarchy

**Sourced facts**
- WCAG 2.2 SC 1.4.11 (AA): UI components and meaningful graphics ≥ **3:1** against adjacent colors. [S27]
- WCAG 1.4.3 (referenced by SC 1.4.11 intent): large text ≥ 3:1, normal text ≥ 4.5:1.

**Computed from our palette [Calc]** (WCAG formula; board backgrounds = fort cream `#fff3d6`, meadow grass `#83cfa0`, path cream `#fff0c7`):

| Foreground | on cream | on grass | on path | Verdict vs 3:1 [S27] |
|---|---|---|---|---|
| ink `#173f45` | 10.39 | 6.22 | 10.11 | ✅ everywhere |
| lavender-dark `#6550a5` | 5.87 | 3.51 | 5.72 | ✅ everywhere |
| teal-dark `#087f95` | 4.25 | **2.54** | 4.14 | ❌ on grass |
| coral-dark `#c94545` | 4.31 | **2.58** | 4.19 | ❌ on grass |
| yellow-dark `#b57a22` | 3.30 | **1.97** | 3.21 | ❌ on grass |
| player teal `#19b8d0` | 2.16 | 1.29 | 2.10 | ❌ everywhere |
| enemy coral `#ff6f61` | 2.47 | 1.48 | 2.41 | ❌ everywhere |
| white `#ffffff` | 1.10 | 1.84 | 1.13 | ❌ everywhere |
| selected `#fff3a6` | 1.02 | 1.63 | 1.00 | ❌ everywhere |
| white number on teal pill | 2.38 | — | — | ❌ even for large text |
| white number on coral pill | 2.73 | — | — | ❌ even for large text |
| white number on neutral pill | 3.13 | — | — | ✅ large text only |

**Recommendations [Rec]**
- **Interaction graphics (rings, drag line, path preview) must carry an ink keyline** or use ink/lavender-dark: bright fills alone fail 3:1 on every board background [Calc]. This matches the existing art direction (navy ink outlines, visual-3d.md §1) — so the fix is stylistically free.
- Troop-label numbers: white on teal (2.38:1) and coral (2.73:1) fails even large-text 3:1. Use **ink `#173f45` numerals on the owner-colored pill** — computed: ink on teal **4.80:1**, on coral **4.20:1**, on neutral **3.66:1**, on lavender **3.51:1**, on yellow **7.30:1** [Calc] — all pass large-text 3:1; keep the cream border + ink shadow.
- Visual hierarchy pattern from references [Obs]: one dominant action per screen (PBS's single huge yellow button; Thinkrolls' single coral pill) — our HUD already centers the mission pill and coach card; keep board chrome minimal so forts remain the brightest/most saturated elements.
- Owner colors as **fills** (roofs, pills) are fine — they are large areas, not thin state indicators; the 3:1 rule bites for thin rings/lines/numerals.

### 2.13 Performance budgets

**Sourced facts**
- Draw-call budgets per tier: **≤ 80 / 60 / 40** (High/Medium/Low); baseline scene ~31–38 calls. [performance.md §4, visual-3d.md baseline]
- Animations must hold 60fps; transform/opacity-only for UI motion; long tasks > 50ms block input. [S7][S8]
- Batch repeated props into instanced draws; pool spawns; dispose explicitly. [S3][performance.md §4–6]

**Recommendations [Rec]** — budget for every suggestion in this file:

| Addition | File | Draw-call cost | Tier gate |
|---|---|---|---|
| Hover ring (reuses selection mesh) | `FortBatch.js` | +0 | all |
| Ink keylines for rings | `FortBatch.js` | +1 instanced | all (cheap) |
| Drag-line validity recolor | `BoardScene.js` | +0 (material color swap) | all |
| Ghost path preview | `PathBatch.js` | +1 instanced, pooled | medium+ |
| Invalid-drop shake/flash | `FortBatch.js` + `BoardScene.js` | +0 (reuse pulse/ring) | all (opacity-only on reduced motion) |
| Owner shape variants (flags/helmets) | `FortBatch.js`, `CadetBatch.js` | +2–4 instanced | medium+; skip on low |
| Press-tick haptics | `main.js` | +0 | all (best-effort) |

- All new per-frame work must be matrix writes into preallocated `InstancedMesh`es — never spawn/dispose during play (performance.md §5). Total projected addition: **≤ +6 draw calls**, keeping medium ≤ 60 and high ≤ 80; low tier takes only the +0/+1 items.

---

## 3. Current-state strengths (preserve these)

- **Drag + tap-tap + keyboard all supported** (`GameInput.js`) — satisfies SC 2.5.7 [S26] and MDN input-equivalence [S6]. ✅
- **Forgiving hit spheres** (r = 1.34) with pointer capture; cancelled drags never commit. ✅
- **Tactile DOM buttons** with hover/pressed/focus-visible states (`src/styles.css`). ✅
- **Reduced-motion coverage** across scene, batches, CSS, and capture flash. [S12] ✅
- **Owner symbols in troop labels** (● ▲ ■ ★ ◆) and safe-area-aware HUD. ✅
- **Haptics + procedural audio** for captures; coach card with read-aloud. ✅

## 4. Prioritized implementation checklist

**P0 — readability & contrast blockers (do first)**
- [ ] Ink-keyline all interaction rings (selected/valid/focus) — `FortBatch.syncSelection` + one shared keyline `InstancedMesh` (§2.7, §2.12). [S27]
- [ ] Recolor drag guideline by hovered-target validity (teal-dark/coral-dark/ink + keyline) — `BoardScene.setDrag` (§2.5).
- [ ] Fix troop-label numeral contrast (ink numerals or darker pill) — `src/render/canvas-textures.js` `updateTroopLabel` (§2.12).
- [ ] Enlarge fort hit spheres on small screens (r ≈ 1.8–2.0 when px/world-unit < 25) with overlap check — `FortBatch.hitTest` (§2.3). [Calc]
- [ ] Raise coarse-pointer DOM targets to ≥56–64px via `@media (pointer: coarse)` — `src/styles.css` (§2.3).

**P1 — feedback & direct manipulation**
- [ ] Board-level hover ring for mouse — `GameInput.js` (`hoverId`) + `FortBatch` (§2.1).
- [ ] Invalid-drop board cue: target shake + coral cross ring + distinct soft "nope" sound; opacity-only under reduced motion — `main.js` `onInvalid`, `FortBatch`, `audio.js` (§2.5, §2.9, §2.10).
- [ ] Drag-lift of source fort (reuse pulse spring) + magnetic snap of drag dot to hovered fort — `BoardScene.setDrag`, `FortBatch.sync` (§2.4).
- [ ] Ghost path preview on hover/snap — `PathBatch.js` (+1 pooled instanced mesh) (§2.6).
- [ ] Spatial keyboard cycling (arrows pick by direction) + `not-allowed` cursor on invalid drag targets — `GameInput.js` (§2.8).
- [ ] Press-tick haptic on selection; success double-pulse — `main.js` (§2.10).

**P2 — shape language & polish**
- [ ] Owner shape redundancy on models (pennant/merlon/helmet variants) — `FortBatch.js`, `CadetBatch.js`, tier-gated (§2.11).
- [ ] First-run "tap me" dashed halo on player forts — `FortBatch` + coach copy (§2.3, child-ux.md §1).
- [ ] Portrait-phone board scale-up so visible forts approach ~32–40px — `BoardScene.computePositions`/`fitCamera` (§2.3, §2.11). [Hyp H3]
- [ ] Announce keyboard focus-target changes via the aria-live coach region — `main.js` `onSelection` (§2.7).

**Verification (every PR touching these):**
- [ ] Contrast re-check of every new/changed indicator against all four biome backgrounds (§2.12 table). [S27]
- [ ] `renderer.info` draw calls within tier budgets after additions (§2.13). [performance.md §4]
- [ ] Reduced-motion pass: no shake/lift/pulse; fades ≤150ms only. [S12]
- [ ] Real-device check: 375px phone hit-target ≥64px measured on screen (§2.3). [Calc → verify]

## 5. Hypotheses requiring child playtests [Hyp]

- **H1** Visible hover rings reduce desktop mis-taps (§2.1).
- **H2** Kids discover tap-tap before drag; teach tap-tap first (§2.2).
- **H3** 64px fort targets + larger visible forts reduce mis-taps on phones (§2.3, §2.11).
- **H4** Real-time drag-line validity coloring reduces invalid attempts (§2.5).
- **H5** Ghost path preview raises first-try success (§2.6).
- **H6** Shape-coded owners enable colorblind-independent play (§2.11).
- **H7** Drag-to-connect (Two Dots) and tap-to-place (Kingdom Rush) mechanics — cited in §1 as limited-access references — would need direct observation or playtest validation before borrowing specific mechanics; currently **unverified**.

## 6. Cross-references

- [child-ux.md](child-ux.md) — touch targets, tap alternatives, owner encoding, reduced motion, locales (NL/FR/DE/EN).
- [visual-3d.md](visual-3d.md) — ink outlines, glow, tier budgets, over-bloom readability risk.
- [performance.md](performance.md) — frame budget, draw-call budgets, pooling, disposal.
- [../visual-direction.md](../visual-direction.md) — palette, shape language.
- Original diagram board: [../reference/interaction-patterns.svg](../reference/interaction-patterns.svg).

## 7. Sources (all accessed 2026-12-20)

Reused from the [master registry](../research.md): **S3** three.js instancing example · **S6** MDN PWA best practices · **S7** web.dev animations & performance · **S8** web.dev long tasks · **S9** WCAG 2.2 SC 2.5.8 · **S10** Apple HIG layout · **S12** WCAG 2.2 SC 2.3.3.

Declared here (proposed additions to the master registry; this file's maintainer owns only this file):

| ID | Source | Access note (2026-12-20) |
|----|--------|--------------------------|
| S26 | [W3C WCAG 2.2 — Understanding SC 2.5.7 Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) | Full text retrieved |
| S27 | [W3C WCAG 2.2 — Understanding SC 1.4.11 Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) | Full text retrieved |
| S28 | [Khan Academy Kids](https://www.khanacademy.org/kids) + [download page](https://www.khanacademy.org/kids/download) | Full text + full-page screenshot; browser initially served a "Client Challenge" interstitial, then loaded |
| S29 | [PBS Kids Games](https://pbskids.org/games) + [game shell: Snow Scavenger Hunt](https://pbskids.org/games/play/snow-scavenger-hunt/2590779) | Live pages + in-game screenshots observed via automated browser |
| S30 | [Toca Boca](https://www.tocaboca.com/) + [/apps](https://www.tocaboca.com/apps) | ⚠️ JS-heavy render (blank hero); marketing copy retrieved via fetch only |
| S31 | [Scratch](https://scratch.mit.edu/) + [editor](https://scratch.mit.edu/projects/editor/) | Live editor observed; real mouse-drag test performed; ⚠️ `/about/` returns 404 |
| S32 | [Monument Valley — ustwo games](https://www.monumentvalleygame.com/) | Marketing page only (redirects to `/mv3`); in-game interaction not observed |
| S33 | [Two Dots](https://www.twodots-game.com/) | ⚠️ Store page only; core mechanic not directly observed |
| S34 | [Thinkrolls — Avokiddo](https://www.avokiddo.com/) | Full text + screenshots observed |
| S35 | [Ironhide Game Studio (Kingdom Rush)](https://ironhidegames.com/) | ⚠️ Studio homepage only; gameplay not observed |
