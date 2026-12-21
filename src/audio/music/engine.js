// SPDX-License-Identifier: MIT
// MusicEngine: turns the pure composer output into scheduled Web Audio voices.
// It owns the "song" state (current theme, bar counter, crossfade buses, voice
// budget) but no timers: AudioManager (live) or renderOffline() drives it by
// calling onStep(step, time) from the lookahead sequencer, so both paths run
// the exact same production code.

import { THEMES } from './themes.js';
import { composeBar, STEPS_PER_BAR } from './composer.js';
import { layerWeights } from './adaptive.js';
import { stepSecondsFor, VoiceBudget } from './sequencer.js';
import { playVoice, soundingLength } from './voices.js';
import { hashSeed, mulberry32, midiToFrequency } from './theory.js';

const MUSIC_VOICE_CAP = 16;
const CROSSFADE_IN_S = 0.6;
const CROSSFADE_OUT_S = 1.8;
// Per-voice level trims so no instrument dominates the bed.
const VOICE_TRIM = Object.freeze({ kalimba: 1, marimba: 1, bell: 0.9, pluck: 0.9, flute: 0.9, bass: 1, pad: 1, kick: 1, shaker: 1, tick: 1 });
const PRIORITY_LAYERS = new Set(['melody', 'bass', 'kick']);

export class MusicEngine {
  /**
   * @param ctx AudioContext / OfflineAudioContext
   * @param {{ music: AudioNode }} graph destination for song buses
   * @param {{ seed?: number }} options
   */
  constructor(ctx, graph, { seed = 1 } = {}) {
    this.ctx = ctx;
    this.graph = graph;
    this.seed = seed >>> 0;
    this.rng = mulberry32(hashSeed(this.seed, 'engine'));
    this.budget = new VoiceBudget(MUSIC_VOICE_CAP, 3);
    this.song = null;
    this.pendingTheme = null;
    this.songCount = 0;
    this.intensity = 0.25;
    this.tension = 0;
    this.calm = false;
    this.weights = layerWeights(this.intensity, this.tension);
    this.retired = [];
    this.bar = null;
    this.lastStep = 0;
  }

  /** Request a theme; it starts at the next bar line (or immediately if nothing plays yet). */
  setTheme(id) {
    if (!THEMES[id]) return;
    this.pendingTheme = this.song && this.song.theme.id === id ? null : id;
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
    bus.connect(this.graph.music);
    bus.gain.setValueAtTime(0.0001, time);
    bus.gain.linearRampToValueAtTime(1, time + (this.song ? CROSSFADE_IN_S : 0.15));
    if (this.song) {
      const old = this.song.bus;
      old.gain.setValueAtTime(1, time);
      old.gain.linearRampToValueAtTime(0, time + CROSSFADE_OUT_S);
      this.retired.push({ bus: old, end: time + CROSSFADE_OUT_S + 0.5 });
    }
    if (this.graph.reverbSend) this.graph.reverbSend.gain.setTargetAtTime(THEMES[themeId].reverb, time, 0.4);
    this.songCount++;
    const seed = hashSeed(this.seed, themeId, this.songCount);
    this.song = { theme: THEMES[themeId], seed, startStep: step, bus, planCache: new Map() };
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
    if (songStep % STEPS_PER_BAR === 0 && this.pendingTheme && this.pendingTheme !== this.song.theme.id) {
      this._startSong(this.pendingTheme, step, time);
      this.pendingTheme = null;
      songStep = 0;
    }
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
    const stepSeconds = stepSecondsFor(theme.bpm);
    const swing = stepInBar % 4 === 2 ? theme.swing * stepSeconds : 0;
    for (let i = 0; i < events.length; i++) this._play(events[i], time + swing, stepSeconds);
  }

  _play(event, at, stepSeconds) {
    const weight = this.weights[event.layer];
    if (!(weight > 0.03)) return;
    const rng = this.rng;
    const vel = event.vel * weight * (VOICE_TRIM[event.voice] || 1) * (0.94 + rng() * 0.12);
    const humanize = event.layer === 'kick' || event.layer === 'bass' ? 0 : (rng() - 0.5) * 0.012;
    const start = Math.max(this.ctx.currentTime, at + humanize);
    const variation = { detune: (rng() - 0.5) * 10, bright: 0.9 + rng() * 0.2 };
    const dest = this.song.bus;
    const dur = event.dur * stepSeconds;
    if (event.voice === 'pad') {
      const tones = event.tones || [event.midi];
      const length = dur + 0.35;
      for (let i = 0; i < tones.length; i++) {
        if (!this.budget.acquire(start, start + length, false)) continue;
        playVoice(this.ctx, 'pad', dest, midiToFrequency(tones[i]), start, length, vel, variation);
      }
      return;
    }
    if (!this.budget.acquire(start, start + soundingLength(event.voice, dur), PRIORITY_LAYERS.has(event.layer))) return;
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
