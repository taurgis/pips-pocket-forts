# Experience Opportunities — More Fun, Variety & Delight for 7-Year-Olds

Part of the [research index](../research.md). **This doc writes only this file** (plus the optional original chart `docs/reference/experience-pillars.svg`). No source code was changed.

**Research snapshot:** 2026-12-20 (UTC) · **Audience:** design target age 7 · offline, single-player-vs-AI, ad-free PWA · NL default + FR/DE/EN.

**How to read the markers**

- **[E#]** — sourced external fact; registry in §H. E-IDs are **local to this file** (same convention as `difficulty-scaling.md`'s `[D#]`, because the `S#` registries in `research.md`, `fun.md` and `variation.md` already reuse numbers). Cross-references keep their home IDs: `fun.md S#`, `variation.md S#`.
- **[Obs]** — observation of a legitimate reference game/app or practitioner interview (not a controlled study).
- **[Repo]** — verifiable repository fact (file + symbol), read directly from `src/`.
- **[Rec]** — our recommendation / proposal. Not a source claim, not implemented.
- **[Hyp]** — hypothesis that must be validated in playtests before it is treated as true.

> **Evidence boundary — read first.** None of the external sources below tests Pip's Pocket Forts, this genre, or 7-year-olds using this control scheme. Several sources are practitioner talks, app-store listings, or interviews ([Obs]); several primary studies used adults, older children, or non-game tasks — limits are stated per source. **No proposal in Part B is proven fun.** Every proposal carries a playtest metric and must be validated with real children before shipping. Simulation can prove winnability and rule invariants; it cannot prove fun, perceived difficulty, or fairness (`verification-oracle.md` evidence boundary).

**Relationship to existing docs:** this doc is additive. It does **not** re-propose the 120-level plan, topology families, AI styles, biomes, or Daily Mix (`variation.md`), the band system (`difficulty-scaling.md`), or the oracle CLI (`verification-oracle.md`); it references them where a proposal depends on them.

---

## §0. Codebase facts this doc builds on [Repo]

Verified by reading `src/core/simulation.js` and `src/core/level-runner.js` directly, plus facts recorded in `verification-oracle.md` §1 and `difficulty-scaling.md` §0:

- **Rules:** a swipe/tap toggles a **stream** on a link; an active stream dispatches **1 troop/s** (`STREAM_INTERVAL = 1`) until severed or the source changes owner. Every tower regrows **+1 troop / 2 s** (`REGROWTH_INTERVAL = 2`), capped at 99 (`MAX_TROOPS`). Marching progress is **normalized per link** (`progress += dt * GROUP_SPEED`, `GROUP_SPEED = 0.4` link-fraction/s → **every link takes ~2.5 s regardless of pixel length**). Arrival combat is **1:1 in arrival order**; capture when arrivals outnumber defenders; surplus occupies. Win = no enemy-colored tower remains; lose = no player tower remains. Owners: `player / neutral / enemy / enemy2 / enemy3`. `[Repo: src/core/simulation.js — constants block, toggleStream, step, resolveArrival, checkEnd]`
- **Engine is pure and DOM-free**; game state (towers, streams, groups, time, phase) is JSON-safe; `level-runner.js` already has a `snapshot()` and emits `stream`/`capture`/`win`/`lose` events. `[Repo: src/core/simulation.js; src/core/level-runner.js — snapshot, on/emit listeners]`
- **A deterministic player policy exists** (`policy(game, profile)`) with profiles `rush/aggressive/defensive/careful/kid/casual`; `simulateLevel()` runs headless with optional `script` input tapes and `trace` event logs. `[Repo: src/core/level-runner.js — PROFILES, PROFILE_SETTINGS, policy, simulateLevel]`
- **Adaptive AI changes decisions only** (`cadenceScale 0.65–1.35`, `noise 0.03–0.35`, `coordination 0–1`, `prediction 0.1–1`); `BASE_RESERVE = 2` identical for all difficulties; its only state write is `engine.toggleStream`. Player model is local, between-battle only (`skill 0–100`, default 30). AI seed varies per battle: `level.id * 1009 + battles * 97`. `[Repo: src/core/adaptive-ai.js; src/core/player-model.js; src/main.js:95 — as recorded in verification-oracle.md §1]`
- **Known fragility:** at live-parity defaults, level 21 has **zero** winning profiles and levels 5/32/38 have exactly one — any new mechanic or variant must be re-verified with the oracle, not assumed safe. `[Repo: verification-oracle.md §1.4, Appendix B]`
- **Shell facts:** 40 data-driven levels; 4 biome palettes with owner **color + symbol** encoding; `aiMode ∈ auto | relaxed | tactician`; WebAudio-synthesized SFX (`src/game/audio.js`); progress persisted locally; hard **zero-network** constraint after first load; Safari-13-safe JS/CSS allowlist. `[Repo: src/levels/index.js; src/render/palette.js; src/platform/store.js; docs/goal-and-requirements.md; research.md]`

---

## Part A — Sourced findings and reference observations

Everything in Part A is attributed. It contains **no** feature decisions.

### A1. Game feel / "juice": feedback that makes actions feel alive

- **Practitioner talk.** Jonasson & Purho's "Juice It or Lose It" (GDC Europe 2012) demonstrates how layering particles, sound, screen shake, and animation onto a plain prototype transforms perceived quality — the foundational reference for "juice". [E1]
- **Book.** Swink's *Game Feel: A Game Designer's Guide to Virtual Sensation* (Morgan Kaufmann, 2009) is the standard text on real-time control and virtual sensation. [E2] **Access:** bibliographic level only (publisher/bookseller pages blocked automated retrieval).
- **Counterweight.** Kelly's "Don't Juice It or Lose It" (GDC Europe 2014) argues excessive polish can hurt immersion when it doesn't fit the game's context. [E1 — related talk, Internet Archive record `GDCEU2014Kelly`]
- **Limits:** practitioner evidence, not controlled studies with children.

### A2. Meaningful play: actions must be discernible and integrated

- Salen & Zimmerman (*Rules of Play*, 2004) define meaningful play **descriptively** (meaning resides in the relationship between player action and system outcome) and **evaluatively** (action–outcome relations must be **discernible** — the player can understand the consequence — and **integrated** into the larger game context). [E3]
- **Limits:** a design-theory book, not an empirical study of 7-year-olds.

### A3. Failure, mistakes, and recovery

- **Paradox of failure.** Juul's *The Art of Failure* (MIT Press, 2013) argues games are unusual in setting players up for failure and that the pain of failure is bound up with the drive to improve. [E4] **Access:** bibliographic/abstract level (MIT Press and author site blocked/unreachable at access time).
- **Error management training (EMT).** Keith & Frese's meta-analysis found training that encourages active exploration **and learning from errors** outperforms error-avoidant training for learning, transfer, and performance, partly via self-regulatory skills (emotion control, metacognition). [E5] **Limits:** predominantly adult workplace-training literature, not children or games; abstract-level access.
- **Reference observation.** Common Sense Media's *Thinkrolls* review (age 5+) states: "Failure is integral to the learning design, and there's no penalty. Kids can restart and replay as many times as necessary. Help isn't offered, either, allowing kids to problem-solve and discover on their own." [E12] The App Store listing shows *Thinkrolls 1* at $5.99, 4.5★ (~16K ratings), age 4+. [E13] **Limits:** review/listing observations, not controlled evidence.

### A4. Touch and motor precision in young children

- Vatavu, Cramariuc & Schipor (2015), *Int. Journal of Human-Computer Studies* 74: experimental study of touch interaction for children aged 3–6 and its relationship to motor skills. [E6] **Access:** title/abstract level (ScienceDirect blocked; author PDF unreachable); specific figures seen in secondary summaries (e.g., much larger target sizes needed than adult guidelines; drag-and-drop among the hardest gestures) are **flagged as secondary** and not quoted as primary findings here.
- Nacher et al. (2015), *IJHCS* 73(1): study of multi-touch gestures for pre-kindergarten children. [E7] **Access:** title level (DOI blocked).
- Cross-reference: NN/g practitioner observations already registered in `fun.md S10–S12` (fine-motor limits at 6–8; large targets; drag-or-tap destination; lengthy instructions skipped).

### A5. Flow in children aged 7–9 (closest primary source to our audience)

- Inal & Cagiltay (2007), *British Journal of Educational Technology* 38(3), 455–464: **33 children aged 7–9** played an interactive social game over **6 weeks**; flow was measured via a flow scale administered in interviews plus observations. Results: flow occurred more among boys than girls; **ludology (game mechanics) mattered more for boys, narratology (story) more for girls**; and **challenge/complexity elements had more effect on children's flow than clear feedback**. [E11] **Access:** ERIC record (EJ760338) and full-text PDF both retrieved OK on 2026-12-20. **Limits:** one game environment, small sample, 2007-era games; gender findings are descriptive of that sample, not design laws.

### A6. Co-located and prosocial play

- Inkpen et al. (2005), HCII: exploratory field studies of **co-located collaboration** around shared displays (angle, size, number, arrangement); the paper notes single-display groupware "have been used quite successfully for children's collaboration". [E8] **Access:** full-text PDF retrieved OK 2026-12-20. **Limits:** display-factor studies, mostly not game-specific.
- Greitemeyer & Osswald (2010) and related work: playing **prosocial/cooperative** video games increased prosocial outcomes (empathy, helping) and decreased schadenfreude/aggressive cognitions in their samples. [E9] **Access:** abstract level (host PDF bot-blocked at access time). **Limits:** children aged ~9–14 in some studies; not 7-year-olds; not this genre.
- Cross-reference: SDT relatedness and the multiplayer-survey limits in `fun.md A1/A5`; `fun.md B7` already flags that offline single-player cannot fully address relatedness.

### A7. Cosmetic rewards and customization

- Böffel, Würger, Müsseler & Schlittmeier (2022), *Frontiers in Psychology* 12:770139 — laboratory experiment in *League of Legends*: character customization with cosmetic microtransactions **increased subjective identification with the avatar**; **objective performance was unaffected**; identification was positively related to **perceived competence, fun, and self-estimated performance**. [E10] **Access:** full text retrieved OK 2026-12-20. **Limits:** adults, a competitive MOBA, **paid** cosmetics — it does not show that free cosmetic unlocks help 7-year-olds, and it says nothing about loot boxes.
- Cross-reference: Deci, Koestner & Ryan's meta-analysis (128 experiments) — expected/tangible/contingent rewards **undermine** intrinsic motivation on average, while positive verbal feedback enhances it (`fun.md S9`); loot-box gambling-like mechanics and child-rating prevalence (`variation.md S25–S28`); FTC dark-patterns context (`fun.md S13`).

### A8. Digital toys and open-ended play — reference observations

- **Pok Pok** (Fox & Sheep): in interviews the founders describe an app with **"no levels, no points, no ads, no microtransactions"** built around open-ended exploration, and "Kids don't lie… If they're bored, they'll just stop. They walk away." [E14] A GameDeveloper interview describes the multi-touch "Busy Board" of interactable objects and playtesting with children as "the smartest people in the room". [E15] **Limits:** founder interviews — motivated reasoning, not independent evaluation.
- **Toca Boca**: play designer Petter Karlsson describes deliberate **"hidden surprises"** — "something a little bit hidden under the surface that is a nice surprise" — and doll-house-inspired apps where "kids make up their own stories". [E16] **Limits:** trade-press interview.
- **Thinkrolls**: no-penalty retry and no offered help (see A3). [E12][E13]
- **Limits for all of A8:** observations of successful commercial apps; they show what shipped and was well-received, not what causes fun.

### A9. Session length — weak evidence, flagged

- Industry benchmark syntheses (GameAnalytics 2025 Mobile Gaming Benchmarks) suggest casual/hyper-casual mobile sessions are short (single-digit minutes). [E17] **Access:** the report page **failed to load** via automated access on 2026-12-20; figures come from search synthesis only — **treat as unverified [Hyp]**, not a sourced fact. Cross-reference: `fun.md A8` — no reviewed source establishes an optimal session/level length for 7-year-olds; the project's 2–4-minute level target remains a product hypothesis.

### A10. Evidence gaps (stated honestly)

- No reviewed source tests forecast/preview UI, undo mechanics, pause-and-plan modes, hint systems, cosmetic flag collections, decoration sandboxes, weather-style rule modifiers, goal variants, emote bubbles, co-located co-op, AI mood icons, ghost replays, or speed settings **in games for 7-year-olds**. Every proposal in Part B sits in these gaps and is therefore **[Rec]/[Hyp]**, requiring playtests.
- No reviewed source establishes that any of these patterns increases fun for this audience; several have **no direct evidence at all**.

---

## Part B — Proposals (all [Rec]; none proven fun)

**15 original proposals**, each with player fantasy, exact mechanic, age-7 fit, variability value, fairness/privacy/performance risks, an MVP slice, and a playtest metric. Ranked by **impact ÷ effort** for MVP sequencing; Phase 3 items are strategic bets with larger effort. "Engine change?" states whether the proposal needs `src/core/simulation.js` changes (all proposals respect the Safari-13 allowlist and zero-network constraint).

| # | Proposal | Impact | Effort | Phase | Engine change? |
|---|----------|--------|--------|-------|----------------|
| P1 | "Will it capture?" forecast chip | H | S | 1 | No (read-only) |
| P2 | Juice pass: stream/capture SFX + haptics | H | S | 1 | No |
| P3 | Think-time (pause-and-plan) | M–H | S | 1 | No |
| P4 | Fort emotes (icon bubbles) | M | S | 1 | No |
| P5 | Pip's hint paw (opt-in hint) | H | S–M | 1 | No (uses existing policy) |
| P6 | Goal variants from events | H | S–M | 2 | No (level data + events) |
| P7 | "Oops!" one-step rewind | H | M | 2 | No (snapshot buffer) |
| P8 | Flag collection (cosmetic mastery rewards) | H | M | 2 | No |
| P9 | Build-a-fort decoration sandbox | M–H | M | 2 | No |
| P10 | Enemy mood icons (readable AI styles) | M–H | M | 2 | No |
| P11 | Tap-to-focus camera | M | M | 2 | No |
| P12 | Co-located co-op team mode | M | M | 3 | No (input layer) |
| P13 | "Pip shows how" ghost replay | M | M–L | 3 | No (oracle tapes) |
| P14 | Slow-march accessibility setting | M | M–L | 3 | **Yes** (per-session constant) |
| P15 | Board weather (visible symmetric modifiers) | H | L | 3 | **Yes** (per-level constants) |

---

### P1 · "Will it capture?" forecast chip — Impact H · Effort S · Phase 1

- **Player fantasy:** "I'm a clever commander — I can see what my move will do *before* I do it."
- **Exact mechanic:** when the child selects a source fort (tap, or drag-start), each linked target shows a large icon chip predicting the **single tapped action only**: troops that would arrive (source troops minus already-dispatched, ~2.5 s travel at `GROUP_SPEED = 0.4`, defender regrowth +1/2 s during travel) vs. the defender count → green flag "capture!" or gray shield "hold — needs N more". Never a multi-step solver. Read-only computation over existing state. `[Repo: src/core/simulation.js — GROUP_SPEED, REGROWTH_INTERVAL, resolveArrival]`
- **Why age 7:** makes action→outcome **discernible before committing** (meaningful play, evaluative definition [E3]); offloads working memory — kids skip instructions and need the goal shown, not told (`fun.md S11/S12`); icon + huge numeral, zero reading (`child-ux.md §3`).
- **Variability value:** medium — no new content, but makes *every* board readable, which multiplies the value of all existing and future levels.
- **Risks:** **fairness** — forecast must be exact (property-test forecast vs. simulated arrival in the oracle across all 40 levels × profiles); could trivialize late levels → ship behind a grown-up toggle or early chapters only [Hyp]. **performance** — O(towers×links) per selection, trivial. **privacy** — none.
- **MVP slice:** forecast chips on tap-select, levels 1–10; oracle property test comparing predicted vs. actual capture outcome.
- **Playtest metric:** % of children who correctly predict their next tap's outcome when asked ("what will happen?"); count of surprise reactions; chip usage rate. **[Hyp]** prediction accuracy rises and mis-taps fall.

### P2 · Juice pass: stream/capture SFX + haptics — Impact H · Effort S · Phase 1

- **Player fantasy:** "Every tap feels squishy and satisfying — the forts are alive!"
- **Exact mechanic:** WebAudio-synthesized SFX in the existing `audio.js`: stream open = short rising whoosh; sever = soft pop; capture = 3-note rising arpeggio pitched by surplus troops; win fanfare + confetti (exists). `navigator.vibrate` haptic on capture where supported, visual-only elsewhere. All gated by mute and `prefers-reduced-motion`; transform/opacity-only animation. `[Repo: src/game/audio.js; child-ux.md §5/§7]`
- **Why age 7:** immediate feedback is a flow antecedent (`fun.md S3`); press feedback <100 ms (`child-ux.md §5`); game-feel literature [E1][E2]. Note [E11]: for 7–9-year-olds, challenge/complexity mattered *more* than clear feedback — juice supports, never replaces, good level design.
- **Variability value:** low content, high moment-to-moment delight; different capture sizes sound different.
- **Risks:** **performance** — pool/rate-limit audio nodes (many concurrent streams); **fairness** — audio must never be the sole feedback channel (muted-play test, `child-ux.md §3`); no harsh failure buzzer (`fun.md B5`); reduced-motion gating.
- **MVP slice:** 3 new SFX (open/sever/capture) + capture haptic on levels 1–10; verify muted and reduced-motion runs.
- **Playtest metric:** observed delight behaviors (smiles, laughter, pointing) around captures; mute-enabled sessions should not correlate with quitting; "which part was most fun?" interviews.

### P3 · Think-time (pause-and-plan) — Impact M–H · Effort S · Phase 1

- **Player fantasy:** "I can stop time, look at the whole board, and make a plan."
- **Exact mechanic:** the pause button freezes `step()`/`stepAdaptiveAI` (the main loop simply stops calling them) while the board stays interactive in **plan mode**: selection rings and P1 forecast chips work, but no stream opens until Resume. Pause anywhere, anytime, no penalty, progress saved. `[Repo: src/main.js fixed-step loop; src/core/simulation.js step is pure]`
- **Why age 7:** autonomy (`fun.md S1/S2`); lets the child read the board at their own pace (flow antecedent: clear goals, `fun.md S3`); directly answers the NN/g observation that 7-year-olds are confused when shown controls but not how to win (`fun.md S11`).
- **Variability value:** low content; high accessibility and comfort value.
- **Risks:** **fairness** — none (AI frozen too; helps everyone equally); stalling indefinitely is acceptable (autonomy; no streaks/timers exist). **performance** — none.
- **MVP slice:** plan-mode overlay on the existing pause button, levels 1–10, with P1 chips.
- **Playtest metric:** % of children who pause before their first move; time-to-first-move distribution; "I could think about it" interview response. **[Hyp]**

### P4 · Fort emotes (icon bubbles) — Impact M · Effort S · Phase 1

- **Player fantasy:** "The forts have feelings! They cheer when I help them."
- **Exact mechanic:** pre-authored icon bubbles (no text, no network, no user content): enemy fort shows "!" when targeted by a stream; player fort shows "♥" when reinforced; a captured fort bursts a star then raises the new owner's flag; a neutral fort shows "?" on first selection. Driven purely by existing engine events. `[Repo: src/core/simulation.js — emit('stream'/'capture')]`
- **Why age 7:** readable without reading (`child-ux.md §3`); immediate feedback (`fun.md S3`); small unexpected reactions reward exploration — the "hidden surprise" pattern [E16, Obs].
- **Variability value:** medium — same events, different personalities per owner color (pairs with P10).
- **Risks:** **fairness** — emotes must never mislead ("!" only on real targeting); cap 2 bubbles on screen, ~1.5 s lifetime to avoid clutter. **performance** — pooled sprites. **privacy** — no chat, no UGC.
- **MVP slice:** 4 emote types on stream/capture events, levels 1–10.
- **Playtest metric:** % of children who correctly interpret an emote when asked ("what is the red fort saying?"); clutter observations.

### P5 · Pip's hint paw (opt-in hint) — Impact H · Effort S–M · Phase 1

- **Player fantasy:** "When I'm stuck, Pip can show me one good idea."
- **Exact mechanic:** a Pip-paw button runs the existing `policy(game, 'kid')` one step on the current state and highlights its top candidate source→target pair with a pulsing dashed arrow + a ≤6-word Pip line ("Try the big fort → gray fort!"). Opt-in only, never automatic; after repeated losses the overlay offers [Hint] [Try again] [Easier level] per `fun.md B5`. Hint requests are already a player-model signal. `[Repo: src/core/level-runner.js — policy; adaptive-ai.md §2]`
- **Why age 7:** proximal subgoals build self-efficacy (`fun.md S6`); autonomy-supportive help — offered, not forced (`fun.md S8`); minimal reading (`child-ux.md §3`).
- **Variability value:** medium — lets the same level meet different skill levels on replay.
- **Risks:** **fairness** — hint uses only visible board info (the policy does); one suggestion per tap, child still executes. **performance** — policy is O(towers×links), trivial. **privacy** — local only.
- **MVP slice:** hint button on levels 1–10; local hint-usage log; oracle check that the hinted pair is a legal `toggleStream`.
- **Playtest metric:** % of stuck children (idle >20 s) who make a valid move within 15 s of a hint; win rate with vs. without hint availability; % who can state the goal after a hint.

### P6 · Goal variants from events — Impact H · Effort S–M · Phase 2

- **Player fantasy:** "This time the mission is different: rescue the gray fort first!"
- **Exact mechanic:** level data gains optional `goals` — **star conditions computed from existing engine events, with no rule changes and no change to the win condition**: `rescueFirst` (first capture must be a specific neutral fort), `keepBoth` (`lostTowers = 0`), `captureCount` (capture N forts). Count/order-based only — **no countdown or speed goals** (`fun.md B3`). `[Repo: src/core/level-runner.js — capture/lostTowers events]`
- **Why age 7:** proximal subgoals (`fun.md S6`); clear goals shown before play (`fun.md S3`; [E11] — challenge/complexity drive children's flow, so varied missions matter more than decoration).
- **Variability value:** high — same 40 maps × several missions multiplies content without new mechanics (variety through mechanics, not stats, `variation.md B6`).
- **Risks:** **fairness** — goals pre-announced with icons on the intro card; never gate basic progress behind optional goals; stars never removed (`fun.md B3`). **performance** — event counting trivial. **privacy** — none.
- **MVP slice:** `rescueFirst` + `keepBoth` on levels 6–15 with intro-card icons; oracle asserts goal events are detectable in traces.
- **Playtest metric:** % of children who can state the mission before starting ("what are we doing today?"); star-earning rate per goal type; confusion observations.

### P7 · "Oops!" one-step rewind — Impact H · Effort M · Phase 2

- **Player fantasy:** "I can undo an oopsie and try again — mistakes are okay."
- **Exact mechanic:** a big curved-arrow button restores the state to just before the child's most recent stream toggle, from a small ring buffer of pre-action snapshots (towers, streams, groups, time — all JSON-safe). **3 visible rewind tokens per attempt** (dots that refill on retry) — countable, no currency. Pip line: "Oops! Let's try that again." No penalty, no lost stars. `[Repo: src/core/level-runner.js — snapshot; src/core/simulation.js state shape]`
- **Why age 7:** mis-taps are common with developing motor control [E6; `fun.md S10`]; recovery supports competence and autonomy (`fun.md S1/S2`); error-positive learning beats error-avoidance [E5 — adult training literature, flagged]; Thinkrolls' no-penalty retry [E12, Obs].
- **Variability value:** low (safety net), high retention value.
- **Risks:** **fairness** — unlimited undo would erase meaningful choice [E3] → hard cap of 3 visible tokens; **implementation risk** — the snapshot must include AI internal state or rewinds can desync the opponent (flag for the engine owner; oracle test: rewind restores a byte-identical pre-action snapshot incl. AI). **performance** — snapshots are small (≤16 towers). **privacy** — none.
- **MVP slice:** rewind last player toggle only, 3 tokens, levels 1–10.
- **Playtest metric:** recovery rate — % of children who continue within 10 s after a mis-tap/bad move vs. abandon; rewind-then-win rate.

### P8 · Flag collection (cosmetic mastery rewards) — Impact H · Effort M · Phase 2

- **Player fantasy:** "I earn flags for my forts by doing cool things — and I pick which flag flies."
- **Exact mechanic:** each level has 1 completion star + up to 2 pre-announced mastery stars (from P6 goals). Stars unlock **flag designs from a deterministic, visible unlock table** (e.g., 3 stars → striped flag); the child picks any unlocked flag per fort; flags render on player forts in replays and on the campaign map. No randomness, no currency, no timers, never removed, never sold. `[Rec] extends fun.md B3 star rules`
- **Why age 7:** proximal goals (`fun.md S6`); customization raised avatar identification and correlated with fun/perceived competence [E10 — adults, paid cosmetics, MOBA: flagged]; because expected tangible rewards can undermine intrinsic motivation (`fun.md S9`), flags are **self-expression, not grind** — no streaks, no daily limits.
- **Variability value:** high — self-expression makes replays feel personally different; a collection gives long-term goals without FOMO.
- **Risks:** **fairness** — stars never gate progress, never random, never countdown-based (`fun.md B3`); flags are decorative and must not break owner encoding (color + shape + icon, `child-ux.md §4`; `character-glowup.md §1.6`). **performance** — flag = instanced variant, +0–1 draw calls. **privacy** — local only.
- **MVP slice:** 3 flag designs + 2 mastery-star conditions on levels 1–5; flag picker on the win screen; persisted locally.
- **Playtest metric:** % of children who choose a flag and can say why; replay rate after unlocking; "what did you do to get this star?" comprehension.

### P9 · Build-a-fort decoration sandbox — Impact M–H · Effort M · Phase 2

- **Player fantasy:** "After I win, I get to decorate my fort however I want."
- **Exact mechanic:** the win overlay offers [Decorate] — a child-paced (untimed) tray of 4–6 props (tree, balloon, flag, flower, rock, hat); tap a prop, tap a fort to place it. Placements save per level locally and render on replay and the campaign map. Purely cosmetic; no score, no goal, no wrong way. `[Obs: E14/E15/E16 digital-toy pattern]`
- **Why age 7:** open-ended play supports autonomy and creativity [E14, Obs]; zero reading (`child-ux.md §3`); a calm, no-fail activity after the challenge.
- **Variability value:** high — every child's board becomes unique; replays show their own creations.
- **Risks:** **fairness** — cosmetic only; must never affect rules, counts, or owner encoding. **performance** — instanced/pooled props, cap ~8 per fort. **privacy** — local only. **scope** — keep the tray tiny.
- **MVP slice:** 4 props, place-on-tap on the win screen, levels 1–5; persist + render on replay.
- **Playtest metric:** % who choose to decorate when offered; child-paced time spent; "where did your tree go?" recall on replay.

### P10 · Enemy mood icons (readable AI styles) — Impact M–H · Effort M · Phase 2

- **Player fantasy:** "The red forts look grumpy — they're the bold ones!"
- **Exact mechanic:** each enemy color gets a visible mood icon + short localized name on the level-intro card (e.g., red "Bold", green "Cautious"), mapped to the **decision-only** AI styles proposed in `variation.md B5`. Rules, cadence bounds, and stats unchanged — only decisions differ. `[Repo: src/core/adaptive-ai.js]`
- **Why age 7:** makes the opponent readable and predictable — children can verbalize "what is the red fort doing?" (`variation.md B11`); supports competence via prediction; icon-first, no reading.
- **Variability value:** high — 5 styles × 40 levels of *perceived* variety with zero stat changes.
- **Risks:** **fairness** — styles must remain decision-only, same bounds, visibly announced (`variation.md B5`; `adaptive-ai.md §2`); mood icons must not imply stat differences that don't exist (honesty); per-style beatability sims required. **performance** — pooled icon sprites. **localization** — names externalized (`child-ux.md §8`).
- **MVP slice:** 2 moods (red Bold / green Cautious) on levels 11–20 with intro-card announcement; oracle per-style sims.
- **Playtest metric:** % of children whose predictions of a mood fort's behavior match what it does; perceived-fairness interviews ("was the grumpy fort fair?").

### P11 · Tap-to-focus camera — Impact M · Effort M · Phase 2

- **Player fantasy:** "I can tap a fort to zoom in on it, and tap the island to see everything."
- **Exact mechanic:** on small screens, a **tap** (below the drag movement threshold, `child-ux.md §2`) on a fort smoothly centers/zooms the camera on it (≤300 ms transform lerp; instant cut under reduced motion); a persistent "whole island" button zooms back out. Drag-from-fort still opens streams; mouse click = focus, drag = stream. `[Repo: src/render/board/BoardScene.js fitCamera — as audited in character-glowup.md §1.9]`
- **Why age 7:** large-target tapping beats precise dragging [E6; `fun.md S10`]; the board renders small on phone portrait (`character-glowup.md §1.9`) — focus mode lets children read huge numbers up close; one-finger only (`child-ux.md §2`).
- **Variability value:** low; accessibility value high.
- **Risks:** **fairness/readability** — camera must never hide decision-relevant state: zoom-out always one tap away, and off-screen marches need edge indicators (flag as design risk); **motion** — honor `prefers-reduced-motion` (`child-ux.md §7`); **gesture conflict** — tap-vs-drag disambiguation must be tested on real devices. **performance** — camera lerp trivial.
- **MVP slice:** focus-on-tap + zoom-out button in portrait, levels 1–5; reduced-motion variant.
- **Playtest metric:** % of children who read a troop count correctly after focusing; mis-gesture rate (intended stream vs. focus); "can you see your forts?" interview.

### P12 · Co-located co-op team mode — Impact M · Effort M · Phase 3

- **Player fantasy:** "Me and my brother play together on one device — we're a team!"
- **Exact mechanic:** a "Team" toggle: any touch controls the player side (input already maps to owner `player` `[Repo: src/input/GameInput.js — toggleStream(..., 'player')]`), so two children can open/sever streams on the same side; the engine already supports many concurrent streams. Add a "team high-five" celebration when two different source forts capture within ~3 s of each other (detectable from capture events). Offline, single device, no accounts. **Competitive hot-seat versus is out of MVP scope** (see Part C).
- **Why age 7:** relatedness (`fun.md S1/S2`); co-located shared-display collaboration with children is an established HCI area [E8]; cooperative/prosocial play associated with prosocial outcomes [E9 — older children, flagged]; sibling co-play already recommended for testing (`fun.md B8`).
- **Variability value:** medium — social variability without new content.
- **Risks:** **fairness** — rules unchanged; competitive play can frustrate 7-year-olds → co-op default, versus only as a later separately-approved scope change (`fun.md B7`). **input** — two simultaneous drags need multi-touch handling; MVP uses tap-tap for the second player (one-finger design, `child-ux.md §2`) — flag as risk. **privacy** — no network, no identifiers. **performance** — none.
- **MVP slice:** Team toggle + high-five celebration on levels 1–5; observe sibling pairs.
- **Playtest metric:** sibling-pair sessions — joint captures, control conflicts, "did you play together?" post-interview; single-child control sessions unaffected.

### P13 · "Pip shows how" ghost replay — Impact M · Effort M–L · Phase 3

- **Player fantasy:** "When I'm stuck, Pip shows me a trick — then I try it myself."
- **Exact mechanic:** after 2 losses on a level, the lose overlay offers [Watch Pip] — a 10–15 s translucent ghost replay of a winning **opening** (recorded as a script tape via the oracle's `script --record` mechanism `[Repo: verification-oracle.md §5]`), then control returns to the child. Optional, skippable, never automatic.
- **Why age 7:** learning by observation; autonomy-supportive help (`fun.md S8`); watch-don't-read (`child-ux.md §3`).
- **Variability value:** low content; high recovery value.
- **Risks:** **fairness** — ghost uses only legal moves (tapes replay through `toggleStream`); keep to opening moves so the child finishes the level themselves. **performance** — replay = re-simulation, trivial. **privacy** — local tapes only. **content cost** — one verified tape per level (oracle replay-hash check).
- **MVP slice:** oracle-generated tapes for levels 1–5; ghost overlay on the lose screen.
- **Playtest metric:** win rate on the attempt after watching vs. without; % who imitate the ghost's first move; "did Pip's trick help?" interview.

### P14 · Slow-march accessibility setting — Impact M · Effort M–L · Phase 3

- **Player fantasy:** "Grown-ups can make the little soldiers march slower so I can watch them."
- **Exact mechanic:** a grown-up-gated setting `marchSpeed: normal | slow` scaling `GROUP_SPEED` (0.4 → 0.25) per session, announced on the intro card. **Engine change:** the constant becomes session-scoped (default = current value). `[Repo: src/core/simulation.js — GROUP_SPEED]`
- **Why age 7:** accessibility as a first-class feature (`difficulty-scaling.md §B10`); young children's tracking/precision differs [E6]; some children need more time to read marching groups.
- **Variability value:** low.
- **Risks:** **fairness** — slower marches change combat math (arrival order vs. regrowth), so winnability must be re-verified per setting with the oracle (needs the `--mutate-engine` hook proposed in `verification-oracle.md §8`); apply to everyone equally within a session; default stays normal. **performance/privacy** — none.
- **MVP slice:** setting + oracle sweep on levels 1–10 at both speeds **before** enabling.
- **Playtest metric:** first-valid-move-within-30-s rate at slow vs. normal for children who struggle; parent interview.

### P15 · Board weather (visible, symmetric rule modifiers) — Impact H · Effort L · Phase 3

- **Player fantasy:** "Today the battle happens in the wind — the whole board plays differently!"
- **Exact mechanic:** level data gains an optional `weather` field announcing **one visible modifier applied symmetrically to all owners** (fairness by construction, `adaptive-ai.md §2`): `breezy` (march speed 0.4 → 0.28, visible wind streaks, intro card: "Windy! Marches are slower"), `rainy` (regrowth 2 s → 1.5 s for everyone, visible rain). Shown with icon + Pip line **before** play. **Engine change:** constants become per-level with defaults = current values. `[Repo: src/core/simulation.js — constants block]`
- **Why age 7:** one new idea at a time (`fun.md B6`); visible, countable, pre-announced changes (transparency principle, `adaptive-ai.md §2`); weather is iconic and readable without reading.
- **Variability value:** **very high** — mechanics-level variety that multiplies all 40 levels, the anti-stat-inflation lever (`variation.md B6`).
- **Risks:** **fairness** — symmetric + pre-announced + oracle sim matrix per (level × weather × profile) before shipping (`verification-oracle.md §4`); perceived difficulty may shift even when mechanics are symmetric — playtest (`difficulty-scaling.md §B7` residual risk). **performance** — weather particles pooled and tier-gated. **compat** — Safari-13-safe allowlist (`docs/goal-and-requirements.md`).
- **MVP slice:** one modifier (`breezy`) on 3 existing levels; oracle sweep level × weather × profiles; intro card with icon.
- **Playtest metric:** sim win-rate per weather vs. base (must stay inside the level's band); "was the windy level fair?" interviews; % who notice the weather before playing.

---

## Part C — Explicit rejections [Rec]

These ideas are **rejected** for this product; several are also excluded by project non-goals (`docs/goal-and-requirements.md`).

| # | Rejected idea | Why (evidence) |
|---|---------------|----------------|
| R1 | Loot boxes, randomized reward drops, paid currencies | Gambling-like variable-ratio schedules (`variation.md S25`); spending linked to problem-gambling severity (`variation.md S26/S28`); prevalent in games rated for children (`variation.md S27`); expected tangible rewards undermine intrinsic motivation (`fun.md S9`); FTC dark-patterns context incl. children's apps (`fun.md S13`). |
| R2 | Daily streaks, login FOMO, push notifications, "you missed it!" | Thwarts autonomy (`fun.md S1/S2`); false urgency is a documented dark pattern (`fun.md S13`); no evidence of benefit for 7-year-olds (`variation.md A12`). Daily Mix stays optional, streak-free, with a local archive (`variation.md B7`). |
| R3 | Pay-to-win, pay-to-retry, energy timers, sold stars | Monetization excluded by non-goals; controlling rewards undermine motivation (`fun.md S9`). |
| R4 | Covert difficulty manipulation, rubber-banding, hidden stat cheats | Pre-registered experiment found no enjoyment/engagement benefit (`fun.md S4`); DDA transparency limitation (`fun.md S5`; `adaptive-ai.md §1`). AI and player keep identical visible rules (`fun.md B4`). |
| R5 | Public leaderboards, online multiplayer, chat, accounts; local competitive hot-seat versus for now | Out of scope (offline single-player non-goal); usernames don't satisfy relatedness (`fun.md A5`); child privacy; competition can frustrate 7-year-olds. Co-located **co-op** (P12) is the approved social direction; versus only as a later, separately-approved scope change (`fun.md B7`). |
| R6 | Countdown/timer stars, speed-pressure goals | Pressure rather than readable mastery for this audience (`fun.md B3`); P6 uses count/order goals only. |
| R7 | Punitive failure presentation ("You failed", shame, harsh buzzer, lost lives, removed stars, forced waits) | Autonomy-supportive, positive feedback produces better motivational outcomes (`fun.md S8/S9`); no-penalty retry is the reference-app pattern [E12, Obs]; error-positive learning [E5]. |
| R8 | Stat inflation as the primary variety lever | Variety must come from mechanics/maps/goals (`variation.md B6`); challenge far below skill associates with boredom (`fun.md S3`). |
| R9 | Network-dependent features (network TTS, analytics, remote config, camera/mic emotion sensing) | Hard zero-network constraint (`research.md`); performance-only local player model (`adaptive-ai.md §2`). |
| R10 | Shipping generated/variant content without simulation verification | Oracle criteria required (`verification-oracle.md §4`); level 21 precedent — zero winning profiles at live parity while the old verifier passed it (`verification-oracle.md §1.4`). Applies to P6/P10/P13/P14/P15. |
| R11 | Multi-touch-only or precision-drag-only interactions | Young children's drag precision is limited [E6][E7]; one-finger drag **plus tap equivalent** (`child-ux.md §2`). |
| R12 | Claiming any proposal here is "proven fun" | No direct evidence exists for this game/audience (Part A10); every proposal carries a playtest metric and ships only after child validation (`fun.md B8`). |

---

## Part D — North-star experience pillars [Rec]

**North star:** *Every session, a 7-year-old can say what they did, why it worked, and what they want to try next — and wants to come back tomorrow without being asked.*

Five pillars (chart: **`docs/reference/experience-pillars.svg`**, original artwork created with this doc):

1. **Readable** — clear goals before play, huge numerals, owner = color + shape + icon, immediate feedback. Anchors: `fun.md S3/S11`; `child-ux.md §3/§4`; [E11].
2. **Choosey** — every action discernible and integrated; opt-in help; pause anytime; no forced flows. Anchors: [E3]; `fun.md S1/S2`.
3. **Fair & gentle** — identical visible rules for AI and player; changes visible and announced; low-threat retry; no covert adaptation. Anchors: `fun.md B4/B5`; `adaptive-ai.md §2`; [E12, Obs].
4. **Delightful** — juice, emotes, hidden surprises, cosmetic self-expression. Anchors: [E1][E2][E16, Obs][E10 — flagged limits].
5. **Variable** — variety through mechanics (goals, weather, moods, transforms), never stat inflation, loot boxes, or FOMO. Anchors: `variation.md B6/B10`; [E11] (challenge/complexity drive children's flow).

**Anti-pillars (never):** grind · streaks/FOMO · loot boxes · pay-to-win · covert difficulty · punitive failure · network dependence (Part C).

---

## Part E — Prioritized MVP roadmap [Rec]

Sequenced by impact ÷ effort, with dependencies. Every phase ends with child playtests (`fun.md B8`) and oracle verification where mechanics change.

### Phase 1 — "Feel & read" (no engine changes; highest impact/effort)

| Order | Proposal | Why first | Depends on |
|-------|----------|-----------|------------|
| 1 | P1 forecast chip | Makes every action discernible [E3]; read-only; oracle property test | — |
| 2 | P2 juice pass | Cheapest delight; existing audio pipeline | — |
| 3 | P3 think-time | Autonomy + comfort; trivial in the fixed-step loop | P1 (chips in plan mode) |
| 4 | P4 fort emotes | Cheap readable feedback + surprise [E16] | — |
| 5 | P5 hint paw | Reuses existing `policy()`; recovery for stuck kids | — |

### Phase 2 — "Choice & collection" (level data + UI + local store)

| Order | Proposal | Depends on |
|-------|----------|------------|
| 6 | P6 goal variants | Event counting; intro-card icons |
| 7 | P7 oops rewind | Snapshot buffer incl. AI state (engine-owner coordination) |
| 8 | P8 flag collection | P6 star events; owner-encoding guard |
| 9 | P9 build-a-fort | Win-overlay slot; local persistence |
| 10 | P10 mood icons | `variation.md B5` AI styles; per-style oracle sims |
| 11 | P11 tap-to-focus camera | Gesture disambiguation testing on devices |

### Phase 3 — "Variability engine" (bigger bets; each gated on oracle verification)

| Order | Proposal | Gate |
|-------|----------|------|
| 12 | P15 board weather | **Engine change** (per-level constants) + full level × weather × profile oracle matrix |
| 13 | P13 ghost replay | Oracle script tapes (`verification-oracle.md §5`) with replay-hash verification |
| 14 | P14 slow-march | **Engine change** (session constant) + oracle sweep at both speeds (`--mutate-engine` hook) |
| 15 | P12 co-op team | Multi-touch input handling; sibling-pair playtests; versus mode remains rejected for now |

**Effort key:** S = days, M = ~1–2 weeks, L = multi-week + verification matrix. All estimates are [Rec] planning guesses, not measurements.

---

## Part F — Playtest metrics summary [Rec]/[Hyp]

One metric per proposal (details in Part B). All are **hypotheses to validate**, not targets with evidence behind them; run with adult consent, varied reading/motor confidence, and sibling pairs (`fun.md B8`). Always ask **separately** about fun, competence, choice, perceived difficulty, and **"was the game fair?"** — not session length alone.

| Proposal | Primary playtest metric | Pass signal [Hyp] |
|----------|------------------------|-------------------|
| P1 forecast | Prediction accuracy when asked "what will happen?" | ≥ most children predict correctly; mis-taps fall |
| P2 juice | Observed delight behaviors around captures | Delight observed; mute ≠ quitting |
| P3 think-time | Pause-before-first-move rate; time-to-first-move | Children use it; no confusion increase |
| P4 emotes | Emote interpretation accuracy | Children read emotes correctly |
| P5 hint | Stuck-child recovery within 15 s of hint | Recovery rises; goal-statement improves |
| P6 goals | Mission-statement accuracy before play | Children can say the mission |
| P7 rewind | Recovery rate after mis-tap (continue ≤10 s vs. abandon) | Abandonment falls |
| P8 flags | "Why did you pick this flag?" + replay rate | Children articulate preference; replays rise |
| P9 decorate | Opt-in rate + recall on replay | Most decorate; recall their props |
| P10 moods | Prediction-vs-actual of mood fort behavior | Predictions match; fairness affirmed |
| P11 camera | Troop-count reading after focus; mis-gesture rate | Reading improves; mis-gestures low |
| P12 co-op | Joint captures + "did you play together?" | Positive joint play; no control wars |
| P13 ghost | Win rate after watching vs. without | Watching helps without dependence |
| P14 slow-march | First-valid-move ≤30 s at slow vs. normal | Struggling children improve at slow |
| P15 weather | Sim win-rate vs. base + "was it fair?" | Within band; fairness affirmed |

---

## Part G — Verification checklist

- [ ] P1: oracle property test — forecast outcome == simulated arrival outcome, all 40 levels × profiles.
- [ ] P5: hinted pair is always a legal `toggleStream`; hint log local-only.
- [ ] P7: rewind restores byte-identical pre-action snapshot **including AI state**.
- [ ] P6/P8: stars never gate progress, never random, never removed; goals detectable in traces.
- [ ] P8/P9: owner encoding (color + shape + icon) intact with flags/props on every biome (`child-ux.md §4`; colorblind sim).
- [ ] P10/P15: per-style / per-weather oracle matrix passes before shipping (`verification-oracle.md §4`); level 21-style fragility re-checked.
- [ ] P13: ghost tapes replay through legal moves only; replay hash verified.
- [ ] P14: oracle sweep at both march speeds before the setting is enabled.
- [ ] All: zero runtime network; muted, airplane-mode, reduced-motion, and read-aloud-unavailable runs verified; NL/FR/DE/EN copy externalized (`child-ux.md §8`); Safari-13 allowlist lint passes.
- [ ] Playtests record fun, competence, choice, perceived difficulty, and fairness **separately**; no covert manipulation of children (`fun.md B8`; `fun.md S4`).

---

## §H. Sources (E-registry, local to this file)

All URLs accessed **2026-12-20 (UTC)**. Access notes state what was actually retrievable.

- **E1** — Jonasson, M., & Purho, P. (2012). *Juice It or Lose It* (GDC Europe 2012 talk). [GDC Vault](https://www.gdcvault.com/play/1016487/Juice-It-or-Lose) (landing page retrieved OK) · [YouTube recording](https://www.youtube.com/watch?v=Fy0aCDmgnxg) (title confirmed retrieved OK: "Juice it or lose it - a talk by Martin Jonasson & Petri Purho"). Related counterweight: Kelly, F. (2014). *Don't Juice It or Lose It* (GDCEU 2014), [Internet Archive record](https://archive.org/details/GDCEU2014Kelly). **Type:** practitioner talks; content cited at talk/abstract level.
- **E2** — Swink, S. (2009). *Game Feel: A Game Designer's Guide to Virtual Sensation*. Morgan Kaufmann. ISBN 9780123743282. [Google Books](https://books.google.com/books/about/Game_Feel.html?id=i9GfunWcB-oC) (blocked to automated access) · [Internet Archive record](https://archive.org/details/gamefeelgamedesi0000swin). **Type:** book; bibliographic level only.
- **E3** — Salen, K., & Zimmerman, E. (2004). *Rules of Play: Game Design Fundamentals*. MIT Press. Meaningful-play definitions via [Wikipedia: Meaningful play](https://en.wikipedia.org/wiki/Meaningful_play) (full text retrieved OK). **Type:** design-theory book; secondary summary retrieved.
- **E4** — Juul, J. (2013). *The Art of Failure: An Essay on the Pain of Playing Video Games*. MIT Press. [MIT Press page](https://mitpress.mit.edu/9780262313131/the-art-of-failure/) (blocked to automated access) · [author site](https://www.jesperjuul.net/artoffailure/about.html) (network failure at access time) · [ACM record](https://dl.acm.org/doi/10.5555/2470023). **Type:** book; bibliographic/abstract level via search synthesis.
- **E5** — Keith, N., & Frese, M. (2008). "Effectiveness of error management training: A meta-analysis." *Journal of Applied Psychology, 93*(1), 58–69. [PubMed 18211135](https://pubmed.ncbi.nlm.nih.gov/18211135/) (timed out at access) · [Semantic Scholar record](https://www.semanticscholar.org/paper/Effectiveness-of-error-management-training:-a-Keith-Frese/c195b7122329166ff735d50d4157bc79a4fad3ff). **Type:** meta-analysis; abstract-level via search synthesis. **Limits:** mostly adult workplace training.
- **E6** — Vatavu, R.-D., Cramariuc, G., & Schipor, D. M. (2015). "Touch interaction for children aged 3 to 6 years: Experimental findings and relationship to motor skills." *International Journal of Human-Computer Studies, 74*, 54–76. [ScienceDirect](https://www.sciencedirect.com/science/article/abs/pii/S1071581914001426) (blocked) · DOI `10.1016/j.ijhcs.2014.10.007`. **Type:** primary experiment; title/abstract level — specific figures seen only in secondary summaries and **not quoted as primary findings**.
- **E7** — Nacher, V., Jaen, J., Navarro, E., Catalá, A., & González, P. (2015). "Multi-touch gestures for pre-kindergarten children." *IJHCS, 73*(1), 37–51. DOI `10.1016/j.ijhcs.2014.08.004` (blocked). **Type:** primary experiment; title level.
- **E8** — Inkpen, K. M., Hawkey, K., Kellar, M., Mandryk, R., Parker, K., Reilly, D., Scott, S., & Whalen, T. (2005). "Exploring Display Factors that Influence Co-Located Collaboration: Angle, Size, Number, and User Arrangement." HCII 2005. [Full-text PDF](https://web.cs.dal.ca/~hawkey/HCII2005_Inkpen.pdf) (retrieved OK). **Type:** exploratory field studies.
- **E9** — Greitemeyer, T., & Osswald, S. (2010). "Playing Prosocial Video Games Increases Empathy and Decreases Schadenfreude." *Emotion, 10*(6). [Host PDF](https://psych.wisc.edu/Brauer/BrauerLab/wp-content/uploads/2014/04/Greitemeyer-et-al.-2010-Emotion-Video-games.pdf) (bot-check blocked at access) · related: "Effects of prosocial video games on prosocial behavior" ([Semantic Scholar](https://www.semanticscholar.org/paper/Effects-of-prosocial-video-games-on-prosocial-Greitemeyer-Osswald/61fae380cba2bedd9d3815f0d6bc3f11b96b06c5)). **Type:** primary experiments; abstract level. **Limits:** samples ~9–14 y in places.
- **E10** — Böffel, C., Würger, S., Müsseler, J., & Schlittmeier, S. J. (2022). "Character Customization With Cosmetic Microtransactions in Games: Subjective Experience and Objective Performance." *Frontiers in Psychology, 12*, 770139. [Full text](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2021.770139/full) (retrieved OK) · DOI `10.3389/fpsyg.2021.770139`. **Type:** primary lab experiment (League of Legends, adults, paid cosmetics). Key results quoted from the retrieved abstract: customization ↑ avatar identification; objective performance unaffected; identification related to perceived competence, fun, self-estimated performance.
- **E11** — Inal, Y., & Cagiltay, K. (2007). "Flow Experiences of Children in an Interactive Social Game Environment." *British Journal of Educational Technology, 38*(3), 455–464. [ERIC EJ760338](https://eric.ed.gov/?id=EJ760338) (record retrieved OK) · [full-text PDF (METU)](https://avesis.metu.edu.tr/yayin/cbf2c0d3-5486-4963-b87a-55e12a1523c2/flow-experiences-of-children-in-an-interactive-social-game-environment/document.pdf) (retrieved OK). **Type:** primary study — 33 children aged 7–9, 6 weeks, interviews + observations. **Closest primary source to our audience.**
- **E12** — Common Sense Media (Bindel, A.). ["Parents' Guide to Thinkrolls"](https://www.commonsensemedia.org/app-reviews/thinkrolls) (retrieved OK). **Type:** expert review [Obs]. Quote verified from retrieved text: "Failure is integral to the learning design, and there's no penalty… Help isn't offered, either."
- **E13** — Apple App Store. ["Thinkrolls 1: Puzzles for Kids"](https://apps.apple.com/us/app/thinkrolls-1-puzzles-for-kids/id917176209) (retrieved OK: $5.99, 4.5★, ~16K ratings, age 4+). **Type:** store listing [Obs].
- **E14** — Hogan, A. (2025-01-02). ["Behind the Scenes: Redefining Kids' Screen Time With Pok Pok"](https://www.parent.tech/p/behind-the-scenes-redefining-kids-screen-time-with-pok-pok), Parent.tech (retrieved OK). **Type:** founder interview [Obs]. Verified quotes: "no levels, no points, no ads, no microtransactions"; "Kids don't lie… If they're bored, they'll just stop. They walk away."
- **E15** — GameDeveloper. ["How just letting kids be kids drives the design of Pok Pok Playroom"](https://www.gamedeveloper.com/design/how-just-letting-kids-be-kids-drives-the-design-of-pok-pok-playroom) (retrieved OK). **Type:** studio interview [Obs].
- **E16** — Tanner, N. (2016-12-26). ["The Toca Life Series Is the Absolute Best Set of Kids Apps"](https://pixelkin.org/2016/12/26/the-toca-life-series-is-the-ultimate-set-of-preschool-apps/), Pixelkin (retrieved OK). **Type:** trade-press interview with Toca Boca play designer Petter Karlsson [Obs]. Verified quote: "something a little bit hidden under the surface that is a nice surprise."
- **E17** — GameAnalytics. [*2025 Mobile Gaming Benchmarks*](https://www.gameanalytics.com/reports/2025-mobile-gaming-benchmarks) (**failed to load** via automated access on 2026-12-20). Session-length figures appear in search synthesis only — **unverified [Hyp]**, not cited as fact anywhere in this doc.
- **E18** — Chan (2023). "Keep DRAGging ON: Is solving more problems in DragonBox 12+ associated with higher mathematical performance during the COVID-19 pandemic?" *British Journal of Educational Technology, 54*, 943–966. [Wiley](https://bera-journals.onlinelibrary.wiley.com/doi/full/10.1111/bjet.13304) (blocked). **Type:** primary study; title level only — no findings attributed. (Context: reference-game evidence that mechanic-embedded learning games for children are an active research area.)

**Cross-referenced local docs:** `fun.md` (S1–S13 registry; recommendations B1–B8) · `variation.md` (S17–S28; plan evaluation B1–B11) · `difficulty-scaling.md` (bands, §B7 variant contract) · `child-ux.md` (§1–§8) · `adaptive-ai.md` (§1–§3) · `character-glowup.md` (readability audit) · `verification-oracle.md` (oracle contract, §1.4 fragility, §5 tapes, §8 mutation hook) · `research.md` (hard offline constraint) · `docs/goal-and-requirements.md` (non-goals, 2–4-min hypothesis).

---

> **Bottom line:** the highest impact-per-effort moves are experience-layer changes that need **no engine edits** — forecast chips (P1), juice (P2), think-time (P3), emotes (P4), and hints (P5) — followed by goal variants, rewind, and cosmetic flags (P6–P8). The big variability multiplier (board weather, P15) is worth its larger effort **only** with symmetric rules, pre-announcement, and a full oracle matrix. Nothing here is proven fun: every proposal ships only after child playtests confirm it, and everything in Part C stays rejected.
