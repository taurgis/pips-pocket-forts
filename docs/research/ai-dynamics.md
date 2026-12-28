# Smarter, more dynamic AI (fair and kid-friendly)

Owner request: the computer felt handicapped (tiny start counts, slow thinking). This note records the audit, the
research, the design and the measured effect. Code: `src/core/adaptive-ai.js`, `ai-forecast.js`, `ai-personality.js`,
`player-model.js`. Bench: `node tools/ai-bench.mjs`, perf: `node tools/ai-perf.mjs`.

> **2026-12-27:** measured again in [smarter-opponent.md](smarter-opponent.md). A higher skill, also "Tactician", turned out
> not to make this opponent stronger. From island 11 (every island from 41) a successor that plays its plans out first plays
> (`src/core/opponent.js`). The opponent described here still plays islands 1-10 and a few up to 40, "Relaxed", a child
> who has just lost a few times in a row and the menu demo.

## Audit of handicaps (before)
| Handicap | Before | Now |
| --- | --- | --- |
| Start troops, ch 3-6 | player 72/68/64/60 (+second start 26..20) vs enemy 9-12 (+index) | player 20/18/18/19 (second start 12) vs enemy 11/11/12/13 (+index) |
| Start troops, ch 7-10 | player 66-82 | ch3-6 ladder, player -2, enemy +3/+3/+2/+3 (breather: player +6, enemy -2) |
| Start places, ch 3, 6, 7, 10 (2026-12-27) | | a lone computer fort no longer starts next door to the player: [smarter-opponent.md](smarter-opponent.md) E3; since 2026-12-28 on no island, also not 17 and 197 (section 11). On two-front islands the computer attacks the player only after 12 s (section 12) |
| Ch 1-2 (ids 1-40) | player 40-56 vs enemy 4-18 | unchanged (tutorial); AI is gentler via chapter ramp |
| Think cadence | `aiCadence x 1.14` seconds (ch3 ~10 s, ch10 ~7 s) | `aiCadence x 0.45 x scale` (ch3 ~4.6 s, ch6 ~3 s, ch7-10 ~2.5-3.5 s) |
| Enemy regrowth | 2.35 / 2.25 / 2.18 ... 1.98 s per troop (player 2.0) | 2.35 / 2.25 / 2.12 in ch1-3, then exactly 2.0 (parity) |
| Tier bonuses (x1.2/1.35 regrowth, x1.15/1.28 stream) | player only | still player only; `enableEnemyTiers` rule exists (off) |
| Comeback rally (+30% regrowth when outnumbered) | player only | unchanged: an assist for the child, not an AI nerf |
| Decisions | one attack per think, ignores regrowth, ignores arrival time | forecast, utility, coordinated multi-source, snipes, balloons |
| Director | slows AI by x0.72..1.45 | same presets + chapter ramp + between-battle streak adjustment |
"The computer never gets extra troops" stays true: the AI only calls `toggleStream`, production parity holds from
chapter 4, and `tests/ai-dynamics.test.js` asserts garrisons/ownership never change inside an AI step.

## Research (what shaped the design)
- Influence maps and tactical threat layers for agent decisions: Dave Mark, *Modular Tactical Influence Maps*, Game AI Pro 2 (gameaipro.com/GameAIPro2/GameAIPro2_Chapter30_Modular_Tactical_Influence_Maps.pdf); gamedev.net *Core Mechanics of Influence Mapping* (gamedev.net/articles/programming/artificial-intelligence/the-core-mechanics-of-influence-mapping-r2799). We use a tiny graph version: hostile pressure per fort = neighbouring hostile garrisons x0.5 + marching groups + sky-drop share.
- Utility-based AI (score each option with weighted considerations, pick the best): same Dave Mark lineage; the attack scorer is a utility with prize, snipe, cost, time, exposure terms.
- Target-priority scoring and clumping pitfalls in RTS targeting (greedy nearest-target pile-ons): AIIDE target-ordering paper (ojs.aaai.org/index.php/AIIDE/article/download/12410/12269/15938) and the Clash of Clans study found in the search; hence disjoint plans and an "overkill" recall.
- Dynamic difficulty: Hunicke & Chapman, *AI for Dynamic Difficulty Adjustment in Games* ("Hamlet", users.cs.northwestern.edu/~hunicke/pubs/Hamlet.pdf) and the rubber-band warning (en.wikipedia.org/wiki/Dynamic_game_difficulty_balancing): adjust the environment/decision quality, with moderation, never silently cheat.
- Searches for Galcon / Mushroom Wars AI write-ups returned nothing specific. Feints and telegraphing are our own application of general RTS/fair-play practice (announce big commitments so a child can react); not sourced.

## Design
1. **Forecast** (`ai-forecast.js`): `project(ctx, fort, t)` = garrison at time t: production (tier/comeback aware via `regrowthPerSecond`) minus own open-stream drain, marching groups in arrival order (ownership flips like the real rules), plus expected flow of open streams. Travel time is road-length independent (`travelSeconds`: road 2.5 s, bridge 2.05, tunnel 1.72, air 2.84).
2. **Siege time**: for k sources the AI finds the first second t where sources out-deliver the forecast garrison (source supply = spare + 80% regrowth; stream 1 troop/s). A single stream only nets ~0.5/s against regrowth, so real captures need several sources.
3. **Utility** (`planAttacks`): prize (neutral/player/other AI, balloon bonus, chokepoint) + snipe (fast strike, target draining itself) - troops spent - time - exposure of sources/target + use-it-or-lose-it bonus near the 99 cap. Up to 1-3 disjoint plans per think.
4. **Defense**: sever self-draining attacks, reinforce threatened forts only if help can arrive (or retake) in time, never feed a lost fort; maintenance recalls empty, overkill and futile lines; redistribution feeds the front line.
5. **Personalities** (`ai-personality.js`): builder, rusher, sniper, turtle, balanced. `aiStyle` maps to them (expansion=builder, defense=turtle, coordination=rusher|sniper, chaos/balanced=seeded pick); extra AI colours rotate personality; weights get +-12% per-level seeded jitter; `level.aiPersonality` overrides.
6. **DDA** (never troops): in-battle director presets (tempo x0.72..1.45, noise -0.05..+0.15, coordination -0.25..+0.1), chapter ramp for ch1-3 (tempo x1.7/1.35/1.15, attacks on the player need extra utility, ch1-2 yield contested neutrals), and between-battle form in `player-model.js` (`streak`: 2+ losses ease up to -20 skill points, 3+ comfortable wins ramp up to +12; fixed Relaxed/Tactician ignore it).
7. **Telegraph**: coordinated (2+ sources) or big (cost >= 14) attacks on the player first emit `aiIntent` `{phase:'gathering', owner, target, sources, strength, delay:1.5}`; 1.5 s later the streams open and `{phase:'launch'}` fires (`'cancel'` if nothing could launch). `ai.intent` mirrors the latest intent for ~2.7 s. Renderer can subscribe with `on(game, 'aiIntent', ...)`; no rendering code was touched. Existing `stream/send/capture` payloads are unchanged.

## Measured effect (oracle, 3 seeds, skill 30; win% / mean win seconds)
Before (old AI, old starts) -> after:
| ch | careful | kid | casual | rush |
| --- | --- | --- | --- | --- |
| 1 | 100/71 -> 85/122 | 100/73 -> 100/120 | 100/94 -> 100/197 | 100/41 -> 100/61 |
| 2 | 98/94 -> 80/165 | 100/104 -> 100/161 | 93/102 -> 95/239 | 100/58 -> 100/78 |
| 3 | 100/17 -> 100/23 | 100/23 -> 100/31 | 100/26 -> 100/34 | 100/15 -> 100/24 |
| 4 | 100/44 -> 100/56 | 100/45 -> 100/40 | 100/85 -> 100/73 | 100/20 -> 100/35 |
| 5 | 100/49 -> 90/61 | 100/44 -> 95/45 | 100/80 -> 100/81 | 100/22 -> 100/43 |
| 6 | 100/29 -> 92/51 | 100/32 -> 85/53 | 100/39 -> 75/48 | 100/25 -> 95/38 |
| 7 | 100/19 -> 100/34 | 100/22 -> 100/29 | 100/31 -> 100/46 | 100/15 -> 100/22 |
| 8 | 100/53 -> 100/78 | 100/38 -> 100/52 | 100/99 -> 67/65 | 100/19 -> 95/32 |
| 9 | 100/55 -> 88/68 | 100/47 -> 100/57 | 100/91 -> 92/89 | 100/33 -> 100/48 |
| 10 | 100/28 -> 87/90 | 100/33 -> 78/57 | 100/36 -> 58/61 | 100/25 -> 78/37 |
Full tables: before `1197/1200` oracle wins; after `1130/1200` (44 losses, 26 stalemates). Every level-seed still has >= 2 winning profiles.
Caveat: bot stalemates (both sides at the 99 cap) are bot limits (single line, no re-targeting); a human can break them.

## Performance
Think cost on a 12-fort synthetic island: ~0.08-0.10 ms average, ~0.3 ms worst on a desktop Mac (`tests/ai-dynamics.test.js` diagnostic; `tools/ai-perf.mjs` for campaign islands). Idle frames allocate nothing (shared frozen empty result, director presets are frozen constants, `project()` reuses typed scratch buffers). Rough iPad Air 2 budget: 10x slower => ~1-3 ms per think, one think every 2-5 s.
