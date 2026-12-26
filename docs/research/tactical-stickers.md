# Tactical stickers — Pip's album v2 (R8, reworked)

Status: shipped (`src/core/sticker-feats.js`, `src/ui/features/album*.js`, `store.stickers`, oracle `tools/sticker-rates.mjs`).

## Why the rework
Owner feedback: stickers must not be a prize for merely beating an island, but a *tactical* reward, with dogs among them.
v1 gave one deterministic sticker per won island (200). v2 gives **28 stickers, one per clever moment** in a battle.
Old saves are **not** converted: `store.stickers` starts empty (beaten islands never become stickers).

## Healthy achievement design (what we kept, and why)
- **Informational, not controlling.** Reward effects depend on framing: tangible, performance-contingent rewards can undermine
  intrinsic motivation, more so for children, in the Deci–Koestner–Ryan meta-analysis [R1] (contested by Cameron & Pierce; see [R1] discussion).
  Badges read as *informational feedback* ("you did something clever") support competence; badges felt as controlling or forced do not [R2][R3].
  So: no quotas, no "collect all" pressure, no timers/streaks/daily bonuses, no loss, no randomness, no ranking.
- **Competence feedback tied to skill moments**, not to finishing. A sticker says *what* you did (icon + one sentence); finishing an island earns none.
- **Autonomy.** Nothing is required for progress; stickers never gate levels or stars. The notice in battle is calm, never blocks a tap, fade-only in calm motion.
- **Pre-readers.** Every locked sticker shows a small emoji recipe (🌉➡️🏰) plus a very short sentence; read-aloud is available through the existing line reader on the result card text.
- **Honest limits.** Evidence for 7-year-olds specifically is thin; most badge studies are university or online-learning contexts [R2]. Treat as design intent until playtests (R10).

## The 28 feats (pure tracker, no DOM)
`createStickerTracker(game, onFeat)` subscribes to the simulation events (`capture`, `send`, `stream`, `clash`, `tierUp`, `aiIntent`, `win`)
and `tick(game)` looks at the board at most every 0.1 simulated seconds. It uses only `game.time` (deterministic, no randomness).
Each feat fires once per battle; `store.stickers[feat]` counts how many battles (shown as ★N, never as pressure). First time = a flying sticker + the result list; repeats count silently.

Pages: **First steps** (first, tier2, clash, juggler, helper, neutralSweep, kingdom) · **Roads and sky** (bridge, tunnel, balloon, takeBalloon, explorer) ·
**Clever attacks** (twin, chain, double, pincer, justEnough, snipe, giant, rainbow) · **Brave defence** (rescue, hold, tier3, stopBig, lastFort) ·
**Winning well** (quickWin, flawless, comebackWin).

Definitions (thresholds in `THRESHOLDS`): first = first capture; tier2/tier3 = a fort reaches tier 2/3 *after the player has opened a stream* (idle waiting earns nothing);
clash = your troops meet enemy troops mid-road; juggler = 3 own streams open; helper = send troops to an own fort (<12 troops) that enemy troops are marching on;
neutralSweep = 3 neutral forts; kingdom = 5 forts at once (after a capture); bridge/tunnel/balloon = capture whose troops travelled that medium; takeBalloon = capture a balloon fort;
explorer = bridge + tunnel + air used in one battle; twin = 2 captures within 3 s; chain = 3 within 12 s; double = ≥2 own streams into the captured fort;
pincer = double with two sources on opposite sides (angle ≥ ~100°); justEnough = fort whose garrison peaked ≥8 in the last 8 s falls with ≤2 troops left and ≤2 of yours still marching in;
snipe = enemy fort with garrison ≤8 that was still sending troops out through its own stream; giant = enemy fort that held ≥12 within the last 8 s;
rainbow = forts of 2 different enemy colours; rescue = retake an own fort within 10 s of losing it; hold = 5 clashes within 10 s; stopBig = an announced AI attack (`aiIntent` gathering at your fort)
is launched and your fort is still yours 14 s later (called-off attacks give nothing); lastFort = your only fort (you had ≥2) is attacked and still yours after 15 s;
flawless = win, no fort lost, ≥3 captures; quickWin = win ≤75 s with ≥3 captures; comebackWin = win after falling below an enemy's fort count (after a first capture).
*Adaptation:* "clash winner" was dropped: every stream troop is a 1-troop group, so clashes always cancel 1:1 — there is no winner. `hold` (5 clashes in 10 s) replaces it.

## Art
`album-art.js`: procedural SVG, no image files. 11 soft-toy animals + 8 dog breeds (corgi, dalmatian, beagle, poodle, collie, dachshund, pug, husky); 14 of 28 stickers are dogs.
Each feat has its own prop/pose (flag, bridge, balloon, crown, shield, trophy, stopwatch …); frame shape + colour by page. Locked = grey silhouette of the animal, dashed frame, emoji recipe.

## Where it shows
In battle (`album-flight.js`): the sticker alone, 52 px, appears above the fort (`ctx.fortScreen`) and flies into a book that shows in the top corner for about 2.5 s; one at a time, queue for the rest, `pointer-events: none`. Calm motion: no flight, it fades in on the book. A screen reader still hears which sticker it is. When the last fort falls, whatever is under way goes and the forts cheer one by one (`render/board/cheer.js`); the card shows the stickers. Result screen: "New stickers!" row, tap opens the album on that sticker.
Menu: existing album button. Reset progress clears `stickers`; export/import include it.

*Changed after a review of touch and pace (finding "notices wait").* Until then a new sticker was a card with words next to the fort, 3.2 s long. In the first battle five came within 25 seconds, each across the top of the island where the fighting was, so the reward got in the way.

## Bot oracle (`node tools/sticker-rates.mjs [stride] [profiles]`)
All 200 islands × 6 profiles (rush, aggressive, defensive, careful, kid, casual) = 1200 runs; 28/28 feats earned by at least one bot. Per-feat share of runs:

| Feat | Runs earned (of 1200) | % | Notes |
|---|---|---|---|
| `first` | 1192 | 99.3 | |
| `tier2` | 888 | 74.0 | |
| `clash` | 410 | 34.2 | |
| `juggler` | 641 | 53.4 | |
| `helper` | 456 | 38.0 | |
| `neutralSweep` | 97 | 8.1 | |
| `kingdom` | 295 | 24.6 | |
| `bridge` | 41 | 3.4 | |
| `tunnel` | 112 | 9.3 | |
| `balloon` | 5 | 0.4 | |
| `takeBalloon` | 137 | 11.4 | |
| `explorer` | 4 | 0.3 | |
| `twin` | 115 | 9.6 | |
| `chain` | 93 | 7.8 | |
| `double` | 486 | 40.5 | |
| `pincer` | 130 | 10.8 | |
| `justEnough` | 80 | 6.7 | |
| `snipe` | 46 | 3.8 | |
| `giant` | 76 | 6.3 | |
| `rainbow` | 548 | 45.7 | |
| `rescue` | 62 | 5.2 | |
| `hold` | 237 | 19.8 | |
| `tier3` | 305 | 25.4 | |
| `stopBig` | 13 | 1.1 | |
| `lastFort` | 15 | 1.3 | |
| `quickWin` | 497 | 41.4 | |
| `flawless` | 576 | 48.0 | |
| `comebackWin` | 26 | 2.2 | |

Rare (<2 %): balloon, explorer (need balloon-fort levels 161–200 and a bot that drops by air), stopBig, lastFort, comebackWin (≈2 %). Intended: they are the "clever" tail; a child can aim for them
(icons say how). Bots are not children: bridge (3 %) is low because bots rarely choose the bridge road; humans following the icon will.

## Sources
- [R1] Deci, Koestner & Ryan (1999), meta-analysis of extrinsic rewards and intrinsic motivation: https://pubmed.ncbi.nlm.nih.gov/10589297/ (full text: https://home.ubalt.edu/ntygmitc/642/Articles%20syllabus/Deci%20Koestner%20Ryan%20meta%20IM%20psy%20bull%2099.pdf); critique Cameron & Pierce: https://journals.sagepub.com/doi/10.3102/00346543071001001
- [R2] Abramovich, Schunn & Higashi, badges and motivation: https://www.cmu.edu/roboticsacademy/PDFs/Research/Abramovich-Schunn-Higashi_Badges.pdf
- [R3] Gamification and self-determination theory (informational vs controlling): https://educationaltechnologyjournal.springeropen.com/track/pdf/10.1186/s41239-018-0107-0
- [R4] Livingstone & Pothong, Playful by Design (no manipulative reward loops): https://eprints.whiterose.ac.uk/217704/1/Playful_by_Design_Embedding_Children_s_Rights_into_the_Digital_World..pdf
Read as search summaries/abstracts, not full papers.
