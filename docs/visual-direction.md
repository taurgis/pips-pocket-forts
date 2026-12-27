# Pip's Pocket Forts — Visual Direction

**One-liner:** a premium storybook wind-up-toy tabletop come to life — chunky toy forts on floating rounded islands, tiny round cadets, and Pip the fox guiding every tap.

**Pillars:** (1) tactile toy, never screen — everything looks wind-up-able and pressable; (2) storybook warmth — cream paper, soft shadows, deep teal ink lines; (3) readable by a 7-year-old at arm's length — huge numbers, huge targets, minimal words; (4) gentle conflict — toy skirmish, zero realism, zero gore.

Companion concept art: [`reference/diorama-direction.svg`](reference/diorama-direction.svg) (1440×900 scene + menu) and [`reference/mobile-loop.svg`](reference/mobile-loop.svg) (390×844 portrait loop).

---

## 1. Palette

Warm cream world, deep teal ink, turquoise/blue player, coral enemy, sunflower + lavender accents. No generic purple gradients, no glassmorphism, no SaaS greys.

| Role | Name | Hex | Usage |
|------|------|-----|-------|
| Background | Warm Cream | `#FFF4E3` | App background, sky, page fill |
| Card / paper | Cream Light | `#FFFBF1` | HUD pills, panels, speech bubbles |
| Ink | Deep Teal | `#173f45` | All text, outlines, icon strokes |
| Ink soft | Navy Mist | `#5A6B8C` | Secondary labels (still ≥ 4.5:1 on cream) |
| Player primary | Turquoise | `#2EC4B6` | Player forts, cadets, flags, progress |
| Player deep | Turquoise Deep | `#159A8C` | Player shading, tree canopies |
| Player secondary | Toy Blue | `#3A86FF` | Player accents, water ribbons, info chips |
| Enemy | Coral | `#FF6F61` | Enemy forts, cadets, flags |
| Enemy deep | Coral Deep | `#E4574A` | Enemy shading |
| Accent | Sunflower | `#FFC53D` | Coins, stars, rewards (primary buttons are turquoise, `#19b8d0`, as in `src/styles.css`) |
| Accent deep | Sunflower Deep | `#E8A020` | Coin shading, button base |
| Accent | Lavender | `#B79CED` | Secondary accents, night props, magic |
| Accent soft | Lavender Mist | `#E4DAF7` | Lavender fills, disabled states |
| Mascot | Pip Orange | `#FF8A3D` | Pip's fur |
| Mascot light | Pip Cream | `#FFE9D2` | Pip's muzzle, belly, tail tip |
| Island top | Sand Cream | `#F8E9CB` | Island grass/top surface |
| Shadow | Navy 12–18% | `#1C2B4A` at 12–18% alpha | All soft shadows (never pure black) |

**Text-on-color rule (accessibility):** ink `#173f45` on every bright fill (turquoise ≈ 6.5:1, coral ≈ 5:1, sunflower ≈ 8.9:1, lavender ≈ 6:1, cream ≈ 12:1). Cream text is only ever used on deep navy. Never white text on turquoise/coral/sunflower.

**Colorblind safety:** player vs. enemy is never color-only — round helmets + star flags (player) vs. spiky helmets + stripe flags (enemy), plus turquoise-vs-coral hue separation that stays distinct under deuteranopia.

## 2. Typography

Two self-hosted variable fonts (subsetted woff2, bundled in-repo — zero network after first load, see research/pwa.md §3):

- **Bricolage Grotesque Variable** — display face. Game title, screen headings, **huge numbers**, button labels. Weights 700–800; use its optical-size axis wide for hero moments. Slightly irregular, hand-toy character.
- **Manrope Variable** — UI/body face. HUD labels, Pip dialogue, settings, parent gate. Weights 500–800; geometric, highly legible at small sizes.

**Type scale (390px portrait reference):**

| Style | Font | Size | Weight | Notes |
|-------|------|------|--------|-------|
| Hero number | Bricolage | 64–96px | 800 | Coins/cadets/health in HUD; tight tracking; `font-variant-numeric: tabular-nums` where supported |
| H1 screen title | Bricolage | 32px | 800 | e.g. "Pick your fort" |
| H2 / panel title | Bricolage | 24px | 700 | |
| Button label | Manrope | 20px | 800 | All-caps avoided; sentence case |
| Body / Pip line | Manrope | 18px | 650 | Max ~6 words per Pip bubble, 2 lines max |
| Caption | Manrope | 16px | 600 | 16px absolute minimum — nothing smaller for age 7 |

*State on 2026-12-22:* the game does not meet this yet. Text a child reads during play, on the map and on the result card is now at least 12 px (it was 8-11 px); some menu decoration is still smaller.

Numbers are always Bricolage 800 and always the biggest thing in their container — the child reads game state from numerals before words. Numerals are locale-formatted (`Intl.NumberFormat`) and pills grow with content so no locale overflows.

**Localization (default Dutch · French · German · English):** all copy is externalized per locale (research/child-ux.md §8). Design with **+30–40% text-expansion headroom** for DE/FR: buttons and pills size to their label, labels may wrap to two lines, and no text sits in a fixed-width box. Font subsets cover NL/FR/DE glyphs (é, ü, ß, ij). Layouts are verified with the longest (German) strings on the smallest supported screen.

## 3. Shape language

- **Rounded everything:** squircles and capsule forms; chunky bevels; thick soft navy outlines (3–4px at 2×) like ink in a picture book.
- **Tactile buttons:** every button is a toy block — colored top face, darker "base" edge below (Sunflower Deep under Sunflower, etc.), soft navy shadow; press = translateY(3px) + shadow shrink. Min target 64px, primary 88px.
- **Floating islands:** rounded sand-cream top disk (`#F8E9CB`) over a tapered, rounded underside (lavender-to-navy gradient rock), gentle bob; small islands drift near big ones.
- **Forts:** stacked rounded blocks with rounded crenellations, a flag pole with an expressive wavy flag, and a wind-up key on the side — the fort is literally a wind-up toy.
- **Trees:** lollipop — short navy trunk + round blob canopy in Turquoise Deep, Lavender, or Sunflower.
- **Roads:** thick cream ribbons (`#FFFBF1`) with navy dashed center line, curving between fort and dock; tiny round bridges where roads leave an island.
- **Cadets:** tiny round capsule bodies with big helmet domes; player = round helmet + turquoise, enemy = spiky helmet + coral.
- **Clouds:** solid puffs with a lit top and a flat shaded foot, drifting round the island below its rim; none lies under a fort. The volcano keeps its see-through smoke. A landscape with a clear sky (high-tech, desert, crystal) has none.
- **The world below:** far under the floating island lies a painted landscape of its own kind (sea with isles, woods, dunes, a village or city by night, rivers of lava), a different one on every level. It is scenery, not a place: hazed towards the sky colour, with low contrast, so that the island, its numbers, flags and roads stay the clearest things on screen. Nothing in it moves. Battery saver keeps the plain colour of the sky.

## 4. Pip, the guide

A small orange fox (`#FF8A3D`) with cream muzzle/belly/tail-tip (`#FFE9D2`), deep navy eyes and nose, a turquoise neckerchief (player color), and a tiny wind-up key on his back — he's the tabletop's toy master.

- **Roles:** greeter on first launch; tip-giver (speech bubble, Manrope 650, ≤ 6 words, with a speaker icon for on-device read-aloud via `speechSynthesis` — no network); celebrator (pounce + play bow + confetti on wins); comforter ("oops" face + encouraging line on losses — never shame).
- **Placement:** corners only, never overlapping touch targets; dismissible; idles with a slow blink and tail wag.
- **Expressions:** cheer, think, oops, wow — four poses, swapped by game state.

## 5. Mobile layout (portrait, 390×844 reference)

Safe-area aware: HUD sits below `env(safe-area-inset-top)`, action bar above `env(safe-area-inset-bottom)`; nothing interactive within 8px of a screen edge.

1. **Top HUD** — three chunky cream pills with colored icon chips and huge Bricolage numbers: coins (sunflower coin), cadets (turquoise helmet), fort health (navy heart-block). Pills are `Cream Light` with navy text.
2. **Central 3D board** — fills all space between HUD and action bar. One-finger drag orbits/pans the tabletop; tap selects a fort; drag from the cadet tray deploys. A first-run helper overlay shows a finger icon + dashed arc + "Drag to look around" (Manrope 800, 18px), dismissed by the first successful drag.
3. **Bottom action/progress** — large round primary button (88px, Sunflower, navy label, e.g. "March!"), flanked by 64px round secondary buttons (sound, Pip hint); progress shown as 3 chunky stars (Lavender Mist outline → Sunflower fill) above the button row.

Landscape and tablet: same composition, board widens, HUD pills move to top corners, action bar becomes a right-side rail.

A phone on its side is not played on since the turn screen (`src/ui/turn.js`): it asks to hold the phone upright, and a battle waits in the pause menu. A phone is a touch screen with a short side under 600 px (`src/platform/sideways.js`); tablets and computers keep both ways up.

## 6. Motion

Wind-up-toy physics: springy, slightly overshooting, never floaty-linear.

- **Easing:** spring curve `cubic-bezier(0.34, 1.56, 0.64, 1)` for pops; soft ease-out for panels.
- **Durations:** micro-feedback 120–200ms; UI transitions 240–320ms; celebrations 600–900ms.
- **Ambient:** islands bob ±4px (~0.2Hz), flags flutter on a sine wave, clouds drift slowly (the world below stands still), Pip breathes, blinks, looks round and swishes his tail. Ambient motion is subtle enough to ignore.
- **Pip:** drawn in parts (`<symbol id="pip-fox">`), moved by CSS (`src/ui/features/pip-motion-css.js`) after how a real fox moves (`docs/research/fox-motion.md`). His ears turn first, the head follows, the tail comes last; no paw waves beside his head, and the two front paws never do the same at once. No two little movements share a period. Moods: waiting, greeting (menu and dialogs: ears out, mouth open, wriggling, one paw patting), cheer (won, or a fort taken: two pounces over a curve, each with a play bow), point (hint: nose up to the board, one paw held up), oops (lost: low, ears flat, a paw against his cheek), tired (rest screen), think (restoring the island: head cocking side to side). A cheer and an oops are seen to their end. The loading hop moves the whole `<svg>`, so that it keeps running while the game is built. Calm motion shows one still pose per mood.
- **Feedback:** button press squash; coin pop arcs to the HUD coin pill and the number tick-rolls up; valid drop = green-free "click" scale-pulse + light haptic (`navigator.vibrate`, Android; visual-only on iOS); win = confetti burst in palette colors, the child's forts cheer one by one (gold ring and burst, from the fort taken last), then star fill.
- **Reduced motion:** `prefers-reduced-motion` disables bob/flutter/confetti/tick-roll; opacity fades ≤ 150ms remain.

## 7. Accessibility for age 7

- **Targets:** ≥ 64px everywhere, 88px primary, ≥ 12px spacing, 24px forgiving hit-slop on drag targets; tap-and-hold works as an alternative to dragging; no multi-touch or precise gestures required.
- **Contrast:** text rules in §1 (navy on bright fills); focus rings are 3px navy + 3px cream halo, visible on every fill.
- **No reading required for the core loop:** iconography + Pip voice lines carry meaning; all text is short words, ≤ 2 lines, ≥ 16px; read-aloud button on every Pip bubble (on-device TTS).
- **Emotional safety:** no timers, no lives lost, no harsh fail states — a loss is "oops, let's try again!" with a visible consolation (Pip adds a cadet); pause from anywhere; sound mutable, default 60%, no sudden loud effects.
- **Colorblind & low-vision:** shape + color + icon redundancy (§1); huge numbers; zoom-agnostic layout (CSS-sized canvas, capped DPR per research.md B1).
- **5-second rule:** a new 7-year-old understands the goal within 5 seconds of first launch — validated in playtests with real kids.

## 8. Adaptive quality tiers

Auto-selected at boot (device probe) and adjusted at runtime from rolling FPS with hysteresis (downgrade after 3s < 45fps; upgrade after 10s > 57fps; at most one change per 30s). Parent-visible in settings; manual override persists. Draw-call budgets verified via `renderer.info` (research/performance.md §4).

| Setting | High | Medium | Low |
|---------|------|--------|-----|
| Pixel-ratio cap | 2.0 | 1.5 | 1.0 |
| Antialias (boot-time context option) | on | on | off |
| Shadows | PCF soft map, 1024px | blob shadows | blob shadows |
| Trees / props per island (instanced) | 40 | 24 | 12 |
| Cadets on field (instanced) | 30 | 20 | 12 |
| Ambient motion (bob, flutter, clouds) | full | reduced | static |
| Target draw calls / frame | ≤ 80 | ≤ 60 | ≤ 40 |

Tier changes rebuild instanced meshes and dispose old GPU resources explicitly — never leak across tiers.

## 9. Hard don'ts

No realistic weapons, gore, or harsh warfare imagery · no generic purple gradients · no glassmorphism or frosted-glass panels · no SaaS card grids or grey-on-white enterprise UI · no red/green sole signaling · no text below 16px · no touch target below 64px · no network fonts, CDNs, or third-party SDKs (zero-network runtime, research/pwa.md) · no hardcoded copy (all strings externalized, NL/FR/DE/EN).
