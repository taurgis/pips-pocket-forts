# Island of the day (R17)

Roadmap item R17 in [improvement-roadmap-2026-12.md](improvement-roadmap-2026-12.md): replayability without
streaks or FOMO. Status: implemented (pure level generator, menu button, 7-day sheet, day stamp, oracle tool).

## Design rules (why it looks like this)

- One island per **local calendar date**, the same map for everyone, generated offline. No clock after boot,
  no network, no storage field.
- Only positive framing: the sheet says "play any island of the last 7 days, as often as you like, nothing is
  counted and nothing is lost". No streak counter, no "you missed it", no score, no reward timer. A day that is
  8 days old is simply not offered; it is never presented as lost. This follows the ethical-design notes in
  [experience-opportunities.md](experience-opportunities.md) (calm engagement, no loss framing) and the grown-ups
  work in [parental-controls.md](parental-controls.md): daily play still counts toward the play-time limit and the
  rest reminders, because it goes through the same `startLevel` path.
- Free play: it never changes campaign stars, `beaten`, `unlocked` or the skill model (`playerModel`).

## How the island is built (`src/levels/daily.js`, pure)

1. `dayIndexOf(date)` = days since 1970 of the **local** y/m/d (`Date.UTC(y, m, d)`), so DST and the time of day
   never change the island.
2. Same for everyone on a date: biome (`biomeOfDay`, pinned through the existing `level.biome` field, all 12 biomes
   appear in a year), layout seed, topology family order and start variant.
3. Difficulty follows progress: `bandForUnlocked(store.unlocked)` = chapter of the highest unlocked island, capped
   to 1..6. Bands map to a generator tier (chapter 3..6) and a fair-start tweak:

   | band | tier | enemy colours | player troops | enemy troops | AI cadence |
   |---|---|---|---|---|---|
   | 1 (islands 1-20) | 3 | 1 | +10 | -3 | 10 |
   | 2 (21-40) | 3 | 1 | +6 | -2 | 10 |
   | 3 (41-60) | 3 | tier | +2 | 0 | 9 |
   | 4 | 4 | tier | +2 | 0 | 8 |
   | 5 | 5 | tier | +2 | 0 | 8 |
   | 6 (101+) | 6 | tier | +2 | 0 | 7 |

   The computer never gets extra production or rule bonuses. Chapters 7-10 mechanics (bridges, tunnels, balloons)
   are not used: a deliberate cap so the daily island stays simple and quickly readable.
4. Geometry comes from the campaign generator (`buildExtraLevel` in `generated-levels.js`, a small export): the
   same layout validator (spacing 0.18/0.24, clearance 0.12), multi-enemy routes and the **clarity pass**
   (`clarity.js`: planar, <= 3 direct first moves). The campaign tolerates a degree-4 fort in chapters 3-6; the
   daily island is stricter and keeps **degree <= 3**: when a family cannot reach that, `generateDaily` walks to the
   next family in a date-derived order (deterministic, no randomness).
5. Level id = `100000 + dayIndex`, far outside the campaign (1..200) so seeds, saves and the album never collide.

## Always winnable

Roads and troops are sane by construction, but the bots decide. `tools/daily-oracle.mjs` simulates every
(day, band) pair with all six profiles (campaign parity recipe: dt 1/60, `seed = id*1009`, skill 30) and requires
**>= 3 winning profiles including a slow one (kid or casual)**, against the opponent that plays at that band and, where
that is the look-ahead one (`src/core/opponent.js`, band 3 and higher), also against the gentler one of "Relaxed".
Pairs that fail are re-rolled with salt 1, 2, 3, ...
(`mix(dayIndex, 7 + salt*131)`), and the salts are baked into `src/levels/daily-salts.js` (key `"dayIndex:band"`).
Runtime generation is a pure table lookup, no oracle and no clock. Re-run
`node tools/daily-oracle.mjs --days 1826 --write` when the generator, the balance or an opponent changes (uses every
processor core; about an hour on four cores); dates outside the baked range (2026-01-01 .. 2030-12-31) still get a valid island but
without the oracle guarantee.

## Results

- Oracle tool, 2026-01-01 .. 2035-12-31 x 6 bands = 21,918 (day, band) pairs, 278 s: 1,015 pairs (4.6 %) failed the
  bar with salt 0 (worst case: 1 winning profile) and were re-rolled; after baking, every pair has >= 3 winners
  including kid or casual.
- Test sample (`tests/daily.test.js`): 61 dates (every 6th day of 2026) x 6 bands = 366 islands, all six profiles:
  minimum 4 winners per island; wins per profile rush 357, aggressive 366, defensive 360, careful 359, kid 362,
  casual 355 (of 366). The test requires >= 2 winners.
- Clarity (same 366 islands): 0 crossings, max degree 3, connected, <= 10 forts, engine accepts every level.
- Generation: worst 1.7 ms locally (test bound < 50 ms, skipped when `CI` is set).
- Gates: oxlint 0 errors, `npm test` 585/585, build, compat-lint, `verify-levels` all pass (campaign unchanged).

Screenshots (desktop 1280x800 and mobile 390x844, NL and EN): `docs/screenshots/wave2/daily/`.

## UI (`src/ui/features/daily.js`, `daily-logic.js`, `daily.css`)

- Runtime-injected button `#menu-daily` in `#menu .topbar-actions` (before settings), showing today's biome badge
  (sky + hill + flag in the biome colours); falls back to `.menu-actions`; silent when no anchor exists.
- The sheet shows Today and the six days before, each with the biome badge and a localized date
  (`Intl.DateTimeFormat`, NL/FR/DE/EN). A tile starts that island through `ctx.startCustomLevel`.
- In the game the HUD reads "ISLAND OF THE DAY" and the date (the campaign name tables have no entry for it).
- A win replaces the star row by a **day stamp** card (badge with a check). "Played" marks are **in memory only**
  (per session, per progress band): no new save field, nothing to migrate, nothing to lose.
- Loss: the normal kind lose screen, including "easier try" and the play-time rest logic; "Other days" replaces the
  campaign map button.

## `main.js` seam

`let dailyLevel`, `activeLevel()`, `startLevel(index, custom)`; `finishBattle` skips `beaten`/`unlocked`/`stars`/skill
when `dailyLevel` is set; restart/easier-try pass `dailyLevel` so a retry replays the same day. Guarded by
`tests/daily.test.js` (source assertions + pure tests).

## Risks and open points

- A re-roll changes an island for a (day, band) after the table is regenerated: acceptable, but never regenerate
  silently during a release (island of today could change for installed apps).
- Band-dependent layouts: biome, family order and variant are shared, but the generator tier (enemy colours, second
  start) changes between bands, so two children at different progress may see different roads on the same date.
- Bots are not children: >= 3 of 6 profiles winning is a floor, not a fun guarantee. Needs real playtests (R10).
- 8 mirror/rotation transforms limit raw layout variety; biome + family + troop numbers carry most of the day-to-day
  difference.
- Dates after 2030 are unverified by the oracle.

## Update 2026-12-21: neutrals first

Players reported that the island of the day started them right next to the
computer. Cause: the campaign generator (chapters 3–6) links every player start
straight to the enemy and puts all neutral forts behind it (the "enemy
backbone"); the daily island reused it. Measured on 540 daily islands: the
enemy was always one road away and half the time it was the only road.

Fix (daily only, campaign levels unchanged so the 200-level audit stands):
`buildExtraLevel(seed, { neutralsFirst: true })` puts the neutral reserve in
the middle column and the computer on the far side; the player and every enemy
link to their nearest reserve fort; against two colours the player gets a home
side second start. Enemies are now 3–4 roads away. Budgets were retuned (bands
4–6 +10/−3 troops, slower cadence; band 6 capped at two colours) and the bot
oracle re-baked `daily-salts.js` for 2026–2030 (10,956 pairs, 21% re-rolled,
all pass ≥3 profiles incl. a slow one). `tests/daily.test.js` guards the
start distance.

## Update 2026-12-27: a smarter opponent from band 3

The look-ahead opponent ([smarter-opponent.md](smarter-opponent.md)) plays the island of the day for a child who has
reached island 41 and is doing fine. The oracle now asks for a pass against both opponents, and `daily-salts.js` was
re-baked for 2026–2030 (10,956 pairs, 31% re-rolled; before this change 21%).
