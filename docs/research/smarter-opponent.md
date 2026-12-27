# A smarter opponent that plays to win

Part of the [research index](../research.md). Follows [ai-dynamics.md](ai-dynamics.md), which describes the opponent
that is live. Measured on 2026-12-27 on commit `c0e02a5`. Status: **researched and tried, not built yet**.
Chosen by the owner on 2026-12-27: the opponent **grows along with the child** (islands 1-40 and "Relaxed" stay as they
are, after that smarter, with more mistakes for beginners).
The trial code is in [`docs/reference/smarter-opponent/`](../reference/smarter-opponent/); the game does not use it.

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

### E3. Start positions (separate, only when the owner wants it)
On the 60 islands of section 1 no opponent can make a game of it. Five extra enemy troops in chapter 3 made the games
about one and a half to two times as long (20-29 s became 25-64 s) and the bots still won all of them. In chapter 7 the same five were far too many (15-90% won), so
each chapter needs its own number. Weaker neutral forts next to the enemy did little in chapter 3.

## 6. Do it again
```bash
cd docs/reference/smarter-opponent
node duel.mjs 41 120                        # old against new, both seats
node children.mjs old 41 200 30 auto 1 every=3
node children.mjs new 41 200 30 auto 1 every=3
node children.mjs new 41 200 30 auto 1 every=6 wait=25   # a child that looks around first
```
