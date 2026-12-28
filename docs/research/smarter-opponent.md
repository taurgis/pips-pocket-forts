# A smarter opponent that plays to win

Part of the [research index](../research.md). Follows [ai-dynamics.md](ai-dynamics.md), which describes the opponent
that was there before. Researched and measured on 2026-12-27 on commit `c0e02a5`. Status: **E1, E2 and E3 are built and on**
(sections 6 and 7); section 8 made it sharper for a child who keeps winning, section 9 switched it on from island 11, section 10 made it quicker.
Chosen by the owner on 2026-12-27: the opponent **grows along with the child** (islands 1-40 and "Relaxed" stay as they
are, after that smarter, with more mistakes for beginners; section 9 moved that start to island 11).
Sections 1-5 are the research and the plan as written before building. The trial code of that time is in
[`docs/reference/smarter-opponent/`](../reference/smarter-opponent/); the game does not use it.

## 1. What is wrong with the opponent now

It scores each target with a sum of bonuses and penalties (prize, cost, time, risk). It never checks what happens to
the whole island after the move.

| Finding | Measured |
| --- | --- |
| The bot players nearly always win | 95.0% at skill 30, 94.7% at 60, 96.9% at 90 (every third island of 41-200, six bots, 318 games each) |
| **The setting "Tactician" is not stronger** | skill 90 loses slightly more often than skill 30 |
| It dithers | at skill 90 it opens a line and stops it within 4 s 3.7 times a game |
| It spends its only fort on a neutral one while the player is next door | seen in the traces, for example island 185: opens and stops the same line three times, then loses in 22 s |

One thing is **not** the opponent's fault. On 60 of the 160 islands after island 40 it has a single fort, on a road next
to the player, usually with fewer troops (chapters 3 and 7: 18 of 20 islands each). Chapter 3 is over in about 25 s with
the old and the new opponent. See package E3.

## 2. What others do

| Source | What we take from it |
| --- | --- |
| [Planet Wars post-mortem](https://quotenil.com/planet-wars-post-mortem.html), by the winner of the Google AI Challenge 2010. Planet Wars is the closest relative of this game: forts that grow, troops that travel, last one standing wins. | Play each plan forward and score the *position* that results, not the move. A few sensible plans (steps per target) are enough, looking one move ahead. Feed the front line. |
| [Planet Wars 2010 and followup](https://satirist.org/ai/planetwars/) | Weak bots ignored the reply of the other side, sent everything away and were crushed. Deeper search is not always better. Test every change in many games. |
| [Portfolio Greedy Search](https://www.cs.mun.ca/~dchurchill/publications/pdf/combat13.pdf) (Churchill and Buro) | Choose between a small set of sensible scripts, value them by playing the game out, improve one part at a time. Made for a budget of 40 ms. |
| [Fast Planet Wars variants](https://arxiv.org/pdf/1806.08544) (Lucas) | Planning with a fast copy of the game works for this kind of game. Its best agent used about 4,000 game ticks a move; ours needs about 2,000. |
| [Intelligent mistakes](https://www.gamedeveloper.com/programming/intelligent-mistakes-how-to-incorporate-stupidity-into-your-ai-code) | Make an opponent weaker with mistakes a person would make, not with random ones. |

Not chosen: a trained neural network (large, impossible to explain, has to be trained again after each rule change),
tree search (dearer, and the sources above gained little from depth), more bonuses in the current score (it cannot see
the consequence of a move, whatever the weights).

## 3. The approach: try it in your head first

At each think the opponent
1. lists the sensible plans: carry on, stop lines, attack a fort with its 1, 2 or 3 strongest neighbours, now or after
   saving up for 5 s, help an own fort;
2. plays each one 20 s forward on a copy of the island **with the real rules** (`step`);
3. does that twice: once with everybody carrying on, once with a player who strikes back at the weakest fort. The second
   counts for half when player troops are on their way, and hardly (5%) while the player is quiet. That makes it expand
   while it can and stay home when it must;
4. scores the island that results: forts (35 each) and troops, own minus the player's, and a large bonus or penalty for
   having won or being out;
5. takes the best plan, then looks for a second one that goes with it.

It still only calls `toggleStream`, sees only what is on the board and gets no extra troops. It announces attacks on the
player 1.5 s ahead, like the current one.

**Weaker, but believable:** at a lower skill it sometimes takes another plan that also looked good (`slip`), and thinks
more slowly. It never makes a senseless move.

## 4. Measured

**Duels, old against new.** 94 islands with one enemy colour, each played from both seats, equal rules, both at skill 90,
at most 180 s. New won 82 games, old 52, the rest were undecided. The new one won 12 islands from both seats, the old one none.

**Against the six bot players** (every third island of 41-200, 318 games per cell):

| Skill of the child | Bots win, now | Bots win, new | Line stopped again within 4 s, now | New |
| --- | --- | --- | --- | --- |
| 30 (start) | 95.0% | 91.2% | 2.2 a game | 1.6 |
| 60 | 94.7% | 87.4% | 3.0 | 2.2 |
| 90 (Tactician) | 96.9% | 84.3% | 3.7 | 1.9 |

At 318 games a cell can be off by about 3 points. The settings were tuned on part of the same islands.

- **Islands 1-40 must keep the current opponent.** With the new one the `casual` bot won only about half its games there at
  skill 60 (13 games), and the games took clearly longer.
- **"Relaxed" must keep it too.** At skill 20 the new one still let the bots win only 87.7%.
- Leaving out the player who strikes back made it reckless: in an early version it lost 64 duel games instead of 11.
- Spreading the thinking over game steps costs no strength (85.5% against 87.4%, within the noise).
- Steps of 0.2 s instead of 0.1 s in the play-out: same strength (88.4%), a third less work. Looking 16 s ahead: also
  close (82.7%).
- Games of 5 minutes without an end appear in chapter 7 at skill 60 and 90, nearly only with the bots `defensive` and
  `careful`. Those bots stop their own attack as soon as they are attacked, which never ends on an island with one road.
  Giving up a line after 10, 15 or 25 s, or taking more risk after 30 or 45 s, did not change it.

**Cost.** About 0.3 ms per play-out on the test machine, 11 per think, 74 at most. With the rule of thumb of
`ai-dynamics.md` (an iPad Air 2 is ten times slower) a play-out takes about 3 ms there, so a whole think at once would
drop frames. One play-out per game step does not. **Not measured on a real iPad.**

What these numbers do not say: bots are not children. Whether it feels smarter and stays fun needs a child.

## 5. Build plan

### E1. The thinking, not switched on
- New `src/core/ai-lookahead.js` from `lookahead.mjs`, under 400 lines, no DOM, no `Math.random()`. Split the plans from
  the play-out if it grows.
- **One play-out per game step** (1/60 s) for all colours together. Take a copy of the island when a think starts, and
  apply the result when all plans are scored. Count in game steps, never in milliseconds: the same seed must replay the same.
- Before applying: drop a line whose source changed owner, and a plan whose target is already ours.
- Reuse one scratch island. Copying objects for each play-out feeds the garbage collector on an iPad Air 2. Use steps of 0.2 s.
- Attacks on the player go through the existing `scheduleIntent`, so the warning, the chips and the stickers keep working.
- `slip` uses the seeded `random(ai)`.
- Tests: same seed, same game; never more than one play-out per step; only `toggleStream` changes the game (troops and
  owners stay equal inside an AI step); takes a neutral fort while the player waits; does not empty a fort that is being
  attacked; helps a threatened fort in time; finishes off a player it can beat.

### E2. Switch it on
- One function decides which opponent plays: the new one from chapter 3 and from skill 25, otherwise the current one.
  So islands 1-40, "Relaxed", "easier try", the synthetic test islands without a chapter, and a child who has lost a few times in a row
  get the current one.
- The island of the day uses the chapter 3 generator for beginners too. Let its opponent depend on how far the child is
  in the campaign, not on `level.chapter`.
- With `t = skill / 100`: `slip = max(0, 0.6 - 0.65 t)`, `replyAfter = round(7 - 4 t)`. Thinking pace as now.
- Optional, only if it survives the measurement: let the personalities change `fortValue` (builder up) and `reply`
  (rusher down, turtle up).
- `npm run verify` must stay green, including "every island has a bot that wins". Never loosen a gate. When a test
  describes the old opponent on chapter 3 and later, check which behaviour is right before changing it.
- Aim: bots win 85-95% in chapters 3-9 at skill 30, no chapter below 65%, and skill 90 clearly harder than skill 30.
- The verifier plays more slowly with this opponent. If it takes over two minutes, spread the islands over worker threads.
- Play islands 45, 105, 145 and 185 yourself, at 375x667 and 1024x768. Look at the frame rate with the CPU slowed down.
- Update `ai-dynamics.md`, `architecture.md` (AI section) and this file.

### E3. Start positions (separate; the owner asked for it on 2026-12-27, built: section 7)
On the 60 islands of section 1 no opponent can make a game of it. Five extra enemy troops in chapter 3 made the games
about one and a half to two times as long (20-29 s became 25-64 s) and the bots still won all of them. In chapter 7 the same five were far too many (15-90% won), so
each chapter needs its own number. Weaker neutral forts next to the enemy did little in chapter 3.

## 6. What was built (2026-12-27)

| File | What it does |
| --- | --- |
| `src/core/ai-playout.js` | a scratch copy of the island and one play-out, scored |
| `src/core/ai-plans.js` | the plans of one colour and the choice between them |
| `src/core/ai-lookahead.js` | the opponent in the game: one play-out a game step, checks before acting, warns before an attack |
| `src/core/opponent.js` | which opponent plays: the new one from chapter 3 and skill 25, and not after two or more losses in a row (Auto). The island of the day asks how far the child is (island 41 reached) |

Differences with the plan:

- **Steps in the head are a hair over 0.2 s** (0.2000001). Five steps of exactly 0.2 leave a 1 s line timer a hair
  above zero, so every line in the head ran 20% slow.
- **Five islands (95, 99, 104, 108, 115) give the player two more troops.** With the new opponent they had fewer than
  two bots left that win without rushing, which the level tests do not allow. Islands 175, 179, 184, 188 and 195 are
  made from them and get the same. (E3 moved the start of 185, which then needs no extra troops any more; 197 keeps its three.)
- **Two challenges got a new re-roll** (islands 182 and 188): the bots could no longer meet them. All 180 are within
  reach of a bot again (`tools/verify-goals.mjs --seeds 2`).
- **The island of the day was re-baked.** A layout now has to pass against both opponents (`tools/daily-oracle.mjs`).
- The personalities do not change `fortValue` or `reply`.

**Against the six bot players**, the opponent as it is in the game (steps of 1/60 s), all of islands 41-200, 960 games per
cell:

| Skill of the child | Bots win, before | Bots win, now | Chosen on the card |
| --- | --- | --- | --- |
| 30 (start) | 97.6% | 89.9% | 91% |
| 60 | 95.9% | 89.0% | 87% |
| 90 (Tactician) | 96.1% | 85.9% | 84% |

Per chapter, now:

| Chapter | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Skill 30 | 100% | 95% | 95% | 84% | 89% | 89% | 89% | 78% |
| Skill 90 | 100% | 100% | 93% | 78% | 76% | 84% | 88% | 69% |
| Skill 30, the bot first looks around for 25 s | 100% | 100% | 99% | 71% | **48%** | 99% | 99% | 78% |

- The aim for skill 30 holds: no chapter below 65%. Chapter 10 is under the hoped-for 85%, and chapter 3 is still
  too easy (E3 changed that, section 7).
- **A slow child had a hard time in chapter 7** (until E3): there the computer starts next door and has time to come over. The same
  bots won 86% of chapter 7 against the old opponent. After two losses in a row (Auto) the old opponent is back.
- "Tactician" is only a little harder than skill 30. The plan hoped for a clearer step.
- Games without an end after the bots' time limit appear in chapter 7 at skill 90 (29 of 120), nearly only with the
  bots `defensive` and `careful`.
- A line is stopped again within 4 s 1.4-1.7 times a game (before 1.7-3.3).
- A colour's think lasts 0.17 s of game time, at most about 1.2 s. It costs 0.01 ms a game step on average on the
  test machine; the worst step was 25-50 ms (start-up of the JavaScript engine included). **Not measured on a real
  iPad, and not played by a child.**
- In the browser with the processor slowed six times, 99% of game steps (rules and opponent, 2400 steps on each of
  islands 45, 105, 145, 185 and 200) took at most 3.1 ms, and the worst 14 ms, the same worst case as with the old
  opponent.

## 7. E3: the start positions (2026-12-27)

On the islands of chapters 3, 6, 7 and 10 where the computer has a single fort next door to the player, that fort now
swaps places with the nearest grey fort two roads away (`src/levels/start-places.js`). Roads and places stay the same,
so there is one grey fort of 3 troops in between. 59 of the 60 islands; 197 stays as it was. (197 was moved after all on 2026-12-28, section 11.)

| Chapter | Computer's fort | Player's first fort |
| --- | --- | --- |
| 3 | -5 | +15 |
| 6 | -5 | +14 |
| 7 | -3 | +21 |
| 10 | -10 | up to 27 |

The computer keeps at least 8 troops (10 in the `defense` style), as the level rules ask. Islands 49 and 52 give the
player two more: without that, fewer than two bots won without rushing.

**The old iPad's drawing budget** (40 draw calls on the low tier, `tests/biome-integration.test.js`) shaped chapter 10. A
fort with 28 troops or more wears its third upgrade, which costs a few draw calls. So in chapter 10 the player starts with
27, and the computer is weaker instead. Island 197 would then hardly be won, so it keeps its computer next door and three
extra troops. In chapters 3, 6 and 7 the player does start with an upgraded fort: 11 islands now draw 41-45 calls at the
start (2 did before). During a battle 50 islands went over 40 already once the player's fort had grown, up to 47, so the
heaviest moment is not heavier. Not measured on a real iPad.

**What was tried first** (bot players on the 60 islands):

- Only more troops for the computer: chapter 3 got longer and stayed a walkover, chapter 7 became far too hard.
- The computer as far away as possible, the grey forts first, or a second fort behind it: games without an end, or far
  too hard.
- The swap with the old troop numbers: much too hard. The player needs a clearly bigger start, because the grey fort in
  between costs troops and the computer now has a back.

**Measured with E1 to E3 together**, all of islands 41-200, 960 games per cell:

| Skill of the child | Bots win, before all this | With E1-E2 | With E1-E3 | Chosen on the card |
| --- | --- | --- | --- | --- |
| 30 (start) | 97.6% | 89.9% | 89.6% | 91% |
| 60 | 95.9% | 89.0% | 86.8% | 87% |
| 90 (Tactician) | 96.1% | 85.9% | 86.8% | 84% |
| 30, the bot first looks around for 25 s | 96.8% | 86.9% | 92.1% | |

| Chapter | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Skill 30 | 94% | 95% | 95% | 85% | 95% | 89% | 89% | 74% |
| Skill 90 | 100% | 100% | 93% | 80% | 82% | 84% | 88% | 68% |
| Skill 30, looks around first | 99% | 100% | 99% | 84% | 70% | 99% | 99% | 86% |

- A slow child is much better off: chapter 7 went from 48% to 70%, chapter 6 from 71% to 84%.
- Games without an end are gone from chapter 7 at skill 30, and nearly from chapter 10 (3 of 120, before 19).
- "Tactician" is not harder than skill 60.
- One slow bot (`kid`) at exactly skill 60 loses nearly all of chapter 3, and wins all of it at skill 45 and 75. It
  looks like the bot's fixed rhythm falling in step with the computer's; worth watching with a child.
- The challenges of many of these islands changed kind (more "rescue", fewer "no loss"), because the layout decides
  what can be asked. Medals that were earned stay.

## 8. Sharper for a child who keeps winning (2026-12-27)

The owner: the win rate may be lower, as long as it is not too frustrating for children. Who keeps winning reaches skill
60 by island 41 (the cap of the first two chapters) and goes on to 90 and more, so that is where it counts.

**What the research says**, as far as it goes: in an online maths game (ages about 9-14) easier play held children
longer ([Lomas et al. 2013](https://www.stat.cmu.edu/~brian/463-663/project-part-one/Optimizing%20Challenge.pdf)); children of
5-10 setting up a game "for fun" mostly chose it harder than "to win"
([Chu et al. 2025](https://alisongopnik.com/Papers_Alison/Chu%20et%20al%20Fun%20isnt%20easy.pdf)). Neither gives a win
rate for a seven-year-old, so the step is small.

**What changed.** Above skill 45 the opponent also judges better, in full at skill 90 (`mindFor` in `ai-lookahead.js`):
the play-out against a player who strikes back counts 0.7 instead of 0.5 (0.3 instead of 0.05 while the player is
quiet), and other computer colours doing well bother it less (0.25 instead of 0.5). Fewer slips, faster thinking and
looking further made little difference, or hit a slow child hardest.

**Kept gentle:** up to skill 45 nothing changed, so a first visit, "Relaxed" and the island of the day's check are as they
were; after two losses in a row (Auto) the old opponent is back. On the master islands 138 and 195 no bot, or hardly one,
could still win at "Tactician": the computer starts there with two troops less, and on 195 the player with two more.

Bot players, all of islands 41-200:

| Skill of the child | Before | Now | A bot that looks around first: before | Now |
| --- | --- | --- | --- | --- |
| 30 (start) | 90% | 90% | 92% | 92% |
| 60 | 87% | 83% | 90% | 85% |
| 75 | 89% | 85% | | |
| 90 (Tactician) | 87% | 81% | 87% | 86% |

| Chapter, skill 90 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Before | 100% | 100% | 93% | 80% | 82% | 84% | 88% | 68% |
| Now | 100% | 90% | 86% | 83% | 68% | 81% | 87% | 58% |

- Chapter 10 is the sharpest: a bot loses four games in ten there at "Tactician".
- Every campaign island still has a bot that wins at skill 90. At skill 60 one island (108) has none with its usual seed,
  and several with other seeds.
- Going further is possible (about 73%), but then chapter 10 drops under half.

## 9. A computer that does something on the early islands (2026-12-28)

The owner asked whether the computer gets too few troops on the earlier islands to do anything. Measured with the six
bot players, three seeds each, the skill of a child who keeps winning (30, rising to 60):

- On islands 1-40 the computer started with about 8 troops a fort, against 56 for the child. It attacked the player in
  only 8-31% of games and took a fort in 0-13%. No bot ever lost on islands 1-20.
- **More troops alone did little**: with the old computer, +8 a fort gave attacks in 10-38% of games, and mostly made
  games longer. **The look-ahead computer** with the same troops attacked in 89-98%.
- From island 41 it was already on and attacked in 90-100% of games. More troops there make it too hard at once: with 1
  or 2 more, a slow bot loses many islands. So chapter 3 stays as it is.

**What changed** (`src/levels/early-islands.js`): islands 11-40 get the look-ahead computer and a few more troops, at
most 6 a fort up to island 20 and 8 after it, chosen island by island: each had to keep at least 15 of 18 bot games (or
as many as before), two bots that win without rushing on every seed, and no much longer games. On islands 28, 29, 32,
34, 36, 37 and 40 the look-ahead computer made games drag or too hard, so they stay as they were. Islands 1-10 teach the
game and stay as they were. This replaces the earlier choice to leave islands 1-40 alone.

| Islands (skill 30) | Attacks on the player a game: before | Now | Bots win: before | Now | Slow bots win: before | Now |
| --- | --- | --- | --- | --- | --- | --- |
| 11-20 | 0.4 | 2.8 | 98% | 96% | 95% | 87% |
| 21-30 | 0.4 | 1.8 | 98% | 97% | 93% | 90% |
| 31-40 | 0.5 | 2.1 | 93% | 92% | 88% | 83% |

With the skill of a child who keeps winning (45 to 60) bots win 96%, 93% and 82% of these three bands (before: 100%,
96%, 84%).

- "Relaxed" and a child who lost twice in a row keep the old computer. The extra troops belong to the island, so they
  get those too.
- **Not checked:** a real child or iPad. Bots react faster and never get bored.

## 10. About 30% more challenge: a quicker computer (2026-12-28)

The owner: it may be 30% more challenging. Tried on every second island from 11, with the six bot players:

| Tried | What happened |
| --- | --- |
| Fewer slips | almost nothing: above skill 60 it hardly slips |
| Forts regrow 15% or 30% faster | far too hard: bots won 40-83% |
| 30% more troops at the start | too hard on the late islands (55% won), and early games dragged |
| **Thinking and acting 30% more often** | the mildest: more forts change hands, bots still mostly win |

So the look-ahead computer now thinks and acts 1.3 times as often (`PACE` in `ai-lookahead.js`). The warning before an
attack is as long as before. The old computer (islands 1-10 and a few up to 40, "Relaxed", after two losses in a row)
and the island of the day, whose layouts were checked at the old pace, are unchanged.

Bot players on all of islands 11-200, the skill of a child who keeps winning, one game per bot and island:

| Islands | Bots win: before | Now | Slow bots win: before | Now | Forts a bot loses a game: before | Now |
| --- | --- | --- | --- | --- | --- | --- |
| 11-40 | 91% | 90% | 77% | 78% | 0.18 | 0.26 |
| 41-120 | 92% | 87% | 88% | 75% | 0.20 | 0.34 |
| 121-200 | 76% | 70% | 68% | 68% | 0.58 | 0.59 |

Over all of them the bots fail to win about 30% more often (15% of games before, 20% now).

To keep every island winnable, also at "Tactician": island 115 gives the player two more troops than before (and so
does the master island made from it), islands 140 and 165 the player two more and the computer two less, and on island
187 the grey fort in between holds 5.

**Not checked:** a real child or iPad.

## 11. Nobody starts next to a lone computer fort (2026-12-28)

The owner: on island 17 you start next to the enemy. It had been so since the island was made; it started to matter when
the computer got the look-ahead and more troops there (sections 9 and 10).

**Measured on all 200 islands** (a road from a player's first fort to a computer fort):

- **One computer fort:** only islands 17 and 197. Both are changed.
- **Two or more computer colours:** 100 islands, all with a second player fort that is given a road to the computer on
  purpose (`addMultiEnemyRoutes` in `extra-generator.js`, two fronts). They stay (section 12: a calm start there). On them the computer first attacks
  after about 6 s (87% of games within 10 s), on the other islands from 41 after about 18 s.
- **Island of the day:** never (two years of dates, all progress bands).

**What changed.** On both islands the computer's fort swaps places with a grey fort further along. Roads and places stay
the same.

- **17** (`catalog.js`): the computer trades places with the next grey fort along the ring. Same troops.
- **197** (`start-places.js`): the same swap as on 59 other islands, with 16 troops in the grey fort between. With 3, as
  elsewhere, hardly a bot wins: the computer has every fort behind it.

Bot players, six seeds; "waits" is a child that looks around for 25 s first:

| Island | Skill | Bots win: before | Now | Slow bots win: before | Now | First attack: before | Now |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 17 | 30 | 94% | 100% | 83% | 100% | 19 s | 32 s |
| 17 | 60 | 92% | 94% | 75% | 83% | 21 s | 45 s |
| 17 | 90 | 97% | 100% | 92% | 100% | 36 s | 36 s |
| 17 | 30, waits | 100% | 100% | 100% | 100% | 25 s | 39 s |
| 197 | 30 | 89% | 72% | 100% | 75% | 9 s | 47 s |
| 197 | 60 | 89% | 75% | 100% | 67% | 5 s | 31 s |
| 197 | 90 | 67% | 67% | 100% | 50% | 5 s | 39 s |
| 197 | 30, waits | 61% | 97% | 58% | 92% | 16 s | 59 s |

Games on 17 last about half as long again. On 197 a slow child who starts at once has a harder time, and one who looks
first a much easier one.

`tests/start-places.test.js` now holds it for every island and for the island of the day: next door only with two player
forts against two or more computer colours, and never before island 55.

**Not checked:** a real child or iPad.

## 12. A calm start next door (2026-12-28)

On the 100 two-front islands the computer attacked about 6 s into the battle. The owner chose that it waits 12 s there.

**What was built** (`src/core/next-door.js`): with two or more computer colours, where a road leads from a player's fort to a computer fort at the start,
neither computer attacks the player for 12 s. It still takes grey forts and fights other computer colours.

**What was tried first:** the computer doing nothing at all for 12 s. Its forts grew instead of spending troops, and on
some islands with three colours fewer than two bot players could still win, so the level tests failed.

Bot players, three seeds, all 100 islands:

| Colours | Skill | Bots win: before | Now | Slow bots win: before | Now | First attack: before | Now |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2 (78 islands) | 30 | 93% | 96% | 93% | 94% | 7 s | 17 s |
| 2 | 60 | 92% | 96% | 89% | 94% | 5 s | 16 s |
| 2 | 90 | 88% | 92% | 80% | 89% | 5 s | 16 s |
| 3 (22 islands) | 30 | 65% | 79% | 49% | 67% | 6 s | 17 s |
| 3 | 60 | 50% | 70% | 32% | 58% | 5 s | 16 s |
| 3 | 90 | 47% | 71% | 38% | 59% | 6 s | 16 s |

**The islands with three colours are now clearly easier.** More troops for their computers did not bring it back: two
more a fort still left 65-71%, and broke a fairness gate on a holdout generator seed. Nothing was tuned. All 200 islands
have a bot that wins, and every challenge goal is still within reach (`tools/verify-goals.mjs --seeds 2`).

**Not checked:** a real child or iPad.

## 13. Do it again
```bash
cd docs/reference/smarter-opponent
node built.mjs old 41 200 30               # the opponent that was there before
node built.mjs new 41 200 30               # the one in the game
node built.mjs new 41 200 30 wait=25       # a child that looks around first
# the trial code of the research:
node duel.mjs 41 120                        # old against new, both seats
node children.mjs old 41 200 30 auto 1 every=3
node children.mjs new 41 200 30 auto 1 every=3
node children.mjs new 41 200 30 auto 1 every=6 wait=25   # a child that looks around first
```
