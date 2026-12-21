# Audio proof — real-browser evidence (2026-12-20, incl. mix tuning)

Evidence class: **[BROWSER]** — real Chrome driven over CDP by `agent-browser`, running an **immutable production dist**. Sample-level and meter-level evidence only; **no perceptual claims** (see Boundaries). Companion data: [audio-metrics.json](audio-metrics.json) (incl. `mixTuning` before/after + machine-checked `checks`) · [audio-proof-result.json](audio-proof-result.json) · [audio-dist-sha256.txt](audio-dist-sha256.txt) · [audio-renders/](audio-renders/) · design rationale: [../research/audio.md](../research/audio.md).

## Environment (recorded in-page, see `environment` in audio-metrics.json)

- Runner: `node tools/audio-proof/run.mjs` (Node v26.15.1, macOS arm64); proof re-run after the 2026-12-20 mix tuning (two measured iterations; final constants below)
- Browser: **HeadlessChrome/159.0.0.0** via agent-browser 0.45.0 (CDP), platform MacIntel
- GPU/WebGL: **ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro)** — WebGL2 present, game booted (`window.__PIP__` ready)
- Live `AudioContext`: state **running** after a trusted mouse gesture, sampleRate **48000**; `OfflineAudioContext` and `MediaRecorder` available
- Immutable dist: `npm run build` output copied to a snapshot dir, **sha256 manifest of every file** in [audio-dist-sha256.txt](audio-dist-sha256.txt), served read-only by `tools/audio-proof/serve.py` on `127.0.0.1:8137`; page opened as `/dist/index.html?audio-proof=1`
- Gesture: trusted CDP mouse down/up at (400,300) — satisfies the autoplay policy (live state went `suspended`→`running`)

## Method

1. `run.mjs`: build → immutable snapshot + sha256 → serve → `agent-browser open` → trusted gesture → inject `tools/audio-proof/proof.js` via `agent-browser eval --json --stdin`.
2. In-page proof drives the **production** `AudioManager` (`window.__PIP_AUDIO__`, active only with `?audio-proof=1`) and `window.__PIP__` (`src/main.js:465–487`), and records the tuned mix constants (`out.mixGains`):
   - `renderOffline()` — `OfflineAudioContext` render through the **same `_buildGraph` + pure `advanceTransport`/`scoreEventForStep` code path as the live scheduler**; mono 22050 Hz 16-bit WAV via the exported `encodeWav`; artifacts `PUT` to the local server.
   - Live `AnalyserNode` taps on the music/master/voice buses + `window.__PIP__.recordAudio(6)` (MediaRecorder on a `MediaStreamDestination`) for the real-time graph.
3. `ffmpeg -hide_banner -nostats -i <file> -filter_complex ebur128=peak=true -f null -` (EBU R128 / ITU-R BS.1770 meter) on every uploaded WAV/WebM and on `public/audio/guide-*.mp3` → [audio-metrics.json](audio-metrics.json). (ffmpeg labels the true-peak line "dBFS"; with `peak=true` the value is the BS.1770 true peak, dBTP.)

## Mix tuning (2026-12-20, measurement-driven — the open point from the previous delivery, now resolved)

The music bed measured **−38.6…−42.1 LUFS** before tuning — far below the documented −24…−20 LUFS [Rec] band and likely inaudible on phone speakers. Retuned **only** the music bus levels and the SFX bus gain; `MASTER_GAIN` 0.7 and `VOICE_GAIN` 1.0 unchanged (guides keep their normalized −16 LUFS files); 80 s variation and mood quantization untouched. Duck/pause changed from absolute gains (0.045/0.06, tuned at menu level) to **ratios of the active mood level** so the documented −17.0/−14.5 dB depths hold identically for every mood.

| Constant | Before | After | Boost |
|---|---|---|---|
| `MUSIC_LEVELS` menu / battle / celebrate | 0.32 / 0.24 / 0.36 | **1.9 / 1.75 / 1.9** | +15.5 / +17.3 / +14.5 dB |
| `SFX_BUS_GAIN` | 0.9 | **3.2** | +11.0 dB |
| `DUCK_RATIO` / `PAUSE_RATIO` | absolute 0.045 / 0.06 | **0.140625 / 0.1875 × active mood level** | −17.04 / −14.54 dB, every mood |
| `MASTER_GAIN` / `VOICE_GAIN` | 0.7 / 1 | **0.7 / 1 (unchanged)** | — |

**Chosen band: −26…−22 LUFS per mood** — deliberately adjacent-below the earlier −24…−20 LUFS [Rec] band: quiet instrumental background music interferes least with cognition [S25][S26], so the bed stays under task audio, while this band keeps it audible on phone speakers and in noisy kid environments. Celebrate was trimmed 2.1→1.9 in a second measured iteration so SFX peaks stay above **every** mood's peaks.

**Measured before → after (ebur128, production graph):**

| Mood (20.5 s render) | Integrated before → after | True peak before → after |
|---|---|---|
| menu | −39.6 → **−24.1 LUFS** | −24.0 → **−8.5 dBTP** |
| battle | −42.1 → **−24.9 LUFS** | −27.0 → **−9.8 dBTP** |
| celebrate | −38.6 → **−24.1 LUFS** | −22.2 → **−7.7 dBTP** |

**Measured hierarchy after tuning (solo buses):** voice **−18.3 LUFS / −6.3 dBTP** > SFX **−21.8 / −7.3** > music **−24.1…−24.9 / −7.7…−9.8** — on integrated loudness **and** peaks, so music never drowns SFX/voice. All machine checks in [audio-metrics.json](audio-metrics.json) → `checks` are `true` (band, hierarchy, TP ≤ −1 dBTP everywhere, mute exactly zero, duck/pause ratios, guides in speech target, mood quantization preserved live).

## Results — offline renders (production code path, zero proof errors, post-tuning)

| Scenario | Peak | RMS | Non-silent samples | ebur128 I | True peak |
|---|---|---|---|---|---|
| mood-menu (20.5 s) | 0.3749 | 0.06576 | 431281 / 452025 | −24.1 LUFS | −8.5 dBTP |
| mood-battle (20.5 s) | 0.3242 | 0.06016 | 430745 / 452025 | −24.9 LUFS | −9.8 dBTP |
| mood-celebrate (20.5 s) | 0.4111 | 0.06570 | 431155 / 452025 | −24.1 LUFS | −7.7 dBTP |
| variation-45s (crosses A→B at 20 s) | 0.3749 | 0.06599 | 969895 / 1003275 | −24.2 LUFS | −8.5 dBTP |
| solo-music (6.5 s) | 0.2904 | 0.06113 | 138797 / 143325 | −25.0 LUFS | −10.7 dBTP |
| solo-sfx (6.5 s) | 0.4266 | 0.03896 | 25648 / 143325 | −21.8 LUFS | −7.3 dBTP |
| solo-voice (guide-nl.mp3 → voice bus) | 0.4839 | 0.13182 | 124219 / 143325 | −18.3 LUFS | −6.3 dBTP |
| mix-music-sfx (6.5 s) | 0.5738 | 0.07219 | 139587 / 143325 | — | — |
| mix-full (celebrate + SFX + voice, synthetic worst case) | 0.7623 | 0.15282 | 185326 / 187425 | −17.1 LUFS | **−2.3 dBTP** |
| gain-ducked vs gain-base (music solo) | — | ΔRMS **−16.39 dB** | — | — | — |
| gain-paused vs gain-base | — | ΔRMS **−14.11 dB** | — | — | — |
| gain-muted | **0.0** | **0.0** | **0 / 143325** | — | — |
| voice-with-music (8.5 s) | 0.6404 | 0.14969 | 185322 / 187425 | — | — |
| voice-with-ducked-music (+ SFX, 8.5 s) | 0.7512 | 0.13910 | 185045 / 187425 | −17.7 LUFS | −2.5 dBTP |

- Every bus produces **non-silent samples** when soloed (music, SFX, voice); mixes peak above each solo → routing works.
- **Mute silences the master completely** (peak exactly 0, zero non-silent samples) — preserved after tuning.
- Duck/pause measured ΔRMS −16.39 / −14.11 dB vs nominal bus ratios −17.04 / −14.54 dB (the delta includes the music lowpass change under duck/pause, 1800→650/800 Hz); ratios are identical for every mood by construction (`DUCK_RATIO`/`PAUSE_RATIO`).
- **True peak ≤ −1 dBTP everywhere**: worst mix scenario −2.3 dBTP (mix-full, synthetic all-buses-at-once — cannot co-occur in real play since the game pauses during read-aloud); worst file overall −1.4 dBTP (guide-en, by design of the −1.5 dBTP render target).

## Results — live real-time graph (headless Chrome, 48 kHz, post-tuning)

- Analyser taps: music RMS **0.1058**, master RMS **0.0939**, voice RMS **0.2399** (after `connectVoice(el)` + `el.play()`) — the live graph produces non-silent samples on every bus.
- **Mood quantization proven live**: `stateBefore` = `{mood: "menu", pendingMood: "battle", musicGain: 1.9}` immediately after `setMood('battle')`; `stateAfter` = `{mood: "battle", pendingMood: null, musicGain: 1.75, barIndex: 4}` — the pending mood was applied at the next **bar line** with a click-free ramp (unchanged by the tuning).
- `window.__PIP__.recordAudio(6)` captured a **97065-byte WebM** (decoded 5.99 s; MediaRecorder WebM carries no duration header). Per-second true peak: t=0 **−7.2 dBTP** (gesture click transient), t=1…5 s **−15.4 / −13.1 / −10.9 / −13.4 / −11.3 dBTP** (live battle music); overall I = **−21.6 LUFS**, TP = **−7.2 dBTP** — all ≤ −1 dBTP.

## Variation proof (deterministic horizontal resequencing — untouched by the tuning)

- `phraseAtStep`: 0→A, 64→B, 128→A′, 192→B′, 256→A, 320→B, 384→A′ — pure function of the absolute step, 80 s cycle (`loopSequence [A,B,Aprime,Bprime]`, `loopSeconds 20`, `cycleSeconds 80`); the module contains no `Math.random` (asserted in `tests/audio-variation.test.js`).
- `eventAtPhraseStarts` shows different harmony/melody per phrase; the 45 s render crosses the A→B boundary at 20 s (I −24.2 LUFS, menu level). Listening excerpts: [audio-renders/variation-phraseA-excerpt.wav](audio-renders/variation-phraseA-excerpt.wav) (0–5 s) and [variation-phraseB-excerpt.wav](audio-renders/variation-phraseB-excerpt.wav) (20–25 s).

## Guide loudness (speech target −16 LUFS ±1 LU, TP ≤ −1 dBTP — files unchanged by the mix tuning)

| Guide | Before normalization | After `tools/generate_audio.py` (two-pass loudnorm I=−16, TP=−1.5) |
|---|---|---|
| nl | −15.9 LUFS, TP −3.6 | **−16.3 LUFS, TP −4.1 dBTP** ✓ |
| fr | −18.5 LUFS, **TP −0.4 (violated −1 dBTP)** | **−16.4 LUFS, TP −1.9 dBTP** ✓ |
| de | −18.8 LUFS, TP −1.3 | **−16.6 LUFS, TP −1.6 dBTP** ✓ |
| en | −17.0 LUFS, TP −2.3 | **−16.4 LUFS, TP −1.4 dBTP** ✓ |

## Artifacts (repo-size conscious)

[audio-renders/](audio-renders/) holds 5 s excerpts @ 11025 Hz mono (mood-menu/battle/celebrate, variation-phraseA/B, solo-voice, mix-full) plus `live-record.webm` and **`mood-menu-before-tuning-excerpt.wav`** (pre-tuning reference for the future human A/B listening test) — **960 KB** total. Full-length renders (20.5 s / 45.5 s WAVs) were measured in the temp work dir and are reproducible with `node tools/audio-proof/run.mjs`.

## Boundaries (honest)

- This is **sample-level and meter-level** evidence: non-silent samples per bus, routing, duck/pause/mute deltas, BS.1770 loudness/true peak, and the measured mix hierarchy. It is **not** a perceptual evaluation — warmth, child-friendliness, mix balance on real phone speakers, and whether the A/B/A′/B′ variation sounds pleasant require a **human listening test** (kids + parents, real devices; a pre-tuning excerpt is provided for A/B). That test is **still open**; no perceptual or child-friendliness claim is made from this automation (see [../research/audio.md](../research/audio.md) §10).
- Proof renders are mono 22050 Hz (true peak above 11 kHz not captured; all content here is < 3 kHz, so readings are representative). Live capture is 48 kHz stereo opus.
- Environment is headless Chrome on an Apple M4 Pro (ANGLE Metal) — **no real phone speaker, iOS Safari, or background-tab behavior tested here**.
- `mix-full` (voice + SFX + loudest mood simultaneously) is a **synthetic worst case** for true-peak margin: in real play the game pauses during read-aloud, so voice never co-occurs with gameplay SFX.
