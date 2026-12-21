# Difficulty scaling — 120-level campaign + infinite Daily Mix

**Research snapshot:** 2026-12-20 (UTC) · **Audience:** primary player age 7, plus family/co-located play · **Scope:** scale the current 40 handcrafted levels to **120 levels in 6 chapters of 20**, with **explicit nondecreasing 1–10 difficulty bands**, **multiple verified strategies** per level, and **seeded Daily Mix variants that preserve the base difficulty budget**.

> **Evidence boundary — read first.** None of the external sources below tests this game, this genre, or 7-year-olds using this control scheme. Band numbers, success-rate targets, time caps, and budget weights in Parts B–D are **product hypotheses [Rec]**, not research findings. **Simulation can prove winnability, lossability, rule invariants, and strategy diversity; it cannot prove fun, perceived difficulty, or fairness** (§A2, §B11). Validate every recommendation with real children before shipping.

**How to read the markers**

- `[D#]` — sourced external fact; registry in §F. D-IDs are local to this file because the `S#` registries in `docs/research.md` and `docs/research/fun.md` already reuse the same numbers for different sources.
- `[Repo]` — verifiable repository fact (file + symbol/line).
- `[Rec]` — our recommendation, not a source claim.
- Local docs are cited by name: `fun.md`, `adaptive-ai.md`, `child-ux.md`, `research.md`.
- **Missing input:** `docs/research/variation.md` did not exist at snapshot time. Closest material used instead: `.thinkrail/context/TASK-levels-variety.md`, `src/levels/index.js`, `src/render/palette.js` (§F). If `variation.md` is added later, reconcile §B7 with it.

---

## 0. Current state (repository facts)

- **40 data-driven levels** `{id, name, aiCadence, towers[], links[]}` with normalized (0..1) coordinates; owners `player / neutral / enemy / enemy2 / enemy3`. `[Repo: src/levels/index.js; tests/levels.test.js` asserts 40 unique graphs, `aiCadence > 0`, valid non-duplicate links`]`
- **Verification harness:** `tools/verify-levels.mjs` simulates every level against the live adaptive AI with **five scripted profiles — `rush`, `aggressive`, `defensive`, `careful`, `kid`**; a level passes if **any** profile wins (sim cap 360 s; `kid` thinks every 4 s, cap 420 s). **Levels 1–5 must additionally be won by `kid` with zero towers lost.** `[Repo: tools/verify-levels.mjs` — `PROFILES`, `simulate()`, `level.id <= 5` guards`]`
- **Rules:** regrowth +1 troop / 2 s (cap 99); an active stream dispatches 1 troop / s; **`GROUP_SPEED = 0.4` link-fraction per second**, so **every link takes ~2.5 s to traverse regardless of its pixel length**; arrival combat is 1:1; win = no enemy-colored tower remains. `[Repo: src/core/simulation.js:17–19, 109–121]`
- **Adaptive difficulty changes decision quality only:** `cadenceScale 0.65–1.35`, `noise 0.03–0.35`, `coordination 0–1`, `prediction 0.1–1`; `BASE_RESERVE = 2` is identical for every difficulty; the AI's only state write is `engine.toggleStream`. `[Repo: src/core/player-model.js` `getDifficulty`; `src/core/adaptive-ai.js:8, 63–71, 405–415]`
- **Player model is local, serializable, between-battle only:** `{skill 0–100, default 30, battles, wins, losses}`; per-battle delta is bounded (win **+1.5..+3.5**, loss **−1.5..−0.75**). `[Repo: src/core/player-model.js:2–5, 40–78]`
- **Manual modes already exist:** `store.aiMode ∈ auto | relaxed | tactician` (relaxed/tactician are fixed presets at skill 20/90), exposed as settings buttons and re-applied per battle; `skillDelta` is surfaced in result data. `[Repo: src/platform/store.js:29; src/ui/ui.js:272; src/main.js:36, 96, 156, 180, 328]`
- **The AI seed already varies between attempts:** `seed = level.id * 1009 + playerModel.battles * 97`. `[Repo: src/main.js:95]`
- **Biomes:** 4 palettes (Meadow, Bubblegum, Sunset, Moonlight) via `biomeForLevel(levelId)`; every owner carries **color + symbol** (`● ▲ ■ ★ ◆`). `[Repo: src/render/palette.js:1–22]`
- **Documented geometry rules:** towers ≥ ~0.24 normalized apart; no link may pass through a third tower. `[Repo: docs/architecture.md` §Levels`]`

**Current 40-level baseline** (regenerate with the node command in §F). Raw parameters are **not monotonic** — e.g. level 7 has `aiCadence 5` vs level 8 `aiCadence 10`; level 37 has `aiCadence 9` with only 8 enemy troops — yet the harness passes. **Difficulty is emergent from map + AI + troops, not readable from any single statistic.**

| Levels | aiCadence (s) | Towers | Links | Player troops | Enemy troops | Neutral troops | Max enemy fort | Enemy colors |
|--------|---------------|--------|-------|---------------|--------------|----------------|----------------|--------------|
| 1–10   | 4–14  | 4–8  | 3–11  | 40–80 | 4–28  | 5–25  | 4–28  | red only |
| 11–20  | 3–5   | 5–9  | 6–13  | 44–78 | 10–44 | 8–30  | 8–32  | red + green + yellow |
| 21–30  | 3–8   | 5–10 | 5–15  | 50–67 | 8–26  | 12–33 | 8–26  | red + green |
| 31–40  | 3–9   | 6–10 | 7–15  | 56–82 | 8–48  | 8–32  | 8–34  | red + green + yellow |

---

## Part A — Sourced findings (external research)

### A1. Flow and challenge–skill balance `[D1]`

- The flow review lists nine components; the **first three — skill–challenge balance, clear goals, and immediate feedback — are activity-related antecedents/preconditions**, and optimal skill–challenge balance is described as the main antecedent of flow. `[D1]`
- Challenge far above skill is associated with **frustration**, challenge far below skill with **boredom**; both diminish concentration and performance. `[D1]`
- **Qualifications:** balance is not a guarantee of flow — age, culture, domain, personality, and measurement method moderate the relationship, and the review reports **inconsistent physiological/neural results** (no validated biological "flow switch"). `[D1]` (also `fun.md` A2)

### A2. Counterweight: balance does not reliably produce enjoyment `[D2]`

- In a **pre-registered experiment with 311 adults** (18–56), an AI opponent produced easy / balanced / hard difficulty–skill ratios. The manipulation worked **without participants noticing**, yet the ratios had **no statistically significant impact on enjoyment or voluntary play-again engagement**. `[D2]` (via `fun.md` S4)
- **Implication:** a "Goldilocks" difficulty ratio is not a guaranteed fun lever, and covert difficulty manipulation does not automatically improve fun. Measure **perceived difficulty and fairness separately from enjoyment**.

### A3. Self-determination theory: competence is the difficulty-relevant need `[D3]`

- SDT identifies **autonomy, competence, and relatedness** as basic needs; supporting them fosters high-quality motivation and engagement, while thwarting them has detrimental effects. `[D3]`
- Difficulty systems speak mostly to **competence** (feeling effective). Single-player difficulty scaling does not by itself address **relatedness**. `[D3]` (also `fun.md` A1/A5)

### A4. Dynamic difficulty adjustment (DDA): promise and stated limits `[D4]`

- Fixed difficulty settings fail at both ends: novices get overwhelmed and **drop off before the skill → confidence → mastery loop** starts; experienced players get bored even on the hardest setting. DDA adapts in real time from performance and/or emotional state, grounded in Flow Theory and SDT; method families are **performance-based, emotion-based, and hybrid**. `[D4]`
- In the chapter's custom-FPS case study (five difficulty strategies), **difficulty and perceived stress varied while engagement, excitement, and enjoyment stayed consistent**. `[D4]`
- Stated limitations: **importance of transparency**, **risk of undermining player competence**, and **motivations for play beyond challenge**. `[D4]` (also `adaptive-ai.md` §1, `fun.md` A6). *Access: abstract + introduction only.*

### A5. Spaced and interleaved practice (mastery scheduling) `[D5][D6][D7]`

- `[D5]` Ben-David & Roll (2023), **"Desirable Difficulties? The Effects of Spaced and Interleaved Practice in an Educational Game"**, *AIED 2023 proceedings* (CCIS), pp. 136–141. **Bibliographic record only** (Crossref); Springer full text is blocked to automated access, so **no results are attributed**. The title shows a direct test of spaced vs interleaved practice in an educational game — obtain the full text before citing any number.
- `[D6]` Cepeda, Pashler, Vul, Wixted & Rohrer (2006), **"Distributed practice in verbal recall tasks: A review and quantitative synthesis"**, *Psychological Bulletin, 132*(3), 354–380. Title-level fact: a **quantitative synthesis (meta-analytic review) of distributed vs massed practice**. Abstract/full text not retrieved (PubMed browser check; NCBI eutils blocked) — **no effect sizes quoted here**.
- `[D7]` Dunlosky, Rawson, Marsh, Nathan & Willingham (2013), *Psychological Science in the Public Interest, 14*(1), 4–58. The publisher-deposited abstract confirms a **comparative utility evaluation of ten learning techniques — including distributed practice and interleaved practice — generalized across learning conditions, student characteristics (age, ability, prior knowledge), materials, and criterion tasks**. The per-technique ratings live in the full text, which was **not** retrieved; do not quote "high/moderate utility" ratings without it.
- **Age/ability moderation is explicit in `[D7]`'s abstract** — directly relevant when scheduling mastery for 7-year-olds.

### A6. Feedback, rewards, punishment, and proximal mastery (via `fun.md` registry)

- **Mabbe et al. (2018)**, 110 children (mean 10.71 y): **positive normative feedback delivered autonomy-supportively** produced the most favorable motivational outcomes; feedback valence and communication style independently affected experienced competence and autonomy. `[fun.md S8]`
- **Deci, Koestner & Ryan (1999)**, meta-analysis of **128 experiments**: engagement-, completion-, and performance-contingent rewards, and tangible/expected rewards, **undermined free-choice intrinsic motivation on average**; **positive verbal feedback enhanced** it. `[fun.md S9]`
- **Bandura & Schunk (1981)**, 40 children aged 7.3–10.1 with math deficits: **proximal subgoals** improved competence, self-efficacy, and intrinsic interest; distal goals showed no demonstrable effect. `[fun.md S6]`
- **Limits:** older children, mathematics/puzzles, not this game or this age band; none of these tests punitive retry mechanics in a video game. `[fun.md S6/S8/S9]`

### A7. Child usability and accessibility (via `fun.md`, `child-ux.md`, `research.md`)

- Fine motor skill and coordination are still limited at ages 6–8; **large targets**, swiping, and simple dragging work better than precise drags; NN/g's heuristic is **≥ 2 cm × 2 cm** and allowing **either drag or tap-a-destination**. `[fun.md S10]`
- Visual **plus audio** instructions helped 6-year-olds; 7-year-olds were confused when a game showed controls but **not how to win**. Across three rounds (**125 children, 3–12**), children **skipped lengthy instructions**; design for **narrow age bands**. `[fun.md S11][fun.md S12]`
- **WCAG 2.2 SC 2.5.8** Target Size (Minimum) = 24×24 CSS px (AA); **SC 2.5.5** (Enhanced) = 44×44. `[research.md S9; child-ux.md §1]` **SC 2.3.3** Animation from Interactions is addressed via `prefers-reduced-motion`. `[research.md S12; child-ux.md §7]` **WCAG 1.4.1 Use of Color** is flagged in `child-ux.md` §4 as *pending verification*; the project already encodes owners by **color + shape + icon**. `[Repo: src/render/palette.js]`
- **Evidence gap:** no reviewed source establishes an optimal session length, level duration, attention span, or success rate for 7-year-olds. `[fun.md A8]` Any numeric target (e.g. "70–80% success") is therefore a **product hypothesis [Rec]**, not a finding.

---

## Part B — Recommendations for the 120-level campaign and Daily Mix

### B1. Make difficulty budgets explicit and calibrated `[Rec]`

1. **Give every level a recorded budget vector:** `playerTroops, enemyTroops, neutralTroops, towers, links, enemyColors, aiCadenceBase, maxEnemyFort (boss), newMechanic (0/1), archetype`.
2. **Do not read the band off raw stats.** The current 40 levels are non-monotonic in every raw parameter (§0), so band assignment must come from a **calibrated budget score**: fit weights so the score predicts **verified outcomes** (kid-profile win rate, median time-to-win, towers lost) across the existing 40 levels, then set band thresholds from the score. Publish the weights and thresholds next to the chapter table (§D1).
3. **Separate base budget from adaptive multiplier.** Effective difficulty = base budget × adaptive parameters (`cadenceScale` etc.). Constrain the multiplier **per band** (§B5), otherwise adjacent bands overlap in practice and "nondecreasing bands" become nominal only.
4. **Automate the nondecreasing invariant in CI:** every level's actual band lies inside its chapter's planned range (documented ±1 local variation allowed), and each chapter's min/max is nondecreasing versus the previous chapter.
5. **Anchor band 1 to real data:** current levels 1–5 (player 40–56 troops, enemy 4–14, `aiCadence 6–14`, 4–6 towers, red only) already pass the kid zero-loss guard `[Repo]`. Use them as the band-1 reference point, not as a universal formula.

### B2. Gradual curve with local variation and boss spikes `[Rec]`

- Keep **chapter bands nondecreasing**; allow **within-chapter sawtooth (±1 band)** for breather/mastery levels as long as chapter min/max never decrease versus the previous chapter.
- **Boss spikes go at chapter ends** (levels 20, 40, 60, 80, 100, 120) at the chapter's **maximum** band, using a boss fort and/or multi-color war. **Place any breather *before* the boss** (e.g. level 19), never after it — a post-boss drop would violate the nondecreasing rule. If a post-boss breather is wanted, make it level 1 of the next chapter and plan that chapter's minimum accordingly.
- Introduce **at most one new mechanic or archetype per level**, first in a low band, then revisit it spaced (§B4). Alternate mastery levels with variation levels; avoid more than two consecutive levels sharing archetype + band.

### B3. Challenge–skill balance and flow, without over-promising `[Rec]`

- Pair **every band rise** with a clear goal, immediate visible feedback, and huge readable numbers (`child-ux.md` §3/§5) — the flow antecedents in `[D1]`.
- Raise challenge in **small, visible** steps; never hide a change (`adaptive-ai.md` §2).
- **Measure perceived difficulty separately from enjoyment** (`[D2]`), and do not assume balance produces flow (`[D1]` moderators). Treat any target success rate as a playtest hypothesis (`§A7` gap).

### B4. Interleaving and spaced mastery `[Rec]`

- **Space revisits** of each mechanic/archetype at expanding intervals — example to calibrate: introduce at level *n*, revisit ~*n+5*, ~*n+12*, ~*n+25*, then in Daily Mix.
- **Interleave** enemy colors and archetypes *within* a chapter instead of blocked runs; this is the main variety lever for the **narrow-band chapters** (ch3, ch5, ch6) so variety comes from mechanics, not stat inflation.
- Use **Daily Mix as spaced retrieval** of earlier bands, drawn only from unlocked levels (§B7).
- Use **proximal mastery goals** (stars for "capture the gray fort", "keep a starting fort") rather than distal scores `[fun.md S6]`.
- **Evidence caveat:** `[D5][D6][D7]` are access-limited (§A5). Confirm full texts before quoting effect sizes; `[D7]` explicitly moderates by age/ability.

### B5. Bounded, between-battle adaptation only `[Rec]`

- **Keep the existing bounds** `[Repo: src/core/player-model.js]`: skill clamped 0–100 (default 30); win Δ +1.5..+3.5; loss Δ −1.5..−0.75; model updated **only between battles** and reads no match state.
- **Cap adaptive deviation per band.** The current global `cadenceScale` range **0.65–1.35** can move effective cadence ±35% `[Repo: getDifficulty]`; recommend clamping it to a narrow per-band window (e.g. 0.9–1.1) or mapping skill to a **within-band sub-range**, so a band-3 level cannot play like band 2 or 4.
- **Announce every change** with visible pieces + a Pip narration line; log `skillDelta` (already produced `[Repo: src/main.js:180]`) to a local replay log; the grown-up explainer must match actual behavior (`adaptive-ai.md` §2–§3).
- **Never adapt mid-battle** and never change troop/regrowth/combat rules (§B8).

### B6. Manual difficulty overrides `[Rec]`

- Keep and document the existing **`auto / relaxed / tactician`** modes `[Repo: src/platform/store.js:29; src/ui/ui.js:272; src/main.js:328]`; `relaxed`/`tactician` are fixed presets (skill 20/90) `[Repo: getDifficulty]`.
- Put the switch **behind the grown-up gate**, persist it locally, and make **Daily Mix honor the selected mode**.
- In a **fixed mode the model still logs but changes nothing** — verify this with an automated check (`adaptive-ai.md` §2–§3).
- Treat difficulty selection itself as an **accessibility feature** (§B10), and verify **every mode** in the evidence table (§D1–D2).

### B7. Preserving difficulty under graph-preserving Daily transforms `[Rec]`

**Contract:** a Daily Mix variant **inherits** base level id, band, all troop counts, owners, links (graph isomorphism), base `aiCadence`, and win/lose/star rules. It **may vary only**: (a) coordinates via a rigid transform (translation / rotation / reflection / uniform scale) inside safe margins, (b) biome palette, (c) AI seed.

**Why coordinate changes are mechanically neutral today:** movement uses **link-fraction progress** (`GROUP_SPEED = 0.4`/s, arrival at `progress ≥ 1`) `[Repo: src/core/simulation.js:19, 109–111]`, so travel time per link is constant (~2.5 s) independent of on-screen length. **Invariant to protect:** do not switch to distance-based speed without re-verifying every variant.

**Per-variant invariance checks (template §D3):**

1. Graph isomorphic — same nodes, edges, owners, troops; links and base cadence identical.
2. Coordinate transform stays inside safe-area margins; **geometry audit passes** (towers ≥ ~0.24 apart, no link through a third tower, hit targets ≥ 72 px on the smallest supported screen) `[Repo: docs/architecture.md §Levels]`.
3. Per-link travel time unchanged (engine invariant above).
4. **Biome swap preserves readability:** owner colors keep sufficient contrast against each biome background, and **color + symbol** encoding (`●▲■★◆`) stays legible `[Repo: src/render/palette.js]`; verify with a colorblind simulator per biome (`child-ux.md` §4).
5. **AI seed variance is bounded and sampled:** `noise` (0.03–0.35) reorders plans and adds hesitation `[Repo: src/core/adaptive-ai.js:329–338]`; the live game already varies seed per battle `[Repo: src/main.js:95]`. Sample **≥ 20 seeds per variant per mode** `[Rec]`, or cap `noise` for daily variants, and record the seed.
6. Selected **difficulty mode is honored** (§B6); adaptive multiplier stays inside the band cap (§B5).
7. Generation is **deterministic and offline** from `(date, baseLevelId, salt)` — zero runtime network `[Repo: research.md` hard constraint`]`; the replay log stores `baseLevelId, transform params, biome, seed, mode, skill` locally.
8. **Pool restriction:** generate dailies only from **unlocked levels / bands ≤ the child's current chapter**, so a daily can never spike above the campaign curve without an explicit choice.

**Residual risk:** coordinates are *mechanically* neutral but can still change **perceived** difficulty (longer-looking paths, longer drags, visual clutter). Cover this with a perceptual check in playtests (§B11), not with simulation alone.

### B8. No stat cheats, no punishment `[Rec]`

- AI and player use the **identical `toggleStream` path and rules** `[Repo: docs/architecture.md` invariants`]`; `BASE_RESERVE` is constant across difficulties `[Repo: src/core/adaptive-ai.js:8]`. Difficulty comes only from **map data + decision quality** (cadence, noise, coordination, prediction).
- **No** hidden troop/health/regrowth bonuses, mid-battle nerfs, covert rubber-banding, or future information unavailable to the player. Keep **replayable local logs** that audit resources and rule inputs so "no stat cheat" is demonstrable (`fun.md` B4).
- **Low-threat failure:** immediate retry, encouraging specific copy, and after repeated losses an offered **hint or easier visible level** chosen by the child/adult. **No** "You failed", shame, harsh buzzer, lost lives, removed stars, forced waits, streaks, or pay-to-retry (`fun.md` B5; evidence in §A6).

### B9. Offline, local player modeling `[Rec]`

- Store the model and logs **only locally** (`localStorage`/`IndexedDB`); performance-based signals only (win/loss, duration, captures, towers lost, hints requested, drag accuracy). **No** camera, microphone, emotion recognition, or physiological sensing (`adaptive-ai.md` §2; `research.md` hard offline constraint).
- **Data minimization:** bounded fields (the current model already clamps every field `[Repo: src/core/player-model.js]`), plus a **grown-up reset/export** control. No accounts, no analytics, no remote config.

### B10. Accessibility `[Rec]`

- Difficulty modes, hints, and replay are **accessibility features**, not just challenge tuning (§B6).
- Keep project targets **above** WCAG minimums: towers ≥ ~72 px and buttons ≥ 64–72 px vs WCAG 24/44 CSS px `[research.md S9; docs/goal-and-requirements.md]`; **one-finger drag + tap alternative** (`child-ux.md` §2); **minimal reading** with optional **on-device read-aloud that is never the sole channel** (`child-ux.md` §3; `[fun.md S11]`).
- **Owner encoding beyond color** (color + shape + symbol), verified with a colorblind simulator **on every biome** (`child-ux.md` §4; `[Repo: src/render/palette.js]`).
- Honor **`prefers-reduced-motion`** and the in-game motion toggle (`child-ux.md` §7; `[research.md S12]`); **no countdown/timed stars** (`fun.md` B3); respect safe areas (`child-ux.md` §6); test **muted, airplane-mode, and forced-colors** play; keep copy short and locale-tested (NL/FR/DE/EN) (`child-ux.md` §8; `[fun.md S12]`).

### B11. Verification: multiple strategy profiles **plus** real playtests `[Rec]`

**Simulation matrix (extend `tools/verify-levels.mjs`):** for every level × profile × mode × seed-sample, record win/loss, time-to-win, towers lost, and stalemate flag. Example band guards to calibrate `[Rec]`:

- **Band 1:** `kid` wins with **zero** towers lost (extends the current levels 1–5 guard `[Repo]`).
- **Bands 2–3:** `kid` wins; at most 1 tower lost.
- **Bands 4–6:** `kid` wins with hint/relaxed mode available; ≥ 2 distinct competent profiles win.
- **Bands 7–10:** ≥ 2 distinct profiles win in `auto`; `kid` can win in `relaxed` with a hint; no stalemate at the sim cap.

Note: the current sim caps (360 s / 420 s) **exceed** the 2–4-minute product target `[Repo: tools/verify-levels.mjs; docs/goal-and-requirements.md]` — treat caps as **stalemate detectors**, and measure real duration in playtests.

**Real playtests (with adult consent):** observe 7-year-olds with varied reading/motor confidence; check they can state the goal, make a first valid action, recover from a miss, explain why they won/lost, and choose to retry. Record help requests and frustration signs, and ask **separately** about fun, competence, choice, **perceived difficulty** ("too easy / just right / too hard"), and **fairness** ("was the game fair?") (`fun.md` B8). Include sibling pairs; **never covertly manipulate** children's stats or difficulty (`[D2]`, `fun.md` B8).

> **Warning — simulation cannot prove fun or perceptual difficulty.** A level that five scripted profiles beat is *winnable and strategy-diverse*, not *fun*, not *fair-feeling*, and not *perceived* as its assigned band. `[D1]` reports moderators and inconsistent physiology; `[D2]` found no enjoyment effect from a worked difficulty manipulation; `fun.md` states the same evidence boundary. Band labels are hypotheses until children confirm them.

---

## Part C — Evaluation of the proposed band plan

**Plan as stated:** 6 chapters × 20 levels; nondecreasing bands — **ch1: levels 1–5 = band 1, levels 6–20 = bands 2–3; ch2 = 3–5; ch3 = 5–6; ch4 = 6–8; ch5 = 8–9; ch6 = 9–10.** Daily Mix inherits base difficulty, troops, links, and cadence; only coordinates, biome, and AI seed vary. *(Interpretation assumption: "ch1 variants 1–5" means levels 1–5; if it meant daily variants, clarify before locking the table.)*

| Chapter | Levels | Planned bands | Chapter min | Chapter max | Nondecreasing vs previous? | Primary risk | Mitigation `[Rec]` |
|---------|--------|---------------|-------------|-------------|----------------------------|--------------|--------------------|
| 1 | 1–20 | 1–5 = **1**; 6–20 = **2–3** | 1 | 3 | — (first chapter) | Steepest single step at level 6 (1 → 2–3) | Hold levels 6–10 at solid band 2 with local variation before any band 3; keep the existing kid zero-loss guard on 1–5 `[Repo]` |
| 2 | 21–40 | **3–5** | 3 | 5 | min 3 ≥ 1, max 5 ≥ 3 ✓ | Boundary overlap at band 3 with ch1 | Shared band must use a different archetype/mechanic than ch1's band-3 levels |
| 3 | 41–60 | **5–6** | 5 | 6 | ✓ | Only 2 bands across 20 levels → plateau/repetition | Rotate mechanics/archetypes (§B4); allow documented ±1 local variation inside the chapter |
| 4 | 61–80 | **6–8** | 6 | 8 | ✓ | Boundary overlap at band 6 | As ch2 |
| 5 | 81–100 | **8–9** | 8 | 9 | ✓ | Narrow span, late-game for age 7 | Validate in playtests; keep relaxed mode, hints, and easier-level offer (§B6, §B8) |
| 6 | 101–120 | **9–10** | 9 | 10 | ✓ | Band 10 may exceed a 7-year-old's skill | Make band 10 boss-only/optional mastery; consider capping the *required* campaign at band 8 (product decision) |
| **Overall** | 1–120 | 1–10 | mins **1, 3, 5, 6, 8, 9** | maxes **3, 5, 6, 8, 9, 10** | **Both sequences nondecreasing ✓** | Boundary overlaps at 3, 5, 6, 8, 9 | Overlaps are acceptable handoffs *if* shared bands differ in content |

**Strengths:** explicit and auditable; band 1 aligns exactly with the existing levels 1–5 kid zero-loss guard `[Repo]`; gentle on-ramp; clear chapter identity; boss-ready chapter tops; boundary overlaps give gentle handoffs rather than cliffs.

**Risks beyond the table:**

1. **Raw stats are non-monotonic in the current data (§0)** — assign bands from the calibrated budget score + verified outcomes (§B1), never from cadence or troop counts alone.
2. **Adaptive multiplier blur:** `cadenceScale` 0.65–1.35 can shift effective cadence ±35% `[Repo]` — cap it per band (§B5) or the bands are labels only.
3. **Ordinal bands need a published mapping** to the budget vector; record planned *and* actual bands in §D1–D2.
4. **Content + verification cost** for 120 levels is the real scaling risk — automate the profile × mode × seed matrix and the nondecreasing CI check.

**Daily Mix evaluation:** inheriting difficulty/troops/links/cadence and varying only coordinates, biome, and AI seed is **sound provided the §B7 contract holds**. Coordinate changes are mechanically time-neutral today (per-link travel time `[Repo: src/core/simulation.js:19, 109–111]`), but geometry, hit targets, biome contrast/symbols, and **seed variance** still require per-variant verification — and because the live game already changes seed per battle `[Repo: src/main.js:95]`, seed sampling is **mandatory, not optional**. Restrict the daily pool to unlocked bands (§B7) so dailies cannot spike above the campaign curve.

---

## Part D — Table templates (fill from CI output + playtest notes)

### D1. Per-chapter actual bands and verification evidence

| Chapter | Levels | Planned band range | Actual min band | Actual max band | Nondecreasing vs prev? (Y/N + CI link) | Boss level (id, band) | New mechanics introduced | Profiles verified | Modes verified (auto/relaxed/tactician) | Seeds sampled per level | Kid guard result | Stalemate check (cap) | Playtest evidence (n, ages, perceived difficulty, fairness, fun) | Sign-off |
|---------|--------|--------------------|-----------------|-----------------|------------------------------------------|------------------------|---------------------------|-------------------|------------------------------------------|--------------------------|------------------|-----------------------|------------------------------------------------------------------|----------|
| 1 | 1–20 | 1–3 (1–5 = 1; 6–20 = 2–3) | | | | | | | | | | | | |
| 2 | 21–40 | 3–5 | | | | | | | | | | | | |
| 3 | 41–60 | 5–6 | | | | | | | | | | | | |
| 4 | 61–80 | 6–8 | | | | | | | | | | | | |
| 5 | 81–100 | 8–9 | | | | | | | | | | | | |
| 6 | 101–120 | 9–10 | | | | | | | | | | | | |

*A chapter passes only if actual min/max are nondecreasing versus the previous chapter, every level sits inside its planned range (documented ±1 variation), and all evidence cells are filled.*

### D2. Per-level budget and strategy evidence

| Level | Chapter | Archetype | Planned band | Actual band | Budget vector (P/E/N troops · towers · links · colors · aiCadence · boss) | Budget score | Profiles that win (time, towers lost) | Modes verified | Seeds sampled | Daily-variant invariance pass (Y/N) | Playtest notes |
|-------|---------|-----------|--------------|-------------|------------------------------------------------------------------------------|---------------|----------------------------------------|----------------|----------------|--------------------------------------|----------------|
| 1 | 1 | line | 1 | | 40/8/5 · 4T · 3L · 1 color · 8 s · no boss `[Repo]` | | `kid` 0 lost … | | | | |
| … | | | | | | | | | | | | |

### D3. Daily Mix variant invariance checklist (one row per generated variant)

| Variant (date + seed) | Base level | Band inherited | Graph isomorphic (Y/N) | Troops/owners/links/cadence identical (Y/N) | Coordinate transform in margins + geometry audit (Y/N) | Per-link travel time unchanged (Y/N) | Biome contrast + owner symbols (Y/N) | AI seeds sampled, profiles pass (Y/N) | Mode honored (Y/N) | Replay log stored locally (Y/N) |
|-----------------------|------------|----------------|------------------------|----------------------------------------------|----------------------------------------------------------|----------------------------------------|---------------------------------------|----------------------------------------|---------------------|----------------------------------|
| | | | | | | | | | | |

---

## Part E — Verification checklist

- [ ] CI asserts chapter min/max bands are nondecreasing and every level's actual band is inside its planned range.
- [ ] Budget-score weights and band thresholds are published next to §D1 and reproducible from `src/levels/index.js`.
- [ ] Profile × mode × seed matrix runs for all 120 levels; results land in §D2 (win/loss, time, towers lost, stalemate).
- [ ] Band-1 kid zero-loss guard extended from levels 1–5 to the full band-1 set.
- [ ] Fixed difficulty mode provably changes nothing (automated check); explainer matches model behavior (`adaptive-ai.md` §3).
- [ ] Every adaptation event maps to a visible piece + Pip line, in all four locales; `skillDelta` logged locally.
- [ ] Replay audit shows identical AI/player rules and no stat cheats on a sample of levels and dailies.
- [ ] Every Daily variant passes §D3; seed sample ≥ 20 per variant per mode; pool restricted to unlocked bands.
- [ ] Geometry audit (separation, no link through a tower, safe areas, ≥ 72 px targets) passes per variant on the smallest supported screen.
- [ ] Biome contrast + colorblind-simulator check passes for every biome; owner symbols legible.
- [ ] Real playtests with children record perceived difficulty, fairness, and fun **separately**; no covert manipulation.
- [ ] Offline/airplane-mode, muted, read-aloud-unavailable, and reduced-motion runs verified; zero runtime network requests.

---

## Part F — Sources and access notes

### External sources (D-IDs local to this file)

- **D1** — Khoshnoud, S., Alvarez Igarzábal, F., & Wittmann, M. (2020). "Peripheral-physiological and neural correlates of the flow experience while playing video games: a comprehensive review." *PeerJ, 8*, e10520. [PMC full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC7751419/), DOI `10.7717/peerj.10520`. **Access:** full text retrieved (abstract/introduction/results). Also `fun.md` S3.
- **D2** — Cutting, J., Deterding, S., Demediuk, S., & Sephton, N. (2023). "Difficulty-skill balance does not affect engagement and enjoyment: a pre-registered study using artificial intelligence-controlled difficulty." *Royal Society Open Science, 10*(2), 220274. [PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC9890114/), DOI `10.1098/rsos.220274`. **Access:** via `fun.md` S4 (pre-registered, 311 adults); not re-fetched for this doc.
- **D3** — Self-Determination Theory official site, ["Theory"](https://selfdeterminationtheory.org/theory/). **Access:** retrieved 2026-12-20. **The supplied legacy URL `https://selfdeterminationtheory.org/SDT/theory` returns 404** (re-confirmed this snapshot); the current URL above was used. Also `fun.md` S1.
- **D4** — Fisher, N., & Kulshreshth, A. K. (2025). "Dynamic Difficulty Adjustment in Games: Concepts, Techniques, and Applications." [IntechOpen chapter](https://www.intechopen.com/chapters/1228576), DOI `10.5772/intechopen.1011703`. **Access:** abstract + introduction retrieved; case-study claims limited to the abstract. Also `adaptive-ai.md` S13, `fun.md` S5.
- **D5** — Ben-David, J., & Roll, I. (2023). "Desirable Difficulties? The Effects of Spaced and Interleaved Practice in an Educational Game." In *Artificial Intelligence in Education. Posters and Late Breaking Results, Workshops and Tutorials, Industry and Innovation Tracks, Practitioners, Doctoral Consortium and Blue Sky* (AIED 2023, Tokyo), *Communications in Computer and Information Science*, pp. 136–141. [Springer chapter](https://link.springer.com/chapter/10.1007/978-3-031-36336-8_21), DOI `10.1007/978-3-031-36336-8_21`. **Access:** bibliographic record via Crossref (title/authors/container/pages/year); **Springer full text blocked to automated access — no findings attributed.** Note: a web search returned an incorrect title for this DOI; the Crossref record is authoritative here.
- **D6** — Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). "Distributed practice in verbal recall tasks: A review and quantitative synthesis." *Psychological Bulletin, 132*(3), 354–380. DOI `10.1037/0033-2909.132.3.354`. **Access:** bibliographic record via Crossref; abstract/full text not retrieved (PubMed browser check; NCBI eutils blocked) — no effect sizes quoted.
- **D7** — Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). "Improving Students' Learning With Effective Learning Techniques." *Psychological Science in the Public Interest, 14*(1), 4–58. DOI `10.1177/1529100612453266`. **Access:** publisher-deposited abstract retrieved via Crossref; per-technique utility ratings are in the full text, not retrieved — do not quote ratings without it.

### Local research docs

- `docs/research/fun.md` — evidence boundary; SDT/flow/DDA/feedback/rewards/proximal-goal/child-usability findings (its S1–S13 registry) and design recommendations B1–B8. Used for §A2, §A6, §A7, §B3, §B8, §B10, §B11.
- `docs/research/adaptive-ai.md` — fair/transparent DDA, local player model, bounded adaptation, grown-up controls, verification. Used for §A4, §B5, §B6, §B9.
- `docs/research/child-ux.md` — §1 targets, §2 drag+tap, §3 minimal reading/read-aloud, §4 owner encoding beyond color, §6 safe areas, §7 reduced motion, §8 localization. Used for §A7, §B10.
- `docs/research.md` — index, hard offline constraint, WCAG registry (S9 target size, S12 animation). Used for §A7, §B7, §B9.
- `docs/architecture.md` — engine/AI invariants (identical `toggleStream` path), geometry rules, level format. Used for §0, §B7, §B8.
- `docs/goal-and-requirements.md` — 2–4-minute level target, success metrics, touch-target minimums. Used for §B11.
- **Missing:** `docs/research/variation.md` — not present at snapshot time. Related material consulted instead: `.thinkrail/context/TASK-levels-variety.md` (map-archetype variety task), `src/levels/index.js` (archetypes), `src/render/palette.js` (biomes).

### Repository files cited

`src/levels/index.js` · `src/core/simulation.js` · `src/core/player-model.js` · `src/core/adaptive-ai.js` · `src/render/palette.js` · `src/main.js` · `src/platform/store.js` · `src/ui/ui.js` · `tools/verify-levels.mjs` · `tests/levels.test.js`

**Baseline regeneration command (§0 table):**

```sh
node --input-type=module -e "
import {LEVELS} from './src/levels/index.js';
const EN=['enemy','enemy2','enemy3'];
for (const l of LEVELS) {
  const p=l.towers.filter(t=>t.owner==='player').reduce((s,t)=>s+t.troops,0);
  const es=l.towers.filter(t=>EN.includes(t.owner));
  const e=es.reduce((s,t)=>s+t.troops,0);
  const n=l.towers.filter(t=>t.owner==='neutral').reduce((s,t)=>s+t.troops,0);
  console.log(l.id, l.aiCadence, l.towers.length, l.links.length, p, e, n,
    [...new Set(es.map(t=>t.owner))].join('+'), Math.max(...es.map(t=>t.troops)));
}" 
```

---

> **Bottom line:** the proposed 6×20 nondecreasing band plan is coherent and matches the existing kid guard, but bands only mean something once they are mapped to a **calibrated budget vector**, the **adaptive multiplier is capped per band**, and every level **and every Daily variant** carries **profile × mode × seed evidence plus real child playtests**. Simulation verifies winnability and invariants — **it cannot prove fun or perceptual difficulty.**
