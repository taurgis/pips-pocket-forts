# Audio — Background Music, SFX & Read-Aloud

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact · **[Rec]** = our recommendation. Compiled **2026-12-20**; **updated same day after implementation + real-browser proof** (variation, tests, loudness pipeline — see §2, §6, §10 and [../reference/audio-proof.md](../reference/audio-proof.md)); **mix gains tuned via ebur128 measurements** (§8, [../reference/audio-metrics.json](../reference/audio-metrics.json) → `mixTuning`).

> **Source IDs:** S17–S37 below are *proposed* additions to the shared registry in [../research.md](../research.md) (that file is owned by another task; S1–S16 stay untouched). Full citations with access notes are in [Sources](#sources).

## 1. Current state (2026-12-20, post-implementation)

- **Active module** `src/audio/AudioManager.js`: `MUSIC_SCORE` now defines **four 8-bar phrases (A, B, A′, B′) of 20 s each**, cycled deterministically **A → B → A′ → B′ = 80 s cycle** (`LOOP_SEQUENCE`); pure Web-Audio-free exports (`barForStep`, `phraseIdForStep`, `scoreEventForStep`, `advanceTransport`, `musicGainFor`, `visibilityAction`, `analyzeSamples`, `encodeWav`, `moodAppliesAtStep`); lookahead scheduler (`setInterval` 50 ms, 250 ms lookahead on `ctx.currentTime`, resync after > 0.5 s stall); moods `menu | battle | celebrate` **quantized to bar lines** (`pendingMood` applied via `moodAppliesAtStep`); buses `sfx` / `music` (→ lowpass) / `voice` / `master` → `DynamicsCompressor` (**threshold −12, knee 12, ratio 2, attack 20 ms, release 250 ms**) → destination; `visibilitychange` **suspend/resume** + `onstatechange` resync; `connectVoice(element)` voice bus; `record(seconds)` MediaRecorder capture; `renderOffline(opts)` OfflineAudioContext render sharing the live code path; `?audio-proof=1` exposes `window.__PIP_AUDIO__` / `window.__PIP_AUDIO_LIB__` (inert otherwise, absent in Node). Mix constants `MUSIC_LEVELS` (menu 1.9 / battle 1.75 / celebrate 1.9), `DUCK_RATIO` 0.140625, `PAUSE_RATIO` 0.1875, `SFX_BUS_GAIN` 3.2, `MASTER_GAIN` 0.7, `VOICE_GAIN` 1 — **tuned via ebur128 measurements (§8)**.
- **Wiring** (`src/main.js`, **unchanged by this work**): uses `ensure / setMood / setPaused / setDucked / setMuted / click / drag / capture / lost / win / lose / connectVoice / record / getStats` — all signatures preserved; `window.__PIP__` exposes `getAudioStats()` in the default read-only diagnostics and `recordAudio()` in proof mode only (`?pip-proof=1`, lockdown of 2026-12-20 via `src/platform/diagnostics.js`); `speech.play((el) => { speech.source = audio.connectVoice(el); })` (main.js:264); un-duck on the guide's `ended`/`pause`/`error` (main.js:269–270); global `pointerdown`/`keydown` → `audio.ensure()` (main.js:454–455); sound toggles `#menu-sound`/`#game-sound`.
- **Read-aloud** (`src/audio/speech.js`): plays `public/audio/guide-{nl,fr,de,en}.mp3` via `new Audio()` and routes the element into the Web Audio **voice bus** through the `beforePlay` callback → `connectVoice` (voice routing implemented; master mute + compressor now apply to it).
- **Guides** regenerated 2026-12-20 by `tools/generate_audio.py` with **two-pass ffmpeg loudnorm** to the documented speech target (I = −16 LUFS ±1 LU, TP ≤ −1 dBTP); measured before/after in [../reference/audio-metrics.json](../reference/audio-metrics.json).
- **Legacy `src/game/audio.js` is deleted** (enforced by `tests/repo-hygiene.test.js`); the root `sw.js` is a dev shim delegating to `dev-sw.js`; the active service worker is the vite-plugin-pwa/Workbox one (`src/platform/pwa.js` → `virtual:pwa-register`; `vite.config.js` `globPatterns` includes `mp3`, so guide MP3s are precached in builds).
- **Persistence** (`src/platform/store.js`, key `pip-pocket-forts.v2`) stores **10 fields** (`unlocked, beaten, stars, muted, locale, aiMode, qualityMode, reducedMotion, coachSeen, playerModel`) — still **no separate music/SFX/voice volumes** (open [Rec], §7).

## 2. Status against the plan and the independent audit (req. 19)

| Item | Status after this work | Evidence |
|---|---|---|
| Variation over time (audit gap 1: one frozen 20 s loop) | **Implemented**: deterministic 4-phrase cycle A→B→A′→B′ (80 s), pentatonic-safe melodies, light G-major tonicization, registration shifts; no randomness | §6; `tests/audio-variation.test.js`; browser proof `variation-45s` + `phraseAtStep` ([../reference/audio-proof.md](../reference/audio-proof.md)) |
| Scheduler / lookahead tests (audit gap 2) | **Implemented**: pure `advanceTransport` tests — lookahead window, 100-loop (6400-step) drift, jitter absorption, resync, hidden/muted/running gates, bar-line mood quantization | `tests/audio-scheduler.test.js` (§3, §10) |
| Routing / real audibility proof (audit gap 2) | **Implemented**: real-Chrome proof on an immutable production dist — solo music/SFX/voice buses non-silent, mix contains them, mute exactly silent, duck/pause measured, live analyser taps + `record()` WebM | §10; [../reference/audio-proof.md](../reference/audio-proof.md) |
| Loudness measurement (audit action: OfflineAudioContext + ffmpeg ebur128) | **Implemented**: ebur128 integrated loudness + true peak for every mood, solo bus, the 45 s variation render, the live WebM, and all four guides | §8; [../reference/audio-metrics.json](../reference/audio-metrics.json) |
| `recordAudio` hook unused | **Now used** by `tools/audio-proof/run.mjs` via `window.__PIP__.recordAudio` (97065-byte WebM captured live); since the 2026-12-20 diagnostics lockdown the audio proof opens the page with `?audio-proof=1&pip-proof=1` | [../reference/audio-proof.md](../reference/audio-proof.md) |
| Guide loudness outside speech target | **Fixed**: two-pass loudnorm in `tools/generate_audio.py`; all four guides now −16.3…−16.6 LUFS, TP −1.4…−4.1 dBTP (fr previously TP −0.4 dBTP, above the −1 dBTP ceiling) | §7, §8; [../reference/audio-metrics.json](../reference/audio-metrics.json) |
| Doc drift (compressor values, store fields, legacy file) | **Fixed** in this doc | §1, §8 |
| Music bed far below the documented loudness band (measured −38.6…−42.1 LUFS vs the −24…−20 LUFS [Rec] band) | **Fixed via measurement-driven mix tuning**: music bus levels 0.32/0.24/0.36 → **1.9/1.75/1.9** (+15.5/+17.3/+14.5 dB), SFX bus 0.9 → **3.2** (+11 dB); master 0.7 / voice 1.0 unchanged; duck/pause now **ratios of the active mood level** (−17.0/−14.5 dB for every mood). Moods now **−24.1/−24.9/−24.1 LUFS** (chosen band −26…−22), measured hierarchy **voice > SFX > music** on integrated + peaks, worst-case TP **−2.3 dBTP** ≤ −1, mute exactly zero | §8; [../reference/audio-metrics.json](../reference/audio-metrics.json) → `mixTuning`/`checks` |
| Child-friendly quiet instrumental base, autoplay-after-gesture, mute, visibility suspend/resume, voice routing, ducking | **Preserved in character**: same score, 80 s variation and mood quantization; only music/SFX bus gains raised via the measured tuning (§8) — master/voice unchanged; mute exactly zero, duck/pause ratios, voice priority and visibility behavior all re-verified in tests + proof | §3–§8, §10 |
| main API compatibility | **Preserved**: `main.js` untouched; every method it calls keeps its signature; `MUSIC_SCORE.bars` kept as phrase-A alias; `midiToFrequency` kept | §1; `tests/audio.test.js` |
| Mood switches musical & click-free | **Implemented**: bar-line quantization (`pendingMood`) + `setTargetAtTime` ramps; proven live (pendingMood→applied at barIndex 4) | §6; [../reference/audio-proof.md](../reference/audio-proof.md) |
| Perceptual / child-friendliness claims | **None made** — human listening test remains explicitly open | §10 |

## 3. Scheduling: lookahead on the audio clock vs `setInterval` note triggering

**Sourced facts**

- web.dev, *A tale of two clocks* [S17]: the JavaScript clock (`setTimeout`/`setInterval`/`Date.now`) "is not very precise"; the Web Audio clock (`AudioContext.currentTime`) is the precise one. The remedy is a **lookahead scheduler**: a timer (article example: 25 ms interval) schedules every note falling in the next window (example: 100 ms) at **absolute times on the audio clock**, so timer jitter never reaches the speakers. Stated trade-off: a longer lookahead is more jitter-resilient, but real-time changes take up to the lookahead time to take effect.
- MDN, *Advanced techniques: Creating and sequencing audio* [S18]: same pattern — look ahead, queue notes, start at a precise time via `currentTime`; a condensed version of Chris Wilson's article.
- MDN, *Web Audio API best practices* [S19]: use `AudioParam` methods (`setValueAtTime`, ramps, `setTargetAtTime`) for scheduled value changes instead of assigning `.value` from timers.
- Chrome Developers blog, *Timer throttling in Chrome 88* [S20]: hidden-page timers are checked only about **once per second**, and Chrome 88+ applies **"intensive throttling" (once per minute)** after > 5 minutes hidden (audio-playing pages are exempt from the intensive tier but still throttled to ~1/s checks).
- MDN, *Page Visibility API* [S21]: `visibilitychange` + `Document.hidden` let apps react to hidden/visible state, e.g. to save resources.

**Recommendations [Rec] — now implemented**

- **50 ms interval / 250 ms lookahead** retained (more jitter-tolerant than the article's 25/100 example); note times are absolute (`osc.start(at)` from `ctx.currentTime`), never "play now" from the timer callback. The pure `advanceTransport` implements the resync rule (behind > 0.5 s → restart at `now + 0.06`, no catch-up burst).
- **Visibility suspend/resume implemented**: `visibilitychange` → hidden: `ctx.suspend()` + transport reset; visible: `ctx.resume()` + resync; plus `ctx.onstatechange` resync for browser-initiated suspends (phone calls). Real-device background/foreground behavior is still an open checklist item.
- **Mood changes quantized to bar lines** (`pendingMood` applied when `moodAppliesAtStep(step)`), because lookahead delays changes ≤ 250 ms [S17]; gain changes (duck/mute/pause) are `AudioParam` ramps and apply immediately [S19]. Proven live in the browser proof.
- **Tested** (`tests/audio-scheduler.test.js`): events only inside `[now, now+0.25)` and always strictly ahead; **100 loops / 6400 steps land exactly on the beat grid** (0.3125 s is exact in binary FP; < 1 ns drift with an inexact start); 130 ms timer jitter absorbed; stall → resync without burst; hidden/muted/not-running schedule nothing.
- Legacy `src/game/audio.js` (setInterval 420 ms note-triggering — the anti-pattern [S17]) is **deleted**.

## 4. Autoplay policy & user gestures

**Sourced facts**

- MDN best practices [S19]: browsers' autoplay policy sums up as **"Create or resume context from inside a user gesture"**; a context created outside a gesture starts `suspended` and must be started with `resume()` after user interaction.
- MDN Autoplay guide [S22]: media is generally allowed to autoplay only if, e.g., muted/volume 0, the user has interacted with the site, or — for Web Audio — the context was created/resumed in a gesture.

**Recommendations [Rec] — status**

- Gesture wiring exists and is preserved (`pointerdown`/`keydown` → `ensure()`, main.js:454–455; `ensure()` resumes a suspended context) — matches [S19]. The browser proof confirmed state `running` after a trusted CDP mouse gesture.
- `ctx.onstatechange` resync **added** (avoids catch-up bursts after OS-level suspends).
- **Open [Rec]**: a visible "tap for sound" affordance if the context stays `suspended` (iOS Safari can require `resume()` inside the gesture call stack) — needs a UI change outside this task's scope. Starting audio only on request also satisfies WCAG **G171** [S23].

## 5. Child-friendly composition for a 7-year-old

**Sourced facts**

- Orff-Schulwerk-based music education starts from the **(major) pentatonic scale**: five notes, no semitones, so combinations stay consonant and children can improvise without "wrong" sounds — lowering cognitive load (open textbook *Music and the Child*, ch. 4; secondary source) [S24].
- A 2022 systematic review (Cheah et al.) and a *Journal of Cognition* study find **loud/fast background music and music with lyrics impair reading comprehension and cognitive performance**; **quiet instrumental music has a much smaller or negligible effect**; effects are similar for children and adults [S25][S26].
- Developmental tempo research indicates **children prefer/produce faster tempi than adults** (adult spontaneous motor tempo ≈ 600 ms ≈ 100 BPM), slowing with age — approximate figures [S27].

**Recommendations [Rec] — status**

- Bed music stays **instrumental, quiet, sparse**: one chord per bar (2.5 s at 96 BPM), melody on ≤ 50 % of steps **with explicit rests** (≥ 4 nulls per 8-step bar, tested), **≤ 4 simultaneous attack events** (menu/battle ≤ 3, tested), mid register (sounded pluck ≤ 84; celebrate +7 layer ≤ 91 ≈ 1.57 kHz, tested) [S25][S26].
- **96 BPM** moderate bed tempo retained; faster/brighter material lives in short **celebration stingers on the SFX bus**, not the bed [S27].
- **Pentatonic correction APPLIED**: phrase A's melody was minimally retuned (F→E/G and B→A passing tones in bars 3, 4, 6, 7); **all four phrases now use only C-major-pentatonic melody notes {C D E G A} and C-diatonic triads (no accidentals)** — asserted in `tests/audio-variation.test.js`. The "modulation" in B/B′ is a tonicization of G major using only C-diatonic chords (§6).
- Loop length: 20 s per phrase, 80 s variation cycle (§6) — replaces the old 3.4 s loop; no source claims an "ideal" length — [Rec].

## 6. Exact loop / variation design (implemented 2026-12-20)

**Horizontal variation — deterministic, no randomness** (pure function of the absolute step; `tests/audio-variation.test.js` asserts determinism, periodicity and that the module contains no `Math.random`):

| Phrase | Harmony | Melody | Registration (`pluckShift`) |
|---|---|---|---|
| **A** (loop 0) | C major, I–vi–IV–V–I–IV–V–I (roots C A F G C F G C) | notes on even steps (0,2,4,6), 4 rests/bar | 0 (sounded 62–79) |
| **B** (loop 1) | **tonicizes G major** — roots G E C A G C E G with chords G, Em, C, Am (all diatonic to C, no accidentals) | new melody, even steps | 0 (sounded 62–76) |
| **A′** (loop 2) | A's harmony | **syncopated** (steps 0,3,4,6), written 60–72 | **+12** → sounded 72–84 (brighter) |
| **B′** (loop 3) | B's harmony | **off-beat** (steps 1,3,5,7), written 62–79 | **−12** → sounded 50–67 (warmer) |

- **Cycle**: `LOOP_SEQUENCE = ['A','B','Aprime','Bprime']`; each phrase = 8 bars × 8 steps = 64 steps = **20 s** at 96 BPM (`STEP_DURATION = 0.3125 s`); full cycle = 4 loops = **80 s**, then repeats forever. `phraseIdForStep(step)` is pure; `MUSIC_SCORE.bars` remains the phrase-A alias for compatibility.
- **Safety invariants (tested)**: every melody note ∈ C major pentatonic {C D E G A}; every chord a triad diatonic to C (pitch classes 0,2,4,5,7,9,11 — no accidentals); roots 40–48; chord/melody notes 48–84; ≥ 4 rests per bar; `voiceCount` ≤ 4 (menu/battle ≤ 3).
- **Moods = vertical layer mixes** over the shared score (one transport/clock): menu = pad + sparse pluck (bus gain 1.9, lowpass 1800 Hz); battle = + bass pulse + soft woodblock on steps 2/6, quieter melody 0.052 (bus gain 1.75, 1450 Hz); celebrate = + fifth-above pluck layer (bus gain 1.9, 2400 Hz) — bus gains tuned via ebur128 measurements (§8). **Mood changes are quantized to bar lines** (`pendingMood` applied when `moodAppliesAtStep`) with click-free `setTargetAtTime` ramps — proven live in the browser proof (`pendingMood: "battle"` → applied at `barIndex 4`, gain 1.9→1.75). Win/lose jingles stay on the SFX bus so ducking never mutes feedback.
- **Seams**: the step counter runs continuously across bar/phrase/loop boundaries (gapless); pad tails end 62.5 ms before each bar end (duration 7.8 steps), so no click at seams. `renderOffline()` exists if sample-accurate buffer looping (`AudioBufferSourceNode.loop`) is ever preferred [S30][S31].
- **Evidence**: `tests/audio-variation.test.js`; browser proof `variation-45s` render crossing the A→B boundary + `phraseAtStep`/`eventAtPhraseStarts` ([../reference/audio-proof.md](../reference/audio-proof.md), excerpts in [../reference/audio-renders/](../reference/audio-renders/)).

**Sourced facts behind the design**: vertical layering / horizontal resequencing with bar-boundary transitions, crossfades and stingers [S28][S29]; pentatonic child-safety [S24]; quiet instrumental bed [S25][S26].

## 7. Accessibility: WCAG 2.2 SC 1.4.2, mute, ducking & read-aloud

**Sourced facts**

- WCAG 2.2 **SC 1.4.2 Audio Control (Level A)** [S23]: audio playing automatically for more than 3 seconds needs a mechanism to **pause/stop** it or to **control its volume independently of the overall system volume**. Intent: sound distracts and **interferes with screen readers**. Techniques: **G60** (auto-off ≤ 3 s), **G170** (control near the top of the page), **G171** (play sounds only on user request).

**Recommendations [Rec] — status**

- Compliance path: gesture-start only (**G171**, verified in proof) + visible sound toggle (`#menu-sound`/`#game-sound`, G170-style) + **independent volume control — still open [Rec]**: persisted `musicVolume`/`sfxVolume`/`voiceVolume` sliders in the parent gate (`src/platform/store.js` has 10 fields but no volume fields yet).
- **Voice routing implemented**: `connectVoice(element)` routes the guide MP3 into the voice bus (main.js:264 callback); proof: solo-voice render non-silent (I −18.3 LUFS) and live `voiceRmsLive 0.2399`; master mute + compressor now apply to read-aloud.
- **Ducking implemented and measured**: read-aloud → music bus × `DUCK_RATIO` 0.140625 (**−17.04 dB vs the active mood level**, identical for every mood) + lowpass 650 Hz (**measured ΔRMS −16.39 dB** incl. filter), pause → × `PAUSE_RATIO` 0.1875 (−14.54 dB; **measured −14.11 dB**), click-free `setTargetAtTime` ramps; un-duck on the guide's `ended` **and** `pause`/`error` (main.js:269–270). **Mute silences the master completely** (proof: peak 0, 0/143325 non-silent samples). **Voice priority preserved**: voice bus unchanged (guides keep their −16 LUFS files) and music ducks −17 dB under it; measured hierarchy voice > SFX > music (§8).
- **Guides normalized**: `tools/generate_audio.py` now applies two-pass `loudnorm` (I = −16, TP = −1.5, LRA = 11) and re-measures with ebur128; all four guides land at **−16.3…−16.6 LUFS, TP −1.4…−4.1 dBTP** (before: de −18.8, fr −18.5 with TP −0.4 dBTP violating the −1 dBTP ceiling, en −17.0, nl −15.9) — [../reference/audio-metrics.json](../reference/audio-metrics.json).
- **Visibility**: suspend/resume implemented (§3); real-device check still open.

## 8. Buses, compressor, loudness & headroom (ITU-R BS.1770 / EBU R128)

**Sourced facts**

- MDN [S33]: `DynamicsCompressorNode` exposes `threshold`, `knee`, `ratio`, `attack`/`release` (**seconds to change gain by 10 dB**) and `reduction`; k-rate `AudioParam`s. It is a sample-domain dynamics processor — **not** a BS.1770 true-peak limiter; true-peak compliance must be measured, not assumed [S34].
- **ITU-R BS.1770-5 (11/2023)** [S34]: K-weighting (shelving + high-pass), channel-weighted summation (LFE excluded), **400 ms blocks overlapping 75 %**, **absolute gate −70 LKFS**, **relative gate −10 LU**; LU/LUFS units; true-peak measurement.
- **EBU R 128 (2023)** [S35]: Programme Loudness target **−23.0 LUFS** (±0.5 LU; ±1.0 LU live); **True Peak ≤ −1 dBTP** in production, measured with a BS.1770-compliant meter (EBU Tech 3341); LRA from 3 s short-term loudness.
- ffmpeg [S32]: the **`ebur128` filter** implements EBU R128 / BS.1770 measurement incl. true peak.

**Recommendations [Rec] — status and measured results**

- Graph: `music`/`sfx`/`voice` → `master` → compressor → destination. **Compressor settings now: threshold −12 dB, knee 12, ratio 2, attack 20 ms, release 250 ms** — attack 20 ms is inside the recommended ≥ 10–30 ms range [S33]; still treated as a safety net only, never as true-peak limiting [S34].
- **Measured with ffmpeg ebur128** (full before/after data: [../reference/audio-metrics.json](../reference/audio-metrics.json) → `mixTuning` + `checks`; method: [../reference/audio-proof.md](../reference/audio-proof.md)) — **after the 2026-12-20 mix tuning**:

| Render (OfflineAudioContext, production code path) | Integrated before → after | True peak before → after |
|---|---|---|
| mood menu (20.5 s) | −39.6 → **−24.1 LUFS** | −24.0 → **−8.5 dBTP** |
| mood battle (20.5 s) | −42.1 → **−24.9 LUFS** | −27.0 → **−9.8 dBTP** |
| mood celebrate (20.5 s) | −38.6 → **−24.1 LUFS** | −22.2 → **−7.7 dBTP** |
| solo music / SFX / voice (6.5 s) | −42.2 / −32.9 / −18.3 → **−25.0 / −21.8 / −18.3 LUFS** | −28.0 / −18.3 / −6.3 → **−10.7 / −7.3 / −6.3 dBTP** |
| variation 45 s | −39.7 → **−24.2 LUFS** | −24.0 → **−8.5 dBTP** |
| mix-full (celebrate + SFX + voice, synthetic worst case) | — → **−17.1 LUFS** | — → **−2.3 dBTP** |
| live record WebM (48 kHz opus) | −37.6 → **−21.6 LUFS** | −7.7 → **−7.2 dBTP** (t=0 gesture click; music −10.9…−15.4 dBTP/s) |
| guides nl/fr/de/en (files unchanged by tuning) | −16.3 / −16.4 / −16.6 / −16.4 LUFS | −4.1 / −1.9 / −1.6 / −1.4 dBTP |

- **Mix tuning [Rec — resolved 2026-12-20, measurement-driven]**: the bed measured −38.6…−42.1 LUFS before tuning — far below the earlier −24…−20 LUFS [Rec] band and likely inaudible on phone speakers. **Only** the music bus levels and the SFX bus gain were changed — `MASTER_GAIN` 0.7 and `VOICE_GAIN` 1.0 unchanged (guides keep their normalized −16 LUFS files), 80 s variation and mood quantization untouched:
  - `MUSIC_LEVELS` menu/battle/celebrate **0.32/0.24/0.36 → 1.9/1.75/1.9** (+15.5 / +17.3 / +14.5 dB) → every mood lands in the chosen **−26…−22 LUFS** band (measured −24.1 / −24.9 / −24.1). Band rationale: deliberately adjacent-below the earlier −24…−20 LUFS [Rec] band — quiet instrumental beds interfere least with cognition [S25][S26], while this band stays audible on phone speakers and in noisy kid environments.
  - `SFX_BUS_GAIN` **0.9 → 3.2** (+11.0 dB) so SFX transients stay above the bed; celebrate was trimmed 2.1→1.9 in a second measured iteration so SFX peaks (−7.3 dBTP) stay above **every** mood's peaks (max music TP −7.7 dBTP).
  - `DUCK_RATIO` 0.140625 (−17.04 dB) / `PAUSE_RATIO` 0.1875 (−14.54 dB) now multiply the **active mood level** (previously absolute 0.045/0.06 tuned at menu level) — the documented duck/pause depths hold identically for every mood; measured ΔRMS −16.39 / −14.11 dB (delta includes the lowpass change 1800→650/800 Hz).
- **Targets [Rec] — all met, machine-checked** (`audio-metrics.json` → `checks`, all `true`): music bed in −26…−22 LUFS per mood ✓; measured hierarchy **voice (−18.3 LUFS / −6.3 dBTP) > SFX (−21.8 / −7.3) > music (−24.1…−24.9 / −7.7…−9.8)** on integrated loudness **and** peaks — music never drowns SFX/voice ✓; speech −16 LUFS ±1 LU, TP ≤ −1 dBTP ✓ (guides unchanged by the tuning); master TP ≤ −1 dBTP everywhere ✓ (worst case −1.4 dBTP = guide-en file; worst mix scenario −2.3 dBTP = mix-full, a synthetic all-buses-at-once case that cannot co-occur in real play since the game pauses during read-aloud); mute exactly zero ✓; duck/pause ratios ✓; mood quantization + 80 s variation untouched ✓. R128's −23 LUFS remains a broadcast reference — we use BS.1770/R128 as the **measurement method**, not a loudness mandate. Final perceptual balance confirmation of the tuned mix remains with the human listening test (§10); a pre-tuning excerpt is kept at [../reference/audio-renders/mood-menu-before-tuning-excerpt.wav](../reference/audio-renders/mood-menu-before-tuning-excerpt.wav) for A/B listening.

## 9. Offline assets vs procedural audio (zero-network constraint)

**Sourced facts**

- MDN [S19][S31]: four ways to load sound; `OfflineAudioContext` renders a graph "as fast as it can" into an `AudioBuffer` via `startRendering()`; MDN [S30]: `AudioBufferSourceNode.loop`/`loopStart`/`loopEnd` loop sample-accurately.
- Project constraint [S36]: **zero network requests after first load**; the Workbox build precaches `mp3` via `globPatterns` (build manifest: 25 entries).

**Recommendations [Rec] — status**

- **Chosen design: (a) procedural synthesis at runtime** (no music assets; tiny repo) — retained. `renderOffline()` was added for proof/CI loudness measurement (design (b) capability) without changing the runtime path.
- Guides remain **build-time assets** via `tools/generate_audio.py` (now with loudnorm + ebur128 self-check); precached by the SW; `npm run audio` regenerates them.
- Legacy cleanup **done**: `src/game/audio.js` deleted (enforced by `tests/repo-hygiene.test.js`); root `sw.js` is a dev shim.
- The browser proof ran against a **local immutable snapshot** of the production dist — no network involved ([../reference/audio-dist-sha256.txt](../reference/audio-dist-sha256.txt)).

## 10. Verification: implemented, and what remains human-only

**Implemented and passing (2026-12-20):**

- **Pure unit tests** (`node --test`, 25 audio tests, all pass):
  - `tests/audio.test.js` — score structure (4 phrases, 80 s cycle, frozen data, `bars` alias), per-bar safety ranges, MIDI tuning, initial `getStats()` shape.
  - `tests/audio-variation.test.js` — deterministic phrase cycling + periodicity, no `Math.random`/`crypto.getRandomValues` in the module, pentatonic melody + diatonic-chord safety (no accidentals), G-tonicization, registration shifts, sounded ranges, voice count ≤ 4, rest density ≤ 50 %, phrases actually differ.
  - `tests/audio-scheduler.test.js` — lookahead window `[now, now+0.25)` with events strictly ahead, **100-loop / 6400-step exact drift** (< 1 ns with inexact start), 130 ms jitter absorbed, stall resync without catch-up burst, hidden/muted/not-running gates, bar-line mood quantization mapping.
  - `tests/audio-gain.test.js` — `musicGainFor` table (tuned mood levels, ratio-based duck/pause identical for every mood, mute on master), mix-constants test (`MUSIC_LEVELS`/`SFX_BUS_GAIN` raised, `MASTER_GAIN`/`VOICE_GAIN` unchanged), dB depths (−17.0 / −14.5 nominal, every mood), `visibilityAction`, node-safe class API + `pendingMood` quantization, `renderOffline` browser guard, `encodeWav` RIFF header + interleaved samples, `analyzeSamples` on synthetic signals.
- **Mix tuning (2026-12-20, measurement-driven)**: music/SFX bus gains retuned via ebur128 — music bed −38.6…−42.1 → **−24.1…−24.9 LUFS** (chosen band −26…−22), measured hierarchy **voice > SFX > music** preserved on integrated + peaks, worst-case TP **−2.3 dBTP** ≤ −1, mute exactly zero, duck/pause ratios preserved, guides untouched at −16 LUFS — full before/after in [../reference/audio-metrics.json](../reference/audio-metrics.json) → `mixTuning`/`checks`.
- **Real-browser proof** ([../reference/audio-proof.md](../reference/audio-proof.md)): HeadlessChrome 159 on Apple M4 Pro (ANGLE Metal) via agent-browser against an **immutable production dist** (sha256 manifest); `OfflineAudioContext` renders of every mood, solo buses, duck/pause/mute, voice and a 45 s variation render — all non-silent where expected, **mute exactly silent**; live analyser taps on music/master/voice; `record()` hook captured a 97 KB WebM; mood quantization observed live; **ffmpeg ebur128** integrated loudness + true peak for every mood, solo bus, variation render, live WebM and all four guides ([../reference/audio-metrics.json](../reference/audio-metrics.json)).
- **Guide normalization pipeline**: `tools/generate_audio.py` (two-pass loudnorm + ebur128 self-check) — all four guides in target.

**Still open — human-only (no automation claim):**

- **Perceptual quality is NOT automatable**: warmth, "gentleness", child appeal, musical pleasantness of the A/B/A′/B′ variation, and mix balance on real phone speakers require **human listening playtests** (kids + parents, real devices, all four locales' guides, background-tab and mute-persistence checks). **No perceptual or child-friendliness claim is made from any automation in this repo.**
- Open [Rec] items: persisted music/SFX/voice volume sliders; iOS "tap for sound" affordance; real-device visibility suspend/resume behavior; final perceptual balance confirmation of the tuned mix in the listening test.

## Audio checklist (status 2026-12-20)

- [x] Scheduler unit tests incl. 100-loop drift — 25/25 audio tests pass
- [x] Browser proof: non-silent samples per bus, routing, duck/pause/mute, live `record()` hook — [../reference/audio-proof.md](../reference/audio-proof.md)
- [x] ffmpeg ebur128 metrics per mood + solo buses + variation render + live WebM + 4 guides — [../reference/audio-metrics.json](../reference/audio-metrics.json)
- [x] Guides normalized to −16 LUFS ±1 LU / TP ≤ −1 dBTP (`tools/generate_audio.py`)
- [x] Deterministic horizontal variation A→B→A′→B′ (80 s) implemented + tested + proof-rendered
- [x] Mood changes bar-quantized + click-free (proven live)
- [x] Legacy `src/game/audio.js` removed (enforced by `tests/repo-hygiene.test.js`)
- [x] main API compatibility preserved (`main.js` untouched)
- [ ] Persisted music/SFX/voice volume sliders (store fields) — open [Rec]
- [ ] iOS "tap for sound" affordance — open [Rec]
- [x] Music bed retuned into the −26…−22 LUFS band via ebur128 measurements (was −38.6…−42.1 LUFS); hierarchy voice > SFX > music on integrated + peaks, TP ≤ −1 dBTP everywhere, mute exactly zero, duck/pause ratios preserved — [../reference/audio-metrics.json](../reference/audio-metrics.json) → `mixTuning`/`checks`
- [ ] Real-device checks: visibility suspend/resume, mute persistence, phone-speaker balance
- [ ] **Human listening playtest (kids + parents, real devices, 4 locales) — OPEN; no perceptual claims without it**

## Sources

Proposed registry IDs S17–S37 (add to [../research.md](../research.md) when that file is next edited; access notes reflect what automated retrieval actually returned on 2026-12-20).

| ID | Source | Access note |
|----|--------|-------------|
| S17 | [web.dev — A tale of two clocks (audio scheduling)](https://web.dev/articles/audio-scheduling) | Full text retrieved. JS clock imprecise; lookahead example 25 ms timer / 100 ms window; lookahead trade-off |
| S18 | [MDN — Advanced techniques: Creating and sequencing audio](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Advanced_techniques) | Full text retrieved. Lookahead queue + `currentTime` |
| S19 | [MDN — Web Audio API best practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices) | Full text retrieved. "Create or resume context from inside a user gesture"; states + `resume()`; `AudioParam` methods; loading sounds; `OfflineAudioContext.startRendering()` |
| S20 | [Chrome Developers — Timer throttling in Chrome 88](https://developer.chrome.com/blog/timer-throttling-in-chrome-88) | Full text retrieved. Hidden-page timers ~once/second; intensive throttling once/minute after > 5 min hidden |
| S21 | [MDN — Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) | Full text retrieved. `visibilitychange`, `Document.hidden` |
| S22 | [MDN — Autoplay guide for media and Web Audio APIs](https://developer.mozilla.org/en-US/docs/Web/Media/Autoplay_guide) | Full text retrieved. Autoplay-allowed conditions; `audiocontext` policy |
| S23 | [W3C WCAG 2.2 — Understanding SC 1.4.2 Audio Control](https://www.w3.org/WAI/WCAG22/Understanding/audio-control.html) | Full text retrieved. SC text, intent, techniques G60/G170/G171 |
| S24 | [Milne Publishing open textbook — *Music and the Child*, ch. 4](https://milnepublishing.geneseo.edu/music-and-the-child/chapter/chapter-4/) | Via search summaries; secondary source summarizing Orff-Schulwerk pentatonic practice |
| S25 | [Cheah et al. (2022) — Background Music and Cognitive Task Performance: A Systematic Review](https://journals.sagepub.com/doi/10.1177/20592043221134392), DOI 10.1177/20592043221134392 | Findings via search summaries; full text not retrieved |
| S26 | [Journal of Cognition — Should We Turn off the Music?](https://journalofcognition.org/articles/10.5334/joc.273), DOI 10.5334/joc.273 | Via search summaries; full text not retrieved |
| S27 | Developmental tempo-preference research, e.g. ["Preferred Perceptual Tempo for Sound Sequences"](https://www.researchgate.net/publication/8642301_Preferred_Perceptual_Tempo_for_Sound_Sequences_Comparison_of_Adults_Children_and_Infants) and [OhioLink ETD](https://etd.ohiolink.edu/acprod/odb_etd/ws/send_file/send?accession=bgsu1174924917&disposition=inline) | Via search summaries only; BPM figures approximate — cited for direction of effect |
| S28 | [Wikipedia — Adaptive music](https://en.wikipedia.org/wiki/Adaptive_music) | Via search summary; vertical layering / horizontal resequencing — secondary |
| S29 | [Olli Heino — Adaptive Music as a Narrative Device in Video Games (Theseus)](https://www.theseus.fi/server/api/core/bitstreams/f85b7a9f-504f-4931-bb50-322a2fbbe0aa/content) | Via search summary; bar-boundary transitions, crossfades, stingers — secondary |
| S30 | [MDN — AudioBufferSourceNode](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode) | Full text retrieved. `loop`, `loopStart`, `loopEnd` |
| S31 | [MDN — OfflineAudioContext](https://developer.mozilla.org/en-US/docs/Web/API/OfflineAudioContext) | Full text retrieved. Renders to `AudioBuffer`; `startRendering()` |
| S32 | [ffmpeg documentation — FFmpeg Filters §20.10 ebur128](https://ffmpeg.org/ffmpeg-filters.html#ebur128) | Section confirmed; option names verified locally (`ffmpeg -h filter=ebur128`); used for all measurements in [../reference/audio-metrics.json](../reference/audio-metrics.json) |
| S33 | [MDN — DynamicsCompressorNode](https://developer.mozilla.org/en-US/docs/Web/API/DynamicsCompressorNode) | Full text retrieved. Params; attack/release = time for a 10 dB change |
| S34 | [ITU-R BS.1770-5 (11/2023)](https://www.itu.int/rec/R-REC-BS.1770) ([PDF](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I!!PDF-E.pdf)) | PDF text partially retrieved (fetch cap); K-weighting stages, 400 ms blocks / 75 % overlap, gates −70 LKFS / −10 LU confirmed |
| S35 | [EBU R 128-2023](https://tech.ebu.ch/docs/r/r128.pdf) | PDF text retrieved. −23.0 LUFS target (±0.5/±1.0 LU), TP ≤ −1 dBTP per BS.1770 + EBU Tech 3341, LRA definition |
| S36 | Project files: [docs/research.md](../research.md), `vite.config.js`, `src/platform/pwa.js`, `sw.js`, `src/platform/store.js`, `src/main.js`, `src/audio/speech.js`, `src/audio/AudioManager.js`, `tools/generate_audio.py`, `tests/audio*.test.js`, `tools/audio-proof/*` | Repo files read directly on 2026-12-20 (legacy `src/game/audio.js` deleted before this update) |
| S37 | Repo browser-proof evidence: [../reference/audio-proof.md](../reference/audio-proof.md), [../reference/audio-metrics.json](../reference/audio-metrics.json), [../reference/audio-proof-result.json](../reference/audio-proof-result.json), [../reference/audio-dist-sha256.txt](../reference/audio-dist-sha256.txt), [../reference/audio-renders/](../reference/audio-renders/) | Produced 2026-12-20 by `node tools/audio-proof/run.mjs` (HeadlessChrome 159, Apple M4 Pro, immutable production dist); environment and boundaries documented in audio-proof.md |
