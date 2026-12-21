# tools/audio-proof — real browser audio proof

Real-Chrome audio evidence for Pip's Pocket Forts, following the repo's browser-proof pattern (`tests/helpers/pwa-offline-smoke.mjs`). Produces the artifacts curated in `docs/reference/` (`audio-proof.md`, `audio-metrics.json`, `audio-proof-result.json`, `audio-dist-sha256.txt`, `audio-renders/`).

## Files

- `run.mjs` — runner: `npm run build` → copy `dist/` to an **immutable snapshot** (+ sha256 manifest) → start `serve.py` → drive Chrome via `agent-browser` (open production page with `?audio-proof=1&pip-proof=1`, trusted mouse gesture for the autoplay policy, inject `proof.js` via `agent-browser eval --json --stdin`) → write the result JSON and list uploaded artifacts.
- `proof.js` — in-page proof: `AudioManager.renderOffline()` renders (OfflineAudioContext, same graph + scheduler code path as live) for every mood, solo buses, duck/pause/mute, voice, and a 45 s variation render; live `AnalyserNode` taps on music/master/voice; `window.__PIP__.recordAudio()` WebM capture; artifacts `PUT` to the server.
- `serve.py` — stdlib static server for the snapshot root plus `PUT /upload/<name>` artifact sink.

## Usage

```bash
node tools/audio-proof/run.mjs              # build + full proof
node tools/audio-proof/run.mjs --no-build   # reuse the current dist/
# env: AUDIO_PROOF_PORT (default 8137), AUDIO_PROOF_WORK (default $TMPDIR/pip-audio-proof),
#      AUDIO_PROOF_OUTPUT (default <work>/proof-result.json)
```

Requires: `agent-browser` CLI + Chrome, `python3`, and `ffmpeg` for the loudness step.

Outputs (in `$AUDIO_PROOF_WORK`): `proof-result.json`, `artifacts/*.wav|webm`, `dist-sha256.txt`.

Measure loudness/true peak (EBU R128 / ITU-R BS.1770 meter):

```bash
ffmpeg -hide_banner -nostats -i <file> -filter_complex ebur128=peak=true -f null -
# Summary: Integrated loudness I (LUFS), Loudness range LRA (LU), True peak Peak (dBTP)
```

## Hooks used

- `?audio-proof=1` URL param activates `window.__PIP_AUDIO__` / `window.__PIP_AUDIO_LIB__` in `src/audio/AudioManager.js` (inert otherwise, absent in Node).
- `?pip-proof=1` URL param opts in to the full mutable `window.__PIP__` proof API from `src/main.js` (via `src/platform/diagnostics.js`): `getAudioStats()` and `recordAudio(seconds)` among others. **Default production (no flag) exposes only frozen read-only diagnostics** — `getState()`, `getRenderInfo()`, `getQuality()`, `getAudioStats()` as detached snapshots; no live objects, no mutators. Both flags are required for this proof.

Regenerate the read-aloud guides (now loudness-normalized to −16 LUFS ±1 LU, TP ≤ −1 dBTP):

```bash
npm run audio   # python3 tools/generate_audio.py (macOS say + two-pass ffmpeg loudnorm + ebur128 check)
```
