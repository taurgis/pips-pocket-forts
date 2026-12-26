// MusicEngine: turns the pure composer output into scheduled Web Audio voices.
// It owns the "song" state (current theme, bar counter, a bus per song, voice
// budget, the built notes) but no timers: AudioManager (live) or renderOffline()
// drives it by calling onStep(step, time) from the lookahead sequencer, so both
// paths run the exact same production code, and build() for the notes.
//
// A note plays from its built buffer (bank.js). Until that instrument is built,
// the live voice of voices.js plays it, so the first tap never waits. The kick
// is always a live voice.

import { THEMES } from './themes.js';
import { composeBar, STEPS_PER_BAR } from './composer.js';
import { layerWeights } from './adaptive.js';
import { stepSecondsFor, VoiceBudget } from 'pips-engine/audio/music/sequencer.js';
import { playVoice, soundingLength } from './voices.js';
import { createBank, INSTRUMENT_OF, isHard } from './bank.js';
import { padApart } from 'pips-engine/audio/music/instruments.js';
import { hashSeed, mulberry32, midiToFrequency } from './theory.js';

const MUSIC_VOICE_CAP = 20;
/** A theme with a tune has more layers, and built notes, which cost little, ring on under each other. */
const SONG_VOICE_CAP = 28;
/**
 * A new song starts at full level on its own first beat, so its first note is
 * heard; the old one dies with this time constant and is dropped after a while.
 */
const FADE_OUT_S = 0.14;
const DROP_AFTER_S = 1.2;
// Per-voice level trims so no instrument dominates the bed.
const VOICE_TRIM = Object.freeze({ kalimba: 1, marimba: 1, bell: 0.9, pluck: 0.9, flute: 0.9, bass: 1, pad: 1, kick: 1, shaker: 1, tick: 1 });
const PRIORITY_LAYERS = new Set(['melody', 'bass', 'kick']);
// How loud a built note plays for a given velocity: about as loud as the live voice it replaces.
const SAMPLE_TRIM = Object.freeze({
  kalimba: 0.62, marimba: 0.62, celesta: 0.34, felt: 0.5, pizz: 0.5, bass: 0.6, flute: 0.4, clarinet: 0.4, organ: 0.36,
  pad: 0.17, brush: 0.17, wood: 0.16,
});
// Where each instrument sits (-1 left, 1 right) and how far apart its low and high notes lie.
const SEATS = Object.freeze({
  kalimba: [0.08, 0.22], marimba: [-0.1, 0.22], celesta: [0.24, 0.22], felt: [-0.05, 0.25], pizz: [0.26, 0.2],
  bass: [0, 0], flute: [-0.12, 0.08], clarinet: [-0.24, 0.08], organ: [0.08, 0.12], brush: [-0.32, 0.12], wood: [0.36, 0.12],
});
// Instruments whose note ends when it is let go, with the time that takes (s).
// The rest is struck or plucked and rings on by itself, under the next note.
const RELEASE = Object.freeze({ flute: 0.09, clarinet: 0.09, organ: 0.09, felt: 0.22, bass: 0.15 });
// The live voices, through the same compressor and bus as the built notes, are this much too loud.
const LIVE_TRIM = 0.45;
/** The tune comes a hair before the rest, so it is heard as the tune. */
const LEAD_S = 0.008;
/**
 * Softer notes are also duller. Each seat has three tones (Hz), shared by all its notes, because a filter for every
 * note costs a slow tablet too much. How hard a note is played says which, and chance moves it by up to half a tone,
 * so that a repeated note seldom sounds the same twice.
 */
const TONES = Object.freeze([3400, 5400, 8600]);
const toneFor = (played, chance) => Math.max(0, Math.min(2, Math.round(3.1 * played - 0.7 + (chance - 0.5))));
/** What has a tone of its own: no bass, no pad and nothing without a pitch. */
const TONED = new Set(['melody', 'arp', 'counter', 'keys', 'bell']);
/** Nobody keeps time like a clock: each layer wanders about the beat, slowly and by a few thousandths of a second. */
const WANDER_S = 0.0035;
const WANDER_KEEPS = 0.9;

export class MusicEngine {
  /**
   * @param ctx AudioContext / OfflineAudioContext
   * @param {{ music: AudioNode, musicIn?: AudioNode }} graph destination for song buses
   * @param {{ seed?: number, now?: () => number }} options `now` (ms) measures the building
   */
  constructor(ctx, graph, { seed = 1, now } = {}) {
    this.ctx = ctx;
    this.graph = graph;
    this.seed = seed >>> 0;
    this.rng = mulberry32(hashSeed(this.seed, 'engine'));
    this.budget = new VoiceBudget(MUSIC_VOICE_CAP, 3);
    this.bank = createBank(ctx, now ? { now } : {});
    this.song = null;
    this.pendingTheme = null;
    this.restarting = false;
    this.songCount = 0;
    this.intensity = 0.25;
    this.tension = 0;
    this.calm = false;
    this.weights = layerWeights(this.intensity, this.tension);
    this.retired = [];
    /** How far each layer is from the beat now (s). */
    this.wander = {};
    this.bar = null;
    this.lastStep = 0;
  }

  /** Request a theme; it starts at the next bar line (or immediately if nothing plays yet). */
  setTheme(id) {
    if (!THEMES[id]) return;
    this.pendingTheme = this.song && this.song.theme.id === id ? null : id;
  }

  /**
   * After a silence: a theme with a tune starts again with its question at bar 1
   * instead of going on in the middle of a bar. The others just go on.
   */
  restart() {
    this.restarting = Boolean(this.song);
  }

  /** Some work on the notes of the theme that plays: about `budgetMs` of it. Cheap when all is built. */
  build(budgetMs) {
    this.bank.work(budgetMs);
  }

  /** All notes of a theme at once, for renders and tests that do not run in real time. */
  prepare(themeId = this.song?.theme.id || this.pendingTheme || 'menu') {
    this.bank.use(THEMES[themeId]);
    this.bank.buildAll();
  }

  setLevels(intensity, tension, calm) {
    this.intensity = intensity;
    this.tension = tension;
    this.calm = calm;
  }

  /** Seconds per step of the song that is (or will be) playing. */
  stepSeconds() {
    const id = this.song ? this.song.theme.id : this.pendingTheme;
    return stepSecondsFor((THEMES[id] || THEMES.menu).bpm);
  }

  _startSong(themeId, step, time) {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.connect(this.graph.musicIn || this.graph.music);
    bus.gain.setValueAtTime(THEMES[themeId].level ?? 1, time);
    if (this.song) {
      const old = this.song.bus;
      old.gain.setValueAtTime(this.song.theme.level ?? 1, time);
      old.gain.setTargetAtTime(0, time, FADE_OUT_S);
      this.retired.push({ bus: old, end: time + DROP_AFTER_S });
    }
    if (this.graph.reverbSend) this.graph.reverbSend.gain.setTargetAtTime(THEMES[themeId].reverb, time, 0.4);
    this.songCount++;
    const seed = hashSeed(this.seed, themeId, this.songCount);
    const live = ctx.createGain();
    live.gain.value = LIVE_TRIM;
    live.connect(bus);
    this.song = { theme: THEMES[themeId], seed, startStep: step, bus, live, planCache: new Map(), seats: new Map(), sides: 0 };
    this.budget.cap = THEMES[themeId].song ? SONG_VOICE_CAP : MUSIC_VOICE_CAP;
    this.bank.use(THEMES[themeId]);
    this.bar = null;
  }

  _pruneRetired() {
    const now = this.ctx.currentTime;
    let write = 0;
    for (let i = 0; i < this.retired.length; i++) {
      const item = this.retired[i];
      if (item.end < now) item.bus.disconnect();
      else this.retired[write++] = item;
    }
    this.retired.length = write;
  }

  /** Called by the sequencer for every 16th-note step, `time` is on the audio clock. */
  onStep(step, time) {
    this.lastStep = step;
    if (!this.song) {
      this._startSong(this.pendingTheme || 'menu', step, time);
      this.pendingTheme = null;
    }
    let songStep = step - this.song.startStep;
    const wanted = this.pendingTheme || this.song.theme.id;
    const barLine = songStep % STEPS_PER_BAR === 0;
    // A change waits for the bar line; after a silence there is none to wait for.
    if ((this.restarting && (this.pendingTheme || this.song.theme.song)) || (barLine && wanted !== this.song.theme.id)) {
      this._startSong(wanted, step, time);
      this.pendingTheme = null;
      songStep = 0;
    }
    this.restarting = false;
    const song = this.song;
    const theme = song.theme;
    const stepInBar = songStep % STEPS_PER_BAR;
    if (stepInBar === 0) {
      this.bar = composeBar(theme, song.seed, songStep / STEPS_PER_BAR, song.planCache);
      if (this.retired.length) this._pruneRetired();
    }
    if (stepInBar % 4 === 0) this.weights = layerWeights(this.intensity, this.tension, { calm: this.calm });
    const events = this.bar.byStep[stepInBar];
    if (!events.length) return;
    const along = (this.bar.barInPhrase % 4 + stepInBar / STEPS_PER_BAR) / 4;
    const phrase = 0.9 + 0.14 * Math.sin(Math.PI * along ** 1.3);
    const stepSeconds = stepSecondsFor(theme.bpm);
    const swing = stepInBar % 4 === 2 ? theme.swing * stepSeconds : 0;
    for (let i = 0; i < events.length; i++) this._play(events[i], time + swing, stepSeconds, phrase);
  }

  /** One of the tones of a seat, made once per song. */
  _toned(instrument, side, tone) {
    const { seats } = this.song;
    const key = `${instrument}${side}:${tone}`;
    let filter = seats.get(key);
    if (!filter) {
      filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 0.3;
      filter.frequency.value = TONES[tone];
      filter.connect(this._seat(instrument, side));
      seats.set(key, filter);
    }
    return filter;
  }

  /** A fixed place per instrument and side, made once per song. */
  _seat(instrument, side) {
    const { seats, bus } = this.song;
    const key = `${instrument}${side}`;
    let seat = seats.get(key);
    if (!seat) {
      seat = bus;
      if (this.ctx.createStereoPanner) {
        const [middle, width] = SEATS[instrument];
        seat = this.ctx.createStereoPanner();
        seat.pan.value = middle + side * width;
        seat.connect(bus);
      }
      seats.set(key, seat);
    }
    return seat;
  }

  /**
   * One built note of `dur` seconds: a blown or damped one is let go then, a
   * struck one rings on. Returns false when the instrument is not built yet.
   */
  _sample({ voice, layer, side, vel: played }, midi, start, dur, vel, cents, priority) {
    const instrument = INSTRUMENT_OF[voice];
    if (!instrument) return false;
    const note = this.bank.get(instrument, midi || 60, isHard(instrument, layer));
    if (!note) return false;
    const rate = note.rate * 2 ** (cents / 1200);
    const peak = vel * SAMPLE_TRIM[instrument];
    const pad = instrument === 'pad';
    const release = RELEASE[instrument];
    let end = pad ? start + dur : start + note.buffer.length / note.buffer.sampleRate / rate;
    if (release) {
      // A repeating buffer sounds as long as it is held; another one may die first.
      const letGo = start + dur + release * 2.5;
      end = note.loop ? letGo : Math.min(end, letGo);
    }
    if (!this.budget.acquire(start, end, priority)) return true;
    const gain = this.ctx.createGain();
    if (pad) {
      // The pad swells and fades, as the live one does.
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + Math.min(0.5, dur * 0.3));
      gain.gain.setValueAtTime(peak, Math.max(start + 0.6, end - 0.6));
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
    } else {
      gain.gain.setValueAtTime(peak, start);
      if (release && start + dur < end) gain.gain.setTargetAtTime(0, start + dur, release / 2.5);
    }
    const source = this._source(note, rate, start, end, 0);
    if (pad) {
      // The same loop left and right, a sixth of a wave apart: wide on two speakers, whole on one.
      const both = this.ctx.createChannelMerger(2);
      source.connect(both, 0, 0);
      this._source(note, rate, start, end, padApart(midiToFrequency(midi) / note.rate)).connect(both, 0, 1);
      both.connect(gain);
      gain.connect(this.song.bus);
      return true;
    }
    source.connect(gain);
    const at = (side ?? (midi || this.song.sides++) % 2) ? 1 : -1;
    gain.connect(TONED.has(layer) ? this._toned(instrument, at, toneFor(played, this.rng())) : this._seat(instrument, at));
    return true;
  }

  /** The buffer of a built note, playing from `start` to `end`; a loop may begin `offset` seconds on. */
  _source(note, rate, start, end, offset) {
    const source = this.ctx.createBufferSource();
    source.buffer = note.buffer;
    if (note.loop) {
      source.loop = true;
      [source.loopStart, source.loopEnd] = note.loop;
    }
    source.playbackRate.value = rate;
    source.start(start, offset);
    source.stop(end);
    return source;
  }

  _play(event, at, stepSeconds, phrase) {
    const weight = this.weights[event.layer];
    if (!(weight > 0.03)) return;
    const rng = this.rng;
    // A theme with a tune has written its swell, accents and balance into its notes already.
    const written = Boolean(this.song.theme.song);
    const melodic = !written && (event.layer === 'melody' || event.layer === 'arp');
    // A phrase swells to its third bar and breathes out; high notes of the tune sing a little more.
    const shape = melodic ? phrase : 1;
    const lift = !written && event.layer === 'melody' ? 1 + (event.midi - 74) * 0.004 : 1;
    const trim = written ? 1 : VOICE_TRIM[event.voice] || 1;
    const vel = event.vel * weight * shape * lift * trim * (0.94 + rng() * 0.12);
    const drift = (this.wander[event.layer] ?? 0) * WANDER_KEEPS + (rng() - 0.5) * (written ? WANDER_S : WANDER_S * 2);
    this.wander[event.layer] = drift;
    const humanize = event.layer === 'kick' || event.layer === 'bass' ? 0 : drift;
    const lead = event.layer === 'melody' ? LEAD_S : 0;
    const start = Math.max(this.ctx.currentTime, at + (event.off || 0) + humanize - lead);
    const variation = { detune: (rng() - 0.5) * 10, bright: 0.9 + rng() * 0.2 };
    const dest = this.song.live;
    const dur = event.dur * stepSeconds;
    const priority = PRIORITY_LAYERS.has(event.layer);
    if (event.voice === 'pad') {
      const tones = event.tones || [event.midi];
      const length = dur + 0.35;
      for (let i = 0; i < tones.length; i++) {
        if (this._sample(event, tones[i], start, length, vel, variation.detune, false)) continue;
        if (!this.budget.acquire(start, start + length, false)) continue;
        playVoice(this.ctx, 'pad', dest, midiToFrequency(tones[i]), start, length, vel, variation);
      }
      return;
    }
    // A built note has its own colour, so it needs only half of the jitter in pitch.
    if (this._sample(event, event.midi, start, dur, vel, variation.detune * 0.5, priority)) return;
    if (!this.budget.acquire(start, start + soundingLength(event.voice, dur), priority)) return;
    playVoice(this.ctx, event.voice, dest, event.midi ? midiToFrequency(event.midi) : 0, start, dur, vel, variation);
  }

  getStats() {
    const song = this.song;
    const songStep = song ? this.lastStep - song.startStep : 0;
    return {
      theme: song ? song.theme.id : null,
      pendingTheme: this.pendingTheme,
      bpm: song ? song.theme.bpm : 0,
      bar: Math.max(0, Math.floor(songStep / STEPS_PER_BAR)),
      phrase: this.bar ? this.bar.phraseIndex : 0,
      role: this.bar ? this.bar.plan.role : null,
      chordDegree: this.bar ? this.bar.chord.degree : 0,
      intensity: this.intensity,
      tension: this.tension,
      voicesDenied: this.budget.denied,
      songs: this.songCount,
    };
  }
}
