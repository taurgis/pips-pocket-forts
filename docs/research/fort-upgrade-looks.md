# Fort upgrade looks: tier 2 and tier 3 for every hut

Part of the [research index](../research.md). Companion to
[habitat-design-directions.md](habitat-design-directions.md) (the five huts),
[soft-toy-look-and-animals.md](soft-toy-look-and-animals.md) (matte toon look, ink outlines),
[child-ux.md](child-ux.md) (age 7, reduced motion, owner encoding beyond colour) and
[readable-numbers.md](readable-numbers.md) (labels must not be covered or moved around).

Marking: **[S#]** = source (see the end), **[Rec]** = our own design decision. All designs are original.
No other game's art, characters or buildings are copied; only general readability principles are used.

## 0. Problem and constraints (from the code)

- Tiers: `towerTier()` in `src/core/simulation.js` gives tier 2 at 12 troops and tier 3 at 28, with no
  hysteresis. `tierUp` fires only on the way up. A tier drops as soon as troops fall below the threshold.
- Today an upgrade is `FortBatch.pulse()` plus a gold shockwave and a particle burst (`BoardScene.tierUp`).
  After that the fort looks the same as before, so the tier can't be seen during play.
- Geometry contract (`animal-variants.js`): raw habitat radius **≤ 0.85** (the capture pulse goes up to
  ×1.16, so the placed radius stays ≤ 0.99, inside `FORT_CLEARANCE_RADIUS` 1.02). Anything scaled with
  the habitat must stay inside 0.85. Anything outside 0.85, like a platform rim band, must be its own
  unscaled mesh, the same way the owner ring is handled.
- Height: the pole and flag sit on the habitat's `topY`, and the label anchors at `worldTop + FLAG_TOP_Y`
  (0.72). Any kit part above `topY` raises the flag and label, so kits stay under `topY + 0.12`
  (`UPGRADE_TOP_MARGIN`).
- Measured habitat tops (habitat space, origin = platform top): treehouse ≈ 2.54, owl ≈ 1.96,
  cottage ≈ 1.69, rabbit ≈ 0.94, fox den ≈ 0.80. The camera looks mostly down, so **tops and front
  faces carry the read**. Anything under the treehouse deck or behind the cottage roof is wasted.
- Base platform: cream cylinder r 0.91–1.02, top at y 0.26. Owner ring band at y 0.2. Pole r 0.025,
  0.72 tall. Flag spans 0.04–0.54 × 0–0.35.

## 1. How games make level-ups readable at small sizes

- **Silhouette first, colour second.** A recognisable design still reads when filled solid black. At small
  on-screen sizes the silhouette and colour do most of the work, and small details should support the big
  read, not distort it [S1][S2]. For us that means every tier step needs a **shape change visible from
  above**, not only a recolour.
- **A visible change is expected.** Players get confused when upgraded towers look the same and they have
  to compare neighbours or open a menu to tell [S3][S4]. Typical patterns change colour, layout or shape
  per level [S5]. Some games use only a glow colour per level [S6]. That approach is colour-only and
  needs emissive or bloom, so it is rejected here.
- **Preattentive cues: size, shape and colour pop out fast; combinations of cues do not** [S7]. Use
  **one** strong new cue per step, not a cluster of small ones. Use colour sparingly, so gold always means
  the same thing [S7].
- **Never colour alone.** Colour should back up a shape, symbol or pattern, and light/dark contrast helps
  too. About 8% of boys have a red–green deficiency [S8][S9]. Gold `#f6c94c` on cream `#fff4e3` is only
  about 1.4:1 in luminance, so the gold parts need a **dark-gold shaded underside (`#c9962a`)** and must
  stick out of the outline (studs, star points), not only tint a surface. Remember that the low tier has no
  ink outlines.
- **Number of steps.** Two upgrade tiers means two visual steps. Each step **adds** something, nothing gets
  swapped out, so a downgrade is just the reverse: the last thing added goes away. [Rec]

## 2. What reads as "cooler/stronger" to a 7-year-old

- At around age 6, children start to pick up subtle cues, but they still rely on familiar mental models
  and miss abstract symbols. Pair numbers or abstract marks with concrete pictures [S10]. Stars, gold,
  crowns, flowers, lanterns and "a bigger house" are familiar. Chevrons, rank stripes and roman numerals
  are not. [Rec]
- Kids' app guidance: celebrate success with visuals and sound, but **use only essential sounds and
  visuals**, because extra stimuli distract young children [S11]. Rewards that feel controlling can hurt
  long-term motivation, and children pay little attention to constant incentive clutter [S12]. So the
  look should be a calm *status*, not a running reward show. [Rec]
- **Use:** gold trim, a gold star, warm lanterns (plain warm yellow, no emissive), flower crowns, bunting,
  an extra room or a porch. **Avoid:** spikes, cannons, walls with battlements, skulls, fire, dark or
  "evil" upgrades for the enemy. Enemy forts get the **same friendly kit** in their owner colour context.
  Their pennant shape on the flag already encodes ownership. [Rec]

## 3. The shared grammar (one rule for kids to learn) [Rec]

> **Gold ring around the hut = level 2. Gold star on the flag = level 3.**
> Each hut also grows one thing of its own at level 2 and puts on one "party" thing at level 3.

| Tier | Shared, identical on all huts (shape cue) | Hut-specific (`kit2` / `kit3`) |
|------|--------------------------------------------|--------------------------------|
| 1 | nothing (today's look) | – |
| 2 | **Gold rim band** on the platform's top edge: torus r 0.90, tube 0.04, y 0.262, shaded `#c9962a`→`#f6c94c`, plus **4 gold studs** (octahedron r 0.055) at 45°/135°/225°/315°. The studs break the round outline, so the shape still reads in greyscale. Separate unscaled mesh (outside the 0.85 budget). | **"The hut grows"**: one structural addition (room, porch, dormer, ledge) in nature materials with **one gold edge** |
| 3 | Tier-2 items stay. Add a **gold 5-point star finial** on the pole top (outer r ≈ 0.09–0.11, depth 0.04, dark-gold back), facing the camera. | **"The hut dresses up"**: one festive item (bunting, lanterns, flowers) plus one gold flourish echoing the star (star sparkles, crown, gold rims) |

- The flag itself does not change. It stays the owner channel (turquoise star flag / coral stripe pennant).
- Kits use the **vertex-coloured structure material** (as in the in-progress `createHabitatUpgradeGeometries`).
  They use no owner colour, because ownership is already carried by the ring band, flag and accent.
  Gold is the only "tier colour" and is used for nothing else on the hut. The yellow acorn and fox lantern
  orbs are small and stay warmer/paler (`#ffe47a`).
- Star label clearance: the pole top is at `worldTop + 0.67`. A star of r 0.11 on top would reach about
  +0.89, above `FLAG_TOP_Y` (0.72). Either cap the star top at about +0.80 (r 0.09, centre at pole top
  + 0.02) and **add the star's AABB to the label obstacle union** in `FortBatch`, or keep the label anchor
  fixed and accept a short leader. Don't bump `FLAG_TOP_Y` per tier, because that makes labels jump.

## 4. Per-hut kits (habitat space, platform top = y 0, front = +Z)

Budgets: `kit2` ≤ ~80 tris, `kit3` ≤ ~100 tris. Every part: `sqrt(x²+z²) + part radius ≤ 0.85`, top ≤ `topY + 0.12`.
Gold = `#f6c94c` top / `#c9962a` bottom (shadedPart). Wood/leaf/thatch/stone = existing palette constants.

### 4.1 Treehouse (squirrel), top ≈ 2.54, seen mostly as canopy + deck

- **kit2 – lookout pod + gold railing**
  - Lookout pod tucked into the canopy's front-left: bark sphere r 0.15 at (-0.42, 1.86, 0.25), sx 1, sy 0.9.
    Thatch cone roof r 0.17 h 0.14 on top at y 2.02. Gold octahedron tip r 0.035 at y 2.11. Warm round
    window `#ffe47a` (circle r 0.05) on its +Z face. Extent: √(0.42²+0.25²)+0.17 ≈ 0.66.
  - Gold top rail: torus r 0.505, tube 0.034, y 1.30. It encloses the existing bark rail (r 0.50 / 0.028),
    so there's no z-fight.
- **kit3 – lantern string + gold crown leaves**
  - 3 lanterns hanging below the canopy edge at (±0.42, 1.62, 0.18) and (0, 1.66, -0.40): cord cylinder r 0.008 h 0.10
    plus warm-yellow octahedron r 0.045. Stay clear of the owner awning cone (r 0.42 at y 1.62, front): the front
    lanterns sit at its rim ends, not inside it.
  - **Gold crown collar** around the flag-pole foot on the top canopy puff: 5 gold cones r 0.03 h 0.09 on a ring
    r 0.10 at y 2.46, plus gold torus r 0.10 tube 0.02. Top ≈ 2.55 (below 2.66). This echoes the star directly above it.

### 4.2 Cottage (hedgehog), top ≈ 1.69, read = big thatch cone + chimney

- **kit2 – front dormer + gold ridge knob**
  - Dormer on the front roof slope: cream box 0.22 × 0.17 × 0.18 at (0, 1.00, 0.42). The roof radius there is
    about 0.50, so the box is half-embedded. Small thatch-dark cone roof r 0.15 h 0.12 at y 1.14, 4 segments
    rotated 45°. Warm window circle r 0.055 at z 0.52. Visible from above as a new bump on the cone.
  - Gold ridge knob: gold sphere r 0.115 at y 1.52. It encloses the existing r 0.10 ridge ball.
- **kit3 – flower crown + gold garden arch**
  - Ring of 6 flowers (octahedron r 0.04, alternating `FLOWER_PINK` / `FLOWER_YELLOW` / white) at r 0.36,
    y 1.25, embedded in the upper roof cone (its radius at y 1.25 ≈ 0.37). Leave out the flower at the chimney (x 0.24, z −0.18).
  - Gold "welcome arch" over the garden gate: half-torus r 0.13, tube 0.025 at (0, 0.20, 0.78). Extent ≈ 0.81 (inside 0.85).
    Plus a gold band on the chimney pot: torus r 0.055 tube 0.015 at (0.24, 1.43, −0.18).

### 4.3 Fox den, top ≈ 0.80, read = wide mound + dark arched mouth + banner

- **kit2 – back room + stone keystone arch**
  - Second room: earth/grass bump, shaded sphere r 0.27 (EARTH_DARK→LEAF) at (−0.36, 0.30, −0.34), sy 0.75,
    with a warm round window r 0.05 on its outward face. Extent ≈ 0.77. Top ≈ 0.50.
  - Stone arch around the main mouth: half-torus r 0.27, tube 0.05, STONE, at (0, 0.27, 0.64), rx −0.45
    (outside the owner frame r 0.23). Gold keystone box 0.08 × 0.09 × 0.05 at its crown (≈ y 0.52, z 0.70).
- **kit3 – golden archway + lanterns**
  - Flattened gold arc over the two banner posts: half-torus r 0.26, tube 0.022 at (0, 0.70, 0.42), sy 0.45.
    Top ≈ 0.82 (below 0.92). Gold ball finials r 0.035 on both post tops (±0.24, 0.71, 0.42).
  - Two warm lanterns (octahedron r 0.045) sitting on the entrance stones at (±0.22, 0.20, 0.66).

### 4.4 Rabbit warren, top ≈ 0.94, read = grass dome + three dark holes + carrot terrace

- **kit2 – porch hood + golden carrot**
  - Thatch hood over the main hole: half-cone r 0.20 h 0.10 (ConeGeometry with thetaLength π, open) at
    (0, 0.47, 0.64), rx 0.35. Extent ≈ 0.84 at the hood rim, so keep the cone's front edge at z ≤ 0.82.
  - **Golden carrot** in the terrace: gold inverted cone r 0.05 h 0.21 at (0.30, 0.73, 0.06) plus LEAF cone top
    at y 0.87. It's the hut's "prize" and reads instantly to kids.
- **kit3 – gold-rimmed side holes + sunflowers**
  - Gold torus rims on both side holes: r 0.14, tube 0.03, at the existing side-hole transforms
    (x ±0.45/0.47, y 0.22/0.21, z 0.60, ry ∓0.6). These enclose the earth rims (r 0.12–0.13).
  - Two sunflowers by the terrace: stem cylinder r 0.015 h 0.26 plus head (cylinder r 0.06 h 0.02, FLOWER_YELLOW,
    dark-gold centre disc r 0.03). Place them at (−0.05, 0.62→0.92, −0.05) and (0.42, 0.40→0.70, −0.20), heads tilted
    toward the camera (rx −0.6). Top ≤ 0.96.

### 4.5 Owl hollow-tree, top ≈ 1.96, read = tall trunk + round hole + perch branch

- **kit2 – landing ledge + gold hole ring**
  - Half-disc wooden ledge under the hole: cylinder r 0.14 h 0.04 (thetaLength π, front half) at (0, 0.86, 0.26), BARK,
    edge torus-arc in BARK_DARK. Gives the hole a "porch" silhouette from above.
  - Gold ring around the hole: torus r 0.135, tube 0.02 at (0, 1.00, 0.24), outside the owner frame (r 0.112).
- **kit3 – crescent moon charm + star sparkles + gold rim**
  - Gold crescent hanging from the left branch: torus arc r 0.07, tube 0.025, arc ≈ 4.2 rad, at (−0.42, 1.20, 0.0),
    cord r 0.008 h 0.08 up to the branch.
  - Two small gold stars (the shared star shape, r 0.045) set on the front of the canopy tufts at (0.22, 1.70, 0.02) and
    (−0.20, 1.76, 0.04). These repeat the tier-3 star motif.
  - Gold broken-top rim: torus r 0.23, tube 0.05 at y 1.45, enclosing the existing bark rim (r 0.22 / 0.04). It's very
    visible from the top-down camera.

## 5. The upgrade and downgrade moment [Rec]

- **Upgrade (≈ 0.6 s):** keep today's capture spring and the gold shockwave. The new kit **grows in** from scale 0 to
  1.08 to 1.0 over 0.35 s, ease-out-back, around its own anchor. For tier 3, the star pops last (0.15 s delay).
  Burst: 10–14 gold-and-cream particles **in the owner's colour context**. Today `BoardScene.tierUp` always
  passes `'player'`. Use a soft rising 2-note chime for tier 2 and 3 notes for tier 3. No screen shake, no flash,
  and nothing flashes more than 3 times per second [S13].
- **Reduced motion:** the kit appears at full size instantly, with no spring, shockwave or particles. A colour or
  opacity change that doesn't alter size or position doesn't count as motion animation (see child-ux §7), so
  a short ≤ 150 ms brightening of the gold parts is allowed. The chime stays, because sound isn't motion. Today
  `BoardScene.tierUp` already returns before the burst when reduced motion is on, so keep that.
- **Downgrade (gentle):** the highest kit **shrinks out** over 0.4 s, ease-in, no overshoot, no particles, and
  at most a soft low "pop". There's no toast, no sad sound and no red. Children react strongly to losing, so
  the game should keep pointing forward [S14][S15]. The gold ring stays while tier 2 holds, so the fort still
  "looks strong".
- **Hysteresis for the visuals:** `towerTier()` has none, so a fort hovering at 11–13 troops while streaming would
  flicker. Hide a kit only after troops have stayed below the threshold for ≥ 1.0 s **or** dropped 2+ below it.
  Show it immediately on the way up. Keep this purely visual, so the simulation rule stays unchanged.
- **Show only real bonuses:** `towerTier()` also returns 2/3 for enemy forts when `rules.enemyTiers` is off, even
  though `tierApplies()` gives them no bonus. The visual tier should be `tierApplies(owner, rules) ? tier : 1`,
  otherwise the game shows a strength that isn't there. Neutral forts stay at tier 1 already.

## 6. Colour-blind and greyscale safety

- Tier 2 = **studded ring** (silhouette bumps on the platform outline) plus a new hut mass. Tier 3 = **star point
  shape** on the pole plus a top flourish. Both read in greyscale and under deuteranopia/protanopia, because gold
  versus the cream and green nature colours is mostly a lightness/yellow difference, and the shapes carry the cue.
- Use the dark-gold underside on every gold part, so it has edge contrast on cream at low tier (no outlines).
- Check: render the board in greyscale plus a CVD simulation at 390 px width at minimum zoom. Each tier must be
  identifiable by shape alone [S8][S9].

## 7. Performance on the budget iPad (iOS 15)

- Instanced draw: one InstancedMesh draws every instance of a geometry plus material in one call [S16]. Costs, per
  frame, **only when at least one fort shows that tier** (meshes stay `visible=false` otherwise, as in the
  in-progress `FortBatch`):
  - shared gold ring: +1 call (unscaled, radius 0.9 > 0.85 budget)
  - star: +1 call, **or 0** if merged into each variant's `kit3` at `(0, topY + 0.67, 0)`. The spring-scale mismatch
    with the unscaled pole is ≤ 0.1 and only lasts during a pulse.
  - per present variant: `kit2` +1, `kit3` +1. Medium/high tiers double this with outline hulls; skip kit hulls
    on low.
- Worst case with 5 variants and every tier showing: about 12 calls (24 with hulls). Typical play has 2–3 variants
  with tiered forts: about 5–7. To get down to a "few calls total", merge kit2 and kit3 into one geometry per
  variant with a per-vertex `minTier` attribute and a per-instance `tier` attribute. Collapse vertices with
  `minTier > tier` to the origin in an `onBeforeCompile` vertex patch. That gives 1 call per variant and no
  overdraw.
- No emissive, bloom or transparency. "Lanterns" are matte warm yellow, so they work at every quality tier.
  Merged triangles add ≤ ~180 per tiered fort.
- Tests to add: extend `habitatClearanceReport` / `tests/fort-habitats.test.js` so kits are measured too
  (radius ≤ 0.85, top ≤ topY + 0.12), plus `tests/cadet-clipping.test.js` with kits visible.

## 8. Verification checklist

- [ ] All 5 huts × tiers 1/2/3 × player/enemy screenshot sheet at 390×844 and 1280×800, minimum and default zoom.
- [ ] Greyscale plus deuteranopia sim: tier distinguishable by shape alone.
- [ ] Labels: no new collisions or leaders caused by the star; `renderer.info` calls within budget on low tier.
- [ ] Reduced motion: instant swap, no particles; downgrade has no flicker at 11↔12 or 27↔28 troops.
- [ ] Playtest with 7-year-olds: "which fort is strongest?" answered correctly within 5 s without the number.

## Sources

Access: **[opened]** = page retrieved and read during this research (2026-12-21); **[snippet]** = only search
result text seen, so it's used as weak support only.

- [S1] Unity, *How to design a recognizable character for your video game*. Silhouette test, one dominant shape,
  small-size reads via silhouette and colour. https://unity.com/blog/design-recognizable-video-game-characters [opened]
- [S2] 80.lv, *Character design: shape language and readability*. Details should support the main silhouette.
  https://80.lv/articles/character-design-shape-language-and-readability/ [snippet]
- [S3] Path of Exile forum, *Blight: Empowering Tower – unintuitive upgrade paths*. Players can't see upgrades.
  https://www.pathofexile.com/forum/view-thread/3028299 [snippet]
- [S4] itch.io player feedback asking for a visual difference on tower upgrade. https://itch.io/post/12081489 [snippet]
- [S5] ModDB, *Improvement in game logic*. Upgrade levels change colour, layout and shape.
  https://www.moddb.com/news/improvement-in-game-logic [snippet]
- [S6] Samoulele devlog, *Bug fixes / better visual feedback*. Glow colour per tower level (the colour-only pattern we
  reject). https://samoulele.itch.io/td-survivor/devlog/789085/bug-fixes-better-visual-feedback [snippet]
- [S7] C. Healey, *Perception in Visualization* (NC State). Preattentive features, conjunction search.
  https://www.csc2.ncsu.edu/faculty/healey/PP/index.html [snippet]
- [S8] Game Accessibility Guidelines, *Ensure no essential information is conveyed by a fixed colour alone*.
  https://gameaccessibilityguidelines.com/ensure-no-essential-information-is-conveyed-by-a-fixed-colour-alone/ [opened]
- [S9] Xbox Accessibility Guideline 103 (additional channels for visual cues). Original URL now redirects to the docs
  home. https://devdocs.xbox.com/gaming/accessibility/xbox-accessibility-guidelines/103 [snippet]
- [S10] Nielsen Norman Group, *Children's UX: cognitive development*. Age-6 cue reading, familiar mental models,
  pair numbers with pictures. https://www.nngroup.com/articles/kids-cognition/ [opened]
- [S11] Google, *Building for kids: designing engaging apps*. Celebrate with visuals and sound; essential stimuli
  only. https://developers.google.com/building-for-kids/designing-engaging-apps [opened]
- [S12] MDPI *Education Sciences* 13(7):668, rewards and children's attention in a learning game.
  https://www.mdpi.com/2227-7102/13/7/668 [snippet]
- [S13] web.dev, *Learn Accessibility: Animation and motion*. Flash limits, remove non-essential motion,
  `prefers-reduced-motion`. https://web.dev/learn/accessibility/motion [opened]
- [S14] GBGames, *How to handle losing when designing games for young children*.
  https://www.gbgames.com/2014/11/24/how-to-handle-losing-when-designing-games-for-young-children/ [snippet]
- [S15] HCIL (UMD), *Designing feedback & failure in videogames*. Gentle micro-failures, pair failure with a way
  forward. https://medium.com/hcil-at-umd/designing-feedback-failure-in-videogames-55b99d5b1ad1 [snippet]
- [S16] three.js docs, *InstancedMesh*. Fewer draw calls for shared geometry and material.
  https://threejs.org/docs/pages/InstancedMesh.html [snippet]

## Implemented (2026-12-21)

All five kits plus the shared trim/star are built in `animal-variants.js`
(`createUpgradeSharedGeometries`, `createHabitatUpgradeGeometries`) and drawn
by `FortBatch` (hidden meshes cost no draw call). Applied from this doc: display
tier = sim tier only when the bonus applies (enemies need `rules.enemyTiers`),
a 1 s downgrade delay against flicker at 12/28 troops, instant reset on
capture, grow-in with a small overshoot (reduced motion snaps), star kept low
(top ≈ 0.08 above the flag top) so labels don't move. After a browser check
the cottage dormer, roof flowers and the rabbit's golden carrot were enlarged
for readability. `tests/fort-upgrades.test.js` guards clearance (incl. peak
pulse + overshoot), height, tier/owner visibility and the downgrade delay.
