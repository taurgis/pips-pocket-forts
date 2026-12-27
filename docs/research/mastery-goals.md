# Mastery goals — "Pip's challenge" (R12)

Status: shipped (feature `src/ui/features/goals.js`, rules `src/core/goals.js`, oracle `tools/verify-goals.mjs`).

## Why
Self-determination theory and "proximal goals" research (see `improvement-roadmap-2026-12.md`, S5, and
`experience-opportunities.md` P6): once a child can win an island, an *optional, concrete, near* goal gives
variety on the same map without making the base game harder. Rules we keep: optional, icon-first (many players
cannot read yet), never takes anything away, never punishes (no red "failed" state, no lost stars).

## Design
- One challenge per level from island 21 (chapter 2) on; chapter 1 stays pure learning. 180 goals, **generated** from level data
  (`assignGoal(level)`, an integer hash of the level id picks among the types that make sense on that map).
- Types: `rescue` (first fort you capture is a named grey fort, marked on the map with a dashed ring), `noloss`,
  `use` (capture a fort over a bridge / tunnel / by balloon), `timer` (generous: 60 % of the star par, 1.5–4 min),
  `home` (home fort never below 2–5 troops). Rarer types get two tickets in the draw.
- Shown as: icon card at level start (self-dismisses after 5 s, a tap on it or on the board closes it; since 2026-12-25 the clock and the enemy wait while it is up, because it covered the board while they played), a 48 px HUD badge with live progress
  (check mark when on track, a dashed grey badge when missed, countdown or garrison number for timer/home; tap re-opens the card),
  and on the win screen a medal row ("Challenge done!") or a calm dashed hint ("maybe next time"). Lost battles show nothing.
- Reward: a separate **challenge medal** in `store.medals` (`{levelId: true}`), sanitised and migrated (old saves load as `{}`;
  invalid ids/values dropped; reset with progress). A tiny medal appears next to the stars on the island map.
  Stars, unlocking and the simulation are untouched; medals are only ever added.
- Evaluation is a pure tracker fed by simulation `capture` events plus a per-frame `tick(game)` (home fort) and the final win/time.
  The same tracker runs in the UI and in the bot oracle.

## Achievability (oracle)
`node tools/verify-goals.mjs [--seeds 2] [--write]`: for each goal, 6 bot profiles x N seeds (live parity recipe),
a goal counts when a run **wins and meets it in the same battle**. For `rescue` and `use` the oracle also tries goal-aware
openers (open the first stream at the grey fort / over the bridge / take the balloon fort, then drop troops), which is what a
child who reads the icon would do. Goals no profile could reach were re-rolled with a deterministic salt (`GOAL_SALT`, 12 levels).
Result: 180/180 achievable (seeds 2 and 4). Mix (since the start places of 2026-12-27): timer 64, noloss 40, home 40, rescue 28,
use 8.
Findings that shaped eligibility: a bridge/tunnel behind the enemy is unreachable (the battle ends when the last enemy fort falls),
so `use bridge|tunnel` requires the link to start at a player fort; balloon goals need >= 3 non-player forts.

**2026-12-27, smarter opponent** ([smarter-opponent.md](smarter-opponent.md)): islands 182 and 188 got a new salt, because
the bots could no longer meet their goals, and so did 161, which was already out of their reach before. Result with two
seeds: 180/180.

## Honest limits
- Bots are not children: "achievable" means a plausible policy can do it, not that it is fun. Needs the R10 playtest.
- `timer` and `home` are very easy for the best bot profile; they are deliberately generous. Tune from play data.
- Only 4 `use` goals pass the structural rules, so the type is rare.
