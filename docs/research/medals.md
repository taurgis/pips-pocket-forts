# Medals — making "Pip's challenge" feel like an achievement

Status: research + recommendations (not yet implemented). Related: `mastery-goals.md`, `tactical-stickers.md`, `audio.md`, `child-ux.md`.
Code today: `src/core/goals.js` (rules), `src/ui/features/goals.js` + `goals-css.js` (UI).

## 0. How to read the sources
Research was done with web search on 2026-12-21. Many search hits were summaries, course pages or blogs. Each claim below is tagged:
**[primary]** = I opened the primary page and read it, **[summary]** = only seen as a search-result summary/abstract or secondary page (verify before quoting), **[own]** = my design judgement, no source. Items I could not find evidence for are listed in section 9.

## 1. Current state (what the owner calls "too simple")
`MEDAL` in `goals.js` is a 24x24 SVG: two blue ribbon tabs, a flat yellow disc with a dark outline and a white star. It is the same for every challenge type and every island, shown at 54 px on the win screen (a 0.6 s pop) and 14 px on the island map. There is no reveal sequence, no sound tied to it, no tiers, no emblem tied to *what* was achieved, and no place to look at medals together. Calm mode only removes the pop.

## 2. What makes an earned reward feel like an achievement

### 2.1 Link the reward to competence, not to showing up
- Self-determination theory / cognitive evaluation theory: a reward supports intrinsic motivation when it is read as *information about competence*; it undermines it when read as *control* ("do X to get Y"). [summary] https://en.wikipedia.org/wiki/Cognitive_evaluation_theory ; meta-analysis (Deci, Koestner & Ryan 1999) found positive feedback enhanced intrinsic motivation (reported d≈0.3) while expected tangible rewards undermined it, with a reported caveat that for children the verbal-feedback benefit was not significant [summary of the meta-analysis via search results; primary PDF listed: https://home.ubalt.edu/ntygmitc/642/Articles syllabus/Deci Koestner Ryan meta IM psy bull 99.pdf — not opened].
- A 2022 study on video games found no overall undermining by external reward, but a drop in willingness to keep playing for games the player already liked a lot. [summary] https://link.springer.com/article/10.1007/s12144-022-02905-6 . So: the overjustification effect is real but contested; the safe design is **unexpected / after-the-fact, competence-framed, optional, never the reason a level exists**. Pip's challenge already is optional and unannounced as a "prize"; keep it that way (the card says "Extra, just for fun").
- Achievement goal theory: mastery goals (get better at the thing) vs performance goals (beat others / look good) vs performance-avoidance (don't look bad). Children who see ability as malleable favour mastery goals. [summary] https://en.wikipedia.org/wiki/Goal_orientation ; Dweck & Leggett 1988 (primary PDF listed, not opened): https://edisciplinas.usp.br/pluginfile.php/7302494/mod_resource/content/3/0033-295X.95.2.256.pdf . Design consequences: medals are personal (no leaderboard, no comparison, no "rarest %"), and the text describes *what you did* ("You kept every fort"), not "you are great".
- Praise: Mueller & Dweck 1998 — 5th graders praised for intelligence chose easier tasks afterwards and did worse after failure; those praised for effort/process did better. [summary] https://www.columbia.edu/cu/psychology/courses/3615/Readings/Mueller_Dweck.pdf (PDF listed, only seen via summary). So medal captions and Pip's voice should praise strategy ("you used the tunnel!", "your home fort stayed strong"), not ability ("you're a genius").
- RITEC-8 (UNICEF + LEGO Foundation) lists **competence** and **autonomy** among eight well-being dimensions for digital play and says they should not be negatively affected. [primary, but the page lists dimensions only, it gives no reward-specific rules] https://www.unicef.org/childrightsandbusiness/workstreams/responsible-technology/online-gaming/ritec-design-toolbox . The detailed "Incentive System" card is in the card deck (https://www.unicef.org/childrightsandbusiness/media/1151/file/RDT-cardsdesktop-small.pdf) which I did not open.

### 2.2 Visual cues of value
Established cues (my synthesis, no single source): a **metallic gradient** with a highlight and a darker lower edge, a **raised rim / bezel**, an **inner recessed face** with an **embossed emblem**, a **ribbon** with a notch, **a sheen sweep**, a **drop shadow** that anchors it to the surface, and **tiering** by material. Console systems formalise tiering: PlayStation uses bronze/silver/gold/platinum and rarity labels; Xbox uses a numeric Gamerscore and common/rare. [summary] https://tech-insider.org/ca/psn-trophies-vs-xbox-achievements-vs-steam-2026/ . Apple's Game Center HIG says achievements need high-quality artwork "that makes players feel rewarded", shown as collectible cards in *completed* and *locked* groups with locked/in-progress/hidden/completed states. [summary] https://developer.apple.com/design/human-interface-guidelines/game-center.md (not opened; seen via search summary).
Take-away for kids: use tiers (material) and emblems, **skip rarity-by-percentage** (it is a social comparison and needs a server).

### 2.3 Feel of the reveal: anticipation → reveal → savour
- "Juice it or lose it" (Jonasson & Purho, GDC Europe 2012) popularised layering flash, shake, floating text, sound and particles onto actions to make them feel significant. [summary] https://en.wikipedia.org/wiki/Game_feel ; talk: https://www.youtube.com/watch?v=Fy0aCDmgnxg . It is about feedback *proportional to importance*: a challenge medal deserves more than a pickup, less than a whole-game ending.
- Duolingo: its streak-milestone art is built with several rough animation passes to find a "beat" and rhythm, and its animation guidance says to get to the payoff quickly. [summary] https://blog.duolingo.com/streak-milestone-design-animation . Its achievements redesign moved badges to a visible shelf ("trophies on a shelf") with beginner, rarer and surprise badges. [summary] https://blog.duolingo.com/achievement-badges .
- Reveal structure (my synthesis): (1) 150-300 ms **anticipation** (the win screen settles, a small hush/lift), (2) **reveal** (medal scales in with overshoot, sheen, sound), (3) **savour** (medal rests, gently idles, caption names the deed, the child can tap/turn it). The savour phase is what distinguishes an achievement from a popup; do not auto-dismiss it.
- **Anticipation must not be uncertainty.** Variable-ratio / chance reveals are the loot-box mechanic (section 3). Anticipation here is only *a 300 ms drum-roll for an outcome the child already knows they earned* — the medal is never random, never "maybe".

### 2.4 Sound
- Reward sounds are typically short, bright, bell-like, major-mode, often rising (e.g. ascending arpeggio). Evidence is design practice, not rigorous science. [summary] https://giantbomb.com/wiki/Concepts/Reward_Sound ; arpeggio example (SpellTower): https://www.killscreen.com/secret-social-game-success-sound/ ; one study found game sounds did not change tonic arousal (EDA/EMG), [summary] https://link.springer.com/article/10.1007%2Fs10899-013-9391-8 — so do not oversell sound; treat as polish.
- Ethics flag: gambling-audio sources note celebratory sound can make a loss feel like a win. [summary] https://audiosolace.com/blog/why-slot-machines-use-specific-audio-cues . Rule: **the medal sound plays only for a real, met challenge**; "maybe next time" gets no jingle, no sad sound.
- Google's kids-app guidance: use only essential sounds and visuals; young children get distracted. [summary] https://developers.google.com/building-for-kids/designing-engaging-apps

### 2.5 Pacing: one big moment vs many small
Own judgement backed by the above: keep **one earned medal moment per island** (not per star, sticker and medal at once). Stars = quick tick-ups; stickers = small tactical rewards (see `tactical-stickers.md`); medal = the one "ceremony". If a level yields stars + stickers + medal, **sequence** them (stars → stickers → medal, ~1.2 s apart) and let the medal be last and largest, rather than animating everything in parallel. Also show it in a modal that is compact on desktop (owner already complained the result modal is too large).

## 3. Kids (~6-9): what is healthy

| Topic | Guidance | Source |
|---|---|---|
| Loot boxes / variable reward | Variable-ratio schedules are the gambling mechanism; a 2022 qualitative study (42 families) reported financial and emotional harm to children; causation debated. Medals must be deterministic. | [summary] https://aph.gov.au/Parliamentary_Business/Committees/Senate/Environment_and_Communications/Gamingmicro-transactions/Report/c03 ; https://www.lboro.ac.uk/media-centre/press-releases/2022/november/loot-box-report-emotional-financial-harm-children/ |
| Store rules | Apple Kids Category: no links out / purchases / distractions outside a parental gate; separate rule on loot-box odds disclosure for IAP. Google Play Designed for Families: **no sources found**. This game has no IAP, so no conflict. | [summary] https://developer.apple.com/kids/ ; https://www.pcgamer.com/au/apple-now-requires-app-store-games-to-disclose-loot-box-odds/ |
| Nudges, streaks | UK ICO Children's Code has a nudge-techniques section; it positively recommends break/pause nudges. I could not open it (HTTP 403) and saw it via search summary only. "Streaks" are named as high-risk design in a **US model bill, not law**. | [summary] https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/13-nudge-techniques/ ; https://epic.org/wp-content/uploads/2026/12/2027-Model-AADC.pdf |
| FOMO / time-limited / streak loss | No peer-reviewed child-specific study found; evidence is correlational/adult/advocacy. Precautionary rule anyway. | [summary] https://www.uow.edu.au/media/2024/the-design-tricks-keeping-your-kids-hooked-on-games-and-apps.php ; https://arxiv.org/pdf/2304.06630 |
| No-score play | Toca Boca apps are open-ended, no points/winning (journalism/reviews, not a design document). | [summary] https://gulfnews.com/technology/consumer-electronics/toca-boca-glory-game-apps-children-love-even-though-they-cant-win-1.1328450 |
| Praise | Process praise > person praise (Mueller & Dweck 1998). | [summary] link in 2.1 |

Derived rules for Pip's Pocket Forts: medals never expire; no daily/weekly collection; no "last chance" language; a missed challenge shows nothing negative (already true) and the child can replay the island any time and still earn the medal; no medal depends on spending, ads or timers outside the island; the medal case has no "x of 180" progress bar that nags (use gentle gaps and "empty slot" silhouettes instead, see 6.5).

## 4. Patterns from well-regarded games (described, not to be copied)
- **PlayStation trophies**: four material tiers with platinum for completing the set; a rarity label per trophy; trophies listed per game with locked ones greyed. Takeaway: material tier + "collection complete" capstone. Rarity-by-percentage not suitable (social comparison). [summary] https://tech-insider.org/ca/psn-trophies-vs-xbox-achievements-vs-steam-2026/ ; https://www.playstation.com/en-us/support/games/how-to-earn-trophies-on-playstation--consoles/
- **Xbox**: a single running number (Gamerscore) plus common/rare. Takeaway: a single quiet total is fine for adults; for kids prefer pictures over numbers. [summary, same tech-insider page]
- **Apple Game Center (iOS 14+)**: achievements as collectible cards with art, *completed* group above *locked* group, hidden state for surprises. Takeaway: card-style collection with locked silhouettes. [summary] https://developer.apple.com/design/human-interface-guidelines/game-center.md
- **Duolingo**: badges on a profile "shelf", beginner badges + rarer ones + surprises; milestone animations with a clear rhythm. Takeaway: shelf metaphor, keep the first ones easy. Caveat: Duolingo also leans on streaks, which we deliberately do **not** copy. [summary] https://blog.duolingo.com/achievement-badges
- **Toca Boca**: little or no scoring; reward is the playful feedback itself. Takeaway: our medal is a bonus layer on top of intrinsically fun play. [summary, link above]
- **Nintendo, PBS Kids**: I found **no** citable design documentation on their medal/badge reveals; PBS Kids search returned only an App Store blurb. Not used as evidence. (A general memory of Nintendo "stamp" and sticker-book reward screens is not a source.)

## 5. Reduced motion, accessibility, and old-iPad performance
- `prefers-reduced-motion` is the W3C-listed technique (C39/SCR40) for WCAG 2.3.3 "Animation from Interactions" (AAA); essential motion is exempt. [summary] https://www.w3.org/WAI/WCAG22/Techniques/css/C39.html ; https://w3c.github.io/wcag/understanding/animation-from-interactions
- WCAG 2.3.1 (Level A): no more than **three flashes in any one-second period** unless below the flash thresholds. [primary] https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html . Do not strobe; a sheen sweep is a single moving gradient, not a flash. Reduced motion does not exempt this rule.
- Existing project convention: a `.is-calm` class (see `goals-css.js`, `daily.css`, `hint-paw-css.js`) disables animation. Keep using it (and honour `@media (prefers-reduced-motion: reduce)` as a fallback if the class is not yet set).
- Perf: animate only `transform` and `opacity` (compositor-friendly); avoid animating `top/left/filter/box-shadow`; use `will-change` sparingly and remove after the animation, because each layer costs GPU memory. [summary] https://web.dev/articles/animations-and-performance ; https://web.dev/articles/animations-guide ; https://www.smashingmagazine.com/2016/12/gpu-animation-doing-it-right/ . I found **no** iOS-15-Safari-specific source; the iOS 15 iPad budget here is [own] judgement: one medal = one SVG (<~40 nodes), ≤3 simultaneous animated layers, total effect <= ~1.5 s, ≤12 sparkle `<span>`/`<circle>` elements animated by CSS (no canvas/particle engine), SVG gradients defined once and reused with `<use>`/ids unique per instance.
- Screen readers: medal is `role="img"` with an `aria-label` like "Gold medal, Challenge: win without losing a fort"; announce once with `aria-live="polite"`. Do not rely on colour alone for tier (add rim pattern: 1/2/3 notches or pips, and the tier word in text). Many players are pre-readers: tier and emblem must read visually; the caption can be read aloud by Pip's voice (`pip-voice-read-aloud.md`).

## 6. Recommendations for Pip's Pocket Forts (procedural SVG + CSS)

### 6.1 Medal anatomy (layers, back to front)
1. **Ribbon**: two angled tails with a V-notch, in the island/chapter colour (or Pip's blue), visible folds (a lighter and a darker stripe each side). Static.
2. **Outer rim**: circle r=44 with a tier gradient (linearGradient 135° from light to dark metal) and a thin darker stroke.
3. **Bezel ring**: rim detail — 24 small notches/"coin edge" (a dashed circle stroke, `stroke-dasharray`), which instantly reads as "coin/medal".
4. **Inner face**: circle r=34, slightly darker radial gradient (recessed look), inner shadow via a 2 px darker offset circle (no SVG filter blur on old iPad; fake it with offset shapes).
5. **Emblem** (r≈22): a bold, simple, white/cream-with-dark-outline glyph tied to the challenge type (6.2), with a 1.5 px darker "emboss" duplicate offset by (1,1.5) beneath it.
6. **Tier pips**: 1/2/3 small stars under the emblem (bronze/silver/gold) so tier is not colour-only.
7. **Highlight**: a white 25%-opacity crescent along the top-left rim.
8. **Sheen** (animated, reveal only): a diagonal white band, clipped to the medal circle with `clipPath`, moved across with `transform: translateX`.
Sizes: render the same procedural function at 96-140 px (reveal), 56 px (medal case card), 18-22 px (island map; draw simplified: rim + emblem colour dot only, no ribbon text-level detail).

### 6.2 Emblem per challenge type (existing icons already exist in `ICONS`)
- `noloss`: shield with check; `home`: castle with flag; `rescue`: castle with a broken-chain / flag on grey fort; `use`: bridge / tunnel arch / balloon (by `kind`); `timer`: stopwatch. Reuse the current glyphs, redrawn white-cream with an outline for contrast on metal.

### 6.3 Tier (deterministic, not random)
Tier by **chapter**, not by chance and not by rarity: chapters 2-4 = bronze, 5-7 = silver, 8-10 = gold (levels 21-200; adjust to the real chapter table). Rationale [own]: tier then communicates "how far you have come", it is stable, replays never change it, and it avoids us having to guess difficulty per type (the oracle shows `timer`/`home` are easy and `rescue`/`use` are rare, `mastery-goals.md`). Optional later: a **fourth "star-gold" look** for an island where the child *also* has 3 stars, as an explicit, visible combination, never as a hidden roll.
Capstones (no counters shown until close): "Chapter set" frame (all medals of a chapter) and a single "Pip's champion" badge at all 180. Capstones are nice-to-have, shown only inside the case.

### 6.4 Reveal sequence (win screen)
Timeline from the moment the results modal has settled (t=0), assuming stars done first:
| t (ms) | what | CSS |
|---|---|---|
| 0-250 | **Anticipation**: modal body dims 10% around the slot, an empty ring silhouette fades in where the medal will land; Pip's small "!" or ears-perk | opacity only |
| 250-650 | **Drop-in**: medal comes from y-24px, scale .6 → 1.12 → 1 with overshoot (`cubic-bezier(.3,1.5,.5,1)`), ribbon tails swing ±6° once | transform |
| 450-950 | **Sheen sweep** across the face once | transform on a clipped band |
| 450-1100 | **Sparkles**: 8-12 tiny 4-point stars burst radially 24-40 px and fade, staggered 0-120 ms (no particle engine; each `<path>` has own `--dx/--dy` custom properties and a shared keyframe) | transform+opacity |
| 500 | **Sound** (see 6.5), plus optional `navigator.vibrate(20)` where supported (iOS Safari has none) | |
| 1100-… | **Savour**: caption fades in: tier word + emblem name + one line naming the deed ("No fort lost!"), Pip's voice may read it; very slow idle: ±1.5° rock every 3 s, **stops after 2 cycles** | transform |
| ≥ tap | Medal stays until the child taps Continue; a "See my medals" ghost button appears | |
Total active motion ≈ 1.1 s. Do not block the Continue button during the reveal (never hold a child hostage to an animation); tapping anywhere fast-forwards to the final state.
If the same win also awards a sticker, show the sticker ~600 ms *before* the medal, medal last.

### 6.5 Sound cue
Synthesised with the existing audio engine (see `audio.md`; no new asset): a short **three-note rising major figure** (e.g. C5–E5–G5, ~90 ms apart, soft bell/glockenspiel timbre: triangle/sine + a 3x partial with fast decay) landing on a longer high note with a tiny shimmer (a 2-3 note high tail, ≤ 700 ms total, peak well below the music, pre-attenuated for kids' ears). Tier changes only *pitch register/extra shimmer* (bronze = one note shorter, gold = extra top note); same family so it is recognisable. Plays only for a met challenge, never for "maybe next time". Respect the sound mute and SFX volume settings; no sound in calm mode if "calm" also means quiet in this app (check `settings`). Evidence level: design practice only (section 2.4).

### 6.6 Calm-motion variant (`.is-calm` / reduced motion)
No drop-in, no ribbon swing, no sparkles, no sheen sweep, no idle rock. Instead a 200 ms **opacity fade** of medal + caption, a static highlight, and the same sound at lower volume (or none, per setting). All information (tier pips, emblem, caption) identical. Test with `prefers-reduced-motion: reduce` emulation.

### 6.7 Where medals live later: the **medal case**
- Entry points: a "My medals" shelf button on the island map header and in the Settings/profile area (not behind a parent gate); the tiny map medal keeps showing next to the stars (render the new small version).
- Layout: a **trophy-shelf/card grid**, grouped by chapter (earned medals full colour, unearned challenges as a **dark silhouette of the emblem** with no counter shaming). One row = one chapter, ~20 slots; horizontal scroll is avoided: wrap to a grid (4-5 columns tablet/desktop, 3 phone), cards ≥ 72 px touch size.
- Tap a medal: enlarge (same SVG at 140 px), idle sheen once, caption + island name; button "Play this island again" (replay is how a missing medal is earned). Pip's voice reads the caption.
- Collection feedback without nagging: chapter headers show *small medal-shaped dots* for earned/unearned, not "37/180" text; the capstone frame glows softly when a chapter set is complete (one-off small ceremony, shown once, never repeated).
- Store: still `store.medals[levelId] = true`; the tier is derived from level id, so **no save migration** is required. (If a "with 3 stars" variant is added later, derive it from `stars[levelId]` too.)

### 6.8 Words (nl/en/fr/de via existing feature messages)
Short caption naming the deed, no ability praise: "Alle forten behouden!", "Via de brug gewonnen!", "Snel en slim!" (timer = praise speed *and* planning). Avoid "perfect", "best", "genius", "rare", "only X% of players".

### 6.9 What to avoid (checklist)
- Random/variable medals, "mystery" medals, spin-wheels, multipliers; any chance-based unlocking.
- Streaks, daily medals, expiring or seasonal medals, "you're about to lose" copy, push notifications about medals.
- Rarity percentages, leaderboards, comparing with friends.
- Purchases, ads or parental-gate-crossing links in the medal screens.
- Praising ability; red "failed" states; a loss jingle; a counter that pressures completion.
- Particle systems/canvas, large blurs, `filter: drop-shadow` on animating layers, full-screen flashes (≤3/s rule), long (>1.5 s) uninterruptible animation.
- Making every win a medal-sized ceremony: the medal is the single biggest moment; stars and stickers stay smaller.

## 7. Implementation sketch (for whoever builds it)
1. `src/ui/features/medal-art.js` (new, pure): `medalSvg({ tier, emblem, size, simple })` returns an SVG string; gradients/ids prefixed with a counter to avoid duplicate ids; `tierOfLevel(id)`.
2. `goals.js`: replace `MEDAL`; reveal as in 6.4 (add class `is-reveal` on the row; stagger with CSS `animation-delay`); `awardMedal` unchanged.
3. `goals-css.js`: keyframes `pip-medal-drop`, `pip-medal-sheen`, `pip-medal-spark`, `pip-medal-ribbon`; `.is-calm` + `@media (prefers-reduced-motion: reduce)` variants.
4. Medal case: new feature, reads `store.medals` + `assignGoal(level)` for the emblem; reuse the card-grid pattern from the sticker book if one exists.
5. Test: Playwright screenshot of tiers/emblems at 3 sizes; reduced-motion emulation; iPad iOS 15 manual check; frame-time check on the oldest device in `performance.md`.
6. Sound: add `medal` cue to the audio feature (see `audio.md`).

## 8. Open questions for the owner
- Tier by chapter (recommended) or by challenge type?
- Should replaying an island to improve the *same* medal exist (no: a medal is binary, keep it so).
- Should the medal case be reachable from the in-game pause menu too?

## 9. Not found / weak evidence
- Peer-reviewed evidence that streaks or limited-time events harm children (none found; precautionary rule only).
- Google Play Designed for Families policy text (search returned nothing).
- PBS Kids / Nintendo reward-screen design documentation (none found).
- RITEC "Incentive System" card contents (not opened).
- Any iOS-15-Safari-specific animation performance source.
- Psychological effect of major-key rising reward jingles (design practice only; one physiology study found no arousal effect).
- ICO Children's Code page (HTTP 403; seen only through search summaries).

## Sources
- https://en.wikipedia.org/wiki/Cognitive_evaluation_theory (summary)
- https://link.springer.com/article/10.1007/s12144-022-02905-6 (summary)
- https://home.ubalt.edu/ntygmitc/642/Articles syllabus/Deci Koestner Ryan meta IM psy bull 99.pdf (listed, not opened)
- https://en.wikipedia.org/wiki/Goal_orientation (summary)
- https://edisciplinas.usp.br/pluginfile.php/7302494/mod_resource/content/3/0033-295X.95.2.256.pdf (listed, not opened)
- https://www.columbia.edu/cu/psychology/courses/3615/Readings/Mueller_Dweck.pdf (summary)
- https://www.unicef.org/childrightsandbusiness/workstreams/responsible-technology/online-gaming/ritec-design-toolbox (opened)
- https://www.unicef.org/childrightsandbusiness/media/1151/file/RDT-cardsdesktop-small.pdf (listed, not opened)
- https://en.wikipedia.org/wiki/Game_feel ; https://www.youtube.com/watch?v=Fy0aCDmgnxg (summary)
- https://blog.duolingo.com/achievement-badges ; https://blog.duolingo.com/streak-milestone-design-animation (summary)
- https://tech-insider.org/ca/psn-trophies-vs-xbox-achievements-vs-steam-2026/ ; https://www.playstation.com/en-us/support/games/how-to-earn-trophies-on-playstation--consoles/ (summary)
- https://developer.apple.com/design/human-interface-guidelines/game-center.md (summary)
- https://developer.apple.com/kids/ ; https://www.pcgamer.com/au/apple-now-requires-app-store-games-to-disclose-loot-box-odds/ (summary)
- https://aph.gov.au/Parliamentary_Business/Committees/Senate/Environment_and_Communications/Gamingmicro-transactions/Report/c03 ; https://www.lboro.ac.uk/media-centre/press-releases/2022/november/loot-box-report-emotional-financial-harm-children/ (summary)
- https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/13-nudge-techniques/ (403, summary only) ; https://epic.org/wp-content/uploads/2026/12/2027-Model-AADC.pdf (model bill, summary)
- https://www.uow.edu.au/media/2024/the-design-tricks-keeping-your-kids-hooked-on-games-and-apps.php ; https://arxiv.org/pdf/2304.06630 (summary)
- https://gulfnews.com/technology/consumer-electronics/toca-boca-glory-game-apps-children-love-even-though-they-cant-win-1.1328450 (summary)
- https://developers.google.com/building-for-kids/designing-engaging-apps (summary)
- https://giantbomb.com/wiki/Concepts/Reward_Sound ; https://www.killscreen.com/secret-social-game-success-sound/ ; https://audiosolace.com/blog/why-slot-machines-use-specific-audio-cues ; https://link.springer.com/article/10.1007%2Fs10899-013-9391-8 (summary)
- https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html (opened) ; https://www.w3.org/WAI/WCAG22/Techniques/css/C39.html ; https://w3c.github.io/wcag/understanding/animation-from-interactions (summary)
- https://web.dev/articles/animations-and-performance ; https://web.dev/articles/animations-guide ; https://www.smashingmagazine.com/2016/12/gpu-animation-doing-it-right/ (summary)
