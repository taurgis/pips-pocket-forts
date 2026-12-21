# Verification oracle & agent CLI contract — Pip's Pocket Forts

**Snapshot:** 2026-12-20 (UTC) · **Status:** design proposal — no code was changed for this doc · **File ownership:** this document is owned by `docs/research/verification-oracle.md` only; every code change below is a recommendation for the owning developer.

**How to read the markers** (same convention as `difficulty-scaling.md`):

- **[Repo: path:line]** — verified repository fact, read directly from the file.
- **[Run: command → result]** — verified by actually executing it in this session; full log in Appendix A. Nothing in this doc claims a run that is not listed there.
- **[Rec]** — recommendation / design decision. Not implemented, not a source claim.

> **Evidence boundary.** Simulation can prove winnability, lossability, rule invariants, determinism, and strategy diversity. It **cannot** prove fun, perceived difficulty, or fairness for a 7-year-old — those need real playtests (`difficulty-scaling.md` §B11). A green oracle means "the shipped levels are beatable by these scripted policies under these pinned configs", nothing more.

---

## 1. Verified current state

### 1.1 The live game loop (parity target)

- Fixed timestep `DT = 1/60` **[Repo: src/main.js:19]**. Per fixed step the order is `step(game, DT)` **then** `stepAdaptiveAI(game, ai, DT, difficulty)` **[Repo: src/main.js:370–372]**; `window.__PIP__.stepSimulation` uses the same order **[Repo: src/main.js:455–460]** (proof mode only — requires `?pip-proof=1` since the 2026-12-20 diagnostics lockdown).
- The frame loop runs at most 6 fixed steps per frame and **drops the accumulator remainder** when it hits 6 (`if (loops === 6) accumulator = 0`) **[Repo: src/main.js:370–376]** — under load, wall-clock time and simulated time diverge, but every simulated step is still exactly `1/60`.
- Player input is applied **between frames** via `GameInput` → `toggleStream(game, from, to, 'player')` **[Repo: src/input/GameInput.js:110]**, i.e. player actions always land before the next batch of `step`+AI calls — the same relative order the runner uses (action → step → AI).
- AI seed per battle: `seed = level.id * 1009 + store.playerModel.battles * 97` **[Repo: src/main.js:95]** — the seed **changes between attempts**, so single-seed verification is not live-representative.
- Difficulty per battle: `getDifficulty(store.playerModel, store.aiMode)` **[Repo: src/main.js:96]**; store defaults are `aiMode: 'auto'` **[Repo: src/platform/store.js:12]** and player-model `skill` default `30` **[Repo: src/core/player-model.js:5]**.
- Engine constants: `REGROWTH_INTERVAL = 2`, `MAX_TROOPS = 99`, `GROUP_SPEED = 0.4` (link-fraction/s → every link takes ~2.5 s regardless of pixel length), `STREAM_INTERVAL = 1` **[Repo: src/core/simulation.js:17–20]**. Marching groups are re-sorted by `progress` every step **[Repo: src/core/simulation.js:110]**, so arrival order — and therefore outcomes — depend on the **dt sequence**, not just total time. Win = no enemy-colored tower remains; lose = no player tower remains **[Repo: src/core/simulation.js:134–141]**.

### 1.2 The shared headless runner (the oracle's natural core)

`src/core/level-runner.js` is DOM-free and already imports only `engine.js`, `adaptive-ai.js`, `player-model.js`:

- `PROFILES = ['rush','aggressive','defensive','careful','kid','casual']` with per-profile settings (minTroops, maxLines, thinkEvery, cap, defend/sustain/reinforce flags) **[Repo: src/core/level-runner.js:10–21]**. `casual` is deliberately weak (one line, no defense, no sustain) to catch verifiers that only prove a perfect player can win **[Repo: src/core/level-runner.js:12–13]**.
- `simulateLevel(level, options)` **[Repo: src/core/level-runner.js:181]** defaults: `dt = 1/60` (clamped 1/240…0.25) **[Repo: L184]**, `cap = profile cap` (360 s; 420 s for kid/casual) **[Repo: L185]**, `thinkEvery` per profile **[Repo: L186]**, `seed = level.id * 1009` **[Repo: L187]** — note this equals the live formula with `battles = 0` **[Repo: src/main.js:95]**, `skill = 30`, `aiMode = 'auto'` **[Repo: L188–189]**, optional `script` (timed input tape) **[Repo: L190]**.
- Loop order per iteration: script actions or policy (when `policyTimer >= thinkEvery`) → `step(game, dt)` → `stepAdaptiveAI(game, ai, dt, difficulty)` **[Repo: src/core/level-runner.js:222–239]** — matches the live order in §1.1.
- Result is JSON-safe: `outcome` is `'timeout' | 'won' | 'lost'` **[Repo: L261]**, plus `time, steps, lostTowers, captures, idleAfterCapture, aiDecisions, maxGroups, towers, streams, groups` **[Repo: L248–271]**, optional `events`/`samples` when `trace: true`, and `scriptResults` (each scripted action recorded as `'opened' | 'severed' | 'invalid'` with its actual float time) in script mode. `summarizeResult` gives a compact subset **[Repo: L279]**.

### 1.3 The current verifier diverges from both — verified facts

`tools/verify-levels.mjs` does **not** use `level-runner.js`; it carries its own inline copy of the policy and simulator **[Repo: tools/verify-levels.mjs:177–335]**, which has drifted:

| # | Divergence | Evidence |
|---|------------|----------|
| D1 | Uses `DT = 1/30`; live game and runner default use `1/60` | **[Repo: tools/verify-levels.mjs:318]** vs **[Repo: src/main.js:19, src/core/level-runner.js:184]** |
| D2 | Red (`enemy`) incoming threats are **double-counted** in its policy: `incomingByTarget(g, ENEMY)` then a loop re-adds *all* `isEnemy` groups including red | **[Repo: tools/verify-levels.mjs:200–202]**; runner counts once via one predicate **[Repo: src/core/level-runner.js:40–47]** |
| D3 | `myStreams` lacks the `owner === PLAYER` filter the runner has | **[Repo: tools/verify-levels.mjs:204]** vs **[Repo: src/core/level-runner.js:42]** |
| D4 | Candidate sort has no tower-id tiebreak (runner has one) | **[Repo: tools/verify-levels.mjs:250]** vs **[Repo: src/core/level-runner.js:108]** |
| D5 | `careful` thinks every 0.5 s; runner says 0.75 s | **[Repo: tools/verify-levels.mjs:319]** vs **[Repo: src/core/level-runner.js:19]** |
| D6 | Only 5 profiles — `casual` is missing | **[Repo: tools/verify-levels.mjs:177]** vs **[Repo: src/core/level-runner.js:10]** |
| D7 | **Any-one-profile-wins**: loops profiles and `break`s at the first win | **[Repo: tools/verify-levels.mjs:349]** |
| D8 | Kid zero-loss guard applies only to `level.id <= 5` | **[Repo: tools/verify-levels.mjs:358]** |

Measured baseline **[Run: `node tools/verify-levels.mjs` → exit 0, 70 PASS / 0 FAIL, ~0.2 s]** (20 rule checks + 40 "winnable" + 10 kid guards on levels 1–5). `npm test` → 27/27 pass **[Run]**. Note: `.thinkrail/context/TASK-levels-40-kid.md` claims "105 PASS (40 kid-winnable)", but the current file only guards kid on levels 1–5 — the spec text and the code disagree; the code is what runs. `README.md:27` still says "all 10 levels" (stale; campaign is 40 **[Repo: tests/levels.test.js:5]**).

### 1.4 Measured behavior of the shared runner at live-parity defaults

Full 40 levels × 6 profiles matrix at `dt=1/60, seed=level.id*1009, skill=30, mode=auto` **[Run: inline probe importing `src/levels/index.js` + `src/core/level-runner.js`, ~6 s]** — full grid in Appendix B. Headline facts:

- **Level 21 "Zigzag Zoom" has ZERO winning profiles at parity defaults** (5 stalemates + 1 loss), while `verify-levels.mjs` passes it "via aggressive, 61.7 s" — an artifact of D1+D2 (dt=1/30 and the divergent policy). Seed sweep over the live formula (`battles = 0..9`): only 2/10 seeds produce any win (both `rush`); skill sweep: only `skill=0` and `relaxed` mode win; dt sweep: wins at 1/240, 1/120, 1/30, 0.1 but **not at 1/60 or 1/15** **[Run: /tmp/probe2.mjs]**.
- **One-win levels at defaults: 5 (only `kid`; the other five profiles all LOSE), 32 (only `rush`), 38 (only `kid`)**; two-win levels: 12, 19, 23, 31, 33, 34, 37 **[Run: /tmp/probe.mjs, /tmp/probe4.mjs]**. The current any-profile rule (D7) hides all of this.
- `kid` wins 20/40 levels, `casual` 12/40 at defaults **[Run]**.
- **51 of 240 cells time out**; they split cleanly into stalemates vs still-progressing runs via `idleAfterCapture` (e.g. L4/kid: idle 394.5 s of a 420 s cap = stalemate; L8/kid: idle 21.5 s with 4 captures = slow but alive) **[Run: /tmp/probe3.mjs]**.
- **Determinism:** identical options produce byte-identical JSON including traces **[Run: /tmp/probe.mjs → true]**.
- **Sensitivity (why pinning matters):** dt 1/30 vs 1/60 changes 54/240 cell outcomes; seed `+97`/`+485` (live battles term) changes 39/240; skill/mode sweep (base, skill 90, tactician, relaxed) changes 99/240 **[Run: /tmp/probe.mjs]**.
- **Trace → script replay is exact:** converting a traced policy run's player `stream` events into a tape `[[time, from, to], …]` and replaying via `simulateLevel(..., { script })` reproduces the same final towers/streams/groups/phase/time **and the same event log** (verified on L1/kid, L14/aggressive, L40/defensive) **[Run: /tmp/probe4.mjs]**.
- **Mutations are detectable but not always by winnability alone** (level 1, in-memory copies): enemy troops 8→80 → 5 of 6 profiles go red; removing link `n2–e1` → all 6 time out (unwinnable); flipping `n1` neutral→enemy → **still 5 wins (mutant survives a winnability-only check)** **[Run: /tmp/probe3.mjs]**.
- Float drift is real: script `at=9` fires at `9.000000000000027`, a 420 s cap ends at `time 420.02`; the runner already compares with a `+1e-9` epsilon **[Repo: src/core/level-runner.js:224, 231]** **[Run: /tmp/probe3.mjs]**. Reports must round times; comparisons must keep an epsilon.

---

## 2. Parity contract — what "verified" must mean [Rec]

The oracle must never mix configs silently. Define one named preset and treat everything else as a sensitivity axis:

**`--parity live` (default for all pass/fail decisions):**

| Axis | Pinned value | Why |
|------|--------------|-----|
| dt | `1/60` | live `DT` **[Repo: src/main.js:19]**; outcomes are dt-sensitive (§1.4) |
| order | player action → `step` → `stepAdaptiveAI`, once per tick | live order **[Repo: src/main.js:370–372]**; runner already matches **[Repo: src/core/level-runner.js:222–239]** |
| seed | `level.id * 1009 + battles * 97`, default `battles=0` | live formula **[Repo: src/main.js:95]**; runner default equals `battles=0` **[Repo: src/core/level-runner.js:187]** |
| skill / mode | `30` / `auto` | new-player defaults **[Repo: src/core/player-model.js:5, src/platform/store.js:12]** |
| cap | profile cap (360/420 s) used as a **stalemate detector**, not a duration target | product target is 2–4 min/level (`docs/goal-and-requirements.md`; `difficulty-scaling.md` §B11) |

Caveats to document in every report header: (a) live wall-clock ≠ sim time when the 6-loop accumulator cap drops time **[Repo: src/main.js:376]**; (b) live input can batch several toggles between frames, the runner applies policy at `thinkEvery` cadence — equivalent only when `thinkEvery` is a multiple of dt; (c) float drift in timed scripts (§1.4) — keep the `1e-9` epsilon and round reported times.

**Sensitivity axes (report-only unless a criterion names them):** `dt ∈ {1/240…0.1}`, `battles/seed` sweeps, `skill ∈ {0,30,60,90,100}`, `mode ∈ {auto, relaxed, tactician}`. A result produced on a non-parity axis must be labeled as such in JSON (`config.parity: "custom"`) and must never satisfy a required criterion by itself.

---

## 3. Outcome taxonomy — timeout vs lost vs stalemate [Rec]

`simulateLevel` today returns only `won | lost | timeout` **[Repo: src/core/level-runner.js:261]**. The oracle adds a `classification` field:

| outcome | classification | meaning |
|---------|----------------|---------|
| `won` | — | phase `won` (no enemy tower remains) |
| `lost` | — | phase `lost` (no player tower remains) — a real loss, distinct from timeout |
| `timeout` | `stalemate` | cap reached **and** `idleAfterCapture >= stalemateIdle` (default **60 s**, flag `--stalemate-idle`) — no capture for the last ≥60 s; strict mode additionally requires no ownership change in that window (derivable from trace `capture` events) |
| `timeout` | `slow` | cap reached but captures were still happening recently (`idleAfterCapture < stalemateIdle`) — the policy was making progress, just too slowly |

Rationale grounded in measurement: at parity defaults the 51 timeout cells separate cleanly on `idleAfterCapture` (394.5 s vs 21.5 s examples, §1.4) **[Run]**. `cap` is a detector, not a fail condition by itself; a `slow` timeout on a non-required profile is a warning, a `stalemate` on a required profile is a failure (§4). Both remain reported distinctly from `lost`.

---

## 4. Explicit per-profile pass criteria [Rec]

Profiles have roles, and criteria name which profiles they constrain. Competent set = `{rush, aggressive, defensive, careful}`; `kid` = slow-but-competent child; `casual` = minimal-player canary.

| Criterion id | Rule (evaluated at `--parity live`) | Default required? |
|---|---|---|
| `winnable` | ≥ 1 profile wins | yes, but **never sufficient alone** (§9) |
| `diverse` | ≥ 2 **distinct** profiles from the competent set win (configurable `--min-winners`) | yes |
| `kid-guard` | on configured levels (today 1–5 **[Repo: tools/verify-levels.mjs:358]**): `kid` wins **and** `lostTowers = 0` | yes, for those levels |
| `no-stalemate` | no *required* profile ends in `stalemate` (timeouts classified `slow` are warnings) | yes |
| `seed-robust` | each required profile wins in ≥ 80% of `N` sampled seeds using the live formula (`battles = 0..N-1`, default `N=10`, `--seeds`) | yes for `winnable`/`diverse` profiles |
| `mode-report` | outcomes across `auto/relaxed/tactician` × skills — reported, not gating (until bands land, `difficulty-scaling.md` §B11) | no |
| `casual-canary` | `casual` outcomes reported; a level won by **exactly one** profile overall, or only by `casual`, is flagged `fragile` | report-only |

Anti-false-confidence rules baked into `check`:

1. **Never break on first win** — the full level × profile matrix always runs (contrast D7 **[Repo: tools/verify-levels.mjs:349]**). Measured cost is trivial: 240 cells ≈ 6 s **[Run]**.
2. **Per-profile results are always reported**, so "level 5 passes" can never hide "5 of 6 profiles lose" (§1.4) **[Run]**.
3. **`fragile` flag** on any level with < 2 winners or seed win-rate < 100% — level 21 (0 winners, 2/10 seeds) and levels 5/32/38 (1 winner) would all be flagged today **[Run]**.
4. Criteria are **named and composable** (`--require winnable,diverse,kid-guard,no-stalemate,seed-robust`); the exit code reflects the required set, and the report lists each criterion's pass/fail with the offending cells.

When difficulty bands land (`difficulty-scaling.md` §B1/§D1), map band → required criteria there (e.g. band 1 = `kid-guard` extended beyond levels 1–5; bands 4+ = `diverse` with `--min-winners 2` in `auto`), instead of hardcoding level ranges in the tool.

---

## 5. CLI command surface [Rec]

One zero-dependency ESM tool, `tools/oracle.mjs`, built **only** on `src/core/level-runner.js` (`simulateLevel`, `policy`, `PROFILES`, `summarizeResult`) + `src/levels/index.js` — no engine changes. Invoked as `node tools/oracle.mjs <command> …` (wire `npm run oracle` in `package.json`; owner: tools developer). Global flags: `--json` (machine-readable stdout; human log to stderr), `--levels 1,5,21-40`, `--profiles kid,rush`, `--parity live|custom`, `--dt`, `--seed` / `--battles N`, `--skill`, `--mode auto|relaxed|tactician`, `--cap`, `--out FILE`, `--quiet`.

| Command | Purpose | Example |
|---|---|---|
| `list` | Campaign inventory: id, name, towers/links/cadence, configured criteria per level | `oracle list --json` |
| `run` | One simulation; prints the full result cell. With `--expect won\|lost\|timeout\|stalemate` it becomes an assertion (exit 1 on mismatch) | `oracle run --level 21 --profile kid --trace --expect won` |
| `check` | Full matrix + criteria evaluation (§4); the CI gate. Replaces the campaign section of `verify-levels.mjs` | `oracle check --require winnable,diverse,kid-guard,no-stalemate,seed-robust --seeds 10` |
| `trace` | NDJSON trace of one run: `{"type":"config",…}` header, then `event` lines (stream/capture/win/lose, incl. AI actions — auditable "no stat cheats" since every write is a `toggleStream` **[Repo: src/core/adaptive-ai.js:1]**), then `sample` lines, then a `result` line | `oracle trace --level 14 --profile aggressive --every 2 --out l14.ndjson` |
| `script` | Reproducible input tapes. `--record` runs a profile with trace and emits the player-toggle tape (`[[at,from,to],…]`); `--file tape.json` replays it; `--verify` asserts the replay reproduces the recorded final-state hash **and** event log | `oracle script --level 1 --profile kid --record --out l1-kid.tape.json` then `oracle script --level 1 --file l1-kid.tape.json --verify` |
| `sweep` | Batch/matrix runs: levels × profiles × seeds × skills × modes × dt; compact grid + aggregates (win rate per profile, median time-to-win, stalemate count, fragile list). Feeds `difficulty-scaling.md` §D2 and Daily-Mix invariance §B7/§D3 | `oracle sweep --levels all --profiles all --seeds 10 --skills 0,30,60,90,100 --modes auto,relaxed,tactician --json` |
| `mutate` | Mutation checks (§8): apply an in-memory level mutation, re-run required criteria, exit 0 only if the mutation is **detected** | `oracle mutate --level 1 --set towers.e1.troops=80 --expect-detected` |

`script --record` → `--verify` round-trip is not hypothetical: trace→tape→replay reproduced final state and event log byte-exactly on three level/profile pairs **[Run: /tmp/probe4.mjs]**. Tapes should carry a header `{levelId, profile, seed, skill, mode, dt, cap, expectedFinalHash, expectedEventHash}` so `--verify` is self-contained.

---

## 6. JSON schema & exit codes [Rec]

Every command with `--json` prints exactly one envelope on stdout (valid JSON even on failure; human chatter goes to stderr):

```jsonc
{
  "schemaVersion": "1.0",
  "tool": { "name": "pip-pocket-forts-oracle", "version": "0.1.0" },
  "command": "check",
  "config": {                          // echoed inputs — the repro recipe
    "parity": "live", "dt": 0.016666666666666666,
    "seedFormula": "level.id*1009 + battles*97", "battles": 0,
    "skill": 30, "mode": "auto", "cap": 360, "thinkEvery": "per-profile",
    "levels": [1, 2], "profiles": ["rush", "kid"], "seeds": 10,
    "stalemateIdle": 60
  },
  "results": [ {                       // one cell per level×profile×seed
    "levelId": 21, "levelName": "Zigzag Zoom", "profile": "kid",
    "seed": 21209, "skill": 30, "aiMode": "auto", "dt": 0.016666666666666666,
    "thinkEvery": 4, "cap": 420, "steps": 25200,
    "outcome": "timeout", "classification": "stalemate", "won": false,
    "time": 420.02, "lostTowers": 0, "captures": 1, "idleAfterCapture": 374.5,
    "aiDecisions": 137, "maxGroups": 6,
    "towers": [{ "id": "p1", "owner": "player", "troops": 79 }],
    "streams": [{ "from": "n2", "to": "n3", "owner": "player" }],
    "groups": 4,
    "scriptResults": [],               // script mode only
    "events": [], "samples": []        // trace mode only
  } ],
  "criteria": [
    { "id": "diverse", "required": true, "pass": false,
      "detail": "level 21: 0 competent winners", "cells": [0] }
  ],
  "summary": {
    "levels": 40, "cells": 240, "wins": 131, "losses": 58,
    "timeouts": 51, "stalemates": 44, "fragile": [5, 21, 32, 38],
    "pass": false, "failedCriteria": ["diverse", "seed-robust"]
  },
  "error": null                        // {code, message} on exit 2/3
}
```

Cell fields mirror `simulateLevel`'s JSON-safe result **[Repo: src/core/level-runner.js:248–271]** plus `classification` (§3); times are rounded for display but full precision is kept in `trace` output. `summary` counts above are illustrative shape, not measured values — measured grid is Appendix B.

**Exit codes:** `0` = all required criteria pass (or `run`/`trace`/`script` completed without `--expect`/`--verify`); `1` = any required criterion failed, `--expect` mismatch, `--verify` mismatch, or a mutant survived; `2` = usage/config error (unknown level/profile/flag, unreadable tape, bad `--set` path); `3` = internal error (exception; envelope carries `error`). CI gates on `0` vs non-`0`; agents parse `summary.failedCriteria` and `criteria[].cells` for the fix loop.

---

## 7. Compact report format [Rec]

Human output is a grid plus one line per level plus a summary — designed to be pasted into PRs and read by agents:

```
# oracle check --parity live --seeds 10        (cols: rush aggressive defensive careful kid casual)
 1 WWWWWL  win=5/6
 5 LLLLWL  win=1/6  FRAGILE(one-winner)                FAIL diverse
21 SSSSSL  win=0/6  FRAGILE(seed 2/10)  stalemate:kid,careful,rush,aggressive,defensive   FAIL winnable,diverse,seed-robust
32 WSSSSL  win=1/6  FRAGILE(one-winner)                FAIL diverse
...
CHECK FAIL  3/40 levels failing  (diverse: L5,L32,L38 · winnable: L21 · seed-robust: L21)  fragile: L5,L21,L32,L38
cells: 240  wins: 131  losses: 58  timeouts: 51 (stalemate 44, slow 7)   wall: 6.1s
```

Cell detail on demand (`--verbose` or `run`): `L21 kid  stalemate  t=420.0/420  lost=0  captures=1  idle=374.5  seed=21209  dt=1/60  skill=30 auto`. Grid legend: `W` win · `L` lost · `S` stalemate-timeout · `t` slow-timeout. The grid above is real measured output at parity defaults **[Run: /tmp/probe4.mjs]**; the FAIL annotations are what the §4 criteria *would* produce (the criteria themselves are [Rec], not yet implemented).

---

## 8. Mutation checks — proving the oracle can fail [Rec]

A verifier that has never gone red proves nothing. `oracle mutate` applies **in-memory** mutations (no file edits) and asserts the required criteria flip to FAIL:

- `--set towers.<id>.troops=<n>`, `--set towers.<id>.owner=<owner>`, `--set aiCadence=<n>`, `--drop-link <a>:<b>`, `--add-link <a>:<b>`; `--suite standard` runs a fixed mutant set per level and reports a **mutation score** (killed / total).
- Standard suite [Rec]: enemy troop inflation (+50%), each bridge link removed, one neutral→enemy owner flip, `aiCadence` halved, player starting troops −25%. Engine-constant mutants (`REGROWTH_INTERVAL`, `STREAM_INTERVAL`, `GROUP_SPEED` **[Repo: src/core/simulation.js:17–20]**) need an in-memory patch hook in `level-runner.js` (e.g. `--mutate-engine KEY=VALUE`) — that is a code change for the runner's owner; until then, data-level mutants only.
- Measured precedent (level 1) **[Run: /tmp/probe3.mjs]**: troop inflation killed 5/6 profiles; link removal killed all 6 (unwinnable); owner flip **survived** a winnability-only check — which is exactly why §4 pairs `winnable` with `diverse`/`kid-guard`/`no-stalemate` and why the mutation score, not a single green run, is the CI signal. Target [Rec]: mutation score ≥ 0.9 on the standard suite before trusting `check`.

---

## 9. False-confidence guards — summary

Verified anti-patterns in the current setup, each with its fix:

1. **Any-one-profile-wins** (D7) hides single-profile fragility → full matrix always runs; `diverse` + `fragile` flag (§4). Measured: levels 5/32/38 have exactly one winner at parity defaults **[Run]**.
2. **dt mismatch with live** (D1) can manufacture passes → pin `--parity live` dt=1/60 for all gating; other dt is labeled sensitivity. Measured: level 21 passes at dt=1/30, fails at dt=1/60 **[Run]**.
3. **Duplicated policy** (D2–D6) drifts from the shared runner → single source of truth: `verify-levels.mjs` should import `simulateLevel`/`PROFILES` from `src/core/level-runner.js` (or be retired into `oracle check`); its inline copy deleted. Code change, owner: tools developer [Rec].
4. **Single seed** while live varies seed per battle **[Repo: src/main.js:95]** → `seed-robust` criterion with live-formula seed sampling (§4); `difficulty-scaling.md` §B7 already calls seed sampling "mandatory".
5. **Timeout conflated with stalemate** → §3 classification; caps treated as detectors, not targets.
6. **Unproven verifier** → mutation gate (§8).
7. **Overclaiming** → every report carries `config` (the repro recipe) and distinguishes measured `[Run]` facts from `[Rec]` criteria; simulation never claims fun/perceived difficulty (evidence boundary, top of doc).

---

## 10. Rollout & ownership [Rec]

| Phase | Work | Owner |
|---|---|---|
| P0 | This design doc | docs owner (this file) — **done** |
| P1 | `tools/oracle.mjs` with `list`/`run`/`trace`/`script` on top of `level-runner.js` (no engine changes) | tools developer |
| P2 | `check`/`sweep`/`mutate` + criteria engine (§4, §6–§8); rewire `npm run verify` to `oracle check`; delete the inline policy from `tools/verify-levels.mjs` (keep or migrate its rule unit checks — they partially duplicate `tests/engine.test.js`) | tools developer + tests owner |
| P3 | CI gate: `oracle check` + mutation score; band-mapped criteria when `difficulty-scaling.md` §D1 bands land; Daily-Mix variant invariance via `sweep` (§B7/§D3) | CI owner |
| P4 | Doc hygiene: fix `README.md:27` ("10 levels" → 40) and reconcile `.thinkrail/context/TASK-levels-40-kid.md`'s "105 PASS / 40 kid-winnable" claim with the actual guards (levels 1–5 only) | docs owner |

---

## Appendix A — Run log (everything actually executed for this doc)

All on 2026-12-20, Node v26.15.1, repo root. Probes were inline scripts in `/tmp` importing `src/levels/index.js` and `src/core/level-runner.js` via `file://` URLs — **no project files were created or modified**.

| Command | Result |
|---|---|
| `npm test` | exit 0 — 27/27 tests pass (~0.8 s) |
| `node tools/verify-levels.mjs` | exit 0 — 70 PASS / 0 FAIL (~0.2 s); level 21 "winnable via aggressive, sim 61.7 s" |
| `DEBUG=1 LEVEL=21 node tools/verify-levels.mjs` | its inline policy at dt=1/30: rush times out at 360 s, aggressive wins at 61.7 s |
| `/tmp/probe.mjs` (40×6 default matrix + determinism + dt/seed/skill sensitivity) | ~6 s; determinism byte-identical = true; dt 1/30 vs 1/60 → 54/240 cells differ; seed +97/+485 → 39/240; skill/mode → 99/240; level 21 zero-win; one-win levels 5/32/38; kid 20/40, casual 12/40; 51 timeout cells |
| `/tmp/probe2.mjs` (L21/L5/L32/L38 deep dives) | L21: seeds b0–b9 → 8/10 NONE; skill 30/60/90/100/tactician → NONE; dt 1/60 & 1/15 → NONE, dt 1/30 → aggressive wins |
| `/tmp/probe3.mjs` (script mode, trace shape, mutations, timeout classes) | script replay reproducible = true; `scriptResults` records opened/severed/invalid with float times; mutations: troops 8→80 → 5/6 red, link removed → 6/6 red, owner flip → survives; L4/kid idle 394.5 (stalemate) vs L8/kid idle 21.5 (slow) |
| `/tmp/probe4.mjs` (trace→tape→replay + full grid) | exact replay (final state + event log) on L1/kid, L14/aggressive, L40/defensive; full 40×6 grid below |

## Appendix B — Measured default matrix (parity config: dt=1/60, seed=level.id·1009, skill=30, auto)

Columns `rush aggressive defensive careful kid casual`; `W` win, `L` lost, `S` stalemate-timeout (idle ≥ 60 s), `t` slow-timeout. **[Run: /tmp/probe4.mjs]**

```
 1 WWWWWL  win=5  rush+aggressive+defensive+careful+kid        21 SSSSSL  win=0  -
 2 WWWWWW  win=6  all                                          22 WWWLLW  win=4  rush+aggressive+defensive+casual
 3 WWWWWL  win=5  +kid                                         23 LLLWWL  win=2  careful+kid
 4 WWWSSL  win=3  rush+aggressive+defensive                    24 WWSWSL  win=3  rush+aggressive+careful
 5 LLLLWL  win=1  kid (other five LOSE)                        25 WSWWSL  win=3  rush+defensive+careful
 6 SWWWWL  win=4  aggressive+defensive+careful+kid             26 WWWWWW  win=6  all
 7 WWWWWS  win=5  +kid                                         27 WWWLWL  win=4  rush+aggressive+defensive+kid
 8 WWWStL  win=3  rush+aggressive+defensive                    28 WWWLLL  win=3  rush+aggressive+defensive
 9 WWWWWW  win=6  all                                          29 WSWSWS  win=3  rush+defensive+kid
10 WWWWWS  win=5  +kid                                         30 WWWWSL  win=4  rush+aggressive+defensive+careful
11 WWWSSL  win=3  rush+aggressive+defensive                    31 LLLWLW  win=2  careful+casual
12 LLLWWL  win=2  careful+kid                                  32 WSSSSL  win=1  rush
13 WWWWWW  win=6  all                                          33 WWSSSS  win=2  rush+aggressive
14 WWWWWW  win=6  all                                          34 WSWSSS  win=2  rush+defensive
15 WWWWWW  win=6  all                                          35 WWWSSL  win=3  rush+aggressive+defensive
16 WWWSSL  win=3  rush+aggressive+defensive                    36 WWWSSS  win=3  rush+aggressive+defensive
17 WWWSSL  win=3  rush+aggressive+defensive                    37 WWSSSS  win=2  rush+aggressive
18 WWWWWW  win=6  all                                          38 LLLLWL  win=1  kid
19 WSWStt  win=2  rush+defensive                               39 WWWSLW  win=4  rush+aggressive+defensive+casual
20 WWWWWW  win=6  all                                          40 WWWWWW  win=6  all
```

Reading example: level 21 is `SSSSSL` — five stalemates and one loss, zero wins — at the exact config the live game uses, while the current `npm run verify` reports it green. Levels 5, 32, 38 each have exactly one winning profile. These three facts are the core justification for §2–§4.
