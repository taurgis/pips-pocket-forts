# CLI parity flags — `tools/level-cli.mjs`

Guarantees added on top of the shared runner (`src/game/level-runner.js`), which is
also the simulation core of `tools/verify-levels.mjs` (`npm run verify`). All flags
default to strict behavior; nothing is silently rewritten anymore.

## 1. Player-only script replay (default) + labeled debug owners

Real touch input is player-only (`src/game/GameInput.js` calls
`toggleStream(game, from, to, 'player')`). Script tapes now follow the same rule.

| Invocation | Before | After |
|---|---|---|
| `script 1 --script '0:e1>n2:enemy' --cap 1 --json` | exit 0, enemy stream `opened`, `invalidScriptRate: 0` (proxy corrupted) | **exit 2**, `usage` error: *non-player owner … player-only* — rejected before any simulation step |
| same + `--allow-script-owners` | n/a | exit 0, result carries `debugScriptOwners: true`, `parityProof: false`; report carries `debugOwners: true`, `parityProof: false`; human output prints a `DEBUG-OWNERS` label |
| same + `--allow-script-owners --expect won` | n/a | **exit 2** — debug tapes can never serve as `--expect` winner proof |

Runner API: `simulateLevel(level, { script, allowScriptOwners })`. Default `false`
throws `Error('script action #i … has owner "…"; default script replay is
player-only — pass allowScriptOwners: true …')` before `createGame` runs. The engine
itself stays owner-agnostic (`toggleStream` unchanged) so the AI keeps working.

Player-only tapes are unaffected: `parityProof: true`, no `debugScriptOwners` field.

## 2. Validated ranges instead of silent clamps

The runner keeps its clamps as a safety net, but the CLI now validates first and
exits 2 with a clear message instead of silently rewriting the request:

| Flag | Allowed range | Example error |
|---|---|---|
| `--dt` | `[1/240, 0.25]` (live = `1/60`) | `dt 1 outside allowed range [1/240, 0.25] (live parity is 1/60)` |
| `--cap` | `[dt, 3600]` | `cap 0.001 outside allowed range [dt=0.0166…, 3600]; cap == dt runs exactly one step and cannot win` |
| `--think` | `[dt, 60]` | `think 0.001 outside allowed range [dt=…, 60]` |
| `--skill` | `[0, 100]` | `skill 200 outside allowed range [0, 100]` |
| `--stalemate-idle` | `[0, 3600]` | … |

`cap == dt` is allowed and runs **exactly one step** (`steps: 1`), which cannot win
(`outcome: "timeout"`) — so a tiny cap can never produce a vacuous pass.
Before/after: `--dt 1` used to silently simulate at `dt=0.25` and still report a
win; `--cap 0.001` used to silently run at `cap=dt`. Both are now exit-2 errors.

## 3. No vacuous green: empty selections, empty tapes, empty expects

| Invocation | Before | After |
|---|---|---|
| `check --levels 2 --profiles , --json` | exit 0, `passed: 1, profiles: []` | **exit 2** `empty profile selection` |
| `run 1 --profiles , --json` | exit 0, `count: 0` | **exit 2** |
| `sweep … --profiles , --expect won` | exit 0, `runs: []` (vacuous!) | **exit 2** |
| `run 1 --script ''` | silently ran **policy mode** | **exit 2** `--script is required` |
| `script 1 --script ','` | exit 0 with `scriptResults: []` | **exit 2** `script tape has no actions` |

`expectMatches([])` is never true for any expectation; `run`/`check`/`sweep` also
guard empty result sets directly. `--seed` + `--battles` and `--seeds` + either are
now mutually-exclusive usage errors (previously one silently won).

## 4. `--seeds N` — live-formula seed sampling

Samples `seed = level.id * 1009 + battles * 97` for `battles = 0..N-1` (the live
formula from `src/main.js`), across `run`/`trace`/`script`/`check`/`sweep`:

```
npm run oracle -- run 2 --profile kid --seeds 3 --json
# → 3 results, seeds 2018, 2115, 2212; config.seeds=3; config.parity="custom"
```

- Default (no flag) is exactly the previous behavior: one run at the runner default
  seed `level.id * 1009` (battles=0), `config.parity: "live"`.
- `--seeds 1` ≡ default (`parity: "live"`); `--seeds N>1` is labeled `custom`
  (seed-sweep sensitivity axis).
- `check --seeds N` requires **every** sampled seed to pass the gates; result rows
  carry their `seed`. `sweep --seeds N` multiplies cells by N.
- Invalid: `--seeds 0`, `--seeds abc`, `--seeds` combined with `--seed`/`--battles`,
  `--seed` + `--battles` together → all exit 2.

## 5. Parity labels — live vs custom

Every JSON report carries `config.parity`:

- **`live`** — exact oracle parity: `dt=1/60`, `skill=30`, `aiMode=auto`,
  profile-default cap/think, default seed (battles=0). Explicitly passing the same
  values (e.g. `--skill 30 --dt 1/60`) still labels `live` (value-based).
- **`custom`** — any deviation (`--dt 1/30`, `--cap 100`, `--skill 90`,
  `--battles 1`, `--seeds N>1`, …). Custom configs are sensitivity axes and are
  never campaign/winner proof; the campaign proof is `npm run verify`.

`tools/verify-levels.mjs --json` labels itself `config.parity: "live"` and carries a
top-level `notice` (its human header prints the same notice).

Single-profile `check` runs print a stderr note: *sensitivity axis, not campaign
proof*, and JSON config carries `singleProfile: true`.

## 6. Friction metrics remain proxies

All friction fields (`timeToFirstAction`, `timeToFirstCapture`,
`playerStreamToggles`, `invalidScriptRate`, `timeoutClass`, …) are deterministic
headless **proxies** for input friction and stalls. Every report carries
`notice`/`metricsAreProxies` labeling; no output claims fun or felt frustration
(see `docs/research/frustration-metrics.md` Part A). Regression tests T6/T9 pin
these labels so they cannot silently disappear.

## Test anchors (measured post-balance-final, 2026-12-20)

The campaign now passes 720/720 cells at default seed (and 21600/21600 at 30 seeds),
so negative test power uses synthetic fixtures and measured mutation anchors:

- Unwinnable/stalemate: synthetic isolated-enemy micro levels (runner tests) and a
  passive invalid-only tape `script 1 --script '0:p1>zz'` (CLI: timeout, stalemate
  at default 60s window, `slow` at `--stalemate-idle 500`; measured idle = 420s).
- Lost outcome: synthetic `p1(1) vs e1(50)` micro level (runner: lost @ 11.9s) and
  the measured CLI mutation `sweep 1 --path towers.e1.troops --values 99 --profiles casual`
  (lost @ 287.98s) for `--expect lost` matching.
- Gate-violation failure reporting: `verify-levels --gate-levels 18` with
  `LEVEL=18` — kid wins but loses 5 towers (measured), so kid-guard fails with
  exit 1, `failingLevels: [18]`, `failedCriteria: { kid-guard: [18] }`.
