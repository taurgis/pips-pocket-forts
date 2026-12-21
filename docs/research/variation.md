# Variation & Durable Interest — 100+ Levels Without Manipulative Mechanics

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact (registry at the bottom; **S17+ continue the `docs/research.md` registry numbering**) · **[Rec]** = our recommendation, not a source claim. Sources already registered in [fun.md](fun.md) are cited as **[fun.md S#]**; [adaptive-ai.md](adaptive-ai.md) as **[adaptive-ai.md §n]**; [child-ux.md](child-ux.md) as **[child-ux.md §n]**.

**Research snapshot:** 2026-12-20 · **Audience:** design target age 7 · offline, single-player, ad-free PWA.

> **Evidence boundary:** None of the studies below tests Pip's Pocket Forts. The interleaving/spacing evidence comes mostly from mathematics and verbal-learning tasks with students aged ~12 and older or adults — not 7-year-olds and not games. The loot-box evidence is correlational survey work on older players. Numeric targets in the plan (120 levels, 6 chapters, 12 families, 6 transforms…) are **product choices**, not findings, unless a source explicitly states them.

**Related docs:** [fun.md](fun.md) — motivation, flow, rewards, child-UX evidence and recommendations B1–B8 · [adaptive-ai.md](adaptive-ai.md) — fair, decision-only adaptation, player model, verification · [child-ux.md](child-ux.md) — touch targets, reading load, owner encoding beyond color.

**Codebase facts** (verified by reading `src/`, not external sources — they matter for the transform plan): the campaign is **40 data-driven levels** in `src/levels/index.js` (normalized 0..1 coordinates, **id-based links**, owners `player/neutral/enemy/enemy2/enemy3`, per-level `aiCadence`), verified headlessly by `tools/verify-levels.mjs` (competent policies + a kid-policy zero-loss guard). In `src/core/simulation.js`, links are id pairs (not proximity-based) and marching progress is **normalized per link** (`progress += dt * GROUP_SPEED` → constant travel time per link regardless of drawn length); `ai.js`/`adaptive-ai.js` use **no geometric distance**; `createLayout` (`board.js`) maps coordinates into a **centered square**. Consequence: **any coordinate transform of a level is rules-invariant by construction** — same graph, same timing, same winnability; only perception changes.

---

## Part A — Sourced findings

Everything in this part is attributed to the numbered sources. This part contains **no** feature decisions.

### A1. Interleaved vs. blocked practice

- Rohrer & Taylor (2007) ran two experiments in which **shuffled (interleaved) mathematics practice sets produced vastly superior performance** compared with the standard blocked format (one problem type per set). [S17]
- Rohrer, Dedrick & Burgess (2015) replicated this with **126 seventh-grade students** over a 3-month period in nine middle-school classes: interleaved practice beat blocked practice. This is the closest reviewed evidence to a child audience. [S18]
- Dunlosky et al. (2013) rated **interleaved practice "moderate utility"** — promising, but with limited evidence in educational contexts at the time — while practice testing and distributed practice received **high utility**. [S19]
- **Limits:** mathematics tasks, students ~12+ or undergraduates, not 7-year-olds, not video games. Interleaving can *feel* harder during practice; the benefit shows on later tests. [S17][S18][S21]

### A2. Spacing / distributed practice

- Cepeda et al. (2006) quantitatively synthesized **317 experiments (184 articles)**: spaced practice beats massed practice for long-term retention, and **the optimal gap between sessions grows as the desired retention interval grows**. [S20]
- Dunlosky et al. (2013) rate distributed practice **high utility** across ages and tasks. [S19]
- **Limits:** verbal recall tasks, mostly older learners; says nothing about game level sequencing directly. [S20]

### A3. Desirable difficulties

- Bjork & Bjork (2011): conditions that **slow apparent performance during practice** (spacing, mixing problem types, self-testing) can produce **more durable learning and transfer**; a difficulty is only "desirable" if the learner can actually overcome it. [S21]
- **Limits:** learning-and-memory research, not game engagement; it does not show that harder games are more fun. [S21]

### A4. Why games can hold interest — benefits review (the supplied APA paper)

- The supplied PDF `apa.org/pubs/journals/releases/amp-a0034857.pdf` is **Granic, Lobel & Engels (2014), "The Benefits of Playing Video Games," *American Psychologist* 69(1), 66–78** [S22]. It reviews four benefit domains — **cognitive, motivational, emotional, social** — and reports that motivational benefits include **persistence in the face of failure**, and emotional benefits include **flow** and **"fiero"** (pride after overcoming adversity). It stresses that effects **depend on genre and context** and also acknowledges risks (e.g., a minority of players show addiction-like patterns). [S22]
- **Access:** APA blocks automated fetching (Incapsula); identified via DOI `10.1037/a0034857` and the PubMed record (PMID 24295515); claims above are limited to the abstract/review level. **Limits:** narrative review, not a test of this game or of 7-year-olds. [S22]

### A5. Novelty

- Kosa & Uysal surveyed **390 online game players**; novelty uniquely predicted concentration, satisfaction, and commitment beyond other measured needs — described by the authors as **initial support** for novelty as a candidate need. Cross-sectional, self-report, not 7-year-olds. [fun.md S7]

### A6. Challenge–skill balance, and covert difficulty

- The flow review describes **challenge–skill balance, clear goals, and immediate feedback** as flow antecedents; challenge far below skill associates with **boredom**, far above with **frustration** — but balance is not a guarantee of flow. [fun.md S3] (PMC7751419, retrieved OK.)
- Cutting et al. (2023), pre-registered, **311 adults**: covert AI-controlled difficulty ratios had **no statistically significant impact on enjoyment or voluntary play-again**, even though the manipulation worked unnoticed. One adult paradigm — not proof challenge never matters. [fun.md S4]

### A7. Self-determination theory

- SDT's three needs — **autonomy, competence, relatedness** — and Ryan, Rigby & Przybylski (2006): in-game autonomy and competence were associated with enjoyment and future play. [fun.md S1][fun.md S2] (The legacy URL `selfdeterminationtheory.org/SDT/theory` 404s; the current page is `/theory/` — see fun.md S1.)

### A8. Procedural content generation (PCG) methods

- Shaker, Togelius & Nelson (2016) define a PCG taxonomy including **constructive** vs. **generate-and-test** methods. [S23]
- Togelius et al. (2011) define **search-based PCG**: generate content, **evaluate its fitness** (frequently via simulation), and iterate — the standard frame for "generate levels, then verify them by playing." [S24]
- **Limits:** methods literature; not child-specific; not evidence that generated content is more fun. [S23][S24]

### A9. Loot boxes and gambling-like reward schedules

- Drummond & Sauer (2018): loot boxes are **psychologically akin to gambling**, notably via **variable-ratio reward schedules**, with explicit concern for **young players**. [S25]
- Zendle & Cairns (2018), survey of **n = 7,422**: money spent on loot boxes was **linked to problem-gambling severity**, more strongly than spending on other in-game items. Correlational. [S26]
- Zendle et al. (2020), prevalence survey of top-grossing games: **58.0%** of top Google Play games, **59.0%** of top iPhone games and **36.0%** of top Steam games contained loot boxes; **93.1% (Android) / 94.9% (iPhone)** of mobile games with loot boxes were **deemed suitable for children aged 12+** (desktop: 38.8%). Conclusion: loot boxes are **prevalent in games deemed suitable for children, especially on mobile**. [S27]
- Zendle, Meyer & Over (2019), **adolescents aged 16–18 (n = 1,155)**: loot-box spending linked to problem gambling, with gambling-like purchase motivations. Correlational; older adolescents, not 7-year-olds. [S28]

### A10. Dark patterns — regulatory context

- The FTC's 2022 dark-patterns report covers practices that trick or manipulate consumers, with examples including **children's apps, disguised ads, and false urgency**. Consumer-protection context, not a fun finding. [fun.md S13]

### A11. Child-UX constraints relevant to variation

- NN/g: fine-motor control is still limited at ages 6–8 (large targets, forgiving drags); 7-year-olds were **confused when a game showed controls but not how to win**; across three rounds (**125 children aged 3–12**) children **skipped lengthy instructions**; design for **narrow age bands**. Practitioner observations, not controlled laws. [fun.md S10][fun.md S11][fun.md S12] (nngroup.com article retrieved OK, HTTP 200.)

### A12. Evidence gaps (stated honestly)

- **No reviewed source tests** daily streaks, seeded "daily challenge" modes, mirrored/rotated map variants, cosmetic biomes, or AI "personalities" in games for 7-year-olds.
- **No reviewed source establishes** an optimal level count, chapter length, level duration, or session length for this audience (same gap as fun.md A8).
- Everything in Part B that depends on these gaps is **recommendation**, and must be validated with our players.

---

## Part B — Our recommendations, and evaluation of the proposed plan

**Everything in Part B is our recommendation.** Citations give rationale; they do not imply endorsement. **Plan under evaluation:** 120 base levels in 6 chapters of 20 · 12 topology families · 5 decision-only AI styles · 4 biomes · an offline **Daily Mix** that picks an unlocked base level and applies one of 6 graph-preserving coordinate transforms plus a biome and an AI seed — granting **no campaign unlock** and carrying **no streak**.

### B1. Verdict summary

| Plan element | Verdict | Key conditions (details below) |
| --- | --- | --- |
| 120 base levels = 6 chapters × 20 | **Endorse** | Introduce → interleave → mastery-boss pacing; kid guard on every new-mechanic opener; all levels simulation-verified (B2, B8) |
| 12 topology families | **Endorse** | Each family appears in ≥ 2 chapters (spacing) and has ≥ 2 goal variants; map the existing 40 levels onto the 12 families first (B2, B4) |
| 5 decision-only AI styles | **Endorse** | Identical rules and cadence bounds, decisions only [adaptive-ai.md §2]; visibly announced; per-style beatability sims (B5) |
| 4 biomes | **Endorse** | Cosmetic only — never rules, counts, or owner-encoding contrast [child-ux.md §4] (B6) |
| Daily Mix: 6 transforms + biome + AI seed, no unlock, no streak | **Endorse with conditions** | Transforms are rules-invariant by construction in our engine — keep them that way; document which 6 of the 8 square symmetries; inverse-transform input; upright numerals; repeat-avoidance window; deterministic date seed; local replay archive; no streak/unlock/notifications (B7) |

### B2. Chapter and campaign pacing (120 = 6 × 20)

- **[Rec]** Structure each chapter as **introduce ≤ 2 new topology families → interleave them with previously learned families → end with a mastery "boss" level** that combines families. Rationale: interleaved practice beats blocked practice [S17][S18], and revisiting a family in a later chapter exploits spacing, whose optimal gap grows with the desired retention interval [S20].
- **[Rec]** Keep the existing **kid-policy zero-loss guard** on the first level that introduces each new mechanic or family (extends the current levels 1–3 guard in `tools/verify-levels.mjs`), because new mechanics should open forgivingly [fun.md B3][fun.md S6].
- **[Rec]** Treat "120 levels × 2–4 min ≈ 4–8 h of campaign" as a product hypothesis to playtest, not an evidence-based optimum [A12]. The current 40 levels seed chapters 1–2; the remaining 80 should be authored per family template and verified (B8), not hand-tuned one by one.

### B3. Introduce, then interleave mechanics

- **[Rec]** One new idea at a time [fun.md B6], then **mix families within chapters** so the child must read the board rather than the level number. Blocked runs (20 webs in a row) feel easier but teach less durable strategy selection [S17][S18].
- **[Rec]** The extra effort of reading a mixed board is a **desirable difficulty only if levels stay winnable** [S21] — hence the simulation guards in B8. Never let variety raise difficulty through hidden stats [adaptive-ai.md §2].

### B4. Topology and goal variety; mastery

- **[Rec]** Define the **12 topology families** by graph shape (e.g., line, crossroads, pincer, ring, star, web, bridge/chokepoint, spiral, two-fronts, multi-fort siege, boss, mega-web) and give each family **≥ 2 goal variants expressed as ownership states** — capture-all-enemies, capture-the-gray-fort-first, hold-both-starting-forts, boss-fort — so variety multiplies without new rules. Avoid countdown/timer goals for this audience [fun.md B3].
- **[Rec]** Keep stars **informational mastery feedback** with proximal, pre-announced goals ("keep a starting fort"), never removed, never random, never gating basic progress [fun.md B3][fun.md S6].

### B5. AI personalities that obey fair rules

- **[Rec]** The 5 styles (e.g., Turtle, Rusher, Opportunist, Bully, Balanced) may differ **only in decisions** — when to attack, reinforce, sever, re-aim — using the same visible board information and the same cadence bounds; **no stat cheats, no rubber-banding, no future information** [adaptive-ai.md §2]. This matches the evidence that covert difficulty manipulation does not buy engagement [fun.md S4] and the transparency limitation of DDA [fun.md S5][adaptive-ai.md §1].
- **[Rec]** **Announce each style visibly** (icon + short localized name + optional Pip read-aloud line) so the opponent is readable, and verify per style that early levels remain kid-winnable and later levels competent-winnable (B8).

### B6. Cosmetic biomes

- **[Rec]** The 4 biomes change palette, props, and ambient particles **only** — never rules, troop counts, link geometry semantics, or owner encoding. Owner identity must stay readable via **color + shape + icon** in every biome, verified with a colorblind simulator [child-ux.md §4][fun.md S10].
- **[Rec]** Novelty support is survey-level only [fun.md S7] — playtest whether each biome actually delights 7-year-olds before shipping all four.

### B7. Seeded Daily Mix — detailed evaluation

- **[Rec] Fairness by construction.** Because links are id-based, march time is normalized per link, the AI is geometry-blind, and the board layout is a centered square (codebase facts above), **every coordinate transform preserves rules and winnability automatically**. The square's symmetry group has **8 elements** (4 rotations including identity + 4 reflections); the plan's **6** should be documented explicitly — recommend using the **7 non-identity** transforms, or exactly the chosen 6 with **identity excluded** so every Daily Mix looks different. Add a **property test** asserting owners, troops, and links are unchanged under each transform.
- **[Rec] Implementation checkpoints:** apply the **inverse transform in input hit-testing**; rotate **positions, not glyphs** (numerals, flags, icons stay upright); re-seed props per variant; 90° rotations are safe because `createLayout` already letterboxes to a square.
- **[Rec] Perceived difficulty:** mirrored/rotated boards can *feel* different to left-to-right readers. Playtest with 7-year-olds; if a transform reliably feels harder, drop it or flag it as an advanced variant. This is an evidence gap [A12], not a solved problem.
- **[Rec] Combinatorics:** at full unlock, 120 levels × 6 transforms × 4 biomes × 5 AI styles = **14,400 structured variants**, plus the AI seed → an effectively unbounded daily sequence. At the **current 40 unlocked levels the pool is only 4,800**, so repeats will happen: keep a **local history** and avoid repeating the same (level, transform) pair within ~2 weeks.
- **[Rec] Anti-FOMO design (extends the plan's no-streak, no-unlock rules):** deterministic **date seed** (same day → same mix; auditable and replayable), fully **offline**, **no notifications**, **no streak**, **no campaign unlock**, and a **local archive of past mixes** so nothing is ever "missed." Frame it as an optional "Today's Mix" side activity — daily-ness is a freshness device, not an obligation, protecting autonomy [fun.md S1][fun.md B1].
- **[Rec] Difficulty band:** draw only from **unlocked** levels (as planned) so difficulty stays in the child's verified band; do not let a transform or AI seed push a level above its verified band (B8).

### B8. Content pipeline and simulation verification

- **[Rec]** Frame the pipeline as **generate-and-test PCG** [S23][S24]: schema-validated level data (coordinates in 0..1, links reference existing ids, valid owners, cadence bounds) → deterministic variant generator (transform × biome × AI style/seed, derived from the seed) → **simulator as fitness function** (headless policies), extending `tools/verify-levels.mjs`.
- **[Rec]** Because transforms are rules-invariant, winnability sims are needed per **(base level × AI style)** — 120 × 5 = 600 runs × policies — **not** per transform; assert transform invariance with cheap property tests instead. This keeps CI cost **linear, not multiplicative**. Tier it: PR check = base levels × styles + invariants; nightly = full matrix + Daily Mix determinism.
- **[Rec]** Add a **Daily Mix determinism test** (same date seed → byte-identical variant; replay audit log) and **biome contrast checks** at render level (not sims).

### B9. Avoiding repetition and fatigue

- **[Rec]** Interleave families within chapters [S17][S18]; space revisits across chapters [S20]; vary **goals**, not just maps (B4); watch the boredom side of flow — challenge far below skill associates with boredom [fun.md S3].
- **[Rec]** Use the local player model for **fatigue signals** and offer break nudges that never block play [adaptive-ai.md §2]; keep reading load minimal so variation is **visible, not explained** [fun.md S11][fun.md S12]; difficulties stay desirable only while overcome-able [S21].

### B10. Why streaks, FOMO, and loot boxes are inappropriate here

- **[Rec] Loot boxes / randomized paid rewards:** gambling-like variable-ratio schedules [S25]; spending linked to problem-gambling severity in adults [S26] and adolescents [S28]; prevalent in games rated suitable for children, especially mobile [S27]; the project's non-goals already exclude ads and IAP; FTC dark-patterns context includes children's apps [fun.md S13]. Separately, controlling/extrinsic rewards **undermine intrinsic motivation on average** in a 128-experiment meta-analysis [fun.md S9].
- **[Rec] Streaks and FOMO:** they work by pressuring return, i.e., **thwarting autonomy** [fun.md S1][fun.md S2]; false urgency is a documented dark pattern [fun.md S13]; and **no reviewed source shows streaks benefit 7-year-olds** [A12]. Our choice — no streaks, no countdowns, no loss of earned progress, no pay-to-retry — follows fun.md B7.
- **[Rec] What builds durable interest instead:** the motivational benefits games actually document — **persistence after failure, flow, fiero** [S22] — plus autonomy and competence [fun.md S2], proximal mastery goals that build children's self-efficacy [fun.md S6], and novelty as a supported-but-unproven candidate need [fun.md S7]. Covert difficulty tricks don't buy engagement [fun.md S4], so we invest in **handcrafted variety + simulation verification**, not retention mechanics.

### B11. Validate with children, not just analytics

- **[Rec]** Playtest: mirrored vs. original perceived difficulty; biome readability (colorblind sim + kid recognition); AI-style readability ("what is the red fort doing?"); whether kids understand the Daily Mix archive and choose it freely. Measure goal-statement, recovery from misses, and **"was the game fair?"** — not session length alone [fun.md B8].

---

## Verification checklist

- [ ] Every base level: schema valid; winnable by competent policies; no stalemate ≤ 360 s; kid guard on each new-mechanic opener (extends `tools/verify-levels.mjs`).
- [ ] Every (base level × AI style): beatable by an age-appropriate policy; style visibly announced in the UI, in all four locales.
- [ ] Every transform: property test proves owners/troops/links unchanged; input inverse-transform correct; numerals upright; props re-seeded per variant.
- [ ] Every biome: owner encoding (color + shape + icon) passes contrast and colorblind simulation [child-ux.md §4].
- [ ] Daily Mix: same date seed → identical variant (determinism test); zero network; archive replayable offline; **no** streak/unlock/notification code paths exist.
- [ ] Playtest: 7-year-olds can say what changed in a Daily Mix and whether it was fair.

---

## Sources

New registry entries (**S17+ continue the `docs/research.md` numbering**). Cross-referenced sources keep their **fun.md** IDs (S1–S13: SDT theory; Ryan et al. 2006; flow review PMC7751419; Cutting et al. 2023; DDA chapter; Bandura & Schunk 1981; Kosa & Uysal; Mabbe et al. 2018; Deci et al. 1999; NN/g ×3; FTC 2022).

- **S17** — Rohrer, D., & Taylor, K. (2007). "The shuffling of mathematics problems improves learning." *Instructional Science, 35*(6), 481–498. DOI `10.1007/s11251-007-9015-8`. Two experiments; abstract via Springer/search. **Limits:** undergraduates, math tasks.
- **S18** — Rohrer, D., Dedrick, R. F., & Burgess, A. (2015). "Interleaved practice improves mathematics learning." *Journal of Educational Psychology, 107*(3), 900–908 (online 2014). DOI `10.1037/edu0000001`. 126 seventh-graders, 3 months; full text via ERIC (ED548041). **Closest to children; still ~age 12–13, math.**
- **S19** — Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). "Improving students' learning with effective learning techniques." *Psychological Science in the Public Interest, 14*(1), 4–58. DOI `10.1177/1529100612453266`. Review; abstract via PubMed (PMID 26173288).
- **S20** — Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). "Distributed practice in verbal recall tasks: A review and quantitative synthesis." *Psychological Bulletin, 132*(3), 354–380. DOI `10.1037/0033-2909.132.3.354`. 317 experiments; abstract via PubMed (PMID 16719566).
- **S21** — Bjork, E. L., & Bjork, R. A. (2011). "Making things hard on yourself, but in a good way: Creating desirable difficulties to enhance learning." In *Psychology and the Real World: Illusions of Knowing* (APS). [Author-hosted PDF](https://bjorklab.psych.ucla.edu/wp-content/uploads/sites/13/2016/04/EBjork_RBjork_2011.pdf). Chapter; concepts via abstract/secondary summaries.
- **S22** — Granic, I., Lobel, A., & Engels, R. C. M. E. (2014). "The benefits of playing video games." *American Psychologist, 69*(1), 66–78. DOI `10.1037/a0034857` — **this is the supplied `amp-a0034857.pdf`**. **Access:** APA PDF blocked to automated fetch (Incapsula); identified via Crossref/PubMed (PMID 24295515); claims limited to abstract level.
- **S23** — Shaker, N., Togelius, J., & Nelson, M. J. (2016). *Procedural Content Generation in Games*. Springer. DOI `10.1007/978-3-319-42716-4`; [pcgbook.com](https://www.pcgbook.com/). Taxonomy incl. constructive vs. generate-and-test.
- **S24** — Togelius, J., De Schutter, B., & Li, J. (2011). "Search-based procedural content generation: A taxonomy and survey." *IEEE Transactions on Computational Intelligence and AI in Games, 3*(3), 172–186. DOI `10.1109/TCIAIG.2011.2148116`. [Author PDF](https://julian.togelius.com/Togelius2011Searchbased.pdf).
- **S25** — Drummond, A. J., & Sauer, J. D. (2018). "Video game loot boxes are psychologically akin to gambling." *Nature Human Behaviour, 2*(8), 530–532. DOI `10.1038/s41562-018-0360-1`. Commentary/abstract level.
- **S26** — Zendle, D., & Cairns, P. (2018). "Video game loot boxes are linked to problem gambling: Results of a large-scale survey." *PLOS ONE, 13*(11), e0206767. DOI `10.1371/journal.pone.0206767`. n = 7,422; [PMC full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC6248934/) (HTTP 200). **Correlational.**
- **S27** — Zendle, D., Meyer, R., & Cairns, P. (2020). "The prevalence of loot boxes in mobile and desktop games." *Addiction, 115*(9), 1768–1772. DOI `10.1111/add.14973`. Abstract retrieved via White Rose eprints; prevalence and age-rating figures quoted from the abstract.
- **S28** — Zendle, D., Meyer, R., & Over, H. (2019). "Adolescents and loot boxes: Links with problem gambling and motivations for purchase." *Royal Society Open Science, 6*(6), 190049. DOI `10.1098/rsos.190049`. n = 1,155 aged 16–18. **Correlational; older adolescents.**

**Supplied-URL status notes:** `apa.org/.../amp-a0034857.pdf` = Granic et al. 2014 (S22), bot-blocked; `selfdeterminationtheory.org/SDT/theory` legacy URL 404s → current `/theory/` (fun.md S1); `pmc.ncbi.nlm.nih.gov/articles/PMC7751419/` (flow review, fun.md S3) and `nngroup.com/articles/children-ux-physical-development/` (fun.md S10) retrieved OK (HTTP 200).
