# Frustration Metrics — Headless Verification of a Non-Frustrating Game for 7-Year-Olds

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact · **[Rec]** = our recommendation · **[Hypothesis]** = unvalidated starting threshold (a product hypothesis to calibrate in playtests, **not** a scientific cutoff).

**Registry note:** new sources below are numbered **S29+**, continuing the `docs/research.md` sequence (S1–S16) and [variation.md](variation.md) (S17–S28). Sources registered in [fun.md](fun.md) are cited as **[fun.md S#]**; [difficulty-scaling.md](difficulty-scaling.md) uses **[D#]**. **[Hypothesis]** is a third marker introduced by this document.

**Research snapshot:** 2026-12-20 · **Audience:** design target age 7 · offline, single-player, ad-free PWA.

> **Evidence boundary:** None of the studies below tests Pip's Pocket Forts, and **no reviewed source validates any numeric frustration threshold for 7-year-olds**. Rage-quit and churn evidence comes from adult (mostly free-to-play) games; child evidence comes from usability practice and developmental psychology, not from this genre. Every numeric threshold in Parts C–D is therefore marked **[Hypothesis]** and must be calibrated against the human playtest protocol in Part F.

**Related docs:** [fun.md](fun.md) — motivation, flow, rewards, child-UX evidence · [child-ux.md](child-ux.md) — touch targets, reading load, feedback · [adaptive-ai.md](adaptive-ai.md) — fair decision-only adaptation, player model · [variation.md](variation.md) — campaign/variation plan and simulation-verification pipeline · [difficulty-scaling.md](difficulty-scaling.md) — difficulty budgets.

**Codebase facts** (Part B) were verified by reading `src/` and `tools/` on 2026-12-20, not from external sources.

---

## Part A — Sourced findings

Everything in this part is attributed to the numbered sources. This part contains **no** feature decisions and **no** thresholds.

### A1. A metric framework: effectiveness, efficiency, satisfaction — and why satisfaction is out of reach headlessly

- **ISO 9241-11:2018** defines usability as "the extent to which a system, product or service can be used by specified users to achieve specified goals with **effectiveness, efficiency and satisfaction** in a specified context of use." **Effectiveness** = accuracy and completeness of goal achievement; **efficiency** = resources (e.g. time) expended relative to results; **satisfaction** = the user's **subjective** responses, comfort, and acceptability. [S29]
- **Boundary consequence.** Because satisfaction is defined as a *subjective user response*, a headless simulation — which has no user — cannot measure it at all; the value is **undefined**, not zero. Effectiveness and efficiency *can* be approximated mechanically (did the goal get achieved, how much time/input did it take). [S29]

### A2. What frustration is, where it comes from — and that some struggle is desirable

- **Flow channel.** In the flow-channel model, challenge far above skill is associated with **frustration** and challenge far below skill with **boredom**; challenge–skill balance, clear goals, and immediate feedback are flow antecedents — but balance is not a guarantee of flow. [fun.md S3]
- **Competence need.** Self-Determination Theory identifies **competence** (feeling effective) as a basic need; in-game competence and autonomy were associated with enjoyment in Ryan, Rigby & Przybylski's studies. [fun.md S1][fun.md S2]
- **Primary experiment (adults).** Przybylski, Deci, Rigby & Ryan (2014) found that **competence-impeding** game design — frustrating controls, impossible tasks — fostered **aggressive feelings, thoughts, and behavior**, and that this was driven by **feelings of failure, not violent content**; "rage-quitting" is linked to competence thwarting. [S32]
- **Qualitative study (adult gamers).** Moreau et al. (2023) describe gaming rage as a **multi-dimensional loss of control**: emotional (anger), cognitive (poor decision-making), and behavioral (aggressive actions, quitting the game). [S33]
- **Counterweight — struggle can be good.** Games' documented motivational benefits include **persistence in the face of failure** and "fiero" (pride after overcoming adversity) [variation.md S22], and "desirable difficulties" improve learning **only if the learner can overcome them** [variation.md S21]. Frustration metrics must therefore distinguish **productive struggle** from **harmful frustration** — a low failure count is not automatically the goal.

### A3. How player experience is actually measured — every instrument requires a human

- **GEQ (Game Experience Questionnaire).** IJsselsteijn, de Kort & Poels' core GEQ measures seven components: sensory/imaginative **immersion**, **flow**, **competence**, **positive affect**, **negative affect**, **tension/annoyance**, and **challenge** — validated through factor analyses. It is a **self-report questionnaire**. [S31]
- **Child-appropriate self-report.** Read, MacFarlane & Casey's "Fun Toolkit" (2002) provides the **Smileyometer** (a 5-point visual smiley scale from "Awful" to "Brilliant"), the **Fun Sorter**, and the **Again-Again** table, measuring **endurability, engagement, and expectations** of fun in young children (the retrieved summary reports ages ~5–10); visual scales reduce cognitive load versus numeric Likert items. [S30]
- **Heuristic observation.** GameFlow (Sweetser & Wyeth, 2005) derives eight enjoyment elements from flow — **concentration, challenge, skills, control, clear goals, feedback, immersion, social interaction** — as an evaluation checklist. [S41]
- **No biological shortcut.** The flow review reports inconsistent physiological/neural results — there is no single validated biological "flow switch." [fun.md S3]
- **Even in humans, enjoyment is noisy w.r.t. challenge.** Cutting et al. (2023), pre-registered, **311 adults**: covert AI-controlled difficulty ratios had **no statistically significant impact on self-reported enjoyment or voluntary play-again**, even though the manipulation worked unnoticed. [fun.md S4]

### A4. Why simulation cannot measure felt frustration or fun

The argument chain, each step sourced:

1. Satisfaction is **by definition a subjective user response** [S29] — a headless run has no user, so felt frustration/fun is **unmeasurable**, not merely hard.
2. Every validated experience instrument is **self-report or human observation** [S30][S31][S41]; there is no validated physiological flow/frustration switch [fun.md S3].
3. Frustration's documented harms — aggression, rage-quitting, loss of control — are observed **in humans** [S32][S33]. A bot feels nothing and cannot rage-quit; a sim-side "abandonment" signal is at best a **stalemate/slow-play detector**, not a rage-quit detector.
4. Even human enjoyment did not track covert difficulty manipulation [fun.md S4] — so a fortiori a mechanical win/loss signal cannot stand in for enjoyment.
5. The player-modeling literature exists precisely because experience must be **inferred through proxies**: experience-driven PCG generates content against a *modeled* player experience, not an observed one [S46]; churn prediction from telemetry is **correlational** [S34][S35].

**Conclusion [Rec]:** headless metrics are **necessary but insufficient**. They can verify winnability, input friction, stalls, losses, and recovery *proxies*; felt frustration and fun require the human protocol in Part F. **Never ship a level on sim score alone**, and never present a sim score as a measure of fun.

### A5. The 7-year-old specifically — developmental constraints on interpreting signals

- **Working memory.** Cowan (2001) puts the adult focus-of-attention limit at ~**4 chunks (3–5)**; children's working-memory capacity is **smaller and grows with age** (strategies, processing efficiency). [S42]
- **Executive function.** Harvard's Center on the Developing Child describes executive function/self-regulation ("air traffic control" skills: focusing attention, filtering distractions, switching gears) as beginning in early childhood, with a growth window around **ages 3–5**, continuing to develop **through adolescence into early adulthood**. [S44] (University center summary, not a peer-reviewed paper.)
- **Emotion regulation in middle childhood.** A 2025 scoping review of reviews describes middle childhood as a key period for emotion-regulation development, with coping shifting from behavioral to cognitive/social strategies and **problem-solving preferred when the situation is appraised as controllable**. [S43]
- **Motor and cognitive usability (practitioner observations).** NN/g: fine-motor control is still limited at ages 6–8 (large targets, forgiving drags) [fun.md S10]; **7-year-olds were confused when a game showed controls but not how to win** [fun.md S11]; across three rounds (125 children aged 3–12) children **skipped lengthy instructions** and need narrow age bands [fun.md S12].
- **Feedback matters.** Mabbe et al. (110 children, mean 10.7 y): positive normative feedback in an autonomy-supportive style produced the best motivational outcomes [fun.md S8]; Deci, Koestner & Ryan's 128-experiment meta-analysis: contingent/tangible rewards undermine intrinsic motivation on average, positive verbal feedback enhances it [fun.md S9].
- **Interpretation implication [Rec]:** a long stall in a 7-year-old may be **reading/thinking or motor difficulty**, not frustration [fun.md S10][S42]; invalid inputs may be **immature motor control**, not confusion [fun.md S10]. Headless metrics cannot make this distinction — which is exactly why Part F pairs every metric with human observation.

### A6. Behavioral telemetry predicts abandonment — correlational, adult, free-to-play

- Drachen et al. (2014), "Predicting Player Churn in the Wild" (IEEE CIG): behavioral telemetry — **playtime, session length, session intervals** — predicted churn across multiple free-to-play games. [S34]
- A 2022 *Applied Sciences* study of a free-to-play mobile game reports supervised models using **session frequency and advancement-rate** features with accuracies in the **66–95%** range depending on the prediction window (as summarized in the retrieved snippet; verify against full text). [S35]
- **Limits:** adult free-to-play titles, correlational prediction of *leaving*, not measurement of *felt frustration*; not children, not this game. [S34][S35]

### A7. Measurement caveats: Goodhart's law and the case for a balanced scorecard

- **Goodhart's law** (Charles Goodhart, 1975): "any observed statistical regularity will tend to collapse once pressure is placed upon it for control purposes" — when a metric becomes a target, it stops being a good measure. [S39]
- **Balanced scorecard** (Kaplan & Norton, 1992, *Harvard Business Review*): performance should be tracked across **multiple balanced perspectives** (financial, customer, internal process, learning & growth) rather than one number. [S40] We adapt the *idea* by analogy — see Part D [Rec].

### A8. Ethics and law context for any human playtest

- **ERIC (Ethical Research Involving Children):** children's own **assent** must always be sought **alongside parental permission**; assent is an **ongoing process** adapted to the child's maturity, and consent is reviewed throughout, not one-time. [S36]
- **COPPA (US FTC):** online services directed to children **under 13** must obtain **verifiable parental consent** before collecting personal information. [S37]
- **GDPR Article 8 (EU):** for information-society services, a child may consent to data processing at **16** by default; member states may lower this to no less than **13**; below that age, consent must be given or authorized by the holder of parental responsibility. [S38]
- **Dark patterns:** the FTC's 2022 report covers manipulative design including **children's apps**, disguised ads, and false urgency. [fun.md S13]
- **Testing with minors (practitioner guidance).** NN/g's "Usability Testing with Minors: 16 Tips": think-aloud is hard with children (remind gently and periodically); **dyads work well for ages 6–8**; avoid the word "test"; seat parents **out of the child's view** and ask them to stay quiet; prepare a child-friendly room; recruit extra participants for no-shows. [S45]

### A9. Evidence gaps (stated honestly)

- **No reviewed source** measures frustration signals (time-to-first-action, invalid-input rate, stalls, recovery, abandonment proxies) in **7-year-olds** playing a strategy game, and none validates numeric thresholds for any of them. [A9]
- Rage/churn evidence is **adult, mostly free-to-play, correlational or qualitative** [S32][S33][S34][S35]; child evidence is **usability practice and developmental psychology**, not game-genre-specific [S30][S42][S43][S44][fun.md S10–S12].
- Everything numeric in Parts C–D is therefore **[Hypothesis]**, to be calibrated in Part F.

---

## Part B — Codebase facts (verified by reading the repo, 2026-12-20)

These are facts about *our* code, not external sources. They determine what the headless metrics in Part C can be computed from.

### B1. Engine rules and constants (`src/core/simulation.js`)

- Owners: `PLAYER='player'`, `ENEMY='enemy'`, `NEUTRAL='neutral'`, `ENEMY_OWNERS=['enemy','enemy2','enemy3']`.
- `STREAM_INTERVAL = 1` s between dispatched troops on an active stream; first troop leaves on the next step.
- `REGROWTH_INTERVAL = 2` s per +1 troop; `MAX_TROOPS = 99`.
- `GROUP_SPEED = 0.4` link-fraction per second → a marching group crosses any link in **2.5 s** regardless of drawn length (normalized per link).
- Drawing a line toggles a stream (`toggleStream` returns `'opened'` / `'severed'` / `false` for illegal input); capturing the last enemy tower wins; losing the last player tower loses.

### B2. Headless runner surface (`src/core/level-runner.js`)

- `PROFILES = ['rush','aggressive','defensive','careful','kid','casual']`. Key settings: `kid` = `{thinkEvery: 4, cap: 420, defend: false, sustain: true, reinforce: true, minTroops: 6, maxLines: 2}`; `casual` = `{thinkEvery: 6, cap: 420, defend: false, sustain: false, reinforce: false, minTroops: 8, maxLines: 1}`. The file's own comment states: *"`casual` is deliberately simpler… The latter catches false positives from a verifier that only proves a perfect player can win."*
- `simulateLevel(level, options)` options: `profile, seed, skill, aiMode, dt, cap, thinkEvery, trace, traceEvery, script`. Defaults: `dt = 1/60` clamped to `[1/240, 0.25]`; `seed = level.id * 1009`; `skill = 30` clamped `[0,100]`; `aiMode = 'auto'`; `traceEvery = 5` s.
- Result is **JSON-safe** and includes: `outcome` (`'won' | 'lost' | 'timeout'`), `won`, `time`, `steps`, `lostTowers`, `captures`, `lastCaptureAt`, `idleAfterCapture` (= `game.time − lastCaptureAt` at end), `aiDecisions`, `maxGroups`, final `towers`/`streams`/`groups`, plus `scriptResults` (script mode) and `events`/`samples` (when `trace: true`).
- **Counters vs. trace:** `lostTowers` (player tower captured by non-player), `captures` (player captures a non-player tower), and `lastCaptureAt` update on **every** capture event regardless of `trace`; the `events` array (stream/capture/win/lose with timestamps) is only populated when `trace: true`. `samples` are full snapshots every `traceEvery` seconds (towers with owner+troops, streams, group count).
- **Script mode:** `script` is a timed input list; each entry produces a `scriptResults` row `{...action, result: result || 'invalid', time}` — so **invalid-input counting already exists** in script mode but is unused by the verifier (B3).
- **Determinism points:** fixed `dt`, seeded AI (`createAdaptiveAI({seed})`), fixed loop order — policy/script actions, then `step(game, dt)`, then `stepAdaptiveAI(game, ai, dt, difficulty)` — with the comment "Keep the same order as the live game."
- `summarizeResult(result)` exists for compact logging.

### B3. Current verifier (`tools/verify-levels.mjs`) — what it proves and what it doesn't

- Run via `npm run verify` = `node --test tests/*.test.js && node tools/verify-levels.mjs` (exit 0 = pass).
- Rule checks (stream open/sever, illegal inputs, regrowth, capture, win/lose) — all mechanical.
- Campaign check: every level must be **won by at least one** of `['rush','aggressive','defensive','careful','kid']` (first winner breaks the loop); sim uses `DT = 1/30`, `thinkEvery` = 4 (kid) / 0.25 (rush) / 0.5 (others), `cap` = 420 (kid) / 360 (others), `seed = level.id * 1009`, `skill = 30`, `aiMode = 'auto'`.
- **Kid guard:** for `level.id <= 5` only, the `kid` profile must win **and** `lostTowers === 0` ("foolproof for kids").
- **Gaps (facts):** (1) `tools/verify-levels.mjs` **does not import** `src/core/level-runner.js` — it carries an **inline duplicate** of `policy()` and `simulate()`, a drift risk; (2) the **`casual` profile is not wired into the verifier** despite its stated false-positive purpose; (3) **no frustration/friction metrics** are computed — no time-to-first-action, invalid-input rate, time-to-first-capture (only `lastCaptureAt` exists), stall detection, failed-attempt rate, recovery latency, or abandonment proxy; (4) `scriptResults` invalid tracking exists but no check consumes it.

### B4. Player model and AI (`src/core/player-model.js`, `src/core/adaptive-ai.js`)

- Player model: `skill` bounded `[0,100]`, `DEFAULT_SKILL = 30`; `updatePlayerModel(model, result)` reads `result.won` (required boolean), `duration`, `captures`, `towersLost` with **bounded** adjustments (`lossPressure = min(0.5, towersLost * 0.05)`; wins move skill up faster than losses move it down, per the file comment). `getDifficulty(model, aiMode)` feeds the AI.
- Adaptive AI: "Utility-based, stream-legal opponent. **The only game-state writer is `engine.toggleStream`.**" `BASE_RESERVE = 2` is "same for every difficulty: difficulty never changes troop rules." Seeding is deterministic: numeric seeds via `Math.floor(v) >>> 0`, string seeds via an **FNV-1a** hash (`2166136261` / `16777619` with `Math.imul`); seed `0` maps to `0x9e3779b9`; `DEFAULT_SEED = 0x51f15e`, `DEFAULT_CADENCE = 3`.

### B5. Campaign and tests

- **40 data-driven levels** in `src/levels/index.js` (per-level `aiCadence`); `tests/levels.test.js` asserts "campaign contains 40 unique, playable graph definitions." Test files: `adaptive-ai`, `audio`, `engine`, `i18n`, `levels`, `quality` (`node --test tests/*.test.js`).

---

## Part C — Headless friction/frustration metrics [Rec definitions; all thresholds Hypothesis]

**Everything in this part is our recommendation.** Metric *definitions* are [Rec]; every numeric threshold is **[Hypothesis]** — a starting point to calibrate in Part F playtests, not a scientific cutoff [A9].

### C1. Signal → metric map (covers the required behavioral signals)

| # | Behavioral signal | Metric (JSON field) | Computed from (runner output) | Directionality | Key caveat |
|---|---|---|---|---|---|
| 1 | Time to first meaningful action | `timeToFirstAction_s` | first `events[]` entry with `type:'stream'`, `owner:'player'` (needs `trace:true`); script mode: first `scriptResults` row with `result !== 'invalid'` | lower better, **with a floor** (see C4) | policy mode is quantized by `thinkEvery` (kid = 4 s), so values cluster at multiples of 4 s |
| 2 | Invalid-input rate | `invalidInputRate` | `scriptResults`: `count(result==='invalid') / count(rows)` | lower better | **only measurable in script mode** — policies only make legal `toggleStream` calls; needs a noisy-input script generator (E2) |
| 3 | Time to first capture | `timeToFirstCapture_s` | first `events[]` capture with `by:'player'` (needs `trace:true`) | lower better, with floor | runner currently exposes only `lastCaptureAt`; see [Rec] R1 below |
| 4 | Stalls / no progress | `longestStall_s`, `stallCount` | max gap between consecutive **progress events** (player capture or player stream open/sever) in `events[]`; cross-check with `samples[]` ownership maps | lower better | define "progress" precisely (C2); a thinking child ≠ a stalled bot (A5) |
| 5 | Tower loss | `towerLossCount`, `firstTowerLossAt_s` | `lostTowers` (already computed); first capture event with `prev:'player' && by!=='player'` | lower better | some loss is healthy struggle (A2); zero-loss is only gated on levels 1–5 today (B3) |
| 6 | Failed attempts | `failedAttemptRate` | player stream `opened` toward a non-player tower that never yields a capture of that tower ÷ total player attacks opened (from `events[]`) | lower better, nonzero OK | approximation: a severed-then-reopened attack counts twice; define window (C2) |
| 7 | Recovery after mistakes | `recoveryLatency_s` (median), `recoverySuccessRate` | after each tower-loss event at `t`: next player capture at `t'`, latency = `t'−t`; success = any player capture within `recoveryWindow_s` | lower latency / higher rate better | undefined when the profile never defends (`kid`/`casual` have `defend:false`) — losses may be unrecoverable by design on hard levels |
| 8 | Abandonment / rage-quit proxy | `abandonmentProxy`, `idleInputTail_s` | `idleInputTail_s = cap − lastPlayerActionTime`; proxy = `outcome==='timeout' && idleInputTail_s > abandonWindow_s`; script mode: script ends while `phase==='playing'` | lower better | **a bot cannot rage-quit** [S33]; timeout may be stalemate — disambiguate with `maxGroups` and ownership deltas (C4) |
| 9 | (context) Win & pace | `won`, `timeToWin_s`, `captures` | existing result fields | — | winnability is necessary, not sufficient (A4) |

**[Rec] R1 — small runner additions (recommendations only; no code changed by this doc):** always compute `firstCaptureAt` and `firstPlayerActionAt` (not only under `trace`), and add a `resultHash` (E3) so reports are replay-auditable. Until then, compute signals 1/3/4/6/7 from `events[]` with `trace: true`.

### C2. Formulas (per run, per level × profile × seed)

```text
progressEvents   = events where (type='capture' && by='player')
                   || (type='stream' && owner='player')            // open or sever = state change
timeToFirstAction_s  = min(t of progressEvents that are 'stream')  // first meaningful input
timeToFirstCapture_s = min(t of capture events with by='player')   // null if none
longestStall_s   = max over consecutive progressEvents of (t_{i+1} − t_i),
                   and also (firstProgressT − 0) and (endT − lastProgressT)
stallCount       = count of gaps > stallWindow_s                   // [Hypothesis] stallWindow_s = 15
towerLossCount   = lostTowers                                      // existing field
failedAttemptRate = attacksTowardNonPlayerTowerWithoutCapture / max(1, attacksOpened)
                   // attack opened = stream event, owner='player', action='opened',
                   //   target owner != 'player' at that time; "without capture" = no later
                   //   capture event of that tower by 'player' before level end
recoveryLatency_s(i) = t(next player capture after loss i) − t(loss i)   // null if none
recoverySuccessRate  = count(losses with a player capture within recoveryWindow_s)
                       / max(1, towerLossCount)                           // [Hypothesis] recoveryWindow_s = 20
idleInputTail_s      = cap − t(last player stream event)                  // script mode: cap − last script row time
abandonmentProxy     = (outcome=='timeout' && idleInputTail_s > abandonWindow_s)
                       || (script mode && script ended && phase=='playing')  // [Hypothesis] abandonWindow_s = 30
invalidInputRate     = count(scriptResults.result=='invalid') / max(1, count(scriptResults))
```

Stalemate disambiguation [Rec]: when `outcome==='timeout'`, classify as `stalemate` if ownership maps in `samples[]` are unchanged over the last `stalemateWindow_s` ([Hypothesis] 60 s) **and** `maxGroups` is low; classify as `slowPlay` otherwise. Only `slowPlay` with a large `idleInputTail_s` resembles abandonment; neither is *felt* frustration (A4).

### C3. Example per-level report JSON (shape [Rec]; values illustrative)

```json
{
  "levelId": 3,
  "levelName": "First Crossing",
  "generatedBy": "tools/verify-levels.mjs --frustration-report",
  "engineVersion": "2.0.0",
  "runs": [
    {
      "profile": "kid", "seed": 3027, "dt": 0.0333, "aiMode": "auto", "skill": 30,
      "outcome": "won", "timeToWin_s": 96.4,
      "timeToFirstAction_s": 4.0,
      "timeToFirstCapture_s": 11.2,
      "invalidInputRate": null,
      "longestStall_s": 18.5, "stallCount": 1,
      "towerLossCount": 0, "firstTowerLossAt_s": null,
      "failedAttemptRate": 0.25,
      "recoveryLatencyMedian_s": null, "recoverySuccessRate": null,
      "idleInputTail_s": 0.0, "abandonmentProxy": false,
      "timeoutClass": null,
      "captures": 4, "maxGroups": 6, "aiDecisions": 31,
      "resultHash": "fnv1a:…"
    }
  ],
  "scorecardRef": "scorecard.v1"
}
```

### C4. Caveats that must travel with every number

- **Quantization:** policy `thinkEvery` (kid 4 s, casual 6 s, rush 0.25 s) quantizes action times; `timeToFirstAction_s` for `kid` can never be below ~4 s. Compare across profiles only with this in mind. (B2)
- **Floor, not just ceiling:** a *perfect bot* acts at `thinkEvery` with zero hesitation; a suspiciously small `timeToFirstAction_s` / `timeToFirstCapture_s` indicates bot-like play, not child-like play (E1). Directionality is "lower better **down to a floor**, then suspicious."
- **Invalid inputs need noisy scripts:** policies never emit invalid input (B2), so signal 2 requires scripted input with human-like errors (E2). [Rec]
- **Timeout ≠ rage-quit:** bots don't quit in anger [S33]; use `timeoutClass` (stalemate vs slowPlay) and never label a sim timeout "frustration." [Rec]
- **Recovery undefined for non-defending profiles:** `kid`/`casual` set `defend:false` (B2); on levels where loss is unrecoverable by design, report `null`, not 0. [Rec]
- **All thresholds [Hypothesis]:** see D3; calibrate in Part F before using any of them as a gate. [A9]

---

## Part D — Balanced scorecard for the CLI [Rec; adapted by analogy from S40, aligned to S29]

**Everything here is our recommendation.** The four perspectives adapt Kaplan & Norton's balanced-scorecard idea [S40] to ISO 9241-11's effectiveness / efficiency / satisfaction [S29], plus a fourth perspective for **verification integrity** (Goodhart defense [S39]).

### D1. Perspectives, gates, and soft metrics

| Perspective (ISO mapping) | Hard gates (binary, must all pass) | Soft metrics (scored 0–1, weighted) |
|---|---|---|
| **P1 Effectiveness** — can a child achieve the goal? [S29] | every level won by ≥1 profile (existing, B3); levels 1–5 won by `kid` with `towerLossCount==0` (existing); **[Rec]** levels 1–5 also won by `casual` | `kidWinRate`, `casualWinRate` across campaign |
| **P2 Efficiency** — how much time/friction? [S29] | none (soft only) | `timeToFirstAction_s`, `timeToFirstCapture_s`, `timeToWin_s` vs. duration band, `longestStall_s`, `stallCount` |
| **P3 Satisfaction proxies** — behavioral only; satisfaction itself is unmeasurable headless [S29][A4] | none (soft only) | `invalidInputRate`, `failedAttemptRate`, `recoverySuccessRate`, `abandonmentProxy` rate, `towerLossCount` |
| **P4 Verification integrity** — is the measurement itself honest? [S39] | determinism: same inputs → identical `resultHash` (E3); `dt`-stability within tolerance (E3) | profile diversity (≥2 distinct profiles win each level; no single profile wins 100% of levels), noisy-kid robustness (E2), playtest-calibration freshness (F4) |

### D2. Scoring formulas [Rec]

```text
// lower-better metric with [Hypothesis] band [lo, hi]:
score_i = clamp01( (hi − v) / (hi − lo) )
// higher-better metric with [Hypothesis] band [lo, hi]:
score_i = clamp01( (v − lo) / (hi − lo) )
// boolean proxy (e.g. abandonmentProxy): score_i = 1 − v

softScore = 100 × Σ(w_i × score_i) / Σ(w_i)        // weights w_i below are [Rec]
verdict   = ALL gates pass ? (softScore ≥ scoreFloor ? "PASS" : "WARN") : "FAIL"
// [Hypothesis] scoreFloor = 70; CLI: exit 1 on FAIL; exit 0 with WARN printed;
// [Rec] optional --strict-score flag turns WARN into exit 1 in CI nightly only.
```

### D3. Starting thresholds — **all [Hypothesis]**, none validated [A9]

| Metric | Direction | [Hypothesis] band | Rationale (not evidence) |
|---|---|---|---|
| `timeToFirstAction_s` (kid profile) | lower better, floor ~4 s (quantization, C4) | hi = 12 s | child-ux.md §3 "5-second rule" for goal understanding is itself a playtest hypothesis [child-ux.md §3] |
| `timeToFirstCapture_s` | lower better | hi = 45 s | first visible reward should arrive early; ties to proximal goals [fun.md S6] |
| `timeToWin_s` | band | 60–240 s | existing 2–4 min product target is a hypothesis [fun.md B3] |
| `longestStall_s` | lower better | hi = 30 s | [Hypothesis] |
| `invalidInputRate` (noisy-kid scripts) | lower better | hi = 0.15 | [Hypothesis] mistap rate for 6–8 y olds; motor limits [fun.md S10] |
| `failedAttemptRate` | lower better | hi = 0.5 | nonzero is healthy struggle [A2] |
| `recoverySuccessRate` | higher better | lo = 0.5 within 20 s | [Hypothesis] |
| `towerLossCount` (levels 1–5, kid) | lower better | hi = 0 (existing gate, B3) | extend band per level chapter [Rec] |
| `abandonmentProxy` rate | lower better | hi = 0.05 per level-profile | [Hypothesis] |
| profile diversity | higher better | ≥2 profiles win each level; no profile wins >90% of levels | anti-perfect-bot (E1) [Rec] |
| determinism | gate | identical `resultHash` across 2 replays | E3 [Rec] |

### D4. Scorecard JSON (shape [Rec])

```json
{
  "scorecard": "scorecard.v1",
  "levelId": 3,
  "gates": {
    "winnableByAnyProfile": true,
    "kidZeroLossEarlyLevel": true,
    "casualWinsEarlyLevel": true,
    "deterministicReplay": true
  },
  "perspectives": {
    "P1_effectiveness": { "weight": 0.30, "metrics": { "kidWinRate": 1.0, "casualWinRate": 1.0 } },
    "P2_efficiency":    { "weight": 0.25, "metrics": { "timeToFirstCapture_s": 11.2, "longestStall_s": 18.5, "timeToWin_s": 96.4 } },
    "P3_satisfactionProxies": { "weight": 0.30, "metrics": { "invalidInputRate": 0.08, "failedAttemptRate": 0.25, "recoverySuccessRate": null, "abandonmentProxy": false, "towerLossCount": 0 } },
    "P4_verificationIntegrity": { "weight": 0.15, "metrics": { "profilesWinning": 3, "noisyKidWins": true, "playtestCalibratedAt": "2026-12-20" } }
  },
  "softScore": 88,
  "verdict": "PASS",
  "thresholdProvenance": "all bands [Hypothesis] — see frustration-metrics.md D3; calibrate via Part F"
}
```

---

## Part E — False positives from perfect bots, and determinism/replay requirements

### E1. How a perfect-bot verifier produces false positives [Rec, grounded in B2/B3 + S39]

1. **Superhuman reaction.** `rush` thinks every 0.25 s (B2); a level winnable only by `rush` may be unwinnable for a child whose decision cadence is seconds, not quarter-seconds. The `kid` (4 s) and `casual` (6 s) profiles exist for this reason — the runner's own comment says `casual` "catches false positives from a verifier that only proves a perfect player can win" (B2) — **yet `casual` is not wired into `tools/verify-levels.mjs`** (B3). [Rec] Wire it in and consolidate the duplicated `policy`/`simulate` into `level-runner.js`.
2. **Frame-perfect micro.** `defend`/`sustain`/`reinforce` micro (B2) is beyond a 7-year-old's executive function [S44]; a level requiring it passes the sim while frustrating the child.
3. **Zero-error play.** Policies never emit invalid input (B2); real children mistap (motor limits [fun.md S10]). A level that only works with zero errors passes the sim.
4. **Metric gaming by level authors (Goodhart [S39]).** Once thresholds exist, levels can be tuned to pass them without improving the child experience — e.g., placing a free neutral fort near spawn lowers `timeToFirstCapture_s` while raising real difficulty elsewhere. **Sentinel [Rec]:** every threshold change must be paired with a Part F playtest observation; sim metrics are proxies [S46], not the construct [S29].
5. **"Won" ≠ "fun".** A bot winning with `towerLossCount = 5` still passes winnability (B3) while a child might rage-quit [S32][S33] — hence P3 proxies and the human protocol.

### E2. Countermeasures [Rec]

- **Profile diversity gate (P4):** each level must be won by **≥2 distinct profiles**, including at least one slow profile (`kid` or `casual`) for early-chapter levels; flag any profile that wins **>90%** of levels ([Hypothesis]) as a degenerate-level signal.
- **Noisy-kid script generator [Rec]:** generate timed scripts with human-like error injection — mistaps producing `result:'invalid'` at a [Hypothesis] rate (D3), hesitation jitter around `thinkEvery`, and occasionally suboptimal target choice — then require the level to remain winnable and measure `recoverySuccessRate` after induced mistakes. This tests **robustness to mistakes**, not just perfect play.
- **Slow-profile guards:** extend the existing levels 1–5 kid zero-loss guard (B3) to each new-mechanic opener, per [variation.md B2].
- **Keep humans in the loop (F):** sim score never ships alone (A4).

### E3. Determinism and replay requirements [Rec]

Codebase facts enabling this (B2/B4): fixed `dt` (clamped `[1/240, 0.25]`), seeded AI (numeric `>>>0` or FNV-1a string hash; default seed `level.id*1009`), fixed step order (`step` then `stepAdaptiveAI`, "same order as the live game"), JSON-safe results, and `scriptResults` with timestamps.

Requirements:
1. **Record everything needed to replay:** `levelId, profile, seed, skill, aiMode, dt, cap, thinkEvery, script` — all already in the result object (B2). [Rec] Also record engine/level-data version.
2. **Canonical hash:** add `resultHash` = FNV-1a over canonical JSON of the summary fields (exclude `samples` bulk; include `outcome, time, lostTowers, captures, towers, streams`). Replay = re-run with identical inputs and assert identical hash. [Rec]
3. **dt-stability matrix [Rec]:** run the same script at `dt = 1/120, 1/60, 1/30` and assert identical `outcome`; tolerate at most ±1 in `captures` ([Hypothesis] tolerance) — fixed-timestep discipline per [research.md S15].
4. **Property tests [S47]:** assert metric invariants (`0 ≤ invalidInputRate ≤ 1`, `longestStall_s ≤ cap`, hash stability) and transform invariance for Daily Mix variants [variation.md B7].
5. **CI tiers [Rec]** per [variation.md B8]: PR check = base levels × profiles + gates + invariants; nightly = full matrix + determinism replays + noisy-kid scripts.
6. **Local replay archive [Rec]:** keep replay logs on-device (offline, zero-network constraint) — they double as the fairness audit for the adaptive AI [adaptive-ai.md §3] and the anti-FOMO archive [variation.md B7].
7. **No wall-clock or unseeded randomness in the sim path** — verify by code review + the hash test above. [Rec]

---

## Part F — Small, ethical human playtest protocol (the only way to measure felt frustration) [Rec]

**Everything in this part is our recommendation**, grounded in the sourced ethics/UX facts in A8 and the instruments in A3. Its purpose is twofold: measure felt frustration/fun directly (A4), and **calibrate** the [Hypothesis] thresholds in D3 so the headless scorecard stays honest (Goodhart sentinel, E1.4) [S39].

### F1. Consent, assent, and privacy

- **Parental permission AND child assent**, both obtained before the session; assent is **ongoing** — re-confirm at each step, and the child may stop at any time without consequence [S36]. Use plain language for the child ("We're going to play a game and I'll watch — you can stop whenever you want").
- **Legal baseline:** COPPA requires verifiable parental consent before collecting personal information from children under 13 [S37]; GDPR Art. 8 sets the consent age at 16 by default (member states may lower to 13) for information-society services [S38] — check the local implementation for NL/FR/DE/EN before collecting anything.
- **Default to zero personal data [Rec]:** consistent with the project's zero-network constraint, run sessions **offline**, store logs **locally** under a pseudonymous ID (e.g. `P07`), collect **no names, birthdates, faces, or voices**, and delete logs at study end. If any recording is ever proposed, it needs **separate, explicit** parental consent and child assent [S36][S37].
- **No dark patterns in the study itself** [fun.md S13]: no fake urgency, no streaks, no "are you sure you want to stop?" confirmshaming; stopping is treated as success of the protocol, not failure of the child.
- **Compensation [Rec]:** fixed and **not contingent** on continuing, winning, or performance — contingent rewards undermine intrinsic motivation on average [fun.md S9].
- **No covert manipulation of children:** do not secretly alter difficulty or stats during sessions (Cutting et al. showed covert manipulation doesn't buy engagement anyway [fun.md S4]); any adaptation must be visible and announced [adaptive-ai.md §2].

### F2. Age-appropriate observation [S45][fun.md S10–S12]

- **Dyads for ages 6–8** (child + friend or sibling) where possible; include sibling pairs to observe local social play [fun.md B8].
- Avoid the word **"test"**; use a child-friendly room (booster seat, tissues, minimal distractions); seat the parent **out of the child's view** and ask them to stay quiet [S45].
- **Think-aloud adapted:** introduce it as "tell me what you're thinking"; remind gently and periodically — don't demand continuous narration [S45].
- **Short sessions** with natural stopping points; recruit extra participants for no-shows [S45].
- **Sample [Rec]:** 5–8 children per round (qualitative usability norm [S45][fun.md S12]), 2–3 rounds, deliberately varied reading and motor confidence [fun.md B8].

### F3. Instruments and questions

- **During play (observer log):** timestamped notes mapped to the Part C signals — first meaningful action latency, mistaps/invalid taps, stalls (and *what the child was doing* during the stall — reading? thinking? motor struggle? A5), tower losses and the child's reaction, recovery after mistakes, and **abandonment proxies**: putting the device down, handing it to the parent, saying "I can't," asking to stop [S33]-style behavioral loss-of-control signs.
- **After each level:** **Smileyometer** 1–5 ("Awful" → "Brilliant") [S30] and **Again-Again** ("Do you want to play this one again?") for endurability [S30].
- **After the session:** goal-statement check ("What do you have to do to win?" — 7-year-olds get confused when controls are shown but not the goal [fun.md S11]), "Was the game **fair**?", "What was hard?", "What was fun?" [fun.md B8]; optionally walk the **GameFlow** eight elements as an observer checklist [S41].
- **Never rely on session length alone** [fun.md B8].

### F4. Calibration loop (keeps the CLI honest) [Rec]

1. Run Part C metrics headlessly on the same levels the children play.
2. Compare observed human behavior against sim values per signal (C1 table).
3. Adjust [Hypothesis] bands in D3 where human observation systematically disagrees (e.g., if children stall 40 s while reading and still report "Brilliant", raise `longestStall_s` hi and record why).
4. Record `playtestCalibratedAt` + round ID in every scorecard (D4) — a scorecard calibrated against no humans is marked **uncalibrated** and cannot gate releases.
5. Re-run after any threshold change (Goodhart sentinel, E1.4) [S39].

### F5. Session log JSON template [Rec]

```json
{
  "sessionId": "P07-r2",
  "date": "2026-12-20",
  "consent": { "parentalPermission": true, "childAssent": true, "assentReconfirmed": ["start", "mid", "end"], "recordingConsent": false },
  "child": { "pseudonym": "P07", "ageBand": "7", "readingConfidence": "beginner", "motorConfidence": "typical", "dyad": true },
  "device": "iPad (local, offline, airplane mode)",
  "levels": [
    {
      "levelId": 3,
      "observed": { "timeToFirstAction_s": 6.2, "invalidTaps": 3, "stalls": [{ "at_s": 40, "duration_s": 12, "childDoing": "reading the goal line" }], "towerLosses": 1, "reactionToLoss": "sighed, kept playing", "recoveredWithin_s": 15, "abandonmentSigns": [] },
      "smileyometer": 4,
      "againAgain": true,
      "quotes": ["I need to get the red ones", "That was tricky but I did it"]
    }
  ],
  "sessionQuestions": { "goalStatement": "capture all red forts", "fair": "yes", "hardest": "the big fort", "fun": "when my guys marched" },
  "dataHandling": { "storedLocally": true, "personalData": false, "deleteAfterStudy": true }
}
```

### F6. Ethics checklist (gate for any playtest) [Rec]

- [ ] Parental permission + child assent documented; assent re-confirmed during session [S36]
- [ ] COPPA/GDPR Art. 8 checked for the jurisdiction; zero-personal-data default used [S37][S38]
- [ ] No recording without separate consent; local-only storage; deletion plan [S36]
- [ ] No dark patterns, no contingent rewards, no covert difficulty changes [fun.md S13][fun.md S9][fun.md S4]
- [ ] Child can stop anytime; stopping is not penalized [S36]
- [ ] Dyads/room/parent-seating per NN/g minors guidance [S45]
- [ ] Results feed the F4 calibration loop; scorecard marked calibrated/uncalibrated

---

## Verification checklist (for the CLI work this doc recommends)

- [ ] `casual` profile wired into `tools/verify-levels.mjs`; duplicated `policy`/`simulate` consolidated into `src/core/level-runner.js` (B3, E1.1) — **code change, not made by this doc**
- [ ] Part C metrics computed from `simulateLevel` output (with `trace:true` until R1 lands); report JSON per C3 emitted by the CLI
- [ ] Scorecard per D4 with gates + weighted soft score; exit codes per D2; all bands labeled [Hypothesis] in output
- [ ] Noisy-kid script generator (E2) with invalid-input injection; robustness runs in nightly CI
- [ ] `resultHash` + replay assertion + dt-stability matrix (E3); property tests for metric invariants [S47]
- [ ] Profile-diversity gate (≥2 winners per level; no profile >90%) [Hypothesis]
- [ ] Part F playtest round executed; D3 bands calibrated; scorecards carry `playtestCalibratedAt`
- [ ] No sim score is ever presented as a measure of fun or felt frustration (A4)

---

## Sources

New registry entries **S29+** (continuing `docs/research.md` S1–S16 and [variation.md](variation.md) S17–S28). Cross-referenced sources keep their home IDs: [fun.md](fun.md) S1–S13, [variation.md](variation.md) S17–S28, `docs/research.md` S1–S16 (incl. S15 = Glenn Fiedler, "Fix Your Timestep!"), [difficulty-scaling.md](difficulty-scaling.md) D1–D7.

- **S29** — ISO 9241-11:2018. *Ergonomics of human-system interaction — Part 11: Usability: Definitions and concepts.* Definition: usability = effectiveness, efficiency, satisfaction in a specified context of use; satisfaction = subjective user responses. **Access:** ISO OBP preview and iTeh sample PDF retrieved via search; standard text is paywalled — claims limited to the definition quoted in retrieved previews. [iso.org/obp/ui/#iso:std:iso:9241:-11:ed-2:v1:en]
- **S30** — Read, J. C., MacFarlane, S., & Casey, C. (2002). "Endurability, Engagement and Expectations: Measuring Children's Fun" (the "Fun Toolkit": Smileyometer, Fun Sorter, Again-Again table). CHI 2002 (ACM SIGCHI). **Access:** Semantic Scholar / ResearchGate / Academia records retrieved via search; **full text not retrieved** — claims limited to the retrieved summary (5-point visual smiley scale "Awful"→"Brilliant"; dimensions endurability/engagement/expectations; intended for young children, summary reports ages ~5–10; visual scales reduce cognitive load). Verify venue/pages against the ACM DL before citing formally.
- **S31** — IJsselsteijn, W. A., de Kort, Y. A. W., & Poels, K. (2013). *The Game Experience Questionnaire (GEQ).* Eindhoven University of Technology. Core module: seven components — immersion, flow, competence, positive affect, negative affect, tension/annoyance, challenge; validated via factor analyses. **Access:** TU/e Pure PDF (pure.tue.nl) and PX Questionnaires Repository (game-evaluation.github.io) retrieved via search; self-report instrument.
- **S32** — Przybylski, A. K., Deci, E. L., Rigby, C. S., & Ryan, R. M. (2014). "Competence-impeding electronic games and players' aggressive feelings, thoughts, and behaviors." *Journal of Personality and Social Psychology, 106*(3), 441–457. DOI `10.1037/a0034820`; PMID 24377357. **Access:** PubMed/APA records and University of Rochester/ScienceDaily coverage retrieved via search; claims limited to abstract-level findings (competence-impeding design → aggression; failure, not violent content; rage-quitting link). Adult samples.
- **S33** — Moreau, A., Bethencourt, A., Payet, V., Turina, M., Moulinard, J., Chabrol, H., & Chauchard, E. (2023). "Rage in video gaming, characteristics of loss of control among gamers: A qualitative study." *Psychology of Popular Media Culture.* HAL `hal-04125551` (also `hal-04324691`; APA supplemental `ppm0000481`). **Access:** HAL records retrieved via search; full text not retrieved — claims limited to the retrieved summary (rage as multi-dimensional loss of control: emotional, cognitive, behavioral incl. quitting). Qualitative; adult gamers.
- **S34** — Drachen, A., et al. (2014). "Predicting Player Churn in the Wild." *IEEE Conference on Computational Intelligence and Games (CIG 2014).* **Access:** author-hosted PDF (andersdrachen.com) and Aalborg University VBN record retrieved via search; author list abbreviated ("et al.") — verify full list against the VBN record. Claims: behavioral telemetry (playtime, session length, session intervals) predicted churn across multiple free-to-play games. Correlational; adult F2P titles.
- **S35** — "Predicting Player Churn of a Free-to-Play Mobile Video Game Using Supervised Machine Learning." *Applied Sciences, 12*(6), 2795 (2022). MDPI. **Access:** MDPI page retrieved via search; **author list not verified in the retrieved snippet**; the 66–95% accuracy range is as summarized by the search result — verify against full text before quoting. Correlational; adult F2P.
- **S36** — ERIC project (Ethical Research Involving Children). *International Charter for Ethical Research Involving Children* and *Ethical Standards* / *Informed Consent* pages, childethics.com. **Access:** site pages retrieved via search. Claims: child assent always sought alongside parental permission; assent is an ongoing process adapted to maturity; consent reviewed throughout. Practitioner/charter document, not peer-reviewed.
- **S37** — US Federal Trade Commission. *Complying with COPPA: Frequently Asked Questions* (and *Children's Online Privacy Protection Rule: A Six-Step Compliance Plan*). **Access:** ftc.gov pages retrieved via search. Claims: COPPA applies to services directed to children under 13; verifiable parental consent required before collecting personal information.
- **S38** — GDPR Article 8, "Conditions applicable to child's consent in relation to information society services" (gdpr-info.eu / gdpr-text.com mirrors). **Access:** article text retrieved via search. Claims: default consent age 16; member states may lower to no less than 13; below that, parental-responsibility holder must consent/authorize.
- **S39** — Goodhart, C. A. E. (1975). "Problems of monetary management: the U.K. experience," in B. Corry (ed.), *The Political Economy of Monetary Policy* — origin of Goodhart's law; commonly quoted formulation "any observed statistical regularity will tend to collapse once pressure is placed upon it for control purposes" per Wikipedia's *Goodhart's law* article. **Access:** Wikipedia article retrieved via search; **original 1975 chapter not retrieved**.
- **S40** — Kaplan, R. S., & Norton, D. P. (1992). "The Balanced Scorecard—Measures that Drive Performance." *Harvard Business Review, 70*(1), 71–79. Four perspectives: financial, customer, internal business process, innovation & learning. **Access:** HBR PDF mirror (steinbeis-bi.de) and HBSP record retrieved via search. Business framework — adapted here by analogy only [Rec].
- **S41** — Sweetser, P., & Wyeth, P. (2005). "GameFlow: a model for evaluating player enjoyment in games." *Computers in Entertainment, 3*(3). DOI `10.1145/1077246.1077253`. Eight elements derived from flow: concentration, challenge, skills, control, clear goals, feedback, immersion, social interaction. **Access:** ACM DL record and QUT ePrints retrieved via search; claims at abstract level.
- **S42** — Cowan, N. (2001). "The magical number 4 in short-term memory: A reconsideration of mental storage capacity." *Behavioral and Brain Sciences, 24*(1), 87–114. DOI `10.1017/S0140525X01003922`; PMID 11515286. **Access:** PubMed record and Cambridge PDF retrieved via search; claims at abstract level (~4 chunks, 3–5, adult focus of attention; children's capacity smaller and grows with age).
- **S43** — Antony, et al. (2025). "Reconceptualising emotion dysregulation in the context of middle childhood: A scoping review of reviews." *JCPP Advances.* PMC `PMC11889644`. **Access:** Wiley page and PMC full text retrieved via search; first-author surname per journal URL ("Antony") — full author list not verified. Claims: middle childhood as a key emotion-regulation development period; coping shifts from behavioral to cognitive/social strategies; problem-solving preferred when control is appraised. Review of reviews.
- **S44** — Center on the Developing Child, Harvard University. *Executive Function & Self-Regulation* resource guide and *InBrief: Executive Function* (developingchild.harvard.edu). **Access:** pages retrieved via search. Claims: executive function/self-regulation as "air traffic control" skills; early-childhood onset with a growth window ~ages 3–5; development continues through adolescence into early adulthood. University center summary, not a peer-reviewed paper.
- **S45** — Nielsen Norman Group. "Usability Testing with Minors: 16 Tips" (nngroup.com/articles/usability-testing-minors/). **Access:** article page retrieved via search (summary-level). Claims: think-aloud difficult with children (remind periodically); dyads effective for ages 6–8; avoid the word "test"; parents out of view and quiet; child-friendly room; recruit extras for no-shows. Practitioner guidance.
- **S46** — Yannakakis, G. N., & Togelius, J. (2018). *Artificial Intelligence and Games.* Springer. DOI `10.1007/978-3-319-63519-4`. Covers player modeling and **experience-driven PCG** (content generated against a *modeled* player experience). **Access:** Springer book page and the authors' EDPCG chapter PDF (yannakakis.net) retrieved via search; claims at chapter/abstract level.
- **S47** — Claessen, K., & Hughes, J. (2000). "QuickCheck: a lightweight tool for random testing of Haskell programs." *Proceedings of ICFP '00.* DOI `10.1145/351240.351266`. **Access:** ACM DL record retrieved via search. Origin of property-based testing (formulate properties, test with generated inputs) — cited for the property-test recommendations in E3.

**Supplied-URL / access status notes:** all S29–S47 were located via web search on 2026-12-20; where full text was not retrieved, claims are deliberately limited to abstract/summary level and say so above. Cross-reference status from sibling docs: `pmc.ncbi.nlm.nih.gov/articles/PMC7751419/` (flow review, fun.md S3) and NN/g child-UX articles (fun.md S10–S12) retrieved OK per fun.md/variation.md; APA and Springer full texts remain bot-blocked per those docs.
