// Pure gain/duck/mute/visibility tests plus WAV encoding and sample analysis.
// The class-level tests run in node without Web Audio (all Web Audio calls are
// guarded), which also proves the constructor/API stay node-safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AudioManager, musicGainFor, visibilityAction, analyzeSamples, encodeWav, MOODS,
  MUSIC_LEVELS, DUCK_RATIO, PAUSE_RATIO, SFX_BUS_GAIN, MASTER_GAIN, VOICE_GAIN,
} from '../src/engine/AudioManager.js';

test('musicGainFor: tuned mood levels, ratio-based duck/pause, mute on master', () => {
  assert.deepEqual(musicGainFor({ mood: 'menu' }), { musicGain: MUSIC_LEVELS.menu, filterHz: 1800, masterGain: MASTER_GAIN });
  assert.deepEqual(musicGainFor({ mood: 'battle' }), { musicGain: MUSIC_LEVELS.battle, filterHz: 1450, masterGain: MASTER_GAIN });
  assert.deepEqual(musicGainFor({ mood: 'celebrate' }), { musicGain: MUSIC_LEVELS.celebrate, filterHz: 2400, masterGain: MASTER_GAIN });
  // Duck/pause are ratios of the ACTIVE mood level — identical depth for every mood.
  for (const mood of MOODS) {
    const level = musicGainFor({ mood }).musicGain;
    assert.equal(musicGainFor({ mood, ducked: true }).musicGain, level * DUCK_RATIO);
    assert.equal(musicGainFor({ mood, paused: true }).musicGain, level * PAUSE_RATIO);
    assert.equal(musicGainFor({ mood, paused: true, ducked: true }).musicGain, level * DUCK_RATIO); // duck wins over pause
    assert.equal(musicGainFor({ mood, ducked: true }).filterHz, 650);
    assert.equal(musicGainFor({ mood, paused: true }).filterHz, 800);
  }
  // Mute is applied on the master bus; the music bus target is unaffected.
  assert.deepEqual(musicGainFor({ mood: 'battle', muted: true }), { musicGain: MUSIC_LEVELS.battle, filterHz: 1450, masterGain: 0 });
  // Unknown moods fall back to the menu level.
  assert.equal(musicGainFor({ mood: 'nope' }).musicGain, MUSIC_LEVELS.menu);
  for (const mood of MOODS) assert.ok(musicGainFor({ mood }).musicGain > 0);
});

test('mix constants: music bed raised into −26…−22 LUFS band, SFX above bed, master/voice unchanged', () => {
  // Tuned 2026-12-20 via ffmpeg ebur128 measurements (docs/reference/audio-metrics.json):
  // music bus levels were raised from 0.32/0.24/0.36 to land every mood in −26…−22 LUFS.
  assert.ok(MUSIC_LEVELS.menu > 1 && MUSIC_LEVELS.battle > 1 && MUSIC_LEVELS.celebrate > 1);
  assert.ok(SFX_BUS_GAIN > 1, 'SFX bus raised so transients stay above the music bed');
  assert.equal(MASTER_GAIN, 0.7); // unchanged
  assert.equal(VOICE_GAIN, 1);    // unchanged — guides keep their −16 LUFS normalization
  assert.ok(DUCK_RATIO < 1 && PAUSE_RATIO < 1 && DUCK_RATIO < PAUSE_RATIO);
});

test('duck and pause depths match the documented dB targets for every mood', () => {
  for (const mood of MOODS) {
    const level = musicGainFor({ mood }).musicGain;
    const duckDb = 20 * Math.log10(musicGainFor({ mood, ducked: true }).musicGain / level);
    const pauseDb = 20 * Math.log10(musicGainFor({ mood, paused: true }).musicGain / level);
    assert.ok(Math.abs(duckDb - -17.0) < 0.1, `${mood} duck ${duckDb} dB`); // ~ −17 dB under read-aloud
    assert.ok(Math.abs(pauseDb - -14.5) < 0.1, `${mood} pause ${pauseDb} dB`); // ~ −14.5 dB when paused
  }
});

test('visibilityAction: suspend when hidden, resume when visible and not paused', () => {
  assert.equal(visibilityAction({ hidden: true, paused: false }), 'suspend');
  assert.equal(visibilityAction({ hidden: true, paused: true }), 'suspend');
  assert.equal(visibilityAction({ hidden: false, paused: false }), 'resume');
  assert.equal(visibilityAction({ hidden: false, paused: true }), 'none');
});

test('class API stays node-safe and mood changes are quantized (pendingMood)', () => {
  const audio = new AudioManager(false);
  audio.setMood('battle');
  assert.equal(audio.mood, 'menu', 'mood is not applied mid-bar');
  assert.equal(audio.pendingMood, 'battle');
  audio.setMood('menu'); // back to the current mood cancels the pending change
  assert.equal(audio.pendingMood, null);
  audio.setMood('celebrate');
  assert.equal(audio.pendingMood, 'celebrate');
  audio.setMood('bogus'); // invalid moods are ignored
  assert.equal(audio.pendingMood, 'celebrate');
  audio.setMuted(true);
  assert.equal(audio.muted, true);
  audio.setMuted(false);
  audio.setPaused(true);
  audio.setDucked(true);
  const stats = audio.getStats();
  assert.equal(stats.muted, false);
  assert.equal(stats.paused, true);
  assert.equal(stats.ducked, true);
  assert.equal(stats.pendingMood, 'celebrate');
  assert.equal(stats.phraseId, 'A');
  assert.equal(stats.cycleSeconds, 80);
  // No-context calls must not throw.
  audio.tone(440);
  audio.click();
  audio.scheduleStep(0, 0);
  audio.connectVoice(null);
  audio.destroy();
  assert.equal(audio.getStats().state, 'locked');
});

test('renderOffline requires a browser OfflineAudioContext', async () => {
  const audio = new AudioManager(false);
  await assert.rejects(() => audio.renderOffline({ seconds: 1 }), /OfflineAudioContext/);
  await assert.rejects(() => audio.renderOffline({ seconds: 1, mood: 'nope' }), /OfflineAudioContext|Unknown mood/);
});

test('encodeWav writes a valid 16-bit PCM RIFF header and interleaved samples', () => {
  const mono = encodeWav({ sampleRate: 8000, channels: [Float32Array.from([0, 0.5, -0.5, 1, -1])] });
  const view = new DataView(mono);
  assert.equal(mono.byteLength, 44 + 5 * 2);
  const str = (offset, len) => String.fromCharCode(...new Uint8Array(mono, offset, len));
  assert.equal(str(0, 4), 'RIFF');
  assert.equal(str(8, 4), 'WAVE');
  assert.equal(str(12, 4), 'fmt ');
  assert.equal(str(36, 4), 'data');
  assert.equal(view.getUint32(4, true), 36 + 10);
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 8000);
  assert.equal(view.getUint32(40, true), 10); // data size
  assert.equal(view.getInt16(44, true), 0);
  assert.ok(Math.abs(view.getInt16(46, true) - 16383) <= 1); // 0.5 * 32767
  assert.equal(view.getInt16(48, true), -16384); // -0.5 * 32768
  assert.equal(view.getInt16(50, true), 32767); // 1.0
  assert.equal(view.getInt16(52, true), -32768); // -1.0

  const stereo = encodeWav({
    sampleRate: 8000,
    channels: [Float32Array.from([0.25, 0.5]), Float32Array.from([-0.25, -0.5])],
  });
  const sview = new DataView(stereo);
  assert.equal(stereo.byteLength, 44 + 2 * 2 * 2);
  assert.equal(sview.getUint16(22, true), 2); // stereo
  assert.equal(sview.getUint32(40, true), 8);
  // Interleaved L0 R0 L1 R1.
  assert.ok(Math.abs(sview.getInt16(44, true) - 8191) <= 1);
  assert.ok(Math.abs(sview.getInt16(46, true) - -8192) <= 1);
  assert.ok(Math.abs(sview.getInt16(48, true) - 16383) <= 1);
  assert.equal(sview.getInt16(50, true), -16384);
});

test('analyzeSamples measures peak/rms/non-silence on synthetic signals', () => {
  const silence = analyzeSamples([new Float32Array(8000)], 8000);
  assert.equal(silence.peak, 0);
  assert.equal(silence.rms, 0);
  assert.equal(silence.nonSilentSamples, 0);
  assert.equal(silence.totalSamples, 8000);
  assert.equal(silence.seconds, 1);

  const dc = analyzeSamples([new Float32Array(8000).fill(0.5)], 8000);
  assert.equal(dc.peak, 0.5);
  assert.equal(dc.rms, 0.5);
  assert.equal(dc.nonSilentSamples, 8000);

  // 500 Hz sine at 8 kHz: exactly 500 cycles in 1 s, peak sample exactly 0.5.
  const sine = new Float32Array(8000);
  for (let i = 0; i < sine.length; i++) sine[i] = 0.5 * Math.sin((2 * Math.PI * 500 * i) / 8000);
  const stats = analyzeSamples([sine], 8000);
  assert.ok(Math.abs(stats.peak - 0.5) < 1e-6, `peak ${stats.peak}`);
  assert.ok(Math.abs(stats.rms - 0.5 / Math.SQRT2) < 0.001, `rms ${stats.rms}`);
  assert.ok(stats.nonSilentSamples > 6000 && stats.nonSilentSamples < 8000);
});
