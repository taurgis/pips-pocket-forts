# Pip's voice and per-line read-aloud (R13, december 2026)

Roadmap item R13 in [improvement-roadmap-2026-12.md](improvement-roadmap-2026-12.md): a voice-like response from Pip without licensed TTS, and a read-aloud for every line of text (many players are pre-readers).

Changed 2026-12-26: the voice and the reader come from the shared engine (`pips-engine/audio/pip-voice.js` and `read-aloud.js`). `src/audio/pip-voice.js` keeps what is Forts' own: the softer peak and the counts for `getStats()`. The game reads through `createReader`; `src/audio/read-aloud.js` is gone. The sections below describe the same behaviour.

## 1. Pip's chirp voice (`src/audio/pip-voice.js`)

Procedural "animalese": short syllable blips, no samples, no licence questions.

- **Plan (pure):** `planPipLine(text, mood)` splits the line into words and vowel groups (one blip per spoken syllable, accents handled for FR/DE/NL, cap 16 blips ≈ 2 s). Changed 2026-12-22: a word without Latin vowels (Japanese, Chinese, Arabic, Russian and so on) gets about one blip per two letters instead of one in all, because Japanese and Chinese have no spaces and Pip said a whole sentence as a single blip. Pitch = seeded pentatonic step + a per-line contour. The seed is `hashSeed('pip-voice', text, mood)`, so the same string always gives the same chirp.
- **Contours:** `ask` (line ends in `?`, `¿`, `？` or `؟`) is flat, then rises ~8 semitones at the end; `cheer` (`!` or `！`) bounces upward; `calm` drifts down ~4 semitones. Explicit moods override detection.
- **Sound:** per blip 2 oscillators (triangle + a soft octave-up saw) → 1 band-pass filter whose centre follows the vowel (a≈850 Hz … i≈2300 Hz) → short envelope. At most 3 oscillators were the budget, 2 are used. Base ≈ 470 Hz (±6 % per line), clamp 300–1100 Hz.
- **Mix:** into the SFX bus (so master mute, compressor and limiter apply); music dips to 75 % while Pip speaks. Peak estimate before the master: 0.3·vel·1.3 ≈ 0.4.
- **Gate (`PipVoiceGate`):** muted → dropped; still talking → dropped; less than 0.8 s after the previous line ended → dropped. `AudioManager.pipSay` also refuses when the context is missing or not `running` (iOS 15 stays locked until the first tap, so nothing is queued up to burst later).
- **Triggers:** `ui.setCoach` (once per new key), `ui.showToast` for `success`/`lost` tones (Pip's cheers), `ui.showResult` (subtitle line, cheer or calm), and the chirp after the player switches sound on (`onToggleSound`). Everything goes through one callback `callbacks.onPipSay`.
- **Proof:** `renderOffline({ pip: [{ text, at, mood }] })` renders lines on the production graph; `tools/audio-proof/proof.js` now uses it (it used the mp3 before) and the live part calls `pipSay` and taps the SFX bus. `getStats()` exposes `pipLines`/`pipDropped`.

## 2. Per-line read-aloud (`src/audio/read-aloud.js`)

### Research

- Safari (desktop and iOS) implements `speechSynthesis` on top of the OS voices; iOS browsers all use WebKit, so iOS Chrome/Edge behave like Safari ([Readium: SpeechSynthesis in browsers and OSes](https://readium.org/speech/docs/WebSpeech.html)).
- Quirks that matter here, all handled by a silent fallback:
  - `voiceschanged` is not supported before iOS 16 ([caniuse](https://caniuse.com/mdn-api_speechsynthesis_voiceschanged_event)), so we call `getVoices()` at tap time instead of waiting for an event.
  - iOS 14 returned voices with an empty `name` ([WebKit bug 216684](https://bugs.webkit.org/show_bug.cgi?id=216684) / related reports); `pickVoice` skips nameless voices.
  - The list only holds the preinstalled voices; downloaded/enhanced voices are not listed ([WebKit bug 159656 thread](https://bugs.webkit.org/show_bug.cgi?id=159656), [Apple forum](https://developer.apple.com/forums/thread/723503)), `default` is `true` for every voice, and a language can vanish when its enhanced voice is installed ([Readium](https://readium.org/speech/docs/WebSpeech.html)). So: never rely on a particular voice, and if the language has no voice we say nothing.
  - Offline: the voices are on-device, so speaking works without network. I could not find an iOS 15-specific offline report; this is inferred from "voices are local", and unverified on a real iPad Air 2 (see risks).
- Licence: the macOS licence is generally read as allowing personal use of `say`/system voices but not recording and redistributing them commercially or publicly ([Apple Developer Forums: commercial use of Apple TTS voices](https://developer.apple.com/forums/thread/776244), [Apple Support discussion on redistributing `say` output](https://discussions.apple.com/thread/4736140); secondary sources, the licence text itself was not retrievable here and differs per macOS version). Live `speechSynthesis` does not redistribute anything: the device speaks with its own voice for its own user. Shipping rendered files does redistribute.

### Decision

1. **Use live `speechSynthesis`** for all read-aloud, as a progressive enhancement (the feature stays hidden-safe: no voice ⇒ friendly toast, no crash).
2. **Delete the shipped mp3s.** `public/audio/guide-{nl,fr,de,en}.mp3` were `macOS say` renders (`tools/generate_audio.py`); the licence risk flagged in [copyright-licensing.md](copyright-licensing.md) row 4 is clear and live synthesis fully replaces them (the how-to text is read from the locale strings, so it can never drift from the screen). Removed: the four mp3s, `tools/generate_audio.py`, the `npm run audio` script, `src/audio/speech.js` (`SpeechGuide`), the `mp3` glob in the Workbox precache, and the mp3 references in `tools/audio-proof`. This also saves ~364 KB of precache.
3. Trade-off accepted: quality depends on the device voice, and a device without a voice for the language (e.g. a French child on an iPad with no French voice) gets a toast instead of audio. Pip's chirp voice still reacts, so the game is never silent about its text.

### Behaviour

- Speaker buttons: coach text (existing `#coach-read`, now reads the *current* coach line), result card subtitle (`#result-read`), tutorial caption of the ghost hand (`features/read-line.js`), How-to modal and menu "Read to me" (read the whole how-to from the locale strings). All hidden by `store.readAloud` (grown-ups switch). Since 2026-12-22 a tap anywhere on the coach bubble also reads its line, a larger target for a child.
- Voice: `pickVoice` only takes on-device voices (changed 2026-12-22: it used to fall back to a server voice, which sends the line off the device; a device with only such voices now gets the toast), then region order (nl-BE, nl-NL; fr-FR; de-DE; en-GB, en-US…), never a wrong-language voice. Rate 0.85, pitch 1.08, lines ≤ 400 chars.
- Mute: `store.muted` is respected (speechSynthesis bypasses WebAudio, so the check is explicit): a toast "Sound off" instead of speech. Music ducks while speaking and un-ducks on end/error; cancelling a line never fires its `onEnd` (so a new line is not un-ducked by the old one).
- Cancel: `stopGuide()` (navigation, modal close, mute, `pagehide`, and since 2026-12-22 every time the page is hidden) cancels speech. `pagehide` does not fire when a player switches apps, so the voice used to read on from the menu or the how-to.

## 3. Files

New: `src/audio/pip-voice.js`, `src/audio/read-aloud.js`, `src/ui/features/read-line.js`, `tests/pip-voice.test.js`. Changed (small): `AudioManager.js` (`pipSay`, offline `pip` option, stats), `main.js` (reader, `onPipSay`, `read` in the feature context), `ui.js` (setCoach/showToast/showResult hooks, result speaker button), `features/index.js`, 4 locale files (`toast.speech` text), tools/docs.

## 4. Risks / not verified

- No audio can be heard here: the blips are only checked structurally (deterministic plans, contour direction, oscillator count, gating). Use `?pip-proof=1` + `recordAudio`, or `renderOffline({ pip })` through `tools/audio-proof`, and listen once on a real iPad.
- `speechSynthesis` on iOS 15 offline and the voice list for nl/fr/de were not tested on hardware. Safari sometimes drops a `speak()` issued right after `cancel()`; first tap may then be silent (a second tap works).
- Pre-readers who need the Dutch/French voice on an iPad without it hear nothing but the chirp. A recorded human voice would be the next step if that matters.
- Chirps on every new coach line may feel chatty; the 0.8 s gap and once-per-key rule limit it, tune `MIN_GAP_S` after playtests.
