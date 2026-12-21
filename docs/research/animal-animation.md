# Species-Specific Animal Gaits & Procedural Animation Spec — Pip's Pocket Forts

Part of the [research index](../research.md) (proposed addition — this audit writes only this file) plus the optional original reference art `docs/reference/animal-animation.svg`. No source code or other files were modified.

**Marking:** **[S#]** = sourced external fact (registry IDs, §8) · **[Code]** = fact derived from the source files listed below (working tree of 2026-12-20; other agents edit these files live, so line numbers may shift — symbol names are the stable reference) · **[Rec]** = recommendation / design decision for Pip's Pocket Forts, not a source claim · **[Hyp]** = hypothesis — plausible but unverified, needs browser/playtest evidence.

**Audit target:** the five marching cadet variants (`treehouse/squirrel`, `cottage/hedgehog`, `fox-den/fox`, `rabbit-burrow/rabbit`, `owl-nest/owl`) rendered by `CadetBatch` as low-poly merged-geometry `InstancedMesh`es on a phone (390×844 class), for a 7-year-old ([child-ux.md](child-ux.md), [character-glowup.md](character-glowup.md)).

> **Honesty note.** No browser session, no `renderer.info` measurement, no playtest and no perceptual measurement **[M]** was run for this audit. Every runtime figure is **code-derived** **[Code]**; every amplitude/frequency in §4 is a **design proposal** **[Rec]** to be tuned in playtest; perceptual claims ("reads as a hop") are **[Hyp]** until verified. Web sources were fetched on **2026-12-20**; access limits per source are listed in §8–§9.

**Files inspected:** `src/render/animals/CadetBatch.js` (231 lines), `src/render/animals/cadet-spatial.js`, `src/render/animals/animal-variants.js` (470 lines), `src/render/board/BoardScene.js` (1253 lines), `docs/research/character-glowup.md`, `docs/research/performance.md`, `docs/research.md` (source registry), `docs/reference/animal-variants.svg` (style conventions).

---

## 1. Current state: why all animals bob identically [Code]

**One motion formula for all five species.** In `CadetBatch.sync()` (lines 189–193):

```js
const phase = elapsed * 10 + i;                                    // same for every variant
const bob  = this.reducedMotion ? 0 : Math.abs(Math.sin(phase)) * BOB_HEIGHT; // 0.09
const rock = this.reducedMotion ? 0 : Math.sin(phase) * MARCH_ROCK;          // 0.07 (MAX_MARCH_ROCK)
```

- `phase = elapsed * 10 + i` → body roll `sin(phase)` runs at 10 rad/s ≈ **1.59 Hz**; the `|sin|` bob repeats every π rad → ≈ **3.18 Hz**. The only per-cadet variation is the `+ i` instance-index offset (1 rad per slot). Species differ **only in merged geometry**, never in motion. This is the user-reported "all animals bob identically".
- `GROUND_Y = 0.14` (line 16) lifts feet above the positions plane; path tubes sit at ~0.2–0.4 and the road-tube top is 0.315 — feet clear it by design (`cadet-spatial.js` comments; `tests/cadet-clipping.test.js`).
- `reducedMotion` **binary-zeroes** bob and rock (lines 190–191); `BoardScene.setReducedMotion()` (~line 400) propagates the flag to `cadetBatch.reducedMotion`.

**Renderer constraints that shape any animation spec:**

| Constraint | Fact [Code] | Consequence |
|---|---|---|
| Merged geometry | Each variant's body is **one** merged vertex-colored geometry (`mergeGeometries`, `animal-variants.js:191`); accent (scarf + headwear) is a second white-painted merge tinted per-instance via `instanceColor` | Per-part motion (tail wag, ear flop, head turn) is **impossible via instance matrices alone** — all parts of one mesh share one matrix per instance |
| Instancing | 2 `InstancedMesh` per variant (body + accent) → **≤ 10 draw calls** total, independent of army size; `maxCadets = 160` (line 65); `frustumCulled = false` (line 104); `castShadow` **not set** (no cadet shadow pass today) | Whole-body motion is free (matrix rewrite); extra animated parts cost **+1 draw call each** unless done in-shader |
| No articulated limbs | `cadetBase()` feet are two small spheres **merged into the body** (`animal-variants.js:205–206`) | Per-limb footfall animation requires **new leg geometry** at build time, regardless of technique |
| Origin at feet, faces +Z | `CADET_SCALE = 1.5` (`animal-variants.js:23–33`); cadet ≈ **1.3 world units** tall (`cadet-spatial.js`: 0.08 margin ≈ 6% of height) | Squash/stretch via `scale.y` around the feet origin **keeps feet planted** — useful for landing squash |
| Allocation-conscious sync | `sync()` writes matrices/colors only, using preallocated `dummy`/`color`/vector scratch objects; `fortXZ` is a grow-only preallocated `Float32Array` | The no-per-frame-allocation pattern already exists and must be extended, not broken |
| Fort clearance | `cadet-spatial.js` adds a visual scale-down near forts (`clearanceScale`, `MAX_MARCH_ROCK = 0.07` tilt allowance) | New motion (hop arcs, pitch) must respect the same conservative-radius model or re-tune `cadet-spatial.js` (owned by another agent — coordinate) |
| BoardScene wiring | `BoardScene.update(dt, elapsed, game, interaction)` (line 1045) calls `this.cadetBatch.sync(game.groups, this.positions, elapsed)` (line 1051) — **`dt` is not passed to `sync()`**; `group.progress` ∈ [0,1] and tower `positions` are available inside `sync()` | Distance-based phase (§4.6) is computable inside `sync()` from `progress` deltas + path length, without a signature change |

---

## 2. What the research says — sourced species facts [S#]

Facts in this section are sourced; nothing here is a design decision. Recommendations derived from them are in §3–§4.

### 2.1 Squirrel (treehouse)
- Small arboreal squirrels **almost exclusively use asymmetrical gaits, with a preference for full bounds**; asymmetrical gaits increase dynamic stability at small body size (Swinhoe's striped squirrel, 501 video + 451 force trials on instrumented trackways) [S48].
- Gait is **speed-dependent**: squirrels (like rats, mice, cats) use a **bounding gait at fast speeds but a different pattern (e.g. walking) at slow speeds** [S49].
- Free-ranging fox squirrels **decide jumps by trading branch compliance against gap size — compliance weighted ~6× more than gap distance** — learn novel branch mechanics within a few attempts, **reorient their bodies midair**, and use adaptive landing maneuvers (roll forward around the branch, swing underneath, parkour off vertical surfaces); claws make falls rare [S50].
- In above-branch landings, squirrels **use the tail midair to adjust pitch/stability** (high-speed video of 60 landings; leg force + nonprehensile foot torque) [S51 — abstract only, see §9]. Tail counterbalance on narrow supports is documented in squirrel monkeys and tamarins [S52 — summary only, see §9].
- Field-guide baseline: **the squirrel's baseline gait is the bound** ("a squirrel bounds energetically") [S53].

### 2.2 Hedgehog (cottage)
- "Hedgehogs walk in a **slow toddle or with short, rapid steps**, depending upon the species, and **stop frequently to sniff the air**. They are also capable of **short bursts of speed, raising their body high off the ground** as they run on the hairless soles of their feet" [S54].
- All erinaceids walk with a **flat-footed plantigrade gait**; they are small, **short-legged** animals with **large feet** (five toes) [S55].
- European hedgehog average travel speed is only **110–220 yards per hour** (very slow); they swim, climb, squeeze through tight spaces, **curl into a ball when threatened**, and are nocturnal/fossorial [S56].

### 2.3 Fox (fox-den)
- **Canids — foxes, coyotes and dogs — all trot as their baseline gait.** In the trot, **diagonal limbs move in concert** (left front + right rear together, then right front + left rear), with a **brief airborne moment** between diagonal pairs; a red fox **slows into a walk** at low speed (e.g. approaching a scent mark) [S53].
- General quadruped gait theory: the **trot is a 2-beat diagonal gait with a suspension phase**; **walking gaits have no suspension phase** (always ≥1 foot down), running gaits have one or more; limb couplets = trailing limb then leading limb [S58][S59].
- Speed governs gait selection: quadrupeds move **walk → trot → gallop** as speed increases, each gait has an optimum speed, and transitions occur near crossover speeds [S58]; across species, gait mechanics scale with the **Froude number** Fr = v²/(gL), with the trot–gallop transition around **Fr ≈ 2–3** [S67 — abstract only, see §9].
- Red fox: terrestrial, nocturnal/crepuscular, **top speed ~48 km/h**, can **leap obstacles up to 2 m** [S57].
- **Canid tails are NOT used for stabilization**: biomechanical modeling of border collies (marker suits) and Canidae showed removing the tail changes balance/turning ability very little; tails function mainly as **communication** [S60 — preprint, dog data; see §9]. This contrasts with squirrels (§2.1) and means fox-tail animation should be **subtle sway, not dramatic counterbalance**.

### 2.4 Rabbit (rabbit-burrow)
- "Rabbits are among the few mammals that **almost exclusively exhibit a bounding or half-bounding gait in which the hindlimbs push off and move together**" (citing Dagg 1973) [S49].
- ADW lists the European rabbit's key behavior as **saltatorial** — "specialized for leaping or bounding locomotion; jumps or hops" — and notes rabbits **thump their hindlimbs** on the ground to warn of danger [S61].
- Gait definitions: **bound** = 2-beat, front pair together then hind pair together, with suspension; **half-bound** = 3-beat, fore feet staggered then **hind feet together**, with suspension [S58][S59].

### 2.5 Owl (owl-nest)
- **Owl eyes are fixed in their sockets** — owls cannot move their eyes and **must move the head to look around**; head-bobbing helps them **judge position and distance** (triangulate) while the body stays still [S63].
- Owls can rotate their heads **up to 270° in either direction** without cutting off blood supply to the brain, thanks to four vascular/bony adaptations (Johns Hopkins team led by Fabian de Kok-Mercado; reported in the Feb 1, 2013 issue of *Science*) [S62].
- **Silent flight**: owl wings carry a **leading-edge comb (serrations)**, a **velvet-like dorsal surface**, and **trailing-edge fringes** that together suppress aerodynamic and frictional noise (classic description Graham 1934; reviewed in *Interface Focus* 2017) [S65 — full text blocked, see §9]; flow studies conjecture owls **manipulate the near wake / vortex size to suppress the aeroacoustic signal** [S64 — abstract].
- **Owl walking-gait specifics (step length, duty factor, head stabilization while walking) were not found in a retrievable primary source** — treated as **[Hyp]** in §3–§4, informed only by the fixed-eye anatomy [S63] and walking-gait theory [S59].

### 2.6 General gait & animation principles [S#]
- A **gait** is the pattern of limb movement during locomotion; animals **select gait based on speed, terrain, maneuvering and energetic efficiency** [S58].
- Symmetric gaits (walk, trot…) vs asymmetrical gaits (canter, gallops, half-bound); **asymmetrical gaits are largely confined to mammals** because spinal flexion increases stride length [S58][S59].
- **Dynamic similarity**: mammals of different sizes move similarly at the same **Froude number** Fr = v²/(gL); gait transitions occur at characteristic Fr (trot–gallop ≈ 2–3) [S67 — abstract only].
- Animation craft (Thomas & Johnston's 12 principles, secondary summary): **squash & stretch** (volume-preserving), **anticipation** (prepare the audience — a dancer bends knees before jumping), **follow-through & overlapping action** (a galloping horse's mane and tail follow the body — Muybridge), **slow in / slow out** [S66].
- **Foot IK**: reactive foot-IK solving produces sluggish/jerking knees and a "procedural" look; predictive, biomechanically modeled foot IK preserves animation detail and looks more natural (GDC talk overview, Assassin's Creed team) [S68 — overview text only].
- **Reduced motion**: `prefers-reduced-motion` detects a user setting to minimize non-essential motion; scaling/panning large objects are vestibular triggers [S69]; WCAG 2.2 SC 2.3.3 covers animation from interactions [S12].
- **Frame-rate independence**: accumulate state from clamped delta time rather than assuming a fixed frame rate [S15]; JS-driven canvas animation runs on the main thread (not compositor-threaded) [S7].
- Practitioner reference: a gait guide for animators analyzing footfalls of walk/amble/trot/pace/canter/gallop, noting **air time increases with speed** [S70 — secondary/practitioner source].

---

## 3. From facts to motion — species motion hypotheses

Each row separates the **sourced baseline** from the **proposed translation** into cadet motion. All translations are **[Rec]**; perceptual outcomes are **[Hyp]** until playtest.

| Species | Baseline gait [S#] | Proposed body motion [Rec] | Proposed appendix motion [Rec] (rationale) |
|---|---|---|---|
| Squirrel | Full bound, speed-dependent (bound fast / walk slow) [S48][S49][S53] | Parabolic **hop arc** per bound cycle; nose-up pitch at push-off (**anticipation** [S66]), nose-down at landing; landing squash | **Tail counter-rotates opposite body pitch, lagging ~¼ cycle** (tail adjusts midair pitch [S51]; follow-through [S66]); slow-speed blend to small 4-beat walk bob [S49] |
| Hedgehog | Slow toddle / short rapid steps; frequent sniff stops; plantigrade, short legs [S54][S55][S56] | **High-frequency, low-amplitude** bob; **side-to-side waddle roll** at step frequency; body held **low**; periodic **pause-and-sniff** (bob→0, slight nose-down) [S54]; speed burst raises body [S54] | None needed — spines/tail are static silhouette [Code] |
| Fox | Trot baseline: diagonal pairs in concert + brief suspension; walk when slow [S53][S58] | **Two vertical bounces per stride** (one per diagonal beat); slight **roll toward the supporting diagonal pair**; head held steady (counter-pitch) | **Tail: low carry + gentle lateral sway lagging the stride ~¼ cycle — deliberately subtle, NOT counterbalance** [S60]; follow-through [S66] |
| Rabbit | Half-bound: hindlimbs push off **together**; saltatorial [S49][S61] | **One** parabolic hop per cycle (hind-sync → single bounce, not two); **anticipation crouch** before push-off; **volume-preserving squash on landing / stretch at apex** [S66] | **Ears trail back in ascent, flop forward on landing with 100–150 ms lag and 2–3 decaying swings** (follow-through/overlapping action [S66]) — ear motion itself is [Rec], no strong source found (§9) |
| Owl | Walking gait, no suspension [S59]; fixed eyes → head must stabilize gaze [S63] **[Hyp] for walking specifics** | **Minimal** vertical bob; long stance (deliberate steps) **[Hyp]**; body pitch/roll small | **Head counter-rotates to stay level** while body moves (fixed eyes [S63]); periodic **head-yaw scan with hold** (≤ ~80°, far inside the 270° ability [S62]) with micro head-bobs for triangulation [S63]; wings flare slightly for balance **[Rec]**; no flutter (silent flight [S64][S65]) |

---

## 4. Implementation spec for the current instanced renderer

### 4.1 Constraints and budgets [Code]
- Draw-call budgets per tier: **≤ 80 / 60 / 40** (High/Medium/Low) ([performance.md](performance.md) §4). Cadets currently cost **≤ 10** draws (2 × 5 variants).
- JS budget **≤ 6–8 ms per 16.6 ms frame** ([performance.md](performance.md) §1); render-on-demand where possible (§1) — cadet motion only matters while groups are marching.
- Low-tier total was already estimated at **≈ 30 + N label sprites** ([character-glowup.md](character-glowup.md) §2) — any cadet draw-call increase must be coordinated with the label-sprite reduction (P0-3 there).
- No per-frame allocations; extend the existing preallocated-scratch pattern (`dummy`, `color`, vectors, grow-only `fortXZ`) [Code].
- New vertical/pitch motion must stay inside the `cadet-spatial.js` conservative-radius/tilt model (`MAX_MARCH_ROCK = 0.07` today) or that module must be re-tuned **by its owner** — flagged as a cross-agent dependency [Code].

### 4.2 Tier 1 — per-species whole-body motion via the instance matrix only (0 extra draw calls) [Rec]

Everything below is computed per instance inside `sync()` and written through the existing `pose()` path (extend `pose()` to accept pitch/yaw/scale-xyz instead of only `rock` + uniform scale). Because geometry origin is at the feet [Code], `scale.y` squash keeps feet planted.

**Per-species parameter set** (starting values **[Rec]**, world units; cadet ≈ 1.3 wu tall, body ≈ 0.5 wu long; tune in playtest):

| Parameter | Squirrel | Hedgehog | Fox | Rabbit | Owl |
|---|---|---|---|---|---|
| Cycle frequency @ march speed | 2.0–2.6 Hz (bound) | 5–7 Hz (short steps) [S54] | 1.4–2.0 Hz stride; bounce at **2×** (diagonal beats) [S53] | 1.6–2.4 Hz (hop) | 1.0–1.6 Hz (deliberate) [Hyp] |
| Vertical shape | parabolic hop | abs(sin) micro-bob | sin bounce ×2/stride | parabolic hop (single) | abs(sin) micro-bob |
| Vertical amplitude | 0.10–0.16 wu | 0.015–0.03 wu | 0.03–0.05 wu | 0.12–0.20 wu | 0.01–0.02 wu |
| Body pitch | ±0.10–0.18 rad (up at push-off, down at landing) | ~0 (±0.02 nose-down at sniff) | ±0.04 rad | +0.15–0.20 push-off / −0.10 landing | ±0.03 rad |
| Body roll | ±0.03 rad | **±0.05–0.09 rad waddle** @ step freq | ±0.03–0.05 rad alternating with diagonal pair | ±0.02 rad | ±0.02 rad |
| Squash/stretch (scale around feet origin [Code]) | land 0.90–0.94 y / push 1.05–1.08 y, ~100 ms | none (or 0.98 constant low stance) | subtle 0.97–1.03 y | **land 0.88–0.92 y + 1.06–1.10 xz, 100–150 ms; stretch 1.06–1.10 y at apex** [S66] | none |
| Special behaviors | slow-speed blend to 4-beat walk bob 0.02–0.03 wu @ 4–6 Hz [S49] | **sniff pause** every 2.5–4 s: 0.4–0.8 s bob→0 + nose-down −0.1 rad [S54]; burst raises stance [S54] | high-speed blend toward gallop arc 0.08–0.12 wu [S58] | **anticipation crouch** 80–120 ms before push-off [S66] | **head-yaw scan** every 3–5 s (Tier 2, §4.3/4.4) |
| Reduced-motion behavior | hop → ≤0.02 wu smooth bob | waddle ×0.12; no sniff pauses | bounce ×0.12 | hop → ≤0.02 wu; no squash | bob ×0.12; no scans |

**Phase offsets (desynchronization):** per-instance offset `φ = 2π · fract(hash01(stableGroupKey))` with `stableGroupKey = "${group.from}→${group.to}"` (deterministic string hash, same convention as `variantIndexFor` [Code] — **no `Math.random`**). Fallback when keys collide: golden-angle increment `2.39996 rad × slotIndex`. This stops a marching column from moving in lockstep while staying deterministic across frames and level restarts.

### 4.3 Tier 2A — separate part `InstancedMesh`es (+1 draw call per animated part per variant) [Rec]

Split an animatable part out of the merged body geometry at build time (`animal-variants.js` — owned by another agent; coordinate), give it its own `InstancedMesh` sharing the variant's instance count, and compute its per-instance matrix on the CPU as `bodyMatrix × partLocalPivotTransform(phase)`. Pivots are baked at build time (e.g. tail root at the torus arc start; ear base at the head sphere).

| Part | Species | Extra draws (max) | Notes [Code]/[Rec] |
|---|---|---|---|
| Curled tail | squirrel | +1 | Highest readability value: counter-rotation vs body pitch (§3) [S51][S66] |
| Long ears (both, one mesh) | rabbit | +1 | Flop/lag (§3) [S66]; both ears in one mesh share one matrix — acceptable for symmetric flop |
| Tail | fox | +1 | Subtle sway only [S60] |
| Head (+ headwear) | owl | +1 | Head stabilization + scan is the owl's signature [S63]; move acorn-cap/headband-style accent pieces for the owl into the head mesh so owner color still rides via `instanceColor` on that mesh |
| **Selective total** | | **+4 → ≤ 14 cadet draws** | Fits budgets if label sprites are controlled ([character-glowup.md](character-glowup.md) P0-3) |
| All parts, all variants (head+tail+ears+legs everywhere) | all | up to +15–20 → ~25–30 | **Risky on the ≤40 low tier** — not recommended as a first step |

Implementation notes [Code]: new part geometries must be painted with the existing `paint()` helper (body material uses `vertexColors: true`); fur parts share `materials.body`, owner-tinted parts share `materials.accent` + `setColorAt`; adding meshes to `this.group` keeps them inside the existing `dispose()` traversal; `frustumCulled = false` and `DynamicDrawUsage` should match the existing meshes.

### 4.4 Tier 2B — shader/vertex part animation via part tagging (0 extra draw calls, medium risk) [Rec]

Keep 2 draws per variant and animate parts **in the vertex shader**:

1. **Build time** (`animal-variants.js`): tag every merged part with custom attributes — `aPartId` (float) and `aPivot` (vec3, part pivot in local space). The existing `part()` helper is the natural injection point. Tag the **accent** geometry with the same IDs so headwear follows the head.
2. **Per frame** (`CadetBatch.sync()`): write a per-instance `aPhaseOffset` into a **preallocated** `InstancedBufferAttribute` (`Float32Array(maxCadets)` per variant, grow-only like `fortXZ` [Code]) from the stable group-key hash (§4.2); set `needsUpdate`. ~160 floats per variant per frame — negligible.
3. **Material** (`createCadetMaterials()`): inject via `material.onBeforeCompile` into the `MeshStandardMaterial` vertex shader — rotate `transformed` (and `objectNormal`) around `aPivot` by `angle = f(uTime, aPhaseOffset, aPartId)` for the parts that species animates; uniforms per variant (`uTime`, per-part amplitudes). three.js docs pages are JS-rendered and were not fully retrievable in this audit (same limitation as registry S2/S4) — verify chunk names against the pinned three.js version before implementing.
4. **Shadows**: only needed if `castShadow` is ever enabled on cadets (not set today [Code]) — then a matching `customDepthMaterial` is required or shadows will not follow the vertex animation.

**Feasibility by motion type:** tail wag, ear flop, head turn/stabilization, wing flare, and even simple **limb swing** (rotating leg vertices around a hip pivot) are all expressible as pivot rotations in-shader. **True foot planting** (locking a foot in world space during stance) is **not** expressible as a pure local vertex rotation — it needs world-space IK. Approximate it by phase-locking swing so foot velocity ≈ 0 at mid-stance [Rec], or do per-part matrices on the CPU (Tier 2A), where a flat-path stance lock (hold foot at ground height during stance phase) is straightforward [S68 rationale: reactive vs predictive IK quality].

### 4.5 Decision table — what needs which technique

| Motion | Tier 1 (instance matrix) | Tier 2A (part mesh, +1 draw) | Tier 2B (shader tag, 0 draws) |
|---|---|---|---|
| Body bob / hop arc / pitch / roll / lean / squash-stretch | ✅ yes (whole body) | — | — |
| Tail wag / counter-rotation | ❌ (merged) | ✅ CPU pivot matrix | ✅ pivot rotation in shader |
| Ear flop (rabbit/fox) | ❌ | ✅ | ✅ |
| Head turn / stabilization / scan (owl) | ❌ | ✅ (move headwear into head mesh) | ✅ (tag accent too) |
| Wing flare (owl) | ❌ | ✅ | ✅ |
| Limb swing | ❌ no leg geometry exists [Code] | ✅ requires **new leg geometry** at build time | ✅ same — geometry still required |
| **True foot planting** (world-space stance lock) | ❌ | ✅ CPU per-part matrices (flat paths) | ❌ pure vertex shader cannot; approximate only [S68] |

**Recommended sequence [Rec]:** ship **Tier 1 first** (0 draws, low risk, already fixes "all animals bob identically" at body level), then add **Tier 2A selective parts** (squirrel tail, rabbit ears, owl head — the three highest-readability appendages; +3–4 draws), and treat **Tier 2B** as the scalable follow-up if more parts are wanted without draw-call growth.

### 4.6 Frame-rate-independent, distance-based phase [Rec] (principle [S15])

Current code advances phase by wall-clock (`elapsed * 10` [Code]) — at different march speeds the feet skate and the bob rate is wrong for the distance covered. Replace with **stride-based phase accumulation** inside `sync()` (no signature change needed — `group.progress` and both endpoint `positions` are already available [Code]):

```
Δdist   = |progress_now − progress_prev| · |end − start|        // world units traveled this frame
Δphase  = 2π · Δdist / strideLength[species]                    // one cycle per stride
phase  += Δphase                                                // per group, stored in a preallocated map/array
speed   = EMA(Δdist / Δt),  Δt = clamp(elapsed − prevElapsed, 0, 0.1 s)
ampScale = clamp(speed / speedRef[species], 0.35, 1.6)          // speed-dependent amplitude [S58][S67]
```

- **Stride lengths (starting values [Rec], world units):** hedgehog 0.12–0.20 (short steps [S54]), owl 0.30–0.45, fox 0.60–0.90 (trot), squirrel 0.70–1.00 (bound), rabbit 0.60–0.90 (hop). Because phase advances by **distance**, 30/60/144 fps produce identical motion per unit distance [S15].
- **Gait blending by speed** [S49][S58]: smoothstep (helper already exists in `cadet-spatial.js` [Code]) between each species' slow-gait and fast-gait parameter sets (e.g. squirrel walk↔bound, fox walk↔trot↔gallop) using `speed / speedRef`.
- Time-based behaviors (hedgehog sniff pauses, owl scans) accumulate **clamped** `Δt`, never raw `elapsed` deltas, so a backgrounded tab cannot jump the phase [S15].
- Store `progress_prev` per group in a **preallocated, grow-only** structure keyed by the stable group key (§4.2); clear it in `setLevelContext()`/level change alongside `variantCache` [Code pattern].

### 4.7 No per-frame allocations [Rec] (extends existing [Code] practice)

- Reuse the existing scratch objects (`this.dummy`, `this.color`, `this.start/end/direction/position`) — do not create `THREE.Vector3`/`Color`/`Object3D` inside `sync()`.
- Preallocate per variant: `Float32Array(maxCadets)` phase-offset buffer (Tier 2B) and per-part scratch matrices (Tier 2A); grow-only reallocation mirrors `fortXZ` [Code].
- Uniform updates via `uniform.value = …` writes only; no shader recompiles per frame (`material.needsUpdate` only on tier/variant changes).
- Avoid array/object literals in the hot loop; hoist per-species parameter tables to module-level frozen objects (same convention as `ANIMAL_VARIANTS` [Code]).

### 4.8 Draw-call budget impact [Code] + [Rec]

| Configuration | Cadet draws (max) | Δ vs today | Budget check |
|---|---|---|---|
| Today | 10 (2 × 5 variants) | — | within ≤80/60/40 [Code performance.md §4] |
| **Tier 1** (whole-body per species) | 10 | **0** | ✅ recommended first step |
| Tier 2A selective (squirrel tail, rabbit ears, fox tail, owl head) | 14 | +4 | ✅ if label sprites are reduced per [character-glowup.md](character-glowup.md) P0-3 (low-tier total was est. ≈ 30 + N) |
| Tier 2A all parts everywhere | ~25–30 | +15–20 | ⚠️ risks the ≤40 low tier — avoid initially |
| **Tier 2B** (shader part tagging) | 10 | **0** | ✅ draw-wise; medium implementation risk (§4.4) |

Triangle cost is unchanged in Tier 1/2B; Tier 2A only re-partitions existing triangles (plus any new leg geometry, which would add a small amount — estimate after modeling [Hyp]).

### 4.9 Reduced-motion alternative [Rec] (wiring [Code]; principles [S12][S69])

- Replace the current **binary zero** of bob/rock [Code lines 190–191] with a **motion scale**: `motionScale = reducedMotion ? 0.12 : 1` applied to all oscillation amplitudes (frequencies unchanged or halved). Essential motion — translation along the path and heading — is retained ([character-glowup.md](character-glowup.md) §5; [child-ux.md](child-ux.md) §7).
- Under reduced motion **disable**: hop arcs (replace with ≤0.02 wu smooth bob), squash/stretch, head-yaw scans, sniff pauses, anticipation crouches. No overshoot anywhere.
- When the toggle flips, **fade amplitudes over ≤150 ms** rather than snapping [S12].
- Honor `prefers-reduced-motion` at boot [S69] **and** the in-game toggle through the existing `BoardScene.setReducedMotion()` → `cadetBatch.reducedMotion` path [Code ~line 400] — the boot-time caller was **not inspected in this audit**; verify wiring during implementation.
- Optional static fallback: freeze each species at a characteristic mid-stance pose (squirrel mid-bound tail-up, owl head-level) so silhouettes still read without motion [Rec].

### 4.10 Consolidated per-species spec (the deliverable)

All values **[Rec]** starting points; [S#] = sourced rationale; **[Hyp]** = unverified. "Tier" = minimum technique needed (§4.5).

| Species | Cycle & vertical [Rec] | Body attitude [Rec] | Appendages [Rec] | Phase relationships [Rec] | Tier | Reduced motion [Rec] |
|---|---|---|---|---|---|---|
| **Squirrel** | Bound 2.0–2.6 Hz; parabolic hop 0.10–0.16 wu; slow-speed walk blend 4–6 Hz, 0.02–0.03 wu [S48][S49] | Pitch ±0.10–0.18 rad (nose-up push-off = anticipation [S66]); roll ±0.03; land squash 0.90–0.94 y ~100 ms | Tail counter-rotates vs pitch, amp ±0.15–0.25 rad [S51][S66] | Tail lags body pitch by 0.20–0.30 cycle; per-instance hash offset (§4.2) | T1 + T2 tail | Hop→≤0.02 wu bob; tail amp ×0.12; no walk-blend popping |
| **Hedgehog** | Toddle 5–7 Hz [S54]; abs(sin) bob 0.015–0.03 wu; low stance (y-scale 0.92–0.96) [S55] | Waddle roll ±0.05–0.09 rad @ step freq; sniff pause every 2.5–4 s (0.4–0.8 s, bob→0, nose-down −0.1 rad) [S54]; burst raises stance [S54] | none | Step-frequency roll; pause timer on clamped Δt (§4.6) | T1 only | Waddle/bob ×0.12; **no pauses** |
| **Fox** | Trot stride 1.4–2.0 Hz; bounce at **2× stride**, 0.03–0.05 wu [S53][S58]; high-speed gallop blend arc 0.08–0.12 wu [S58] | Roll ±0.03–0.05 rad alternating with diagonal pair; pitch ±0.04; head counter-pitch −0.7× body pitch **[Hyp]** | Tail low carry, lateral sway ±0.08–0.12 rad — **subtle, not counterbalance** [S60][S66] | Bounce peaks at each diagonal beat (2 per stride); tail lags stride 0.25 cycle | T1 + T2 tail (optional) | Bounce ×0.12; no gait-blend popping |
| **Rabbit** | Half-bound hop 1.6–2.4 Hz; **single** parabolic arc 0.12–0.20 wu per cycle (hind-sync) [S49][S61] | Anticipation crouch 80–120 ms pre-push (squash 0.88–0.92 y) [S66]; pitch +0.15–0.20 push-off / −0.10 landing; land squash 0.88–0.92 y + 1.06–1.10 xz 100–150 ms; apex stretch 1.06–1.10 y [S66] | Ears trail back −0.25–0.35 rad in ascent, flop forward on landing, 100–150 ms lag, 2–3 decaying swings [S66]; cotton-tail jiggle 0.02 wu | One bounce per cycle (not two); ears lag body 0.15–0.20 cycle | T1 + T2 ears | Hop→≤0.02 wu; no squash/crouch; ears static |
| **Owl** | Deliberate walk 1.0–1.6 Hz **[Hyp]**; abs(sin) bob 0.01–0.02 wu; long stance, no suspension [S59] | Pitch ±0.03, roll ±0.02; **head counter-rotates to hold level** (pitch/roll × −0.8…−1.0) [S63] | Head-yaw scan every 3–5 s to ±0.8–1.4 rad with 0.3–0.5 s hold (≤~80°, inside 270° ability [S62]) + 2–3 micro head-bobs (triangulation [S63]); wings flare ±0.04–0.08 rad **[Rec]**; no flutter (silent flight [S64][S65]) | Head counter-phase 0.5 cycle vs body; scan timer on clamped Δt | T1 + T2 head (highest value) | Bob ×0.12; **no scans**; head held level statically |

---

## 5. Test checklist — browser/playtest evidence required ( **not run in this audit** )

- [ ] `renderer.info.render.calls` per tier with a full march (up to 160 cadets): cadets ≤ 10 (Tier 1) / ≤ 14 (Tier 2A selective); scene total within **≤ 80/60/40** ([performance.md](performance.md) §4), with label sprites at their post-P0-3 count.
- [ ] **Frame-rate independence:** at 30/60/120/144 fps (dev overlay or throttled runs), phase-vs-distance curves match; no phase jump after tab backgrounding (dt clamp, §4.6) [S15].
- [ ] **No per-frame allocations:** allocation profiler during a 60 s march shows a flat heap; JS frame time within the ≤ 6–8 ms budget ([performance.md](performance.md) §1).
- [ ] **Phase continuity on re-pack:** when groups move between variant meshes (instance indices change), no visible popping — per-instance phase comes from the stable group-key hash, not the slot index (§4.2).
- [ ] **Foot-slide check:** at slow/medium/fast march speeds, the contact point does not visibly skate; tune `strideLength` per species (§4.6) until it doesn't [S68 rationale].
- [ ] **Clearance regression:** hop arcs/pitch stay inside the `cadet-spatial.js` conservative model (or that module is re-tuned by its owner); re-run `tests/cadet-clipping.test.js`.
- [ ] **Reduced motion:** with `prefers-reduced-motion` and with the in-game toggle, all five species show ≤ ~12% amplitude, no hops/scans/pauses/squash, translation retained, toggle fades ≤ 150 ms [S12][S69].
- [ ] **Readability playtest [Hyp]:** at the ≥ 12–14 CSS px target size ([character-glowup.md](character-glowup.md) P0-2), naive viewers (incl. kids) can tell species apart **by motion alone** in a blinded A/B against the current identical bob.
- [ ] **Real devices:** low/mid Android + iPhone SE-class, portrait + landscape; rolling-FPS hysteresis still downgrades correctly ([performance.md](performance.md) §3).
- [ ] **Shadows (only if enabled later):** `customDepthMaterial` matches Tier 2B vertex animation — no shadow/body mismatch (§4.4).
- [ ] **Disposal:** after 10 level restarts, `memory.geometries`/`memory.textures` return to baseline; new Tier 2A part meshes are covered by `CadetBatch.dispose()` (they are, if added to `this.group` [Code]).
- [ ] **SVG cross-check:** implemented amplitudes match `docs/reference/animal-animation.svg`; deviations documented here.

---

## 6. Reference art

`docs/reference/animal-animation.svg` (original vector art, created with this audit): five panels — one per species — each with a side-view cadet silhouette, the proposed motion arcs/arrows, and a **footfall timeline strip** (stance blocks vs suspension gaps) drawn from the sourced gait patterns [S48]–[S61]. Amplitudes in the art are **design proposals [Rec]**, not measurements. Style follows the existing `docs/reference/*.svg` boards (1440×900, self-hosted font names only, palette per `docs/visual-direction.md`).

---

## 7. Reused registry sources

[S2] three.js docs — WebGLRenderer (JS-rendered docs; access limitation applies to all three.js doc pages) · [S4] three.js manual — Tips/Optimization index (article bodies not retrievable) · [S7] web.dev — Animations and performance · [S12] W3C WCAG 2.2 — SC 2.3.3 Animation from Interactions · [S15] Glenn Fiedler — Fix Your Timestep. Full citations in [../research.md](../research.md) and [character-glowup.md](character-glowup.md) §8.

## 8. Sources declared here (proposed additions to the master registry; this file's maintainer owns only this file)

All URLs accessed **2026-12-20**. "Full text" = page content retrieved and quoted above; "abstract/summary only" = facts taken from search-indexed abstracts or secondary reports because the primary full text was blocked — **verify before merging into the registry**.

| ID | Source | URL | Access note |
|----|--------|-----|-------------|
| S48 | Wölfer, Aschenbach, Michel & Nyakatura (2021), *Mechanics of Arboreal Locomotion in Swinhoe's Striped Squirrels*, Front. Ecol. Evol. 9:636039 | https://www.frontiersin.org/journals/ecology-and-evolution/articles/10.3389/fevo.2021.636039/full | Full text retrieved |
| S49 | Hall, Stubbs, Anderson, Greenacre & Crouch, *Rabbit Hindlimb Kinematics and Ground Contact Kinetics During the Stance Phase of Gait* (Univ. of Tennessee; NSF Public Access Repository) — incl. the Dagg 1973 half-bound quote and the squirrel speed-dependent gait note | https://par.nsf.gov/servlets/purl/10391651 | Full text retrieved |
| S50 | Hunt, Jinn, Jacobs & Full (2021), *Science* 373(6555):697 — fox-squirrel leaping decisions/landings | https://science.sciencemag.org/content/373/6555/697 · summary: https://news.berkeley.edu/2021/08/05/leaping-squirrels-parkour-is-one-of-their-many-feats-of-agility/ | Science page not fetched (paywall); Berkeley News full text retrieved |
| S51 | *Free-ranging squirrels perform stable, above-branch landings by balancing using leg force and nonprehensile foot torque*, J. Exp. Biol. 228(7):jeb249934 | https://journals.biologists.com/jeb/article/228/7/jeb249934/367603/ | **Full text blocked**; abstract via search index only |
| S52 | *An agile tail is a boon in trees* (Inside JEB commentary), J. Exp. Biol. 224(15):JEB236885 — tail counterbalance in squirrel monkeys/tamarins | https://journals.biologists.com/jeb/article/224/15/JEB236885/271075/An-agile-tail-is-a-boon-in-trees | **Summary via search index only** |
| S53 | Crooked Path (crowspath.org), *Animal Gaits: A Field Guide to Mammal Movement Patterns* — baseline gaits (canids trot, squirrels bound), trot diagonal couplets + suspension | https://crowspath.org/natural-history/wildlife/gaits/ | Full text retrieved; naturalist secondary source (follows Elbroch tracking schemes) |
| S54 | Encyclopaedia Britannica, *Hedgehog* — "slow toddle or short, rapid steps… stop frequently to sniff… short bursts of speed, raising their body" | https://www.britannica.com/animal/hedgehog-mammal | Full text retrieved |
| S55 | Encyclopedia.com, *Gymnures and hedgehogs (Erinaceidae)* — plantigrade flat-footed gait, short legs, large feet | https://www.encyclopedia.com/environment/encyclopedias-almanacs-transcripts-and-maps/gymnures-and-hedgehogs-erinaceidae | Full text retrieved |
| S56 | Animal Diversity Web, *Erinaceus europaeus* — 110–220 yards/h average speed; curl-into-ball; nocturnal | https://animaldiversity.org/accounts/Erinaceus_europaeus/ | Full text retrieved |
| S57 | Animal Diversity Web, *Vulpes vulpes* — top speed ~48 km/h; leaps ≤ 2 m; terrestrial, nocturnal/crepuscular | https://animaldiversity.org/accounts/Vulpes_vulpes/ | Full text retrieved |
| S58 | Wikipedia, *Gait* — gait definition; speed-governed selection & optimum speeds; lateral vs diagonal sequences; suspension phases; bound/half-bound definitions | https://en.wikipedia.org/wiki/Gait | Full text retrieved; tertiary source — definitions only |
| S59 | Veterian Key, *Gaits and interlimb coordination* (veterinary textbook chapter mirror; cites Hildebrand 1965, *Science* 150:3657) — symmetric/asymmetric classification, couplets, suspension | https://veteriankey.com/gaits-and-interlimb-coordination/ | Full text retrieved |
| S60 | Rottier et al. (2022), *Tail wags the dog is unsupported by biomechanical modeling of Canidae tails use during terrestrial motion*, bioRxiv DOI 10.1101/2022.12.30.522334 | https://phys.org/news/2023-01-extensive-dogs-tails-stabilization.html (report) · https://www.biorxiv.org/content/10.1101/2022.12.30.522334 (preprint) | **Preprint not fetched**; phys.org report full text retrieved. Dog (border collie) data + Canidae modeling — extrapolation to foxes is ours [Rec] |
| S61 | Animal Diversity Web, *Oryctolagus cuniculus* — saltatorial locomotion; hindlimb thumping | https://animaldiversity.org/accounts/Oryctolagus_cuniculus/ | Full text retrieved |
| S62 | EurekAlert!/Johns Hopkins Medicine (2013-01-31), *Owl mystery unravelled* — 270° head rotation, four vascular adaptations (de Kok-Mercado et al., *Science*, Feb 1 2013 issue) | https://www.eurekalert.org/news-releases/469762 · https://hub.jhu.edu/2013/01/31/owls-rotate-heads-without-injury/ | Full text retrieved (both) |
| S63 | Audubon magazine / BirdNote (2016-01-20), *Why Do Owls Bob Their Heads?* — eyes fixed in sockets; head-bobbing triangulates distance | https://www.audubon.org/magazine/why-do-owls-bob-their-heads | Full text retrieved |
| S64 | Lawley et al. (2018), *Unique flow features of the silent southern Boobook owl wake during flapping flight*, arXiv:1804.08772 | https://arxiv.org/abs/1804.08772 | Abstract retrieved |
| S65 | Graham (1934) owl-wing description, as reviewed in *Features of owl wings that promote silent flight*, Interface Focus 7(1):20160078, DOI 10.1098/rsfs.2016.0078 — leading-edge comb, velvet dorsal surface, trailing-edge fringes | https://royalsocietypublishing.org/doi/10.1098/rsfs.2016.0078 | **Full text blocked** (publisher, PMC mirror and OUP all unreachable); feather facts from search-indexed summaries — verify before merge |
| S66 | Wikipedia, *12 basic principles of animation* — squash & stretch, anticipation, follow-through & overlapping action, slow in/out (secondary summary of Thomas & Johnston, *The Illusion of Life*) | https://en.wikipedia.org/wiki/12_basic_principles_of_animation | Full text retrieved; secondary source |
| S67 | Alexander & Jayes (1983), *A dynamic similarity hypothesis for the gaits of quadrupedal mammals*, J. Zool. 201:135–352, DOI 10.1111/j.1469-7998.1983.tb04266.x — Froude number, Fr ≈ 2–3 trot–gallop transition | https://zslpublications.onlinelibrary.wiley.com/doi/10.1111/j.1469-7998.1983.tb04266.x | **Abstract via search index only**; Wiley page not fetched |
| S68 | GDC Vault, *Fitting the World: A Biomechanical Approach to Foot IK* (Clifford Roche, Carlos Torres-Cros) — reactive vs predictive foot IK | https://www.gdcvault.com/play/1023316/Fitting-the-World-A-Biomechanical | Session overview text retrieved; video requires GDC Vault membership |
| S69 | MDN, *prefers-reduced-motion* CSS media feature | https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion | Full text retrieved |
| S70 | Animator Notebook, *A guide to quadrupeds' gaits* — practitioner footfall analysis; air time increases with speed | https://www.animatornotebook.com/learn/quadrupeds-gaits | Introduction retrieved; practitioner secondary source |

## 9. Access limits & verification status

- **Blocked / not retrievable during this audit:** S51 full text (JEB), S65 full text (Royal Society Publishing; PMC5206597 and the OUP *Integrative Organismal Biology* review also unreachable; an MDPI biomimetics review URL 404'd), S67 Wiley page (abstract via index only), S60 preprint itself (report retrieved), S50 *Science* page (paywalled; Berkeley News retrieved), the Wildpro/Twycross zoo hedgehog literature report (network failure), GDC Vault video (membership; overview text retrieved), and all three.js docs article bodies (JS-rendered — same limitation as registry S2/S4).
- **Weak-source areas (treated as [Rec]/[Hyp], not [S]):** rabbit ear motion and thermoregulation (only low-quality secondary sources found); owl walking-gait specifics and head stabilization *while walking* (informed by fixed-eye anatomy [S63] + gait theory [S59] only); hedgehog "waddle" as a formal gait term (Britannica's "slow toddle / short, rapid steps" [S54] is the sourced wording).
- **No browser session, no `renderer.info`, no playtest, no pixel measurements [M]** were produced for this audit. All runtime figures are [Code]-derived from the working tree of 2026-12-20; all motion amplitudes/frequencies in §4 are [Rec] starting points; all perceptual claims are [Hyp] pending §5.
- **Live-repo caveat:** `CadetBatch.js`, `BoardScene.js` and `cadet-spatial.js` are edited by other agents concurrently; line numbers cited here reflect the 2026-12-20 working tree and may shift. Symbol names (`CadetBatch.sync`, `pose`, `setReducedMotion`, `variantIndexFor`, `cadetBase`, `merge`) are the stable references.
