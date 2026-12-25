# Child UX — Designing for a 7-Year-Old

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact · **[Rec]** = our recommendation.

**Languages: default Dutch (NL), plus French (FR), German (DE), English (EN).** See §8 — this constrains every layout decision below.

## 1. Large touch targets

**Sourced facts**

- WCAG 2.2 SC 2.5.8 (Level AA): pointer targets must be **at least 24×24 CSS pixels**, with exceptions (spacing — 24px-diameter circles around undersized targets must not intersect; equivalent control; inline; user-agent control). The intent is users with dexterity limitations, tremors, and touch input. [S9]
- The same W3C page notes **SC 2.5.5 Target Size (Enhanced) uses 44×44 CSS pixels**, and encourages meeting the minimum *size* (not just spacing) — larger targets help many people. [S9]
- Material Design 3 guidance sets touch targets at **48×48dp** minimum (the listed `accessibility-basics` URL now 404s; M3 accessibility overview exists but is JS-rendered — treat the specific value as pending verification). [S11]

**Recommendations [Rec]**

- We exceed every minimum above: **64px minimum targets, 88px primary actions**, ≥ 12px spacing, **24px forgiving hit-slop** around drag targets, nothing interactive within 8px of a screen edge. A 7-year-old's motor control is closer to the "dexterity limitations" case than to adult precision. [S9]
- Fort touch targets on the 3D board get a visible dashed ring + "Tap!" affordance on first run (see concept art `reference/mobile-loop.svg`).
- Since 2026-12-25: the small floating buttons keep their look and take touches on a larger area, the strip up to the screen edge included (`::after` rules, guarded by `tests/ui-targets.test.js`). Pip’s sentence is 15px on phones.

## 2. One-finger drag + tap alternative

**Sourced facts**

- MDN: users must be able to interact **no matter how they access content** — support touch, stylus, keyboard, and mouse; all features reachable through any input method; prefer semantic HTML. [S6]

**Recommendations [Rec]**

- **One finger only**: drag = orbit/pan the tabletop; tap = select; drag-from-tray = deploy. No multi-touch, no pinch, no long-press-only actions.
- **Every drag has a tap equivalent**: tap cadet → tap destination fort deploys the same move. Drag is an accelerator, never the only path. This also satisfies keyboard/switch access later (focus + Enter mirrors tap). [S6]
- Disambiguate tap vs drag with a movement threshold (~10px) and time window; a cancelled drag never triggers a move.
- First-run helper overlay: finger icon + dashed arc + short label, dismissed by the first successful drag (§3, §8 for the label's localizability).

## 3. Minimal reading

**Sourced facts**

- Apple HIG: order content by importance, use alignment/grouping, and use **progressive disclosure** — too much content and too many choices make interfaces harder to understand. [S10]

**Recommendations [Rec]**

- **Icon-first UI**: game state reads from huge numerals + icons before any word (see visual-direction.md §2).
- Pip's lines: **≤ 6 words, ≤ 2 lines**, with a speaker button for **on-device read-aloud** (`speechSynthesis` — local voices only, zero network; availability varies per locale voice pack, so never make audio the sole carrier of meaning).
- **16px absolute minimum** text size; core loop completable with zero reading.
- **5-second rule**: a new 7-year-old understands the goal within 5 seconds of launch — validated in playtests, in every language.

## 4. Owner encoding beyond color

**Sourced facts**

- None of the fetched sources cover this directly. The relevant criterion is **WCAG 1.4.1 Use of Color** (color must not be the sole means of conveying information) — flagged here as **pending verification** since it was not in the fetched source set.

**Recommendations [Rec]**

- Player vs enemy is encoded by **color + shape + icon**: round helmets + star flags + turquoise (player) vs spiky helmets + stripe pennants + coral (enemy). Forts differ in flag shape and merlon style, not just hue.
- HUD chips pair every color with a distinct icon (coin / helmet / heart-block).
- Verify with a colorblind simulator (deuteranopia/protanopia) on every screen, in every locale.

## 5. Immediate, encouraging feedback

**Sourced facts**

- Long tasks delay interactions and make the UI feel "unresponsive, and possibly even broken"; yielding lets the visual response run sooner — interactions can feel "instant". [S8]
- 60fps motion avoids perceptible stutter. [S7]

**Recommendations [Rec]**

- **Press feedback within 100ms**: button squash (transform), light haptic (`navigator.vibrate` where supported; visual-only elsewhere), sound tick.
- Success: coin arcs into the HUD pill, number tick-rolls up, star fills, confetti burst, Pip cheers. Loss: Pip "oops" face + encouraging line + **visible consolation** (e.g. a cadet added) — never shame, never a harsh fail state, no timers, no lives lost.
- Feedback animations are transform/opacity-only (§7 of performance.md) so they stay instant even on low tier. [S7]

## 6. Safe areas

**Sourced facts**

- Apple HIG: a **safe area** is the region not covered by hardware features or system UI (status bar, Dynamic Island, home indicator); **respecting it is essential** so system UI doesn't obstruct content and controls; full-screen backgrounds should extend *under* bars while controls stay inside the safe area. [S10]
- MDN: responsive design must keep all features accessible on any screen size. [S6]

**Recommendations [Rec]**

- Layout uses `env(safe-area-inset-top/bottom/left/right)`: HUD below the top inset, action bar above the bottom inset, background art full-bleed. [S10]
- Test on notched iPhones, Android punch-holes, and landscape (insets move to the sides); the concept art `reference/mobile-loop.svg` marks both inset zones.

## 7. Reduced motion

**Sourced facts**

- WCAG 2.2 SC 2.3.3 (Level AAA): **motion animation triggered by interaction can be disabled** unless essential; some users experience **vestibular disorders** (dizziness, nausea, headaches) from motion; parallax is called out as often non-essential. [S12]
- Sufficient techniques include the **`prefers-reduced-motion` CSS media query** (C39) and using it from JavaScript (SCR40), or providing a user toggle. [S12]
- Color/blur/opacity changes that don't alter perceived size, shape, or position are **not** "motion animation" under this SC. [S12]

**Recommendations [Rec]**

- Honor **`prefers-reduced-motion`**: disable island bob, flag flutter, cloud drift, confetti, parallax, and number tick-rolls; keep opacity fades ≤ 150ms (allowed — not motion animation). [S12]
- Add an in-game **motion toggle** in the parent gate (persisted in IndexedDB) for kids who need it without OS-level settings. [S12]
- Essential motion only: a cadet moving from A to B conveys game state and stays, but gets a shortened, non-overshooting path under reduced motion.

## 8. Localizable UI — NL default, FR/DE/EN

**Sourced facts**

- Apple HIG lists **locale-based internationalization** among the device/system characteristics layouts must adapt to: **left-to-right/right-to-left direction, date/time/number formatting, font variation, and text length**. [S10]
- Apple HIG: **be prepared for text-size changes** (Dynamic Type) — adjacent views may need to stack, containers grow so text isn't cropped; and **preview with different localizations and text sizes**, testing largest and smallest layouts first. [S10]

**Recommendations [Rec]**

- **Externalize all copy** into message catalogs (one JSON/ICU-message file per locale: `nl.json` default, `fr.json`, `de.json`, `en.json`) — zero hardcoded strings, including Pip's lines, button labels, helper overlays, and parent-gate text. Language is a settings choice + auto-detect from `navigator.language` with NL fallback.
- **Plan for text expansion**: German and French strings routinely run longer than Dutch/English. As a *planning assumption* (not a sourced figure), budget **+30–40% length** for DE/FR and design accordingly: pills and buttons grow with content, labels may wrap to 2 lines, no fixed-width text containers, icons keep their own fixed boxes.
- **Test the longest strings on the smallest screen**: German copy on an iPhone SE-class 375px viewport, every screen, every safe-area configuration. Add a pseudo-locale (`[!! ŃL !!]`-style accented expansion) to CI screenshot tests to catch clipping early. [S10]
- **Locale-aware numbers**: format via `Intl.NumberFormat` (NL/FR/DE/EN grouping and decimal rules differ); huge HUD numerals must not overflow their pills in any locale.
- **Fonts**: bundled woff2 subsets must cover NL/FR/DE glyphs (é, è, ê, ü, ö, ä, ß, ij); subset per locale and precache all four — still zero network after first load (see pwa.md).
- **Direction-agnostic CSS**: use logical properties (`margin-inline`, `padding-block`, `inset-inline`) so a future RTL locale doesn't require a rewrite, even though NL/FR/DE/EN are all LTR. [S10]
- Pip's ≤ 6-word lines (§3) are written per-locale by a native speaker — do not machine-translate child-facing copy; DE/FR lines may use the full 2 lines.
