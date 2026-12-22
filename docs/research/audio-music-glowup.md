# Music & SFX glow-up (2026-12-21)

Supersedes the score/scheduler sections of [audio.md](audio.md) (that file's research on loudness, autoplay, ducking and the voice bus still applies). Source marking: **[K]** = established knowledge written from memory (no web lookup was done for this pass; verify before quoting), **[S#]** = sources already cited in audio.md (web.dev *A Tale of Two Clocks*, MDN Web Audio best practices, MDN Autoplay guide, Page Visibility, EBU R128 / ITU BS.1770).

## 1. Research summary

What keeps game music pleasant for young children over long sessions:

- **Mode and harmony** [K]: major, major-pentatonic, lydian and mixolydian (plus gentle dorian for night/forest) read as "bright / safe". Pentatonic melodies cannot clash with the chords, so a generator is safe by construction. No minor-second clusters, no tritone stacks, no sudden dynamics.
- **Tempo** [K]: 84–116 BPM (walking to light jog); slower for night/snow, brisker for volcano/candy. Swing 5–14 % on beach/desert/candy gives a playful lilt.
- **Timbre** [K]: marimba, kalimba, glockenspiel, ukulele-ish plucks, flute-like sine and soft pads. Fast-decaying upper partials, attacks of at least 3 ms and a lowpass on the whole music bus (about 2 kHz) avoid fatigue.
- **Fatigue and loops** [K]: the main cause of listener fatigue is the exact repeat of a short loop. Counter-measures used: phrase-level generation (8-bar phrases with a role: intro / statement / develop / break / return), per-phrase choice of progression, lead and arp instrument, bass and percussion patterns, motif development (sequence, inversion, answer, cadence), micro-variation of pitch (+-5 cents), timbre and timing (+-6 ms), and a fresh seed each time a song starts.
- **Adaptive / vertical layering** [K]: all layers are composed from the same chords and tempo, so they can be faded in and out freely. Energy layers (bass, shaker, kick, tick, bells, fills) are gated by a 0..1 intensity; a separate tension layer is added when the player is losing (soft heartbeat marimba plus a suspended-chord pad and a slightly darker filter, never louder or dissonant).
- **Ducking and loudness** [S19, S-R128 in audio.md]: voice guide ducks the bed by -17 dB; prominent SFX dip it by about -4 dB for a fraction of a second. The music bed is measured at about -21…-23 LUFS integrated (renders in `docs/reference/audio-renders/`), deliberately below the -16 LUFS guides so voice and effects stay on top. A -3 dB safety limiter sits at the end of the chain (true peak of every render is -3.4…-4.9 dBTP). The -16…-14 LUFS web target applies to the final mix (music + SFX + voice together), which the compressor and limiter hold.
- **Procedural Web Audio** [S17/S18, K]: additive voices (sine partials), 2-op FM for bells, filtered noise for brushes and whooshes, a convolution reverb whose impulse response is generated in code (about 1 s decaying, darkening noise plus early reflections), and the lookahead scheduler pattern (50 ms timer, 250 ms lookahead on the audio clock).

## 2. Design

```
src/audio/music/theory.js     seeded RNG (mulberry32/hashSeed), scales, triads, motifs   (pure)
src/audio/music/themes.js     10 themes + menu/victory, biome -> theme map                (frozen data)
src/audio/music/composer.js   phrase plan + composeBar(theme, seed, bar) -> events        (pure)
src/audio/music/adaptive.js   layerWeights(intensity, tension), battleTargets(...)        (pure)
src/audio/music/sequencer.js  advanceSequencer (lookahead), VoiceBudget                   (pure)
src/audio/music/reverb.js     generateImpulse (pure) + createReverb (ConvolverNode)
src/audio/music/voices.js     kalimba, marimba, bell (FM), pluck, flute, bass, pad, kick, shaker, tick, whoosh, pop, glide
src/audio/music/engine.js     MusicEngine: song state, bar-line theme switch + crossfade buses, voice budget
src/audio/sfx.js              sfxPlan(name, theme, rng, opts) -> in-key note/whoosh/pop plans  (pure)
src/audio/AudioManager.js     context, graph, timers, mood/theme, adaptive smoothing, SFX playback, offline render
```

- **Themes**: menu, meadow (meadow, sunrise), beach (coast), forest (forest, rain), snow (winter), night, desert, volcano (boss), crystal (crystal, neon), candy, victory. `themeForBiome()` maps every biome id; `main.js` calls `audio.setTheme(themeForBiome(biomeForLevel(level).id))` when a level starts.
- **Moods stay**: `menu` -> menu theme, `battle` -> the level theme, `celebrate` -> victory theme. Theme changes apply on the next bar line with a crossfade (new bus fades in 0.6 s, old bus out 1.8 s, then it is disconnected).
- **Adaptive**: `audio.updateBattle(towers, streams)` runs at the HUD cadence (about 6 Hz). Intensity rises with the player's open streams, share of the board, clashes (`audio.clash()` adds decaying energy) and a near-win bonus; it is smoothed slowly (up 0.12/s, down 0.05/s), so layers fade over seconds. Losing (player behind) lowers energy a little and raises tension up to a 0.6 layer weight. Calm motion (`store.reducedMotion` / prefers-reduced-motion) caps intensity at 0.45 and removes the tension layer (`audio.setCalm`).
- **Variation**: song seed = hash(session seed, theme, play count). The same seed gives the same song (tests, renders); a new level entry or a new page load gives a new one. A phrase is 8 bars (about 18–23 s); roles and instruments change per phrase, so the song does not repeat audibly for minutes.
- **SFX** (`sfxPlan`): click, drag/open stream, send (road / bridge plank tok-tok / tunnel whoomp / air whoosh, rate-limited), capture (ascending arpeggio in the current key, longer and sparkling with combos), tier-up bells, lost (gentle falling flute), clash tick with a soft pop, win fanfare, lose "try again" phrase, balloon lift-off (rising whoosh + bells) and landing (falling whoosh + pop + notes). All notes come from the theme's pentatonic scale; every note gets random pitch (+-8 cents) and brightness jitter; peak note level 0.4, noise peaks <= 0.13.
- **Changed 2026-12-22, after an audit:**
  - The air whoosh (-54 dB punch) and the clash tick (-41 dB) were lost under a battle bed of about -19 dB. The whoosh now uses a wider band (`q` 0.3, peak 0.13) and the clash adds a soft pop; both render at about -33 to -35 dB, still well under a button click (-24 dB). Measured with `renderOffline`, not yet judged by ear.
  - A context that is not `running` and not `closed` is woken, which includes the `interrupted` state iOS uses after a phone call (not tried on a device).
  - While the context sleeps its clock stands still, so only one effect is kept for the wake-up instead of a pile that sounds at once.
  - Coming back from the back/forward cache (`pageshow`) restores the screen's own pause state; the pause set on `pagehide` used to stay and left the menu music soft.
- **Hooks** in `src/main.js` (minimal): `setTheme`, `updateBattle`, `setCalm`, `send` and `stream` events (bridge/tunnel/air sounds), `landing()` on captures that arrive by balloon. `src/core/simulation.js` got two payload fields: `capture.kind` and `send.owner`.

## 3. Performance (iPad Air 2 / iOS 15 target)

- Scheduler: `setInterval` 50 ms, 250 ms lookahead, no timers per note, no worker. Bar composition (a few hundred small objects) happens once per bar (about 2.5 s), not per frame; the render loop only calls `audio.updateBattle` at the HUD cadence, which loops over about 10 towers and allocates nothing.
- Voices: 2–6 nodes each, scheduled with exact start/stop times and then garbage collected; no nodes are kept alive. Caps: music 16 (+3 for melody/bass/kick), SFX 10 (+2). The engine test (mock context, 3 minutes at maximum energy with a crossfade) asserts fewer than 120 nodes created per second and fewer than 60 in any single 50 ms tick.
- Reverb: one `ConvolverNode` with a 1.0 s stereo IR generated once per context (22 k–48 k samples per channel). The music bus sends 0.3–0.46 of its signal; SFX send 0.1.
- Noise: one 1 s buffer per context, shared by all shakers and whooshes. Music buses of finished crossfades are disconnected at the next bar.
- Hidden page: context suspended and the sequencer resynchronized on return (no catch-up burst); a stalled sequencer resyncs after 0.5 s.
- Not measured on a real iPad Air 2: the numbers above come from node mocks and desktop Chrome. If the device struggles, first lower `MUSIC_VOICE_CAP` or drop the reverb `seconds` to 0.6.

## 4. Verification

- `tests/audio-music.test.js` (theory, composer, adaptive, seeds), `tests/audio-engine.test.js` (scheduler timing, 2-hour drift, tempo change, jitter, resync, voice caps, reverb IR, SFX plans in key, gains, manager API, engine with mock context).
- Listening renders and loudness: `node tools/audio-render/run.mjs` (builds, renders with the production graph on an `OfflineAudioContext`, measures with ffmpeg ebur128) -> `docs/reference/audio-renders/glowup-*.wav` + `glowup-metrics.json`. Measured: music beds -20.9…-22.9 LUFS, true peak -3.4…-4.9 dBTP, energy above 5 kHz about 40–45 dB below the total.
- `tools/audio-proof/run.mjs` still passes (routing, duck/pause/mute, voice + ducked music, live record) after being adapted to the new API.
- No human listening test was done; judgments like "fun for kids" are design intent, not a measured result.

## 5. Copyright

All audio is synthesized at runtime from code in this repository (MIT). No samples, no downloaded audio, no impulse-response files, no transcriptions of existing songs: motifs are generated from a seeded random walk on a pentatonic scale, and chord progressions are common 4-chord patterns that cannot be owned.
