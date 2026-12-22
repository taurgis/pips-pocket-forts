# Improvement roadmap — onboarding, kid-friendliness, AI-UX, sound, replayability (2026-12-21)

Part of the [research index](../research.md). Marking: **[S#]** = sourced (list in §6) · **[Repo]** = checked in the code · **[Play]** = seen while play-testing · **[Rec]** = our recommendation.

Scope: what to build next after the music glow-up, the soft-toy visuals and the CI fixes. **In progress elsewhere (not duplicated here):** (a) smarter/dynamic AI with fairer start counts (`src/core/adaptive-ai.js`), (b) rivers, waterfalls, real bridges, tunnel portals and balloon-fort design (`src/render/**` water/road/tunnel files). This doc only adds *complementary* AI-UX (telling the child what the AI is doing). Earlier proposals P1–P15 in [experience-opportunities.md](experience-opportunities.md) were checked against the code: **none of P1–P15 is implemented yet** (no forecast, hint, rewind, emotes, flag collection, decoration, goals); this roadmap re-prioritises them and adds new items.

## 1. Findings (short)

Web research was done with search snippets only (no page was read in full), so treat numbers as directional and verify before quoting.

1. **Touch targets.** NN/g recommends at least ~2 cm × 2 cm targets for young children and says children under ~9 cope best with tap, swipe and drag [S1]. Google's kids guidance: big targets, avoid multi-finger/pinch unless essential [S2]. We already exceed this (64 px+ buttons, [child-ux.md](child-ux.md) §1).
2. **Show, don't tell.** Budge Studios found voice-over alone did *not* get 3–8-year-olds to start playing; adding visual cues fixed it and nearly tripled first-loop completion [S3]. Google: avoid text-only buttons for non-readers; many young children do not know how to turn sound on [S2]. Khan Academy Kids makes every text tappable for read-aloud and shows an animated walkthrough when a child is stuck (vendor description) [S4].
3. **Failure and encouragement.** Sesame/PBS models "mistakes are part of building, keep trying" [S5]; the Cooney Center well-being guide asks whether a product raises the child's sense of competence and how sounds affect mastery [S6]. [Rec] The lose screen should be the friendliest screen in the game and offer *help*, not just "Try again".
4. **Dynamic difficulty.** Rubber-banding (resource boosts) is exploitable and players reject changes that feel arbitrary; an overly dominant opponent is not fun [S7][S8]. [Rec] Whatever the AI agent changes, the child should *see* what the AI does (telegraphing), which makes it feel fair without hidden boosts. Nothing found on children-specific AI telegraphing: this part is our own design.
5. **Healthy design for children.** ICO Children's Code: high-privacy defaults and no nudge techniques that push children to weaken privacy [S9]. Google Play Families: no ads designed to cause accidental clicks, COPPA/GDPR compliance, privacy policy [S10]. Playful-by-Design (5Rights/LSE): reduce compulsive features, give children easy pathways to stop; a 2025 ACM paper argues for "disengagement-friendly" session ends [S11]. [Rec] No streaks, no timers, no daily-login pressure; natural stopping points after every level.
6. **Accessibility.** Game Accessibility Guidelines and Xbox XAG 103: never colour alone, give key audio events a visual (and haptic) twin, offer motion reduction [S12][S13]. Wong's 8-colour palette is the usual red-green-safe reference [S14].
7. **Sound.** Covered by [audio-music-glowup.md](audio-music-glowup.md); remaining ideas are *behavioural* (Pip voice, first-run sound prompt), see S2/S3 above.

## 2. Play-test notes (390×844 and 1280×800, Chromium via agent-browser)

Screenshots in `docs/screenshots/roadmap/` (01 menu mobile, 02/03 level 1 at start and after 25 s idle, 04 mid-battle, 06 settings, 07 pause, 08 menu desktop, 09 how-to). The 25-second idle run was automated, so reading speed and finger behaviour of a real 7-year-old were **not** observed; items below are friction we can see, not proven problems.

- **First launch is muted** (sound off, mute icon) [Play]. Good default, but nothing tells a child that Pip has a voice and music; the mute icon is easy to read as "broken" [S2].
- **Level 1 coach is a text sentence** ("Drag from a blue fort to another fort.") in a card at the bottom; after 10 s idle a text tip replaces it [Play][Repo `src/main.js` ~L547–552, `src/ui/ui.js` `setCoach`]. No highlighted source fort, no animated finger, no pulse on the target. A pre-reader gets only the "How to play" modal (three text steps, `how.*` strings) or the read-aloud MP3 [Repo `src/audio/speech.js`: one long guide per language, not per line].
- **Camera controls: five permanent buttons** (rotate ×2, zoom ×2, reset) cover the right edge of the island on a phone, even on level 1 [Play]. A child needs none of them in the first levels, and rotation/zoom are the only controls that are not "one finger".
- **Settings is labelled "Grown-up settings" but is not gated**; the gear sits in the game HUD next to sound and pause, and the sheet contains opponent difficulty, install, language and an `<a target="_blank">` to `THIRD_PARTY_NOTICES.txt` that navigates the child out of the PWA [Play][Repo `renderSettings`].
- **HUD restart button next to pause** triggers `startLevel` directly (`onRestart`), no confirmation [Repo `src/main.js` L415]. Easy to lose a battle by a mis-tap. (Verify on device.)
- **Nothing helps after a loss.** Result modal: title, subtitle, retry/map, and a text note when the AI skill changes ("aiUp/aiDown") [Repo `renderResult`]. No hint, no replay of what went wrong, no kid-sized reason.
- **Idle player is overrun** (zero input for ~400 s sim: the enemy owned 3 forts) — expected; the point is that the *threat is not announced*: a child cannot tell when an attack is coming at their fort until numbers change [Play 04].
- **Number labels and symbols are strong** (huge numerals, ●▲■★◆ symbol per owner in `src/render/palette.js`) — keep.

## 3. Gap analysis

| Area | Already good (path) | Gap |
|---|---|---|
| Touch/input | One-finger drag + tap-tap equivalent, 64 px targets, hit-slop (`src/input/GameInput.js`, `docs/research/child-ux.md`) | 5 camera buttons always visible; no tap-to-focus |
| Onboarding | Coach card, idle tip, "How to play", read-aloud guide (`src/ui/ui.js`, `src/audio/speech.js`) | Text-first; no ghost hand / highlight; `store.coachSeen` is saved but the coach text always shows; read-aloud is manual and one block |
| Failure/encouragement | No lives, no timers; adaptive AI nudges difficulty (`src/core/player-model.js`) | Lose screen offers no help (hint, tip, easier try); no mid-battle "oops" safety net (P7) |
| AI readability | Symbols per owner, numerals | No "incoming attack" telegraph, no forecast chip (P1), no mood icons (P10) |
| Reward/meta | 1–3 stars per level, chapter progress dots | Stars are the only reward; no collection, no goals, no free play; no healthy "come back tomorrow" without pressure |
| Sound | Themed procedural score, in-key SFX, MP3 guide, muted by default (`src/platform/store.js` `muted: true`) | No first-run sound invitation; Pip has no voice; no per-line read-aloud |
| Accessibility | Reduced motion switch, symbols + colours, offline | No colour-blind audit on record; no high-contrast option; no one-hand/left-hand layout check; no captions for the guide MP3 beyond the text modal |
| Parental | Grown-up label, AI mode switch, no network, no analytics | No gate; external link; no parent-facing info page (privacy, how the AI adapts, session tips) |
| Replayability | 200 levels in 10 chapters, biomes, procedural islands | No daily island, no sandbox, no co-op/2-player, no level editor |
| Session health | Short levels, no streaks | No gentle break suggestion; result screen auto-offers "next" |

## 4. Prioritised backlog

Effort S ≤ 1 day, M ≈ 2–3 days, L > 3 days. Perf column is for iPad Air 2 / iOS 15 (2 GB RAM, A8X). **File rule:** to keep agents from colliding, wave 0 adds one *seam*; every feature then lives in new files and never touches `src/main.js`, `src/ui/ui.js`, `index.html` or the four locale files itself.

### Wave 0 — seam (must land first, one agent, S)

**W0 Feature seam.** New `src/ui/features/index.js` exporting `initFeatures(ctx)` called once from `main.js` with `ctx = { ui, audio, store, getGame, getBoard, events }`; `events` is a tiny emitter fed from existing hooks (`select`, `deselect`, `streamOpen`, `streamClose`, `capture`, `lost`, `idle`, `battleStart`, `battleEnd`, `result`). Locale fragments: `src/ui/locales/features/<id>.js` exporting `{ nl, fr, de, en }`, merged by `src/ui/i18n.js`. CSS: each feature imports its own file `src/ui/features/<id>.css`. Touches: `src/main.js` (≤ 30 lines), `src/ui/i18n.js`, new `src/ui/features/index.js`. Verify: `npm test`, one new test that the emitter fires in order; build size delta < 2 KB.

### Wave 1 — biggest kid-experience win (parallel after W0)

| id | Title | Why (kid benefit + source) | Implementation sketch | Files (new unless marked) | Effort / risk / perf | Verify |
|---|---|---|---|---|---|---|
| **R1** | Ghost-hand tutorial for levels 1–3 | Pre-readers need visual cues; voice/text alone failed to start play [S3][S2] | On `battleStart` while level ≤ 3 and no stream opened yet: pulsing ring on the right source fort, animated hand sliding along the road to the target (also a "tap, tap" variant), shown after 2 s idle, hidden on first `streamOpen`. Positions from board→screen projection (read-only; use the camera already in `getBoard()`). Replace coach text on those levels by an icon + the same text small. Respect reduced motion (static ring + arrow). | `src/ui/features/ghost-hand.js/.css`, `locales/features/ghost-hand.js` | S–M / low / DOM, 2 elements, transform-only | Playwright test: hand visible at L1, gone after stream; screenshot 390×844 and 1280×800; unit test for projection |
| **R2** | Pip's hint paw + auto-offer | Autonomy-supportive help when stuck; proximal goals [S4][S5] ([P5](experience-opportunities.md)) | Paw button appears after 20 s idle or after the 2nd loss on a level. Runs `policy(game,'kid')` from `src/core/level-runner.js` (read-only) for one move, shows dashed arrow source→target and a ≤ 6-word line with a tap-to-hear option. Child still executes. Local counter only. | `src/ui/features/hint-paw.js/.css`, locales fragment | S–M / low (hint must only use visible info) / negligible | Test: suggested pair is a legal `toggleStream`; no hint changes game state; screenshot |
| **R3** | "Will it capture?" forecast chip | Shows consequences before committing; offloads working memory ([P1](experience-opportunities.md); [fun.md](fun.md)) | On selection, a chip over each linked target: ✓ (will capture), ✗ (not enough), or a number. Computed from `game` troops, link length and group speed (same maths as `simulation.js`, no engine change). Early chapters only; off in Gentle? (grown-up toggle later). | `src/ui/features/forecast.js/.css`, locales | M / medium (must match the engine; chip lies = unfair) / ≤ 4 DOM chips | Oracle-style test: predicted vs simulated arrival across level × seed grid, tolerance 0; screenshot |
| **R4** | "Incoming!" attack telegraph (AI-UX) | Opponent readable and fair feeling without hidden boosts [S7][S8]; complements the AI agent | On enemy `streamOpen` targeting a player fort: red pulsing ring + arrow on the target fort, soft "ding" via `audio` SFX plan (existing), 1.5 s lifetime, max 2 at once, never fires for neutral targets. Also a small "enemy mood" icon slot (later P10). | `src/ui/features/incoming.js/.css`, locales (aria only) | S–M / low / ≤ 2 DOM | Test: fires only for enemy→player streams; muted run shows visual; screenshot |
| **R5** | Grown-ups corner + gate | Children's-code spirit: parents control settings, no exits to outside; offline-first parent info [S9][S10][S11] | Hold-to-open (press 2.5 s) on the gear; settings sheet split: *Kid* (sound, motion, language) always open; *Grown-ups* (opponent mode, install, graphics, licences) behind the hold. Replace the `_blank` link by an in-app licences/privacy page ("no data leaves this device, no ads, no purchases, how Fair AI works, tips for sessions"). Gate state is session-only (no persistence). | **Owner of `src/ui/ui.js` renderSettings, `index.html`, `src/styles.css`, 4 locale files** (UI-core agent) | M / low / none | `tests/ui-targets.test.js` extended; screenshot gate + page in all 4 locales (long DE/FR) |
| **R6** | Kind lose screen + safer controls | Failure should teach, never shame [S5][S6] | Same UI-core agent: lose card = Pip "oops" pose, one icon-tip chosen from battle stats (e.g. "send from your biggest fort"), **Try again** first and large, paw button if R2 present, "easier try" link after 3 losses (calls the existing AI relaxed mode for that level only, shown honestly). Restart button → hold-to-restart ring or confirm. Camera buttons collapse behind one "eye" toggle on levels 1–10. | UI-core agent (same as R5) | M / low / none | Screenshot at 390 px; test restart needs confirm; camera toggle test |
| **R7** | First-run "hear Pip" sound invitation | Kids often cannot find the sound switch [S2]; keep muted by default [S9 spirit] | One-time wiggle on the speaker icon + speech bubble with a speaker icon ("tap me!"); tapping unmutes and plays a short chirp. Never autoplays. Flag in store `soundChosen` already exists. | UI-core agent (needs `ui.js`/`styles.css`) | S / low / none | Test: no audio started before gesture; screenshot |
| **R8** | Pip's album (sticker collection) — **status: shipped, reworked to 28 tactical stickers (not level rewards, 14 dogs), see [tactical-stickers.md](tactical-stickers.md)** | Healthy, deterministic mastery reward; no FOMO, no randomness, no timers [S11] ([P8](experience-opportunities.md)) | One animal/fort sticker per level, shown on the win card; album screen from menu (grid by chapter, locked shapes as silhouettes). Earned only by winning; never lost. Optional: stars add a sparkle border. | `src/ui/features/album.js/.css`, locales, **`src/platform/store.js`** (new `stickers` field with defaults + migration; owned by this item only) | M / low–medium (save schema; keep backward compatible) / none | `tests/store.test.js` for migration; screenshot; offline reload test |
| **R9** | Colour-blind & contrast audit + fix | Colour never sole signal [S12][S13][S14] | Simulate protan/deutan/tritan on screenshots of 4 biomes; if player/enemy/berry pairs collide, adjust `src/render/palette.js` only; record result in doc. Add an optional "high contrast outlines" CSS class for HUD only. | `src/render/palette.js`, `tools/cvd-check.mjs`, `docs/reference/cvd/` | S / low / none | Script outputs simulated PNGs + ΔE table; before/after screenshots |
| **R10** | Kid playtest protocol | Research is thin on 7-year-olds; pair sessions worked best for 6–8 [S1] | Doc only: 10-minute script, observation sheet (time to first stream, idle > 15 s, mis-taps, "what does Pip want?"), consent/privacy note, local-only notes. | `docs/playtest/protocol.md`, index entry | S / none / none | Reviewed by owner |

**Agent split for wave 1** (disjoint files): *Agent A* = W0 then R1; *Agent B* = R2; *Agent C* = R3; *Agent D* = R4; *Agent E (UI-core)* = R5 + R6 + R7 (one agent because they share `ui.js`, `index.html`, `styles.css`, locales); *Agent F* = R8 (owns `store.js`); *Agent G* = R9 + R10. R1–R4 can start as soon as W0 merges; each may stub `ctx` locally to start earlier.

### Wave 2 — after wave 1 (depends on seam; mostly new files)

| id | Title | Why | Sketch | Files | Effort / risk / perf |
|---|---|---|---|---|---|
| R11 | Think-time (plan mode) | Autonomy, reading the board at own pace ([P3](experience-opportunities.md)) | Pause keeps the board interactive for selection and forecast chips, no stream opens until resume | `features/plan-mode.js`, small hook in `main.js` pause path (single owner) | S–M / low / none |
| R12 | Mastery goals ("this time: rescue the grey fort") | Variety from the same maps, proximal goals [S5] ([P6](experience-opportunities.md)) | Optional star conditions from engine events shown as icons on a level intro card; stars never removed | `features/goals.js`, level data fields in `src/levels/*` (not render) | M / medium (balance via oracle) |
| R13 | Pip voice chirps + per-line read-aloud | Voice-like feedback without licensed TTS; every text tappable [S4] | Procedural "animalese" blips tied to coach lines (pitch contour per line) in `src/audio/music/voices.js`-style voice; tap-to-hear on coach text using the existing guide as a fallback. Do **not** ship OS TTS recordings (licence unclear). | `src/audio/pip-voice.js`, `features/read-line.js` | M / low / ≤ 3 oscillators |
| R14 | Fort emotes | Forts feel alive ([P4](experience-opportunities.md)) | Icon bubbles "!" / ♥ / ★ from events, max 2, 1.5 s | `features/emotes.js` | S / low |
| R15 | Gentle break suggestion | Natural stopping points [S11] | After ~20 min cumulative, the *result* screen shows Pip yawning + "Great playing, rest?" with Next still available; grown-up can disable. No lockouts. | `features/rest-nudge.js` | S / low |
| R16 | Animated "How to play" | Replace three text steps with three 3-s loops (CSS/SVG) | UI-core agent only (ui.js/how modal) | `ui.js`, `styles.css`, locales | S–M |
| R17 | Daily island (free play) | Replayability without streaks/FOMO: the island of the day, same seed per local date, any past date selectable, no reward loss | Seed from date, reuse island generator; offline | `src/levels/daily.js`, `features/daily.js`, menu entry via seam | M / medium (must stay winnable → oracle) |
| R18 | Left-hand / one-hand layout toggle | Accessibility, tablets held by one hand | Mirror HUD zones via CSS class, persisted in settings | `features/layout.js`, store field (coordinate with R8 owner) | S / low |

### Wave 3 — bigger bets

| id | Title | Note |
|---|---|---|
| R19 | Sandbox / free play (choose map size, enemies, biome; no stars) | Needs generator UI; after R17 |
| R20 | Two-player on one tablet (co-op vs AI first, versus later) | Input layer (`GameInput.js`) multi-owner; risk: simultaneous touches; co-op first ([P12](experience-opportunities.md)) |
| R21 | Oops! one-step rewind | Needs AI state in snapshot; coordinate with AI agent ([P7](experience-opportunities.md)) |
| R22 | Enemy mood icons / personalities | After AI agent lands; pure presentation ([P10](experience-opportunities.md)) |
| R23 | Decorate-your-fort | Cosmetic sandbox after win ([P9](experience-opportunities.md)); render-side, wait for the rivers/bridges agent |
| R24 | Chapter story mini-comics (icon-only) | Pure content, low risk, large art cost |
| R25 | Level editor (grown-up gated, local share by file) | Only with R5 gate; skip public sharing (privacy) |

## 5. Verification and risks

- Every item ships with: unit/Playwright test where logic exists, screenshots at 390×844 and 1280×800 in NL and DE (longest strings), muted run, reduced-motion run, and `npm test` + build.
- Performance: all wave-1 overlays are DOM with transform/opacity animation and ≤ 6 live elements; no new render passes. R8 adds one save field: migration test mandatory (the save schema is the main risk, see [ios15-pwa-saves-tooling.md](ios15-pwa-saves-tooling.md)).
- Fairness risk: R3 (forecast must equal the engine) and R12/R17 (winnability) need oracle runs ([verification-oracle.md](verification-oracle.md)).
- Honest limits: no real child was observed; "fun for kids" remains design intent until R10 sessions are run. Online sources were read as search summaries, not full pages.
- Not covered by this doc (busy elsewhere): AI behaviour and start counts; water/road/tunnel/balloon-fort rendering. The campaign has 200 levels in 10 chapters (`LEVELS` in `src/levels/index.js`); chapter-dependent UI should derive counts from the data instead of hard-coding.

## 6. Sources

- [S1] NN/g, children's physical development (touch size, gestures): https://www.nngroup.com/articles/children-ux-physical-development/ ; cognition: https://www.nngroup.com/articles/kids-cognition/
- [S2] Google, designing engaging apps for kids: https://developers.google.com/building-for-kids/designing-engaging-apps
- [S3] Android Developers Blog (Budge Studios), app onboarding for kids: https://android-developers.googleblog.com/2017/04/app-onboarding-for-kids-how-budge.html
- [S4] Khan Academy Kids (vendor description): https://blog.khanacademy.org/supporting-english-language-acquisition-with-khan-academy-kids/
- [S5] PBS Parents, Sesame Street on embracing mistakes: https://www.pbs.org/parents/thrive/on-sesame-street-embracing-mistakes-and-not-giving-up
- [S6] Joan Ganz Cooney Center, understanding well-being (design guide): https://joanganzcooneycenter.org/wp-content/uploads/2024/01/jgcc_understandingwellbeing.pdf
- [S7] Dynamic game difficulty balancing (overview, rubber-banding): https://en.wikipedia.org/wiki/Dynamic_game_difficulty_balancing
- [S8] WPI thesis on AI that improves player experience: https://digital.wpi.edu/downloads/dz010q145
- [S9] ICO Children's Code, nudge techniques and defaults: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/13-nudge-techniques/
- [S10] Google Play Families policy: https://support.google.com/googleplay/android-developer/answer/9893335
- [S11] Livingstone & Pothong, Playful by Design (5Rights/LSE): https://eprints.whiterose.ac.uk/217704/1/Playful_by_Design_Embedding_Children_s_Rights_into_the_Digital_World..pdf
- [S12] Game Accessibility Guidelines: https://gameaccessibilityguidelines.com/intermediate/
- [S13] Xbox Accessibility Guideline 103, additional channels for visual and audio cues: https://learn.microsoft.com/en-gb/gaming/accessibility/xbox-accessibility-guidelines/103
- [S14] Wong, Points of View: Color blindness, Nature Methods: https://www.nature.com/articles/nmeth.1618

> **R1 status:** implemented as `src/ui/features/ghost-hand.js` (+ `-logic.js`, `.css`); screenshots in `docs/screenshots/ghost-hand/`.

## Status notes (wave 2)

- **R11 Think time — done** (`features/plan-mode.js`, `plan-logic.js`). Hourglass button (56 px, bottom-left) freezes sim + AI via `ctx.plan.setFrozen`; the board stays interactive (selection, forecast chips, camera). Stream attempts are routed through `GameInput.interceptAttempt` into a queue (max 12) drawn as dashed lavender ghost lines (coral = will sever). Resume (▶ / tap again) applies each entry through the real `toggleStream`. No modal; pause menu unchanged. Tests: `tests/plan-mode.test.js`. Proof: `docs/screenshots/wave2/plan-emotes/`.
- **R14 Fort emotes — done** (`features/emotes.js`, `emotes-logic.js`): ★ on player capture, ♥ on player fort tier-up, max 2, 1.5 s, 0.3 s global gap, 2.5 s per-fort cooldown, ★ may evict ♥. 💤 not built (optional). Tests: `tests/emotes.test.js`.
> **R16 status (wave 2):** implemented. `src/ui/how-anim.js` (three SVG loops) + `.how-*` CSS in `src/styles.css`, captions/alt texts `how.anim1-3`/`how.alt1-3` in the 4 locales. Calm motion / `prefers-reduced-motion` → still frames with arrows. The recorded read-aloud MP3 (`public/audio/guide-*.mp3`) still narrates the old three steps (pick blue / draw a path / watch & win); re-record it to match the new captions when voice assets are next produced. Screenshots: `docs/screenshots/wave2/howto-layout/`.
> **R18 status (wave 2):** implemented in `ui.js`/`styles.css` (not a separate `layout.js`): store field `leftHanded` (sanitised, `=== true`, kept by reset), quick-settings switch, body class `layout-left` mirrors HUD groups, camera controls, forts-left counter and hint paw. Phones: dialogs are bottom sheets, How-to keeps *Got it!* sticky, the menu's Play button is pinned just above the map card (portrait ≥ 760 px high).
>
> **R2 changed (2026-12-22):** the first tap on the paw only rings the fort to look at ("This fort needs help!" or "Take a look at this fort!"), and the paw stays for a second tap that shows the arrow. So a child gets a moment to find the move. Idea from the sister game's thinking research, not tried with children.
> **Wave-1 follow-ups fixed:** coach box hides while the ghost-hand caption shows (`body.gh-active`); the sound-invite bubble now re-anchors (ResizeObserver) so its tail points at the speaker even after the install/album buttons appear.
