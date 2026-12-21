# What makes games fun?
## Evidence and design implications for Pip’s Pocket Forts

**Research snapshot:** 2026-12-20  
**Audience:** general players, with a specific design target of 7-year-olds.

> **Evidence boundary:** None of the studies below tests Pip’s Pocket Forts, and direct causal evidence for this exact genre and age is limited. A finding about adults, older children, multiplayer games, mathematics, or puzzles is not automatically a finding about a 7-year-old playing this game. Numeric targets such as 2–4-minute levels, target sizes, and star rules are product choices unless a source explicitly states them.

## Part A — Sourced findings

Everything in this part is a theory statement, research result, usability observation, or regulatory finding attributed to the numbered sources. Source quality and access limits are listed at the end. This part does **not** contain our feature decisions.

### A1. Self-determination theory: autonomy, competence, and relatedness

- **Theory.** Self-Determination Theory (SDT) identifies three basic psychological needs: **autonomy** (volition and self-endorsed action, not simply independence), **competence** (feeling effective and capable), and **relatedness** (close connection, caring, and belonging). SDT proposes that supporting these needs fosters high-quality motivation and engagement, while thwarting them has functional costs. [S1]
- **Primary game research.** Ryan, Rigby, and Przybylski report four studies. In Studies 1–3, perceived in-game autonomy and competence were associated with enjoyment, game preferences, and pre-/post-play well-being measures; they were also related to intuitive controls and presence/immersion. In Study 4, a survey of an online multiplayer community, autonomy, competence, and relatedness each independently predicted enjoyment and future play. [S2]
- **Limits.** These results do not establish one causal recipe for every player. The paper’s games and samples are not a test of Pip’s Pocket Forts or of 7-year-olds using this control scheme. In particular, Study 4’s multiplayer survey does not prove that adding multiplayer to a single-player game will cause more enjoyment. [S2]

### A2. Flow, challenge–skill balance, clear goals, and immediate feedback

- **Theory and review.** Khoshnoud, Alvarez Igarzábal, and Wittmann describe flow as intense involvement, concentrated attention, and pleasure. Their review presents **challenge–skill balance, clear goals, and clear immediate feedback** as activity-related antecedents or preconditions in flow theory. In the flow-channel model, challenge far above skill is associated with frustration and challenge far below skill with boredom. [S3]
- **Important qualification.** The same review says balance is not a guarantee of flow; age, culture, domain, personality, and measurement method can moderate the relationship. Its abstract also reports inconsistent physiological and neural results, so there is no single validated biological “flow switch.” [S3]
- **Strong primary counterweight.** In a pre-registered experiment with **311 adults** (ages 18–56; mean 30.4), Cutting et al. used an AI opponent in a tactical game to produce easy, balanced, and hard difficulty–skill ratios. The manipulation worked without participants noticing it, yet the ratios had **no statistically significant impact on enjoyment or voluntary play-again engagement**. This is one adult game paradigm, not proof that challenge never matters; it shows that the assumed “Goldilocks” benefit can fail and that covert difficulty manipulation does not automatically improve fun. [S4]

### A3. Mastery and proximal progress

- **Primary child research.** Bandura and Schunk studied **40 children aged 7.3–10.1 years** who had deficits and disinterest in mathematics. Children receiving **proximal subgoals** developed more mathematical competence, self-efficacy, and intrinsic interest; the abstract reports no demonstrable effects for distal goals. Perceived self-efficacy was related to performance accuracy and intrinsic interest. [S6]
- **Limits.** This was a small mathematics-learning study, not a test of stars, levels, or a video game. It does not establish that any particular star system or progress display will increase fun. [S6]

### A4. Novelty and variety

- **Primary survey evidence.** Kosa and Uysal surveyed **390 online video-game players**. Regression analyses found novelty to be a distinct construct that uniquely predicted game concentration, satisfaction, and commitment beyond the other measured needs. The authors describe this as **initial support** for novelty as a candidate basic psychological need. [S7]
- **Limits.** This was cross-sectional, self-report evidence, not a causal test of adding variety, and it was not specific to 7-year-olds. Novelty is **not** an established fourth SDT need on the strength of this study alone. [S7]

### A5. Social play and relatedness

- **Theory.** SDT defines relatedness in terms of close personal relationships and belonging to groups, not merely the presence of other usernames or a chat channel. [S1]
- **Primary game evidence.** Study 4 of Ryan et al. found that relatedness, alongside autonomy and competence, independently predicted enjoyment and future play in an online multiplayer community. [S2]
- **Limits.** This is survey evidence from a multiplayer context. It does not show that every social feature is beneficial, that competition or leaderboards satisfy relatedness, or that an AI mascot is equivalent to human connection. [S2]

### A6. Fairness, trust, and dynamic difficulty adjustment (DDA)

- **Review and case study.** Fisher and Kulshreshth review performance-based, emotion-based, and hybrid DDA. Their custom first-person-shooter case study compared five difficulty strategies: difficulty and perceived stress varied, while engagement, excitement, and enjoyment remained consistent. The chapter’s abstract highlights **transparency**, the risk of **undermining player competence**, and motivations beyond challenge as limitations. [S5]
- **Limits.** Consistent enjoyment across strategies is not evidence that DDA increased enjoyment. The case study was a custom FPS, not a child-friendly strategy game; our claims are limited to the retrieved abstract and introduction. [S5]
- **Fairness evidence gap.** Cutting et al.’s covert AI manipulation produced no significant enjoyment or engagement difference [S4], and the DDA chapter warns about transparency and competence [S5]. The reviewed sources do **not** establish that hidden adaptation improves fun, nor that a particular “fair AI” implementation causes more fun or trust. [S4][S5]

### A7. Positive feedback, rewards, failure, and punishment

- **Primary child experiment.** Mabbe et al. randomly assigned **110 children** (mean age 10.71 years) to puzzle conditions crossing positive/negative normative feedback with autonomy-supportive/controlling communication. Positive normative feedback delivered in an autonomy-supportive way produced the most favorable motivational outcomes. Feedback valence and communication style independently affected experienced competence and autonomy, which helped explain interest and voluntary persistence. [S8]
- **Meta-analytic evidence.** Deci, Koestner, and Ryan’s meta-analysis of **128 experiments** found that engagement-, completion-, and performance-contingent rewards undermined free-choice intrinsic motivation on average, as did tangible and expected rewards overall. Positive verbal feedback instead enhanced free-choice behavior and self-reported interest. [S9]
- **Limits.** Mabbe et al. studied older children and puzzles, not 7-year-olds playing a video game or reading retry copy [S8]. The meta-analysis does not show that every reward, loss, consequence, or failure is uniformly harmful. Neither source directly tests punitive retry mechanics in games or monetization in Pip’s game [S8][S9].

### A8. Age-7 physical and cognitive usability observations

- **Motor development and controls.** NN/g reports usability testing in the US and China with children aged 3–12, using dyads for ages 6–8. It describes fine motor skill and motor coordination as still limited at ages 6–8. In its observations, large-target tapping, swiping, and simple touch dragging were easier than precise mouse/trackpad dragging; small targets and unforgiving, precise drag destinations caused problems. The article recommends large targets (its heuristic is at least **2 cm × 2 cm**) and allowing either dragging or tapping a destination. [S10]
- **Goals, instructions, and reading load.** In NN/g’s cognitive usability report, visual plus audio instructions helped 6-year-olds understand a game, while 7-year-olds were confused when a game showed controls but not how to win. In one session the browser blocked the audio, so children never heard the missing explanation. [S11]
- **Long text and narrow age bands.** Across three NN/g usability rounds totaling **125 children aged 3–12**, children skipped lengthy instructions in both the 2010 and 2018 studies. The authors recommend designing for narrow age bands and distinguishing pre-readers, beginning readers, and more skilled readers. [S12]
- **Limits.** These are practitioner usability observations and heuristics, not controlled estimates of a universal ability at exactly age 7. The 2 cm target is NN/g’s recommendation, not a research-derived law. [S10][S11][S12]
- **Session-length evidence gap.** **No reviewed source establishes an optimal session length, level duration, attention span, or success rate for 7-year-olds.** The effectiveness of short levels for this audience remains untested by these sources.

### A9. Manipulative monetization: regulatory context, not a fun finding

- The US Federal Trade Commission’s 2022 dark-patterns report describes design practices that can trick or manipulate consumers into purchases or data sharing; its examples and contexts include children’s apps, disguised ads, difficult cancellation, buried terms, and deceptive choices. [S13]
- **Limit.** This is consumer-protection evidence and regulatory context. It does not measure whether removing ads or purchases makes a game more fun. [S13]

---

## Part B — Our design recommendations for Pip’s Pocket Forts

**Everything in Part B is our recommendation, not a claim made by the sources.** Citations explain the rationale; they do not imply that the authors reviewed or endorsed these decisions. Each recommendation should be validated with our players.

### B1. Support autonomy and competence in the core loop

- **Autonomy:** let the child choose among unlocked levels, attack or sever a line, pause, replay a demonstration, request a hint, and change sound, read-aloud, and difficulty settings. Avoid forced streaks, unskippable tutorials, and pressure to continue. [S1][S2]
- **Competence:** keep troop counts huge, show ownership with shape/icon as well as color, and make every action’s result visible. Use hints and a gentle challenge ramp to create achievable mastery rather than constant winning. [S1][S2][S6]
- **Meaningful choice over decoration:** prioritize understandable strategies and visible consequences over currency, random rewards, or cosmetic grind.

### B2. Use forgiving one-finger controls and low reading load

- Provide **one-finger drag/swipe** from a player fort to a connected fort **and an equivalent tap alternative: tap the source, then tap the destination**. Support mouse drag and click-click on desktop.
- Retain the project’s large targets (minimum 64 px) and generous hit slop; validate them on real phones and tablets. Accept a drop anywhere within a forgiving target region, allow gesture cancellation without penalty, and require no multi-touch, double-tap, precise tunnel drag, or rapid response. NN/g’s 2 cm heuristic is a comparison point, not our universal specification. [S10]
- Make the core loop completable without reading: demonstrate the goal, use fort/owner icons and huge numerals, and keep any necessary words short. Do not rely on a paragraph of instructions. [S11][S12]
- Offer **optional local read-aloud** through a speaker button on Pip’s short lines, using an on-device voice. Never make audio the only way to understand the goal or feedback; test muted play, unavailable voices, and airplane mode. Do not use network TTS. [S11]

### B3. Use short levels, clear feedback, and visible proximal progress

- Treat the existing **2–4-minute level target** as a product hypothesis to playtest, not an evidence-based optimum. Give every level a natural ending, allow pause anywhere, and save progress locally; do not add real-world timers or streaks. No reviewed source justifies an exact minute target. [S3]
- Show one concrete goal before and during play: a red-fort icon, the number remaining, and the short line **“Capture all red forts”** with optional read-aloud. Show an ownership bar and visible troop counts so the child can connect actions with outcomes. [S3][S11]
- Respond immediately to input with a selection ring, line preview, troop movement, capture pulse, and optional sound/haptics. Invalid actions get a gentle explanation or hint, not a harsh buzzer or lost reward. Feedback should explain **what happened**, not merely say “good job.” [S3][S8]
- Make progress readable on a campaign map: completed, current, and newly unlocked levels are distinct. Use visible stars as **informational mastery feedback**: one star for completion and optional, pre-announced mastery goals for additional stars. Prefer proximal goals such as “capture the gray fort” or “keep a starting fort” over a distant score. [S6]
- Never remove earned stars, use random star drops, sell stars, or gate basic next-level progress behind optional mastery stars. Avoid countdown-based stars for this audience; they add pressure rather than readable mastery. These star rules are our design choice, not a finding of Bandura and Schunk. [S6][S9]

### B4. Make the gentle adaptive AI fair by construction—no stat cheats

- **Hard rule:** the AI and player obey identical visible regrowth, marching, combat, and capture rules. No hidden troop/health/regrowth bonuses, no mid-battle player nerfs, no covert rubber-banding, and no future information unavailable to the player. [S1][S4][S5]
- A gentle AI may change only its **decisions**—when to attack, reinforce, or sever—using the same visible board information and a human-like action cadence. Difficulty should primarily come from handcrafted maps, visible starting counts, and AI policy rather than altered statistics.
- Prefer adaptation **between levels**. After repeated losses, offer a hint or an easier visible level and let the child or adult choose. If in-level decision adaptation is used, document the policy in grown-up settings and provide a fixed-difficulty opt-out. Explain between-level changes with a short optional read-aloud line.
- Use local performance observations only; do not use camera, microphone, emotion recognition, or physiological sensing. Maintain replayable logs that audit resources and rule inputs so we can demonstrate that no stat cheat occurred. Test **perceived fairness separately from enjoyment**; the reviewed evidence does not guarantee that adaptation will improve either. [S4][S5]

### B5. Use encouraging, honest feedback and low-threat retry

- Celebrate specific outcomes: **“You captured every red fort!”** or **“You kept both starting forts!”** Pair a win with a brief star fill, capture animation, optional sound, and restrained confetti; honor mute and reduced-motion settings. [S8][S9]
- On a loss, keep the attempt low-threat and offer an immediate retry:
  - **“Good try! Let’s test another path.”** — `[Try again]`
  - After repeated losses: **“Want a hint or an easier fort?”** — `[Hint]` `[Easier level]`
- Do not use “You failed,” shame, a harsh failure buzzer, lost lives, removed stars, forced waits, or pay-to-retry. Failure can remain a useful strategy signal; our choice is to avoid punitive and controlling presentation for this audience, not to claim all failure is inherently unfun. [S8][S9]

### B6. Add variety without undermining mastery

- Use handcrafted map archetypes and introduce **one new map idea or mechanic at a time**, after the child can read the current situation. Alternate mastery levels with playful, lower-pressure variation rather than constant escalation. [S6][S7]
- Do not confuse novelty with loot-box randomness, endless currency, or disruptive variation. Because the novelty evidence is an online-player survey, test whether each new element actually helps our 7-year-olds understand, choose, and enjoy play. [S7]

### B7. Preserve offline single-player scope and reject manipulative monetization

- Keep the launch **offline after first load and single-player versus AI**, with local saves and no accounts, ads, in-app purchases, tracking, analytics, external links, remote configuration, or network read-aloud. Offline is our product/privacy choice, not a claim proven to be more fun. [S13]
- Reject paid currencies, loot boxes, disguised ads, false countdowns, confirmshaming, pay-to-skip, and other dark patterns. Also reject punitive retention mechanics such as daily streaks, fear of missing out, public leaderboards, and loss of earned progress. [S9][S13]
- **Acknowledge the relatedness trade-off:** offline single-player cannot fully address the social relatedness found in multiplayer research. Pip may guide and encourage, but we should not treat the fox as a substitute for human connection. Observe sibling or co-located play during testing; consider local pass-and-play only as a later, separately approved scope change, not a hidden network feature. [S1][S2]

### B8. Validate the recommendations with children, not just analytics

- With appropriate adult consent, observe 7-year-olds with varied reading and motor confidence. Measure whether they can state the goal, make a first valid action, recover from a miss, explain why they won or lost, and choose to retry. Record help requests and signs of frustration alongside enjoyment; do not rely on session length alone.
- Compare tap versus drag preference and fixed versus gentle AI **transparently**. Do not covertly manipulate children’s stats or difficulty. Include sibling pairs to learn about local social play without adding online features.
- Playtest the 2–4-minute target and natural stopping points; do not turn an assumed success rate or session duration into a research “law.” Ask separately about fun, competence, choice, and **“Was the game fair?”**
- Before release, verify airplane-mode play, muted and read-aloud modes, local save restoration, zero runtime network requests after first load, and replay logs showing identical AI/player rules and no removed stars.

---

## Sources and evidence/access notes

### S1 — SDT theory overview
Self-Determination Theory official site, [“Theory”](https://selfdeterminationtheory.org/theory/). Basic needs, intrinsic motivation, and social contexts. **Type:** theory overview; full page retrieved. The supplied legacy URL, `https://selfdeterminationtheory.org/SDT/theory`, returned 404 during this review; the current official URL above was used.

### S2 — Primary game SDT research (supplied source)
Ryan, R. M., Rigby, C. S., & Przybylski, A. (2006). “The Motivational Pull of Video Games: A Self-Determination Theory Approach.” *Motivation and Emotion, 30*(4), 347–363. [Springer page](https://link.springer.com/article/10.1007/s11031-006-9051-8), DOI `10.1007/s11031-006-9051-8`. **Type:** four primary studies. **Access:** abstract and bibliographic record reviewed; Springer blocked automated full-text access, so findings above are deliberately limited to the abstract.

### S3 — Flow review (supplied source)
Khoshnoud, S., Alvarez Igarzábal, F., & Wittmann, M. (2020). “Peripheral-physiological and neural correlates of the flow experience while playing video games: a comprehensive review.” *PeerJ, 8*, e10520. [PMC full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC7751419/), DOI `10.7717/peerj.10520`. **Type:** comprehensive review; abstract, introduction, and retrieved results sections used.

### S4 — Pre-registered primary difficulty experiment
Cutting, J., Deterding, S., Demediuk, S., & Sephton, N. (2023). “Difficulty-skill balance does not affect engagement and enjoyment: a pre-registered study using artificial intelligence-controlled difficulty.” *Royal Society Open Science, 10*(2), 220274. [PMC full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC9890114/), DOI `10.1098/rsos.220274`. **Type:** primary pre-registered experiment; abstract, participant, procedure, and results sections retrieved.

### S5 — DDA review/case study (supplied source)
Fisher, N., & Kulshreshth, A. K. (2025). “Dynamic Difficulty Adjustment in Games: Concepts, Techniques, and Applications.” In *From Pixels to Play—The Art and Science of Video Games*. [IntechOpen chapter](https://www.intechopen.com/chapters/1228576), DOI `10.5772/intechopen.1011703`. **Type:** review plus case study. **Access:** abstract and introduction retrieved; case-study claims above are limited to the abstract.

### S6 — Primary child proximal-goal research
Bandura, A., & Schunk, D. H. (1981). “Cultivating competence, self-efficacy, and intrinsic interest through proximal self-motivation.” *Journal of Personality and Social Psychology, 41*(3), 586–598. [APA record](https://psycnet.apa.org/record/1982-07527-001), DOI `10.1037/0022-3514.41.3.586`. **Type:** primary child experiment. **Access:** abstract and bibliographic record reviewed; APA blocked automated full-text access.

### S7 — Primary novelty survey
Kosa, M., & Uysal, A. “Exploration of Novelty as Part of the Player Experience of Need Satisfaction in Games.” *Interacting with Computers, 38*(3), 342–351 (published online 2024). [DOI](https://doi.org/10.1093/iwc/iwae006), `10.1093/iwc/iwae006`. **Type:** primary cross-sectional survey. **Access:** abstract and metadata retrieved through Crossref; Oxford full text blocked automated access.

### S8 — Primary child feedback experiment
Mabbe, E., Soenens, B., De Muynck, G., & Vansteenkiste, M. (2018). “The impact of feedback valence and communication style on intrinsic motivation in middle childhood: Experimental evidence and generalization across individual differences.” *Journal of Experimental Child Psychology, 170*, 134–160. [Author-hosted paper](https://selfdeterminationtheory.org/wp-content/uploads/2019/07/2018_MabbeSoenensVansteenkiste_ExperimentalChildPsych.pdf), DOI `10.1016/j.jecp.2018.01.008`. **Type:** primary randomized experiment; abstract and method sections retrieved, with findings above limited to the abstract.

### S9 — Meta-analysis of rewards and feedback
Deci, E. L., Koestner, R., & Ryan, R. M. (1999). “A meta-analytic review of experiments examining the effects of extrinsic rewards on intrinsic motivation.” *Psychological Bulletin, 125*(6), 627–668. [PubMed record](https://pubmed.ncbi.nlm.nih.gov/10589297/), DOI `10.1037/0033-2909.125.6.627`. **Type:** meta-analysis of 128 experiments. **Access:** abstract and bibliographic record reviewed; full text not retrieved.

### S10 — Child physical-development usability (supplied source)
Liu, F. (2018). [“Design for Kids Based on Their Stage of Physical Development”](https://www.nngroup.com/articles/children-ux-physical-development/). Nielsen Norman Group. **Type:** practitioner usability observations and design heuristics; full article retrieved.

### S11 — Child cognitive usability
Liu, F. (2018). [“Designing for Kids: Cognitive Considerations”](https://www.nngroup.com/articles/kids-cognition/). Nielsen Norman Group. **Type:** practitioner usability observations; full article retrieved.

### S12 — Child usability across three studies
Sherwin, K., & Nielsen, J. (2019). [“Children’s UX: Usability Issues in Designing for Young People”](https://www.nngroup.com/articles/childrens-websites-usability-issues/). Nielsen Norman Group. **Type:** report of three usability rounds; full article retrieved.

### S13 — Dark patterns and consumer protection
US Federal Trade Commission (2022). [“Bringing Dark Patterns to Light”](https://www.ftc.gov/reports/bringing-dark-patterns-light) and [“FTC Report Shows Rise in Sophisticated Dark Patterns Designed to Trick and Trap Consumers”](https://www.ftc.gov/news-events/news/press-releases/2022/09/ftc-report-shows-rise-sophisticated-dark-patterns-designed-trick-trap-consumers). **Type:** regulatory staff report and official summary; report landing page and full press release retrieved.
