# Adaptive AI — Fair, Transparent Dynamic Difficulty

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact · **[Rec]** = our recommendation.

For a 7-year-old, "fair and transparent" is a design pillar, not a metric.

## 1. Dynamic difficulty — sourced facts

- Fixed difficulty settings fail at both ends: novices (especially non-gamers) get overwhelmed and **drop off before the skill → confidence → mastery loop** starts; experienced players get bored even on the hardest setting. [S13]
- **Dynamic difficulty adjustment (DDA)** adapts gameplay **in real time** from player performance and/or emotional state, grounded in **Flow Theory** and **Self-Determination Theory** — aligning challenge with ability and psychological needs. Method families: **performance-based**, **emotion-based** (physiological sensors / affective computing), and **hybrid**. [S13]
- In the IntechOpen chapter's case study (five difficulty strategies in a custom FPS), difficulty level and perceived stress **varied** by method while **engagement, excitement, and enjoyment stayed consistent** — adaptive systems can hold an optimal experience across player profiles. [S13]
- Stated DDA limitations: the **importance of transparency**, the **risk of undermining player competence**, and respecting **motivations for play beyond challenge**. [S13]
- The current ACM Computing Surveys literature explicitly pairs **explainable AI with dynamic difficulty** ("Transparent and Adaptive Gaming", DOI 10.1145/3841631) — transparency in adaptation is an active research theme. **Title-level citation only; full text was blocked to automated access and no specific findings are attributed to it.** [S14]

## 2. Our player model & adaptation — recommendations

- **Player model (local only, IndexedDB)**: rolling windows of win/loss, time-to-first-move, drag accuracy (drops on target vs missed), hints requested, session length/fatigue signals. **Performance-based only** — no emotional/physiological sensing, which is also the privacy-friendly choice for a child. [S13]
- **Transparent adaptation**: difficulty never changes invisible numbers. Adjustments happen through **visible, countable game state** — e.g. the enemy fort's block and cadet counts are shown as huge readable numbers before a battle, and change between rounds with a Pip narration line ("The Coral Fort grew 2 more blocks!"). The child can always see *what* changed. This answers the transparency limitation in S13 and the explainable-AI theme of S14.
- **Never punish success, never fake failure**: win streaks raise challenge by adding **visible** enemy resources; losing streaks remove visible enemy blocks or add a player cadet. The model only ever moves **visible pieces**.
- **Competence protected**: no rubber-banding that makes a good move fail; no hidden stat changes mid-battle; adaptation happens **between** rounds, is announced, and wins are celebrated regardless of tier — explicitly avoiding the "undermining competence" risk. [S13]
- **Flow for age 7**: target ~70–80% success per round; challenge rises in small visible steps; Pip gently suggests breaks (never blocks play). [S13]
- **Motivation beyond challenge**: decorating forts and collecting flags is a first-class progression track, per S13's closing limitation. [S13]
- **Grown-up controls**: a parent gate (hold-tap pattern) exposes a **fixed-difficulty switch** and a **"show me what the game changes" explainer**, so adaptation is auditable by an adult. If fixed difficulty is chosen, the model still runs locally for the explainer but changes nothing.
- **Localizable**: every Pip narration line about adaptation is externalized copy (see child-ux.md §8) — the *explanation* of adaptation must be as clear in Dutch, French, and German as in English.

## 3. Verification

- [ ] Explainer screen matches actual player-model behavior (fixed-seed replay audit).
- [ ] No adaptation event is invisible: every difficulty change maps to a visible piece + a Pip line, in all four locales.
- [ ] Parent gate: fixed-difficulty mode provably changes nothing (automated check).
- [ ] Playtest: kids can verbalize "the fort got bigger because I won" after a session.
