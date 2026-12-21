# Sound settings: master, music and effects

**Question (2026-12-21):** can players control effects and music separately (and overall
volume)? The effects felt as loud as the music, so the music got buried.

## What the sources say

| Topic | Finding | Source |
|---|---|---|
| Which sliders | Separate controls (or mutes) for effects, speech and music are a *Basic* accessibility guideline: they help with frequency-specific hearing loss and auditory processing when sounds overlap. | [Game Accessibility Guidelines](https://gameaccessibilityguidelines.com/provide-separate-volume-controls-or-mutes-for-effects-speech-and-background-music/) |
| Slider curve | A linear gain slider bunches all the audible change at the bottom. Use amplitude = x³ (about 50-60 dB of range) or x⁴. Both reach true silence at 0. | [Dr. Lex, volume controls](https://dr-lex.be/info-stuff/volumecontrols.html), [Firefox bug 1634712](https://bugzilla.mozilla.org/show_bug.cgi?id=1634712) |
| Loudness | Portable/mobile targets: about -18 LUFS (Sony ASWG-R001, Wwise) or -16 LUFS (GANG IESD), peaks ≤ -1 dBTP. | [ITU-R BS.2434](https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-BS.2434-2018-PDF-E.pdf), [Audiokinetic](https://audiokinetic.com/en/mastering-a-game-with-wwise-part1) |
| Default sliders | There is no standard. Examples: OpenMW music 0.5 / SFX 1.0; an indie developer uses music 0.4 / SFX 0.7. | [OpenMW](https://openmw.readthedocs.io/en/openmw-0.42.0/reference/modding/settings/sound.html) |
| Keeping the mix readable | Ducking (important effects briefly lower the music), capping how many copies of a sound play at once, and a bus compressor/limiter. | [Unity audio mixing](https://learn.unity.com/tutorial/audio-mixing-1), [Unreal Sound Concurrency](https://dev.epicgames.com/documentation/unreal-engine/sound-concurrency-reference-guide), [MDN DynamicsCompressorNode](https://developer.mozilla.org/en-US/docs/Web/API/DynamicsCompressorNode) |
| Kids | Never start loud, no sudden spikes (WHO-ITU safe listening has a child mode). Use icons for non-readers, big touch targets, and a preview sound while dragging. | [WHO-ITU H.870](https://www.who.int/publications/i/item/9789241515276) |
| iOS silent switch | Safari's Web Audio uses the `ambient` session, which respects the ring/silent switch. `navigator.audioSession.type = 'playback'` would override the switch; for a kids' game, respecting the parent's mute is better. | [WebKit bug 237322](https://bugs.webkit.org/show_bug.cgi?id=237322) |

## What the game already did

`AudioManager` already had a music bed measured at about -23 LUFS
(`docs/research/audio-music-glowup.md`), ducking under prominent effects and read-aloud,
a cap of 10 simultaneous effect voices, a bus compressor and a -3 dB limiter. What was
missing was a player-side mix.

## What we built

- **Three sliders**: *Everything* (master), *Music* and *Effects*, 0-100% in 10% steps.
  0 is silent; the big Sound on/off tile stays the one-tap mute. Pip's voice and the
  read-aloud guides follow *Everything*.
- **Cubic curve** (`volumeGain(step) = (step/10)³`): 100% = 0 dB, 80% = -5.8 dB,
  50% = -18 dB, 10% = -60 dB.
- **New default mix: music 100%, effects 80%** (-5.8 dB). The music keeps its measured
  level, and effects move about 6 dB under where they were. That targets the complaint
  directly without making the bed quieter. Master stays at 100% because `MASTER_GAIN`
  (0.7) and the limiter are already conservative.
- Gains ramp with `setTargetAtTime`, so moving a slider never clicks. The *Everything*
  and *Effects* sliders play a short click so you hear the new level.
- Saved per device in the store (`volumes`, integers 0-10, repaired if invalid) and
  applied before the first sound.
- Settings → Sound & voice → **Volume** tile opens its own screen. The settings card does
  not grow, so tablet landscape still fits without scrolling. Each row has an icon
  (speaker, note, sparkle), a 44 px tall slider with a 34 px thumb, and a percentage. When
  sound is off, the screen says so and offers a "Turn sound on" button.
- 16 languages; RTL fills from the right.

Tests: `tests/sound-settings.test.js`.
