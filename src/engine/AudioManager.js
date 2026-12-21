// Pip's Pocket Forts — procedural WebAudio score, SFX and voice bus.
//
// Deterministic horizontal variation (no randomness anywhere): four 8-bar
// phrases (A, B, A′, B′) of 20 s each, cycled A → B → A′ → B′ forever
// (80 s cycle). Phrase B/B′ tonicize the dominant G major using only chords
// diatonic to C major (no accidentals); every melody note in every phrase is
// in the C major pentatonic {C D E G A}. Mood changes are quantized to bar
// lines and applied with click-free AudioParam ramps.
//
// The pure helpers below (barForStep, scoreEventForStep, advanceTransport,
// musicGainFor, visibilityAction, analyzeSamples, encodeWav) are Web-Audio-free
// so `node --test` can verify scheduling, drift, variation and gains without a
// browser. The live scheduler and renderOffline() share the same graph builder
// (_buildGraph) and event scheduler (_scheduleEvent), so an offline render
// exercises the exact production code path.

export const MOODS = Object.freeze(['menu', 'battle', 'celebrate']);
export const BPM = 96;
export const STEPS_PER_BAR = 8;
export const BARS_PER_PHRASE = 8;
// Eighth note at 96 BPM = 0.3125 s — exactly representable in binary FP,
// so a transport that adds STEP_DURATION never accumulates audible drift.
export const STEP_DURATION = 60 / BPM / 2;
export const STEPS_PER_LOOP = BARS_PER_PHRASE * STEPS_PER_BAR; // 64 steps = 20 s
export const LOOP_SEQUENCE = Object.freeze(['A', 'B', 'Aprime', 'Bprime']); // 4 loops = 80 s cycle
export const SCHEDULER_INTERVAL_MS = 50;
export const LOOKAHEAD_S = 0.25;
export const RESYNC_AFTER_S = 0.5;

// --- score data ------------------------------------------------------------
// Safety rules (asserted in tests/audio-variation.test.js):
// - every chord is a triad diatonic to C major (pitch classes 0,2,4,5,7,9,11 — no accidentals);
// - every melody note is in the C major pentatonic (pitch classes 0,2,4,7,9);
// - bar roots stay in MIDI 40..48, chord/melody notes in 48..84;
// - every bar has >= 4 rests (nulls) out of 8 steps (<= 50% melody density).
const makeBar = (root, chord, melody) =>
  Object.freeze({ root, chord: Object.freeze(chord), melody: Object.freeze(melody) });

// Phrase A — C major (I–vi–IV–V–I–IV–V–I). Melody minimally retuned vs the
// original loop: the F and B passing tones (bars 3, 4, 6, 7) were replaced by
// pentatonic neighbours (E/G/A) so every melody note is now pentatonic-safe.
const PHRASE_A_BARS = Object.freeze([
  makeBar(48, [60, 64, 67], [72, null, 67, null, 69, null, 64, null]),
  makeBar(45, [57, 60, 64], [69, null, 64, null, 67, null, 62, null]),
  makeBar(41, [57, 60, 65], [64, null, 69, null, 72, null, 69, null]),
  makeBar(43, [59, 62, 67], [67, null, 69, null, 74, null, 69, null]),
  makeBar(48, [60, 64, 67], [72, null, 76, null, 74, null, 69, null]),
  makeBar(41, [57, 60, 65], [69, null, 72, null, 79, null, 76, null]),
  makeBar(43, [59, 62, 67], [74, null, 69, null, 67, null, 64, null]),
  makeBar(48, [60, 64, 67], [72, null, 69, null, 67, null, 64, null]),
]);

// Phrase B — light Mozart-style modulation: tonicizes G major (the dominant)
// with chords that are all diatonic to C major (G, Em, C, Am). New melody.
const PHRASE_B_BARS = Object.freeze([
  makeBar(43, [59, 62, 67], [67, null, 69, null, 74, null, 72, null]),
  makeBar(40, [52, 55, 59], [64, null, 67, null, 69, null, 67, null]),
  makeBar(48, [60, 64, 67], [72, null, 74, null, 76, null, 74, null]),
  makeBar(45, [57, 60, 64], [69, null, 72, null, 76, null, 72, null]),
  makeBar(43, [59, 62, 67], [74, null, 72, null, 69, null, 67, null]),
  makeBar(48, [60, 64, 67], [76, null, 74, null, 72, null, 69, null]),
  makeBar(40, [52, 55, 59], [67, null, 64, null, 62, null, 64, null]),
  makeBar(43, [55, 59, 62], [62, null, 67, null, 69, null, 67, null]),
]);

// Phrase A′ — A's harmony, new syncopated melody (notes on steps 0,3,4,6)
// played one octave up via pluckShift +12 (melody written in 60..72 so the
// sounded notes stay in 72..84).
const PHRASE_APRIME_BARS = Object.freeze([
  makeBar(48, [60, 64, 67], [60, null, null, 64, 67, null, 69, null]),
  makeBar(45, [57, 60, 64], [62, null, null, 64, 69, null, 67, null]),
  makeBar(41, [57, 60, 65], [64, null, null, 67, 72, null, 69, null]),
  makeBar(43, [59, 62, 67], [67, null, null, 69, 72, null, 69, null]),
  makeBar(48, [60, 64, 67], [72, null, null, 69, 67, null, 64, null]),
  makeBar(41, [57, 60, 65], [69, null, null, 72, 69, null, 67, null]),
  makeBar(43, [59, 62, 67], [67, null, null, 64, 62, null, 64, null]),
  makeBar(48, [60, 64, 67], [72, null, null, 69, 67, null, 64, null]),
]);

// Phrase B′ — B's harmony, off-beat melody (notes on steps 1,3,5,7) played one
// octave down via pluckShift −12 (melody written in 62..79 → sounded 50..67).
const PHRASE_BPRIME_BARS = Object.freeze([
  makeBar(43, [59, 62, 67], [null, 67, null, 69, null, 74, null, 72]),
  makeBar(40, [52, 55, 59], [null, 64, null, 67, null, 69, null, 67]),
  makeBar(48, [60, 64, 67], [null, 72, null, 74, null, 76, null, 74]),
  makeBar(45, [57, 60, 64], [null, 69, null, 72, null, 76, null, 72]),
  makeBar(43, [59, 62, 67], [null, 74, null, 72, null, 69, null, 67]),
  makeBar(48, [60, 64, 67], [null, 76, null, 74, null, 72, null, 69]),
  makeBar(40, [52, 55, 59], [null, 67, null, 64, null, 62, null, 64]),
  makeBar(43, [55, 59, 62], [null, 62, null, 67, null, 69, null, 67]),
]);

export const PHRASES = Object.freeze({
  A: Object.freeze({ id: 'A', label: 'A — C major', key: 'C', pluckShift: 0, bars: PHRASE_A_BARS }),
  B: Object.freeze({ id: 'B', label: 'B — tonicizes G major', key: 'G', pluckShift: 0, bars: PHRASE_B_BARS }),
  Aprime: Object.freeze({ id: 'Aprime', label: 'A′ — C major, syncopated melody +12', key: 'C', pluckShift: 12, bars: PHRASE_APRIME_BARS }),
  Bprime: Object.freeze({ id: 'Bprime', label: 'B′ — G major, off-beat melody −12', key: 'G', pluckShift: -12, bars: PHRASE_BPRIME_BARS }),
});

export const MUSIC_SCORE = Object.freeze({
  bpm: BPM,
  stepsPerBar: STEPS_PER_BAR,
  barsPerPhrase: BARS_PER_PHRASE,
  // Backward-compatible alias: phrase A's bars (the original 8-bar loop).
  bars: PHRASE_A_BARS,
  phrases: PHRASES,
  loopSequence: LOOP_SEQUENCE,
  stepsPerLoop: STEPS_PER_LOOP,
  loopSeconds: STEPS_PER_LOOP * STEP_DURATION, // 20
  cycleLoops: LOOP_SEQUENCE.length, // 4
  cycleSeconds: STEPS_PER_LOOP * STEP_DURATION * LOOP_SEQUENCE.length, // 80
});

export function midiToFrequency(note) { return 440 * 2 ** ((note - 69) / 12); }

// --- pure score/scheduler helpers (no Web Audio; unit-tested in node) -------

export function loopIndexForStep(step) { return Math.floor(step / STEPS_PER_LOOP); }

export function phraseIdForStep(step) {
  const n = LOOP_SEQUENCE.length;
  const i = ((loopIndexForStep(step) % n) + n) % n;
  return LOOP_SEQUENCE[i];
}

export function barForStep(step) {
  const loopIndex = loopIndexForStep(step);
  const within = ((step % STEPS_PER_LOOP) + STEPS_PER_LOOP) % STEPS_PER_LOOP;
  const n = LOOP_SEQUENCE.length;
  const phraseId = LOOP_SEQUENCE[((loopIndex % n) + n) % n];
  const phrase = PHRASES[phraseId];
  const barIndex = Math.floor(within / STEPS_PER_BAR);
  const stepInBar = within % STEPS_PER_BAR;
  return { loopIndex, phraseId, phrase, barIndex, stepInBar, bar: phrase.bars[barIndex] };
}

// What sounds at an absolute step for a given mood. Pure function of
// (step, mood): the same input always yields the same event (determinism).
// voiceCount counts simultaneous attack events (a pad chord = 1 event).
export function scoreEventForStep(step, mood = 'menu') {
  const { loopIndex, phraseId, phrase, barIndex, stepInBar, bar } = barForStep(step);
  const event = {
    step, loopIndex, phraseId, barIndex, stepInBar,
    pad: [], bass: null, pluck: null, pluckVolume: 0, pluckOctave: false, woodblock: false, voiceCount: 0,
  };
  if (stepInBar === 0) event.pad = bar.chord.slice();
  if (stepInBar === 0 || stepInBar === 4) event.bass = bar.root - 12;
  const melody = bar.melody[stepInBar];
  if (melody != null) {
    event.pluck = melody + phrase.pluckShift;
    event.pluckVolume = mood === 'battle' ? 0.052 : 0.075;
    if (mood === 'celebrate') event.pluckOctave = true;
  }
  if (mood === 'battle' && (stepInBar === 2 || stepInBar === 6)) event.woodblock = true;
  event.voiceCount =
    (event.pad.length ? 1 : 0) +
    (event.bass != null ? 1 : 0) +
    (event.pluck != null ? 1 : 0) +
    (event.pluckOctave ? 1 : 0) +
    (event.woodblock ? 1 : 0);
  return event;
}

// Mood changes are quantized to bar lines: a pending mood is applied when the
// scheduler reaches a step with stepInBar === 0.
export function moodAppliesAtStep(step) { return barForStep(step).stepInBar === 0; }

export function createTransport(startTime = 0, startStep = 0) {
  return { step: startStep, nextNoteTime: startTime };
}

// One pure scheduler tick. `now` is the audio-clock time (ctx.currentTime).
// Returns the events to schedule (absolute times inside [now, now+lookahead)),
// the advanced transport, and an action label. Hidden / not-running / muted
// transports schedule nothing and are left untouched; a transport that fell
// more than `resyncAfter` behind is resynced to now+resyncLead (no catch-up
// burst), which is what happens after a visibility suspend or a long stall.
export function advanceTransport(transport, now, options = {}) {
  const {
    lookahead = LOOKAHEAD_S,
    stepDuration = STEP_DURATION,
    hidden = false,
    running = true,
    muted = false,
    resyncAfter = RESYNC_AFTER_S,
    resyncLead = 0.06,
  } = options;
  if (hidden || !running || muted) return { events: [], transport, action: 'skipped' };
  let { step, nextNoteTime } = transport;
  let action = 'scheduled';
  if (!nextNoteTime || nextNoteTime < now - resyncAfter) {
    nextNoteTime = now + resyncLead;
    action = 'resynced';
  }
  const events = [];
  while (nextNoteTime < now + lookahead) {
    events.push({ step, time: nextNoteTime });
    nextNoteTime += stepDuration;
    step += 1;
  }
  return { events, transport: { step, nextNoteTime }, action };
}

// Pure gain/filter/master targets for a given state. Ducking wins over pause;
// mute is applied on the master bus (musicGain itself is unaffected).
// --- mix gains (tuned 2026-12-20 with ffmpeg ebur128 measurements on OfflineAudioContext
// renders of this exact graph; before/after in docs/reference/audio-metrics.json) ---
// Music bed target band: −26…−22 LUFS integrated per mood — deliberately adjacent-below the
// earlier −24…−20 LUFS [Rec] band (docs/research/audio.md §8): audible on phone speakers
// while SFX transients and voice stay clearly on top. Bus gains may exceed 1 (Web Audio
// allows it); master and voice are unchanged so the normalized −16 LUFS guides are untouched.
// Duck/pause are RATIOS of the active mood level, so the documented −17.0 dB / −14.5 dB
// depths hold identically for every mood (previously absolute values tuned at menu level).
export const MUSIC_LEVELS = Object.freeze({ menu: 1.9, battle: 1.75, celebrate: 1.9 }); // was 0.32 / 0.24 / 0.36; tuned via ebur128 (docs/research/audio.md §8) — celebrate trimmed so SFX peaks stay above every mood's peaks
export const DUCK_RATIO = 0.140625; // −17.04 dB vs active mood level (was absolute 0.045)
export const PAUSE_RATIO = 0.1875;  // −14.54 dB vs active mood level (was absolute 0.06)
export const SFX_BUS_GAIN = 3.2;    // was 0.9 (+11 dB): SFX transients stay above the music bed
export const MASTER_GAIN = 0.7;     // unchanged
export const VOICE_GAIN = 1;        // unchanged — guides keep their normalized −16 LUFS files

export function musicGainFor({ mood = 'menu', paused = false, ducked = false, muted = false } = {}) {
  const level = MUSIC_LEVELS[mood] ?? MUSIC_LEVELS.menu;
  const musicGain = ducked ? level * DUCK_RATIO : paused ? level * PAUSE_RATIO : level;
  const filterHz = ducked ? 650 : paused ? 800 : mood === 'celebrate' ? 2400 : mood === 'battle' ? 1450 : 1800;
  const masterGain = muted ? 0 : MASTER_GAIN;
  return { musicGain, filterHz, masterGain };
}

export function visibilityAction({ hidden = false, paused = false } = {}) {
  if (hidden) return 'suspend';
  if (!paused) return 'resume';
  return 'none';
}

// Sample statistics over raw channel data (Float32Array-like). Used by
// renderOffline() and unit-tested with synthetic signals.
export function analyzeSamples(channels, sampleRate) {
  let peak = 0;
  let sumSq = 0;
  let count = 0;
  let nonSilent = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      const a = Math.abs(v);
      if (a > peak) peak = a;
      sumSq += v * v;
      count += 1;
      if (a > 1e-4) nonSilent += 1;
    }
  }
  const frames = channels.length ? channels[0].length : 0;
  return {
    peak,
    rms: count ? Math.sqrt(sumSq / count) : 0,
    nonSilentSamples: nonSilent,
    totalSamples: count,
    sampleRate,
    seconds: sampleRate ? frames / sampleRate : 0,
  };
}

// Minimal 16-bit PCM WAV encoder (pure; works on plain channel arrays so it is
// unit-testable in node and usable in the browser proof).
export function encodeWav({ sampleRate, channels }) {
  const numChannels = channels.length;
  const frames = channels[0].length;
  const bytesPerSample = 2;
  const dataSize = frames * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset, s) => { for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}

// --- the manager -------------------------------------------------------------

/**
 * Procedural, offline score with a lookahead scheduler, deterministic
 * horizontal phrase variation, adaptive duckable layers and a voice bus.
 * Voice > SFX > music: no microphone, network service, or autoplay before a
 * gesture. Public API used by src/main.js is unchanged: ensure, setMuted,
 * setMood, setPaused, setDucked, tone, click/drag/send/capture/lost/win/lose,
 * connectVoice, record, getStats, destroy.
 */
export class AudioManager {
  constructor(muted = false) {
    this.muted = muted;
    this.context = null;
    this._graph = null;
    this.master = null;
    this.music = null;
    this.sfx = null;
    this.musicFilter = null;
    this.compressor = null;
    this.voiceGain = null;
    this.mood = 'menu';
    this.pendingMood = null; // applied at the next bar line (moodAppliesAtStep)
    this.paused = false;
    this.ducked = false;
    this.step = 0;
    this.nextNoteTime = 0;
    this.stepDuration = STEP_DURATION;
    this.transport = createTransport(0, 0);
    // Proof-only hook: on the production build, opening the page with
    // ?audio-proof=1 exposes the instance + pure lib for tools/audio-proof.
    // Inert in normal use and absent in node (no window).
    if (typeof window !== 'undefined' && window.location && new URLSearchParams(window.location.search).has('audio-proof')) {
      window.__PIP_AUDIO__ = this;
      window.__PIP_AUDIO_LIB__ = {
        MUSIC_SCORE, PHRASES, LOOP_SEQUENCE, MOODS, STEP_DURATION, STEPS_PER_LOOP,
        midiToFrequency, barForStep, phraseIdForStep, loopIndexForStep, scoreEventForStep,
        moodAppliesAtStep, createTransport, advanceTransport, musicGainFor, visibilityAction,
        analyzeSamples, encodeWav,
        MUSIC_LEVELS, DUCK_RATIO, PAUSE_RATIO, SFX_BUS_GAIN, MASTER_GAIN, VOICE_GAIN,
      };
    }
  }

  // Shared graph builder: live ensure() and renderOffline() both use this, so
  // an offline render exercises the exact production routing.
  _buildGraph(ctx) {
    const master = ctx.createGain();
    const sfx = ctx.createGain();
    const music = ctx.createGain();
    const musicFilter = ctx.createBiquadFilter();
    const compressor = ctx.createDynamicsCompressor();
    const voiceGain = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    sfx.gain.value = SFX_BUS_GAIN;
    voiceGain.gain.value = VOICE_GAIN;
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = 1800;
    musicFilter.Q.value = 0.35;
    compressor.threshold.value = -12;
    compressor.knee.value = 12;
    compressor.ratio.value = 2;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.25;
    sfx.connect(master);
    music.connect(musicFilter);
    musicFilter.connect(master);
    voiceGain.connect(master);
    master.connect(compressor);
    compressor.connect(ctx.destination);
    return { master, sfx, music, musicFilter, compressor, voiceGain };
  }

  ensure() {
    if (!this.context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      this.context = new AudioContext();
      const g = this._buildGraph(this.context);
      this._graph = g;
      this.master = g.master;
      this.sfx = g.sfx;
      this.music = g.music;
      this.musicFilter = g.musicFilter;
      this.compressor = g.compressor;
      this.voiceGain = g.voiceGain;
      if (this.pendingMood) { this.mood = this.pendingMood; this.pendingMood = null; }
      const gains = musicGainFor({ mood: this.mood, paused: this.paused, ducked: this.ducked, muted: this.muted });
      g.master.gain.value = gains.masterGain;
      this.transport = createTransport(this.context.currentTime + 0.08, this.step);
      this.nextNoteTime = this.transport.nextNoteTime;
      this.updateMusicGain(true);
      // Timer jitter is absorbed by scheduling 250 ms ahead on the audio clock.
      this.musicTimer = window.setInterval(() => this.scheduler(), SCHEDULER_INTERVAL_MS);
      this.visibilityHandler = () => {
        if (!this.context) return;
        const action = visibilityAction({ hidden: document.hidden, paused: this.paused });
        if (action === 'suspend') {
          this.transport.nextNoteTime = 0;
          this.nextNoteTime = 0;
          this.context.suspend().catch(() => {});
        } else if (action === 'resume') {
          this.context.resume().then(() => {
            this.transport = createTransport(this.context.currentTime + 0.08, this.transport.step);
            this.nextNoteTime = this.transport.nextNoteTime;
          }).catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
      // Browser-initiated suspends (phone call, OS) must not cause a catch-up
      // burst when the context returns to running.
      this.context.onstatechange = () => {
        if (this.context && this.context.state === 'running' && !document.hidden) {
          this.transport = createTransport(this.context.currentTime + 0.08, this.transport.step);
          this.nextNoteTime = this.transport.nextNoteTime;
        }
      };
    }
    if (this.context.state === 'suspended') this.context.resume().catch(() => {});
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.context) {
      const { masterGain } = musicGainFor({ muted });
      this.master.gain.setTargetAtTime(masterGain, this.context.currentTime, 0.025);
    }
    if (muted) {
      this.transport.nextNoteTime = 0;
      this.nextNoteTime = 0;
    } else if (this.context) {
      this.transport = createTransport(this.context.currentTime + 0.08, this.transport.step);
      this.nextNoteTime = this.transport.nextNoteTime;
    }
  }

  // Quantized: the new mood takes effect at the next bar line (or immediately
  // at ensure() if audio has not started yet). Gain ramps stay click-free.
  setMood(mood) {
    if (!MOODS.includes(mood)) return;
    if (mood === this.mood) { this.pendingMood = null; return; }
    this.pendingMood = mood;
  }

  setPaused(paused) {
    this.paused = paused;
    this.updateMusicGain();
    if (!paused && !document.hidden && this.context?.state === 'suspended') {
      this.context.resume().then(() => {
        this.transport = createTransport(this.context.currentTime + 0.08, this.transport.step);
        this.nextNoteTime = this.transport.nextNoteTime;
      }).catch(() => {});
    }
  }

  setDucked(ducked) {
    this.ducked = ducked;
    this.updateMusicGain();
  }

  updateMusicGain(immediate = false) {
    if (!this.context || !this._graph) return;
    const { musicGain, filterHz } = musicGainFor({
      mood: this.mood, paused: this.paused, ducked: this.ducked, muted: this.muted,
    });
    const now = this.context.currentTime;
    if (immediate) {
      this.music.gain.value = musicGain;
      this.musicFilter.frequency.value = filterHz;
    } else {
      this.music.gain.setTargetAtTime(musicGain, now, 0.09);
      this.musicFilter.frequency.setTargetAtTime(filterHz, now, 0.12);
    }
  }

  scheduler() {
    if (!this.context || !this._graph) return;
    const result = advanceTransport(this.transport, this.context.currentTime, {
      lookahead: LOOKAHEAD_S,
      hidden: document.hidden,
      running: this.context.state === 'running',
      muted: this.muted,
    });
    this.transport = result.transport;
    this.step = result.transport.step;
    this.nextNoteTime = result.transport.nextNoteTime;
    for (const event of result.events) {
      if (moodAppliesAtStep(event.step) && this.pendingMood && this.pendingMood !== this.mood) {
        this.mood = this.pendingMood;
        this.pendingMood = null;
        this.updateMusicGain(); // click-free ramp exactly at the bar line
      }
      this._scheduleEvent(scoreEventForStep(event.step, this.mood), event.time, this.context, this._graph);
    }
  }

  // Schedules one score event on the given context/graph at an absolute time.
  // Shared by the live scheduler and renderOffline().
  _scheduleEvent(event, at, ctx, g) {
    if (event.pad.length) {
      for (const note of event.pad) this._pad(ctx, g.music, midiToFrequency(note), at, STEP_DURATION * 7.8, 0.028);
    }
    if (event.bass != null) {
      this._tone(ctx, g.music, midiToFrequency(event.bass), 0.55, { volume: 0.11, at, attack: 0.025 });
    }
    if (event.pluck != null) {
      this._pluck(ctx, g.music, midiToFrequency(event.pluck), at, event.pluckVolume);
      if (event.pluckOctave) this._pluck(ctx, g.music, midiToFrequency(event.pluck + 7), at, event.pluckVolume * 0.42);
    }
    if (event.woodblock) {
      this._tone(ctx, g.music, 740, 0.065, { type: 'sine', volume: 0.018, slide: -240, at, attack: 0.004 });
    }
  }

  // Kept for compatibility/debugging: schedule one absolute step on the live graph.
  scheduleStep(step, at) {
    if (!this.context || !this._graph) return;
    this._scheduleEvent(scoreEventForStep(step, this.mood), at, this.context, this._graph);
  }

  _tone(ctx, dest, freq, duration, { type = 'sine', volume = 0.16, slide = 0, at = 0, attack = 0.012 } = {}) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, at);
    if (slide) oscillator.frequency.exponentialRampToValueAtTime(Math.max(45, freq + slide), at + duration);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain);
    gain.connect(dest);
    oscillator.start(at);
    oscillator.stop(at + duration + 0.03);
  }

  tone(freq, duration = 0.15, { type = 'sine', volume = 0.16, slide = 0, delay = 0, at = null, music = false, attack = 0.012 } = {}) {
    if (!this.context || !this._graph || this.muted) return;
    const start = at ?? this.context.currentTime + delay;
    this._tone(this.context, music ? this._graph.music : this._graph.sfx, freq, duration, { type, volume, slide, at: start, attack });
  }

  _pluck(ctx, dest, freq, at, volume) {
    this._tone(ctx, dest, freq, 0.34, { type: 'triangle', volume, at, attack: 0.008 });
    this._tone(ctx, dest, freq * 2, 0.16, { type: 'sine', volume: volume * 0.24, at, attack: 0.005 });
  }

  pluck(freq, at, volume) {
    if (!this.context || !this._graph || this.muted) return;
    this._pluck(this.context, this._graph.music, freq, at, volume);
  }

  _pad(ctx, dest, freq, at, duration, volume) {
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1050;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.38);
    gain.gain.setValueAtTime(volume, at + Math.max(0.4, duration - 0.55));
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    filter.connect(gain);
    gain.connect(dest);
    for (const [type, detune] of [['sine', -3], ['triangle', 3]]) {
      const oscillator = ctx.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = freq;
      oscillator.detune.value = detune;
      oscillator.connect(filter);
      oscillator.start(at);
      oscillator.stop(at + duration + 0.04);
    }
  }

  pad(freq, at, duration, volume) {
    if (!this.context || !this._graph || this.muted) return;
    this._pad(this.context, this._graph.music, freq, at, duration, volume);
  }

  click() { this.tone(420, 0.07, { type: 'triangle', volume: 0.1, slide: 90 }); }
  drag() { this.tone(360, 0.12, { type: 'sine', volume: 0.12, slide: 240 }); }
  send() { this.tone(620, 0.055, { type: 'triangle', volume: 0.035, slide: 80 }); }
  capture(streak = 1) {
    const semitones = streak >= 3 ? 4 : streak === 2 ? 2 : 0;
    const mul = 2 ** (semitones / 12);
    [523, 659, 784].forEach((note, index) => this.tone(note * mul, 0.18, { type: 'triangle', volume: 0.14, delay: index * 0.07 }));
  }
  clash() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - (this._lastClashAt || 0) < 180) return;
    this._lastClashAt = now;
    this.tone(290, 0.065, { type: 'triangle', volume: 0.055, slide: -95 });
  }
  tierUp(tier = 2) {
    const base = tier >= 3 ? 784 : 659;
    this.tone(base, 0.14, { type: 'triangle', volume: 0.11, slide: 60 });
    this.tone(base * 1.25, 0.22, { type: 'sine', volume: 0.12, delay: 0.09 });
  }
  lost() { this.tone(330, 0.28, { type: 'sine', volume: 0.12, slide: -110 }); }
  win() { [523, 659, 784, 1047, 784, 1047].forEach((note, index) => this.tone(note, 0.24, { type: 'triangle', volume: 0.16, delay: index * 0.1 })); }
  lose() { [392, 330, 262].forEach((note, index) => this.tone(note, 0.25, { type: 'sine', volume: 0.11, delay: index * 0.13 })); }

  // Routes an HTMLMediaElement (read-aloud guide) into the voice bus, so master
  // mute and the compressor apply to it and music can duck underneath.
  connectVoice(element) {
    if (!this.context || !this._graph || !element) return null;
    const source = this.context.createMediaElementSource(element);
    source.connect(this._graph.voiceGain);
    return source;
  }

  /** Debug/CI capture of the actual master mix, including music and voice. */
  async record(seconds = 8) {
    if (!this.context) this.ensure();
    if (!this.context || !this._graph || typeof MediaRecorder === 'undefined') throw new Error('Audio recording is unavailable');
    const destination = this.context.createMediaStreamDestination();
    this._graph.compressor.connect(destination);
    const recorder = new MediaRecorder(destination.stream, { mimeType: 'audio/webm;codecs=opus' });
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const stopped = new Promise((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
    });
    recorder.start(250);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    recorder.stop();
    const blob = await stopped;
    this._graph.compressor.disconnect(destination);
    return blob;
  }

  /**
   * Deterministic offline render of the production graph + scheduler on an
   * OfflineAudioContext (browser proof / CI loudness measurement).
   * Options: seconds, mood, paused, ducked, muted, solo ('music'|'sfx'|'voice'|
   * null), sfx (schedule a deterministic SFX demo pattern), voiceUrl (fetch +
   * decode an audio file into the voice bus), sampleRate, startStep, tail.
   * Returns { buffer, channels, stats, ... } where stats come from
   * analyzeSamples (peak/rms/nonSilentSamples).
   */
  async renderOffline({
    seconds = 20,
    mood = 'menu',
    paused = false,
    ducked = false,
    muted = false,
    solo = null,
    sfx = false,
    voiceUrl = null,
    sampleRate = 22050,
    startStep = 0,
    tail = 0.5,
    lookahead = LOOKAHEAD_S,
    tick = SCHEDULER_INTERVAL_MS / 1000,
  } = {}) {
    const OfflineCtx = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
    if (!OfflineCtx) throw new Error('OfflineAudioContext is unavailable');
    if (!MOODS.includes(mood)) throw new Error(`Unknown mood: ${mood}`);
    if (solo && !['music', 'sfx', 'voice'].includes(solo)) throw new Error(`Unknown solo bus: ${solo}`);
    const renderSeconds = seconds + tail;
    const ctx = new OfflineCtx(1, Math.ceil(renderSeconds * sampleRate), sampleRate);
    const g = this._buildGraph(ctx);
    const gains = musicGainFor({ mood, paused, ducked, muted });
    g.master.gain.value = gains.masterGain;
    g.music.gain.value = gains.musicGain;
    g.musicFilter.frequency.value = gains.filterHz;
    g.sfx.gain.value = solo === 'music' || solo === 'voice' ? 0 : SFX_BUS_GAIN;
    if (solo === 'sfx' || solo === 'voice') g.music.gain.value = 0;
    if (solo === 'music' || solo === 'sfx') g.voiceGain.gain.value = 0;
    if (voiceUrl && solo !== 'music' && solo !== 'sfx') {
      const response = await fetch(voiceUrl);
      if (!response.ok) throw new Error(`voice fetch failed: ${response.status}`);
      const audioBuffer = await ctx.decodeAudioData(await response.arrayBuffer());
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(g.voiceGain);
      source.start(0.25);
    }
    // Same pure transport + event code as the live scheduler (deterministic).
    let transport = createTransport(0.08, startStep);
    let now = 0;
    while (now < seconds) {
      const result = advanceTransport(transport, now, { lookahead, hidden: false, running: true, muted: false });
      transport = result.transport;
      for (const event of result.events) {
        if (event.time >= seconds) continue;
        this._scheduleEvent(scoreEventForStep(event.step, mood), event.time, ctx, g);
      }
      now += tick;
    }
    if (sfx) this._scheduleSfxDemo(ctx, g, [1, 3, 5].filter((t) => t < seconds));
    const buffer = await ctx.startRendering();
    const channels = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    const stats = analyzeSamples(channels, sampleRate);
    return { buffer, channels, stats, sampleRate, seconds: renderSeconds, mood, solo, sfx, ducked, muted, paused, voiceUrl, startStep };
  }

  _scheduleSfxDemo(ctx, g, times) {
    const pattern = [
      (t) => this._tone(ctx, g.sfx, 420, 0.07, { type: 'triangle', volume: 0.1, slide: 90, at: t }),
      (t) => { [523, 659, 784].forEach((n, i) => this._tone(ctx, g.sfx, n, 0.18, { type: 'triangle', volume: 0.14, at: t + i * 0.07 })); },
      (t) => { [523, 659, 784, 1047, 784, 1047].forEach((n, i) => this._tone(ctx, g.sfx, n, 0.24, { type: 'triangle', volume: 0.16, at: t + i * 0.1 })); },
    ];
    times.forEach((t, i) => pattern[i % pattern.length](t));
  }

  getStats() {
    const info = barForStep(this.step);
    return {
      state: this.context?.state || 'locked',
      mood: this.mood,
      pendingMood: this.pendingMood,
      step: this.step,
      loopIndex: info.loopIndex,
      phraseId: info.phraseId,
      barIndex: info.barIndex,
      muted: this.muted,
      paused: this.paused,
      ducked: this.ducked,
      musicGain: this.music?.gain.value || 0,
      voiceGain: this.voiceGain?.gain.value || 0,
      nextNoteIn: this.context ? Math.max(0, this.nextNoteTime - this.context.currentTime) : 0,
      loopSeconds: MUSIC_SCORE.loopSeconds,
      cycleSeconds: MUSIC_SCORE.cycleSeconds,
    };
  }

  destroy() {
    clearInterval(this.musicTimer);
    if (this.visibilityHandler) document.removeEventListener('visibilitychange', this.visibilityHandler);
    if (this.context) this.context.onstatechange = null;
    this.voiceGain?.disconnect();
    this.context?.close().catch(() => {});
  }
}
