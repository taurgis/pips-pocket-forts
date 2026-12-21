# Burrow Mechanic — Late-Game Visible Underground Travel (Chapters 5–6)

Part of the [research index](../research.md). Marking: **[Repo: path:line]** = verified repository fact, read directly from the file on 2026-12-20 · **[Rec]** = our recommendation, not a source claim · **[Hypothesis]** = unvalidated product threshold to calibrate in playtests. Cross-references: [difficulty-scaling.md](difficulty-scaling.md) **[D#]** · [variation.md](variation.md) **[S17+]** · [child-ux.md](child-ux.md) **§n** · [frustration-metrics.md](frustration-metrics.md) **[S29+]** · [verification-oracle.md](verification-oracle.md) **§n**.

**Research snapshot:** 2026-12-20 (UTC) · **Audience:** design target age 7 · **Scope:** chapters 5–6 only — levels 81–120 of the generated extra campaign · **Status:** design proposal from a **read-only code audit**. **No source code was changed, no simulation was run for this doc, and no playtest was conducted.** Everything in Parts C–F is recommendation; nothing here claims implementation or child evidence.

> **Evidence boundary.** No reviewed source tests this game, this genre, or 7-year-olds using this control scheme — and no reviewed source tests burrow/tunnel mechanics at all. Simulation can prove winnability, rule invariants, legality, and determinism; it **cannot** prove fun, perceived difficulty, fairness, or that a child understands the pairing ([frustration-metrics.md A4](frustration-metrics.md)). Every numeric target below is **[Hypothesis]** until calibrated with real children ([frustration-metrics.md Part F](frustration-metrics.md)).

---

## Bottom line — go / no-go

| Proposal element | Verdict | Condition |
|---|---|---|
| Visible, paired burrow **shortcuts** in chapters 5–6, implemented as **ordinary links with a visual kind** (`kind: 'burrow'`) | **GO, gated** | Identical travel rules to roads; pairing always visible (symbol + number, never color alone); burrow never the sole connection in MVP; oracle matrix (Part E) green; human playtest before calling it kid-verified |
| "Roads interrupted, connected **only** by burrow holes" (load-bearing burrow) | **NO-GO for now** | Re-evaluate only after chapter 5–6 playtests show children reliably read pair markers ([frustration-metrics.md Part F](frustration-metrics.md)); a hidden mandatory connection risks competence-thwarting frustration ([S32](frustration-metrics.md)) |
| Any **hidden or ambiguous pairing** (color-only markers, tunnels revealed only on hover) | **NO-GO** | Violates the project's no-hidden-information invariant and WCAG 1.4.1 use-of-color guidance ([child-ux.md §4](child-ux.md)) |
| Burrows in chapters 1–4 / early levels | **NO-GO** | Out of scope by request; also conflicts with the on-ramp guards ([variation.md B2](variation.md)) |

**When is it a good addition?** Chapter 5 (planned bands 8–9, [difficulty-scaling.md Part C](difficulty-scaling.md)) is late enough that the core stream loop is mastered, and the rabbit-burrow/fox-den habitats already carry the theme ([Repo: src/render/animals/animal-variants.js:10,63–77](src/render/animals/animal-variants.js)). One honest tension: [difficulty-scaling.md B2](difficulty-scaling.md) recommends introducing each new mechanic **first in a low band**; this proposal introduces it at bands 8–9. Mitigation [Rec]: the intro burrow level sits at the **chapter-5 minimum** budget, carries the **kid zero-loss guard** (extending the levels 1–5 guard per [variation.md B2](variation.md)), and adds no other new mechanic. Note also that chapters 3–6 are **not yet wired into the live game** ([Repo: src/main.js:4](src/main.js) imports `LEVELS` only), so there is no shipped-position cost to gating this properly.

---

## Part A — Verified repository facts

Only facts in this part; each was re-checked against the working tree on 2026-12-20. (The tree was under active modification during the audit; `src/levels/generated-levels.js`, `src/render/board/PathBatch.js`, and `tests/levels-extra.test.js` changed mid-session and were re-read. Lines cited are from the final read.)

### A1. Engine: connectivity is exclusively link-based (`src/core/simulation.js`)

- `createGame` normalizes level data: `links: level.links.map(([a, b]) => ({ a, b }))` **[Repo: src/core/simulation.js:26]**. Groups are `{from, to, owner, count, progress}`; streams `{from, to, owner, timer}`, at most one per directed pair **[Repo: src/core/simulation.js:23–36; docs/architecture.md §Engine contract](docs/architecture.md)**.
- `connected(game, a, b)` checks **only** `game.links` **[Repo: src/core/simulation.js:48–49]**. `toggleStream` rejects anything not `connected`, not owned by the caller, same-tower, or wrong phase; re-toggling an existing stream **severs** it **[Repo: src/core/simulation.js:59–75]**.
- Constants: `REGROWTH_INTERVAL = 2` s, `MAX_TROOPS = 99`, `GROUP_SPEED = 0.4` link-fraction/s (→ **every link takes ~2.5 s regardless of drawn length**), `STREAM_INTERVAL = 1` s **[Repo: src/core/simulation.js:17–20]**. First troop leaves on the next step; an empty source waits and dispatches regrowth immediately **[Repo: src/core/simulation.js:95–107]**.
- `step`: a tower that changed owner **loses its outgoing streams** **[Repo: src/core/simulation.js:91–93]**; groups advance `progress += dt * GROUP_SPEED`, are **re-sorted by progress every step**, and arrivals resolve in that order **[Repo: src/core/simulation.js:109–116]**; combat is 1:1, capture when attackers outnumber defenders **[Repo: src/core/simulation.js:118–132]**; win = no enemy-colored tower remains, lose = no player tower remains (neutrals may stay) **[Repo: src/core/simulation.js:134–141]**.

### A2. Adaptive AI: one writer, link-graph planning (`src/core/adaptive-ai.js`)

- "The only game-state writer is `engine.toggleStream`" **[Repo: src/core/adaptive-ai.js:1]**; `BASE_RESERVE = 2` is identical across difficulties — difficulty changes decision quality only **[Repo: src/core/adaptive-ai.js:8; src/core/player-model.js getDifficulty](src/core/player-model.js)**.
- All planning reads a context whose **adjacency is built from `game.links` alone** **[Repo: src/core/adaptive-ai.js:73–95]**; chokepoint scores use graph component counts over that adjacency **[Repo: src/core/adaptive-ai.js:246–266]**. Threats are computed from **visible** `game.groups` **[Repo: src/core/adaptive-ai.js threatsFor]**.

### A3. Headless runner (`src/core/level-runner.js`)

- `PROFILES = ['rush','aggressive','defensive','careful','kid','casual']`; `kid` = slow-but-competent (thinkEvery 4 s, cap 420 s), `casual` = deliberately minimal (one line, no defend/sustain/reinforce) to catch perfect-bot false positives **[Repo: src/core/level-runner.js:15–21]**. The player `policy()` derives all adjacency from `linked(game, id)`, which reads `game.links` **[Repo: src/core/level-runner.js:59–67, 78]**.
- `simulateLevel(level, options)` is deterministic and JSON-safe; loop order per tick is policy/script → `step(game, dt)` → `stepAdaptiveAI(...)` ("same order as the live game") **[Repo: src/core/level-runner.js:207–277]**. Defaults: `dt = 1/60`, `seed = level.id * 1009`, `skill = 30`, `aiMode = 'auto'`; result includes `outcome` (`won|lost|timeout`), `lostTowers`, `captures`, `lastCaptureAt`, `idleAfterCapture`, `aiDecisions`, `maxGroups`, final `towers/streams/groups`, plus `events`/`samples` under `trace: true` and `scriptResults` in script mode **[Repo: src/core/level-runner.js:207–293]**.

### A4. Campaign data: chapters 5–6 are levels 81–120 (`src/levels/index.js`, `src/levels/generated-levels.js`)

- `src/levels/index.js` holds 40 handcrafted levels (chapters 1–2) **[Repo: src/levels/index.js:1–6; tests/levels.test.js](tests/levels.test.js)**. `src/levels/generated-levels.js` deterministically generates levels 41–120 = chapters 3–6, 20 each, via seeded mulberry32; `DEFAULT_SEED = 54`; id formula `41 + (chapter − 3) * 20 + (variant − 1)` → **chapter 5 = ids 81–100, chapter 6 = ids 101–120** **[Repo: src/levels/generated-levels.js:44, 858–880]**. Level metadata already carries `chapter, family, variant, aiStyle` **[Repo: src/levels/generated-levels.js:3–6]**.
- Geometry guarantees validated per candidate: coordinates in [0.06, 0.94], unique ids, **connected graph**, no self/duplicate/dangling links, pairwise tower spacing ≥ 0.18, no link within 0.08 of a third tower, ≤ 10 towers **[Repo: src/levels/generated-levels.js:46–50, 92–147]**. Cadence bands: ch5 [6,7], ch6 [5,6]; troop bands per tier in `RANGES` **[Repo: src/levels/generated-levels.js:52–58]**. Chapter ≥ 5 levels field ≥ 2 enemy colors and include several two-player-start levels **[Repo: tests/levels-extra.test.js:198–221](tests/levels-extra.test.js)**.
- **Status:** the extra campaign is verified headlessly but **not yet imported by the live game** — `src/main.js` imports `LEVELS` from `./levels.js` only **[Repo: src/main.js:4]**. Its current harness (`tests/levels-extra.test.js` Part 2) plays all 80 levels with a **fast rush policy** (dt = 1/30, thinkEvery 0.25 s, cap 300 s, skill 30, seed = id·1009), asserts every win with margin (slowest ≤ 240 s), guards that the policy acts **only** through `toggleStream` and that every player stream satisfies `connected(...)`, and checks repeat-run determinism on 3 sample levels **[Repo: tests/levels-extra.test.js:443–511]**. It does **not** yet run the `kid`/`casual` profiles, the parity-live dt = 1/60, seed sweeps, or stalemate classification.

### A5. Rendering and input touch points

- `BoardScene.loadLevel` builds `this.linkObjects = level.links.map(([a, b]) => ({ a, b }))` **[Repo: src/render/board/BoardScene.js:129]**; per frame `pathBatch.sync(this.linkObjects, game.streams, this.positions)` and `cadetBatch.sync(game.groups, this.positions, elapsed)` **[Repo: src/render/board/BoardScene.js:489–490]**; tower positions come from normalized coordinates **[Repo: src/render/board/BoardScene.js:176]**.
- `PathBatch.sync(links, streams, positions)` draws one base road per link plus an **owner-colored active overlay and arrowhead per stream** **[Repo: src/render/board/PathBatch.js:65–110](src/render/board/PathBatch.js)**.
- `CadetBatch.sync` marches each group by `lerpVectors(start, end, progress)` between the two tower positions; variant derives deterministically from `group.from` (with override hooks); `reducedMotion` zeroes bob/rock; default `maxCadets = 160` **[Repo: src/render/animals/CadetBatch.js:44, 96–128](src/render/animals/CadetBatch.js)**.
- `GameInput.attempt(from, to)` calls `toggleStream(game, from, to, 'player')` and routes failures to a gentle `onInvalid` path **[Repo: src/input/GameInput.js:311–321](src/input/GameInput.js)**; `updateValidTargets()` computes highlightable targets **from `game.links`** **[Repo: src/input/GameInput.js:324–330]**; drag-or-tap-tap and keyboard cycling both use that list.
- Owners are encoded by **color + symbol** (`● ▲ ■ ★ ◆`) plus label **[Repo: src/render/palette.js:1–7](src/render/palette.js)**; four biomes **[Repo: src/render/palette.js:9–14]**.
- Animal variants: five habitat/animal pairs including **rabbit-burrow/rabbit** (habitat geometry already draws two dark burrow holes) and **fox-den/fox** (den hole); `variantIndexFor(towerId, levelId)` is a deterministic hash, no `Math.random` **[Repo: src/render/animals/animal-variants.js:10, 35–107, 111](src/render/animals/animal-variants.js)**.

### A6. Verification state and known drift

- `tools/verify-levels.mjs` carries an **inline duplicate** of the policy/simulator, uses dt = 1/30 (live is 1/60), stops at the first winning profile, and applies the kid zero-loss guard only to levels 1–5 **[Repo: tools/verify-levels.mjs; drift catalogued in verification-oracle.md §1.3 D1–D8](verification-oracle.md)**.
- [verification-oracle.md](verification-oracle.md) defines (as **[Rec]**, not yet implemented) a parity-live contract (dt = 1/60, seed = `level.id*1009 + battles*97`, skill 30/auto), a timeout taxonomy (`stalemate` when `idleAfterCapture ≥ 60 s`, else `slow`), and named criteria: `winnable`, `diverse` (≥ 2 competent winners), `kid-guard`, `no-stalemate`, `seed-robust` (≥ 80 % of N = 10 live-formula seeds), `casual-canary` **[Rec: verification-oracle.md §2–§4](verification-oracle.md)**. Its measured baseline (run by that doc's author, cited here as a doc fact): at parity defaults **level 21 has zero winning profiles**, levels 5/32/38 have exactly one, `kid` wins 20/40 and `casual` 12/40 of the 40 handcrafted levels **[verification-oracle.md §1.4, App. B](verification-oracle.md)**.
- Research constraints that bind this design: planned bands ch5 = 8–9, ch6 = 9–10, with band 7–10 guards "≥ 2 distinct profiles win in auto; kid can win in relaxed with a hint; no stalemate at the cap" **[difficulty-scaling.md §B11, Part C](difficulty-scaling.md)**; one new mechanic per level, introduced low then revisited spaced **[difficulty-scaling.md §B2/§B4](difficulty-scaling.md)**; kid zero-loss guard on each new-mechanic opener **[variation.md B2](variation.md)**; coordinate transforms are rules-invariant **because** travel time is per-link constant — an invariant to protect **[variation.md codebase facts + B7](variation.md)**; touch targets ≥ 64 px, drag + tap equivalent, minimal reading, color + shape + icon encoding, `prefers-reduced-motion` with essential-motion-only rule **[child-ux.md §1–§7](child-ux.md)**; headless metrics are proxies, all thresholds **[Hypothesis]**, noisy-kid scripts and `resultHash` replay recommended **[frustration-metrics.md Part C/E](frustration-metrics.md)**.

---

## Part B — Evaluation of the proposal

**Proposal under evaluation [Rec]:** late-game variation where some animals travel underground and some roads are interrupted, connected only by visible burrow holes, requiring players to think about connections.

### B1. What the proposal gets right

- **Graph-reading depth is the right kind of late-game difficulty.** Chapters 5–6 already field multi-color enemies, two player starts, and the fastest AI cadences (A4); a mechanic that rewards *reading the graph* rather than faster tapping matches the audience's constraints (fine-motor limits, [child-ux.md §1](child-ux.md)) and the "desirable difficulty only if overcome-able" principle **[variation.md S21](variation.md)**.
- **Thematic fit is free.** Rabbit-burrow and fox-den habitats already exist with drawn holes (A5), so the fiction ("some animals use tunnels") is native, not bolted on.
- **Late-game-only placement is correct.** Early levels carry the kid zero-loss on-ramp (A6); a new connectivity concept belongs after the core loop is mastered.

### B2. Risks, weighted for a 7-year-old

1. **Hidden information (highest risk).** If pairing is not unmistakably visible, the connection is effectively invisible: 7-year-olds are confused when a game shows controls but not how to win **[fun.md S11, via child-ux.md §3](child-ux.md)**, and children's working memory is smaller than adults' ~4 chunks **[frustration-metrics.md A5 / S42](frustration-metrics.md)**. A child who cannot see the pairing experiences an unwinnable level, not a puzzle.
2. **Load-bearing burrows ("connected ONLY by holes").** Making the burrow the sole route converts a reading failure into a hard block — competence-thwarting design is linked to frustration and rage-quitting in the (adult) evidence **[frustration-metrics.md A2 / S32](frustration-metrics.md)**. The AI's pathing also depends on the edge (A2), so a misread pairing destabilizes both sides.
3. **A second connectivity system would drift.** The repo *already* exhibits verifier drift from duplicated logic (A6). A parallel `game.burrows` checked separately in `connected()`, AI `buildContext`, runner `linked()`, input `updateValidTargets()`, and two test harnesses creates five places that must agree. One combined link set has **one** definition (A1–A3, A5 all read `game.links`).
4. **Difficulty effect is ambiguous and must be measured, not assumed.** Because adjacency is shared (A2), a burrow shortcut helps the **AI as much as the player**; and because travel time is per-link constant (A1), a map-spanning burrow is a **one-hop, 2.5 s teleport** — powerful for whoever uses it first. Net effect on the band budget is an empirical question for the oracle (Part E), not a design assumption.
5. **Visual ambiguity → invalid inputs → frustration proxies.** A road that *looks* continuous but is not, or a tunnel revealed only on selection, invites mistaps; invalid-input rate and failed-attempt rate are exactly the proxies the frustration framework watches (**[Hypothesis]** thresholds, [frustration-metrics.md Part C](frustration-metrics.md)). The toggle-to-sever gesture (A1) adds a specific risk: a child tapping a burrow stream to "activate the tunnel" severs it instead — same as roads today, but the tunnel visual must make active streams as legible as road streams.

### B3. What simulation can and cannot settle

The oracle can prove: winnability, strategy diversity, no stalemate, legal AI actions, deterministic replay, and that burrows are never mandatory (Part E). It **cannot** prove a child notices the holes, reads the pairing, or feels fair — those require the human protocol **[frustration-metrics.md Part F](frustration-metrics.md**; [difficulty-scaling.md §B11](difficulty-scaling.md)). This doc therefore gates shipping on **both**.

---

## Part C — Recommended design [Rec]

Everything in this part is a recommendation. No code was changed.

### C1. Core semantics: **burrows are links with a kind** — one graph, one rule set

- **Level schema:** optional `burrows: [[towerIdA, towerIdB], ...]` (undirected pairs), valid **only** on levels with `chapter >= 5`. Absent on ids 1–80 by schema test.
- **Engine merge (single point):** `createGame` materializes each pair into `game.links` as `{a, b, kind: 'burrow'}` alongside roads (`kind: 'road'`). Minimal delta on the existing line **[Repo: src/core/simulation.js:26](src/core/simulation.js)**; every consumer — `connected()` (A1), `toggleStream` (A1), AI `buildContext` (A2), runner `linked()`/`policy()` (A3), input `updateValidTargets()` (A5) — then works **unchanged**, because they all read `game.links`.
- **Explicitly rejected alternative:** a parallel `game.burrows` connectivity checked separately (risk B2.3).
- **Answer to "cosmetic or rules-changing":** the **connection is rules-changing** (it adds graph edges — that *is* the puzzle), the **travel rules are identical to roads** (C3), and the **rendering difference is cosmetic** (C5). No new engine constants, no new combat or dispatch rules.

### C2. Validation rules (extend `validateLayout` **[Repo: src/levels/generated-levels.js:92](src/levels/generated-levels.js)** and the independent `checkGraph` **[Repo: tests/levels-extra.test.js](tests/levels-extra.test.js)**)

1. Endpoints are existing tower ids; `a !== b`.
2. No duplicate pair across roads ∪ burrows (one connection per pair, one stream per directed pair — A1).
3. Each tower belongs to **at most one** burrow pair (one hole per fort keeps pairing readable).
4. **Roads-only graph stays connected** — a burrow is never the sole connection in MVP (gate against risk B2.2; test T15 proves it dynamically).
5. Graph distance between endpoints **excluding** the burrow is ≥ 2 (the burrow must shortcut something; no redundant parallel edge).
6. Tunnel segment respects the existing **0.08 clearance** from third towers (same `MIN_CLEARANCE` rule as roads) so tunnels never visually merge with unrelated forts.
7. **At most 1–2 burrow pairs per level** **[Hypothesis]** — reading load for a 7-year-old (risk B2.1).

### C3. Travel semantics: identical to roads

A stream on a burrow link dispatches 1 troop/s (`STREAM_INTERVAL`), the group crosses in ~2.5 s (`GROUP_SPEED` per-link fraction), arrival combat is 1:1, capture severs the source's outgoing streams — all unchanged (A1). **No burrow-specific speed, cost, or combat modifier.** Rationale: preserves deterministic replay and dt-stability (A3, A6), preserves the transform-invariance invariant that Daily-Mix-style coordinate changes rely on **[variation.md B7](variation.md)**, and keeps one mental model for the child: *every connection works the same; some go underground.* The strategic spice comes from **graph topology** (a one-hop shortcut across the map), not from hidden timing rules.

### C4. Streams

`toggleStream` opens/severs on burrow pairs exactly as on roads; one stream per directed pair across the combined set; source capture severs (A1). Rendering: the active-stream overlay + arrowhead (the `PathBatch` pattern, A5) is drawn **along the tunnel** in the owner's color, so an active burrow stream is as legible as a road stream (mitigates risk B2.5).

### C5. Groups (marching troops)

State is unchanged: `{from, to, owner, count, progress}` (A1). Rendering must **never hide in-flight troops** — the AI reads visible groups for threat assessment (A2) and the child must see incoming attacks (flow antecedent "immediate feedback", [difficulty-scaling.md D1](difficulty-scaling.md)). Recommended representation [Rec]: cadet dives at the entry hole, travels as a **visible mound/dust trail carrying the owner color + symbol marker**, emerges at the exit hole. Under `prefers-reduced-motion` / the in-game toggle: **no dive/emerge animation** — the marker slides along the dashed tunnel with opacity-only fades ≤ 150 ms ([child-ux.md §7](child-ux.md); `CadetBatch` already zeroes bob/rock under reduced motion, A5). Owner, direction, and count stay readable at all times.

### C6. AI

**No AI changes required or wanted.** Once burrows are merged into `game.links` (C1), `buildContext` adjacency, threat visibility, chokepoint scores, and the defend/attack/reinforce planners all include tunnels automatically (A2). The fairness invariant is preserved by construction: the AI uses the same `toggleStream`, the same visible board, and no future information **[adaptive-ai.md §2, via difficulty-scaling.md §B8](difficulty-scaling.md)**. Acceptance test T11 proves legality empirically from traces.

### C7. Input

**No input changes required.** `updateValidTargets()` reads `game.links`, so the burrow partner appears in the selection highlight, drag, tap-tap, and keyboard cycling automatically (A5). Two rules [Rec]: (1) **holes are not separate touch targets** — interaction stays tower-to-tower (towers already exceed the 64–72 px target guidance, [child-ux.md §1](child-ux.md)); this avoids tiny-target mistaps and accidental severs; (2) invalid attempts (e.g., dragging across a visual gap) keep the existing gentle `onInvalid` path (A5) — never a harsh buzzer or shame ([difficulty-scaling.md §B8](difficulty-scaling.md)).

### C8. Visibility and anti-frustration rules (the "no hidden information" contract)

1. **Pair markers:** both endpoints of a pair carry the **same symbol + number + shape** (e.g., a matching acorn badge ①/①) — never color alone (WCAG 1.4.1; [child-ux.md §4](child-ux.md)); verified with a colorblind simulator on all four biomes.
2. **Tunnels are always drawn** (dashed/dotted, visually distinct from solid roads) — not revealed only on selection; selection *brightens* the tunnel and its partner fort using the existing valid-target highlight (A5).
3. **No near-miss geometry:** interrupted roads show an unmistakable gap with the two hole markers at the gap edges; clearance rule C2.6 prevents tunnels passing near unrelated forts.
4. **Roads-only connectivity guaranteed** (C2.4): a child who ignores every burrow can still win — burrows are opportunities, never obligations (MVP).
5. **Intro level:** exactly one burrow pair; Pip line ≤ 6 words with optional on-device read-aloud ([child-ux.md §3](child-ux.md)); a one-time hint animation that respects reduced motion; kid zero-loss guard (Part E, T10).
6. **Monitor, don't assume:** track `invalidInputRate`, `failedAttemptRate`, `longestStall_s` on burrow levels with noisy-kid scripts (**[Hypothesis]** bands per [frustration-metrics.md Part C/D](frustration-metrics.md)).

### C9. Accessibility summary

Reduced motion per C5 (essential motion only, shortened non-overshooting paths); colorblind-safe pairing via symbol + number + shape on every biome; target sizes unchanged (holes non-interactive, C7); every drag has a tap equivalent and keyboard path via existing `validIds` cycling (A5); any Pip copy externalized for NL/FR/DE/EN with ≤ 6-word lines and read-aloud never the sole channel ([child-ux.md §3/§8](child-ux.md)).

### C10. Chapter 5–6 rollout shape [Rec; counts are Hypothesis]

- **Intro:** first chapter-5 burrow level (proposed: id 81 or a designated variant) — one pair, chapter-minimum budget, no other new mechanic, kid zero-loss guard.
- **Spacing:** revisit at expanding intervals (intro *n*, ~*n+5*, ~*n+12*, ~*n+25*) per [difficulty-scaling.md §B4](difficulty-scaling.md); interleave with non-burrow levels so the child reads the board, not the level number **[variation.md B3](variation.md)**.
- **Volume [Hypothesis]:** ch5 ≈ 4–6 of 20 levels with 1 pair; ch6 ≈ 6–8 of 20 with 1–2 pairs; never two new mechanics on one level ([difficulty-scaling.md §B2](difficulty-scaling.md)).
- **Metadata:** presence of `burrows` flags the level so band assignment and the budget vector account for it ([difficulty-scaling.md §B1](difficulty-scaling.md)); measure the net difficulty effect with the oracle (risk B2.4) rather than assuming it raises or lowers the band.

---

## Part D — Phased MVP and rollout gate [Rec]

| Phase | Work (owner: respective code owners — this doc changes nothing) | Exit gate |
|---|---|---|
| **P0** | This design doc | Done (this file) |
| **P1** | Schema + `createGame` merge (C1) + validation rules (C2); **no rendering change** | All existing tests pass; **T14** preservation (non-burrow levels byte-identical); schema test: no `burrows` outside ch5–6 |
| **P2** | Rendering MVP (dashed tunnel, pair markers, mound travelers, selection highlight per C4/C5/C8) + intro level | **T1–T16** green on the intro level; colorblind-sim and reduced-motion checks pass on all 4 biomes |
| **P3** | Interleave burrow levels across ch5–6 per C10 | Full oracle matrix (Part E) green on **every** burrow level; preservation green on every non-burrow level |
| **P4** | *Only after human playtests* ([frustration-metrics.md Part F](frustration-metrics.md)): evaluate the stronger "interrupted road / load-bearing burrow" variant as an experiment | Default remains **NO-GO** (Bottom line); requires playtest evidence that children read pairings reliably |

**Rollout gate — all must hold before any burrow level ships [Rec]:**

1. **Oracle (parity live):** every burrow level passes `winnable` + `diverse` (≥ 2 competent profiles) + `no-stalemate` + `seed-robust` (≥ 80 % of 10 live-formula seeds) — T7–T9.
2. **Child/casual profiles:** intro level won by `kid` with `lostTowers === 0`; every burrow level won by `kid` **or** `casual` in `auto`, and by `kid` in `relaxed` — T10 (implements the band 7–10 guard, [difficulty-scaling.md §B11](difficulty-scaling.md)).
3. **Legal AI actions:** 100 % of traced AI stream actions target connected pairs; zero invalid AI `toggleStream` results; AI writes state only via `toggleStream` — T11.
4. **Deterministic replay:** identical inputs → identical `resultHash` across 2 replays; trace→tape→replay reproduces final state + event log; dt-stability at 1/120, 1/60, 1/30 — T12–T13.
5. **Preservation:** every pre-existing level (ids 1–80 and non-burrow 81–120) produces identical oracle results to the pre-feature baseline — T14.
6. **No mandatory burrow:** static roads-only connectivity check (C2.4) **and** dynamic burrow-removal mutation still winnable — T2/T15.
7. **Visibility/a11y checklist:** pair markers (symbol + number) present, tunnels always drawn, selection highlight includes partner, colorblind sim pass on 4 biomes, reduced-motion pass — render-level checks (not headless; CI screenshot or manual sign-off).
8. **Human playtest:** 5–8 children per round, goal-statement check ("what do the holes do?"), fairness question, Smileyometer/Again-Again ([frustration-metrics.md Part F](frustration-metrics.md)) — required before P4 and before any claim that the mechanic is "kid-verified". **A green oracle alone never ships** ([frustration-metrics.md A4](frustration-metrics.md)).

---

## Part E — Oracle acceptance tests [Rec]

Configs name the **parity-live** preset from [verification-oracle.md §2](verification-oracle.md): `dt = 1/60`, seed = `level.id*1009 + battles*97` (default `battles = 0`), `skill = 30`, `aiMode = 'auto'`, profile caps (360 s; 420 s kid/casual) used as **stalemate detectors**, not duration targets. Harness homes: rule tests → `tests/engine.test.js` or a new `tests/burrow.test.js`; matrix tests → extend `tests/levels-extra.test.js` Part 2 and/or the proposed `tools/oracle.mjs` ([verification-oracle.md §5](verification-oracle.md) — itself a design proposal; where a test needs the CLI, that dependency is stated). All thresholds not already repo facts are **[Hypothesis]**.

### E1. Rule tests (engine level, deterministic, no AI)

| ID | Test | Exact assertion |
|---|---|---|
| **T1** | Burrow connectivity & toggle | `createGame` on a level with `burrows: [['a','b']]` → `connected(game,'a','b') === true`; `toggleStream(game,'a','b',PLAYER) === 'opened'` when `a` is player-owned; `=== false` when `a` is not player-owned |
| **T2** | Schema validation rejects | Self-pair; dangling endpoint id; pair duplicating a road link or another burrow; a tower in two pairs; **roads-only graph disconnected**; endpoint graph distance (excluding burrow) < 2; tunnel within 0.08 of a third tower — each rejected by `validateLayout`/`checkGraph` |
| **T3** | Identical travel timing | Under an identical dt sequence, a group on a burrow link and a group on a road link arrive on the **same step** (`GROUP_SPEED` unchanged, A1) |
| **T4** | Stream lifecycle on burrow | First troop dispatches on next step; then 1/s; re-toggle severs; source capture severs outgoing burrow streams; empty source waits and dispatches regrowth immediately — mirroring the existing road rule checks **[Repo: tools/verify-levels.mjs rule section](tools/verify-levels.mjs)** |
| **T5** | Combat identical on burrow | 1:1 arrival resolution; capture sets `troops = attackers − defenders`; reinforcement into own tower adds troops (same assertions as road links) |
| **T6** | One stream per directed pair | Across the combined road ∪ burrow set, opening an existing directed pair severs it; no second concurrent stream on the same directed pair |

### E2. Oracle matrix tests (per burrow level, parity live unless stated)

| ID | Test | Exact assertion |
|---|---|---|
| **T7** | Winnability + diversity | Full level × profile matrix always runs (never break on first win); level won by ≥ 1 profile **and** by ≥ 2 distinct competent profiles (`rush/aggressive/defensive/careful`) |
| **T8** | No stalemate | No required profile ends `timeout` with `idleAfterCapture ≥ 60 s` (`stalemate`); `slow` timeouts (`idleAfterCapture < 60 s`) reported as warnings, not failures **[verification-oracle.md §3](verification-oracle.md)** |
| **T9** | Seed robustness | Each required profile wins in ≥ 80 % **[Hypothesis]** of N = 10 seeds using the live formula (`battles = 0..9`) |
| **T10** | Child/casual profiles | Intro burrow level: `kid` wins **and** `lostTowers === 0` (extends the levels 1–5 guard per [variation.md B2](variation.md)); every burrow level: `kid` **or** `casual` wins in `auto`; `kid` wins in `relaxed` mode |
| **T11** | Legal AI actions | With `trace: true`: every AI `stream` event (owner ∈ `ENEMY_OWNERS`) satisfies `connected(game, from, to)` at action time and maps to a road or burrow link; zero AI `toggleStream` calls return `false`; snapshot guard proves the AI/policy wrote state only via `toggleStream` (same guard pattern as `simulateRush` **[Repo: tests/levels-extra.test.js:443–482](tests/levels-extra.test.js)**) |
| **T12** | Deterministic replay | Two runs with identical options → identical `resultHash` (canonical-JSON FNV-1a over summary fields per [frustration-metrics.md E3](frustration-metrics.md)); trace→tape→`script` replay reproduces final towers/streams/groups/phase **and** the event log (measured precedent: [verification-oracle.md §1.4](verification-oracle.md)) |
| **T13** | dt-stability | Same input script at `dt = 1/120, 1/60, 1/30` → identical `outcome`; `captures` within ±1 **[Hypothesis]** |
| **T14** | Preservation of existing levels | Every level without `burrows` (ids 1–80 + non-burrow 81–120) yields a `resultHash` identical to the pre-feature baseline; schema test asserts `burrows` absent outside chapters 5–6 |
| **T15** | Burrow-optional (anti-hidden-mandatory) | In-memory mutation removing all burrow links from a burrow level (oracle `mutate --drop-link`) → still winnable by ≥ 1 profile; pairs with static check T2/C2.4 |
| **T16** | Mutation sensitivity | Standard mutant suite on burrow levels (drop burrow link, flip an endpoint owner, +50 % enemy troops, halve `aiCadence`) is **detected** by the required criteria; target mutation score ≥ 0.9 **[Hypothesis]** per [verification-oracle.md §8](verification-oracle.md) — proves the oracle can fail on burrow levels |

**Dependency note [Rec]:** T1–T6, T14 and the static half of T2/T15 run on the **existing** harness (`createGame`/`simulateLevel` + `tests/levels-extra.test.js` patterns). T7–T13 and the dynamic half of T15/T16 need the full-matrix/seed-sweep/trace tooling proposed in [verification-oracle.md §5](verification-oracle.md) (or equivalent extensions to `tests/levels-extra.test.js`); until that lands, run them as nightly scripts over `simulateLevel` and label results `config.parity: "custom"` where they deviate from parity live.

---

## Part F — Open questions and evidence gaps

1. **Do 7-year-olds read the pairing?** No source addresses tunnel/pairing comprehension at this age; the intro-level playtest (gate 8) is the only way to know. If children miss the markers, the mechanic fails regardless of oracle results.
2. **Net difficulty effect is unsigned.** Burrows help both sides (B2.4); whether a burrow level sits above or below its non-burrow sibling in the band budget is measured (T7–T10), not assumed.
3. **Underground travel legibility.** Whether a mound-traveler representation reads as "troops in transit" (vs. "troops gone") is a playtest question; the rule that state is never hidden (C5) is not negotiable.
4. **Load-bearing variant** ("roads interrupted, connected only by holes") remains **NO-GO** until P4 playtest evidence exists; it is the single highest-frustration-risk element of the original proposal (B2.2).
5. **Localization** of any Pip lines about tunnels (NL/FR/DE/EN, ≤ 6 words) needs native-speaker review ([child-ux.md §8](child-ux.md)).

---

## Verification checklist

- [ ] T1–T6 rule tests pass (engine level)
- [ ] T2 static validation enforced in both `validateLayout` and independent `checkGraph`
- [ ] T7–T10 matrix green on every burrow level at parity live (winnable, diverse, no-stalemate, seed-robust, kid/casual)
- [ ] T11 trace audit: 100 % legal AI actions, toggleStream-only writes
- [ ] T12–T13 determinism: identical `resultHash` on replay; dt-stability 1/120 / 1/60 / 1/30
- [ ] T14 preservation: all non-burrow levels byte-identical to baseline; no `burrows` outside ch5–6
- [ ] T15 burrow-removal mutation still winnable (no mandatory burrow)
- [ ] T16 mutation score ≥ 0.9 **[Hypothesis]** on burrow levels
- [ ] Render checklist: pair markers (symbol + number), always-drawn tunnels, selection highlight, colorblind sim on 4 biomes, reduced-motion pass
- [ ] Human playtest round executed per [frustration-metrics.md Part F](frustration-metrics.md); thresholds calibrated; scorecards carry `playtestCalibratedAt`
- [ ] No sim result is presented as evidence of fun, fairness, or child comprehension

---

## Sources and cross-references

**External sources:** none fetched for this doc; all external claims are cited second-hand via the sibling research docs registered there ([frustration-metrics.md](frustration-metrics.md) S29–S47, [variation.md](variation.md) S17–S28, [difficulty-scaling.md](difficulty-scaling.md) D1–D7, [child-ux.md](child-ux.md), [fun.md](fun.md) S1–S13). No new source registry entries are introduced.

**Repository files cited (read 2026-12-20):** `src/core/simulation.js` · `src/core/adaptive-ai.js` · `src/core/level-runner.js` · `src/core/player-model.js` · `src/render/board/BoardScene.js` · `src/render/animals/CadetBatch.js` · `src/render/board/PathBatch.js` · `src/input/GameInput.js` · `src/render/animals/animal-variants.js` · `src/render/palette.js` · `src/levels/index.js` · `src/levels/generated-levels.js` · `src/main.js` · `tests/levels.test.js` · `tests/levels-extra.test.js` · `tools/verify-levels.mjs` · `docs/architecture.md` · `docs/research/difficulty-scaling.md` · `docs/research/variation.md` · `docs/research/child-ux.md` · `docs/research/frustration-metrics.md` · `docs/research/verification-oracle.md`.

**Audit caveat:** the working tree was under active modification during this audit; `src/levels/generated-levels.js`, `src/render/board/PathBatch.js`, `tests/levels-extra.test.js`, and `src/main.js` changed mid-session and were re-read before citation. Line numbers refer to the final read; re-verify before implementing.

---

> **Bottom line:** **Conditional GO** for visible, paired burrow **shortcuts** in chapters 5–6 implemented as ordinary links (`kind: 'burrow'`) with identical travel rules, never load-bearing in MVP, gated by the Part E oracle matrix **and** a human playtest. **NO-GO** for hidden pairings and for "connected only by burrows" load-bearing designs for a 7-year-old until playtest evidence exists. The single most important design decision is C1: one combined link set, so engine, AI, runner, input, and tests cannot drift apart.
