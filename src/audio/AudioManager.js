// Pip's Pocket Forts — procedural WebAudio score, SFX and voice bus.
//
// The music is generated, not recorded: src/audio/music/* composes seeded,
// themed phrases, three of them with a written tune (pure, node-testable),
// MusicEngine plays them on instruments computed in the browser, and this class
// owns the AudioContext, the mix graph, generated reverb, adaptive
// intensity/tension, SFX and the voice-guide bus:
//   musicIn -> glue -> music -> duck -> body -> deep -> lowpass --\
//                                \-> highpass -> reverb -> lowpass ---> master -> compressor -> limiter
//   effects (and Pip) -----------------------------------/
//                       \-> lowpass -> reverb
// Songs play into musicIn, where a gentle compressor holds the struck notes
// together before the player's volume; `body` takes a little mud out of the low
// middle and `deep` gives the bass some weight; the echo gets no bass. The
// lowpass is open for the music and closes while a voice speaks.
//
// Voice > SFX > music: music ducks under the read-aloud guide (setDucked) and
// dips briefly under prominent SFX. No microphone, no network, no sample
// files, no autoplay before a user gesture. Public API used by src/main.js:
// ensure, setMuted, setMood, setTheme, setPaused, setDucked, setCalm,
// updateBattle, click/drag/send/capture/clash/tierUp/lost/win/lose,
// liftoff/landing/tunnel/bridge, pipSay (Pip's procedural chirp voice on the
// SFX bus), connectVoice, record, getStats, destroy.

import { THEMES } from './music/themes.js';
import { MusicEngine } from './music/engine.js';
import { createReverb } from './music/reverb.js';
import { playVoice, playWhoosh, playPop, playGlide, soundingLength } from './music/voices.js';
import { battleTargets, countOwners, countPlayerStreams, smoothToward } from './music/adaptive.js';
import {
  createSequencer, advanceSequencer, VoiceBudget, SCHEDULER_INTERVAL_MS, LOOKAHEAD_S,
} from './music/sequencer.js';
import { hashSeed, mulberry32, midiToFrequency } from './music/theory.js';
import { sfxPlan } from './sfx.js';
import { PipVoiceGate, planPipLine, playPipPlan } from './pip-voice.js';

export const MOODS = Object.freeze(['menu', 'battle', 'celebrate']);

// --- mix gains --------------------------------------------------------------
// Music bed levels were tuned with ffmpeg ebur128 measurements on stereo
// OfflineAudioContext renders of this exact graph (docs/research/audio-music-glowup.md,
// section 6): at the default volumes the bed sits between -20 and -17 LUFS.
export const MUSIC_LEVELS = Object.freeze({ menu: 0.47, battle: 0.58, celebrate: 0.62 });
export const DUCK_RATIO = 0.140625; // -17.04 dB vs the active mood level (under the read-aloud guide)
export const PAUSE_RATIO = 0.1875;  // -14.54 dB vs the active mood level (game paused)
export const SFX_BUS_GAIN = 1.25;
export const MASTER_GAIN = 0.7;
export const VOICE_GAIN = 1;        // guides keep their normalized -16 LUFS files
// Player volume sliders (0-10 steps) map to gain with a cubic curve, so each
// step sounds like a similar change (perceived loudness follows log gain):
// 10 = 0 dB, 8 = -5.8 dB, 5 = -18 dB, 1 = -60 dB, 0 = silent. Defaults keep
// the measured music bed and pull effects ~6 dB under it, so music is not
// buried. See docs/research/sound-settings.md.
const VOLUME_STEPS = 10;
export const DEFAULT_VOLUMES = Object.freeze({ master: 10, music: 10, sfx: 8 });
export function volumeGain(step) {
  const v = Math.min(VOLUME_STEPS, Math.max(0, Math.round(Number(step) || 0))) / VOLUME_STEPS;
  return v * v * v;
}
/** Where the music's lowpass stands: open, or dull while paused or under the voice guide. */
export const MUSIC_CUTOFF_HZ = 12000;
/** The effects' echo keeps the dull top it had when the whole music was that dull. */
const SFX_ECHO_HZ = 2000;
/** How long one scheduler tick may spend on building notes (ms); less while a battle is drawn. */
const BUILD_MS = Object.freeze({ menu: 5, battle: 2, celebrate: 5 });
/** A silence longer than this starts a theme with a tune again at its first bar. */
const RESTART_AFTER_MS = 2000;
/** A running clock that has not moved for this long is stuck; after a try, wait before the next. */
const STALL_MS = 1000;
const STALL_RETRY_MS = 5000;
/** How long a line of Pip is kept for a context that is still waking. */
const LINE_WAIT_MS = 1000;
/** Effects that tell what happened: Pip waits for them to end, at most this long. */
const TELLING = new Set(['win', 'lose']);
const TURN_WAIT_S = 1;
const SFX_DIP = 0.62;               // music dips to ~62 % (-4 dB) under prominent SFX
const SFX_VOICE_CAP = 10;
const BATTLE_THEME_FALLBACK = 'meadow';
const MUTE_SUSPEND_DELAY_MS = 100;

/** Theme id that plays for a mood (battle follows the level's theme). */
export function themeForMood(mood, battleTheme = BATTLE_THEME_FALLBACK) {
  if (mood === 'battle') return battleTheme;
  if (mood === 'celebrate') return 'victory';
  return 'menu';
}

/** Pure target gain/filter/master for a given state. Ducking wins over pause; mute is on the master bus. */
export function musicGainFor({ mood = 'menu', paused = false, ducked = false, muted = false, tension = 0, volumes = DEFAULT_VOLUMES } = {}) {
  const level = (MUSIC_LEVELS[mood] ?? MUSIC_LEVELS.menu) * volumeGain(volumes.music ?? DEFAULT_VOLUMES.music);
  const musicGain = ducked ? level * DUCK_RATIO : paused ? level * PAUSE_RATIO : level;
  const filterHz = ducked ? 650 : paused ? 800 : Math.round(MUSIC_CUTOFF_HZ * (1 - 0.5 * tension));
  const masterGain = muted ? 0 : MASTER_GAIN * volumeGain(volumes.master ?? DEFAULT_VOLUMES.master);
  return { musicGain, filterHz, masterGain };
}

export function visibilityAction({ hidden = false, paused = false, muted = false } = {}) {
  if (hidden) return 'suspend';
  if (!paused && !muted) return 'resume';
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

function validateRenderOptions({ mood, theme, solo }) {
  if (!MOODS.includes(mood)) throw new Error(`Unknown mood: ${mood}`);
  if (theme && !THEMES[theme]) throw new Error(`Unknown theme: ${theme}`);
  if (solo && !['music', 'sfx', 'voice'].includes(solo)) throw new Error(`Unknown solo bus: ${solo}`);
}

// --- the manager -------------------------------------------------------------

export class AudioManager {
  constructor(muted = false, { seed = null } = {}) {
    this.muted = muted;
    this.seed = seed;
    this.context = null;
    this._graph = null;
    this.engine = null;
    this.master = null;
    this.music = null;
    this.sfx = null;
    this.musicFilter = null;
    this.compressor = null;
    this.limiter = null;
    this.voiceGain = null;
    this.volumes = { ...DEFAULT_VOLUMES };
    this.mood = 'menu';
    this.battleTheme = BATTLE_THEME_FALLBACK;
    this.paused = false;
    this.ducked = false;
    this.calm = false;
    this.intensity = 0.3;
    this.tension = 0;
    this._targetIntensity = 0.3;
    this._targetTension = 0;
    this._clashEnergy = 0;
    this._lastBattleAt = 0;
    this._clockTime = null;
    this._clockMovedAt = 0;
    this._shakenAt = 0;
    this._tellingUntil = 0;
    this._waitingLine = null;
    this._lastSfxAt = Object.create(null);
    this.sfxBudget = new VoiceBudget(SFX_VOICE_CAP, 2);
    this._pipGate = new PipVoiceGate();
    this.sequencer = createSequencer(0);
    this.nextNoteTime = 0;
    this.musicTimer = null;
    this._playedAt = null;
    this._muteSuspendTimer = null;
    this._frozenSfxAt = null;
    this.visibilityHandler = null;
    this._sfxRng = mulberry32(1);
    this._seqOptions = {
      onStep: (step, time) => this.engine.onStep(step, time),
      stepSeconds: () => this.engine.stepSeconds(),
      lookahead: LOOKAHEAD_S, hidden: false, running: true, muted: false,
    };
    // Proof-only hook: ?audio-proof=1 exposes the instance for tools/audio-proof (inert otherwise; absent in node).
    if (typeof window !== 'undefined' && window.location && new URLSearchParams(window.location.search).has('audio-proof')) {
      window.__PIP_AUDIO__ = this;
      window.__PIP_AUDIO_LIB__ = { musicGainFor, visibilityAction, analyzeSamples, encodeWav, MUSIC_LEVELS, DUCK_RATIO, PAUSE_RATIO, SFX_BUS_GAIN, MASTER_GAIN, VOICE_GAIN, THEMES };
    }
  }

  _theme() { return THEMES[themeForMood(this.mood, this.battleTheme)] || THEMES.menu; }

  // Shared graph builder: live ensure() and renderOffline() both use this, so an
  // offline render exercises the exact production routing.
  _buildGraph(ctx, { later = false } = {}) {
    const master = ctx.createGain();
    const sfx = ctx.createGain();
    const sfxSend = ctx.createGain();
    const sfxTone = ctx.createBiquadFilter();
    const music = ctx.createGain();
    const duck = ctx.createGain();
    const musicIn = ctx.createGain();
    const glue = ctx.createDynamicsCompressor();
    const body = ctx.createBiquadFilter();
    const deep = ctx.createBiquadFilter();
    const sendTone = ctx.createBiquadFilter();
    const musicFilter = ctx.createBiquadFilter();
    const reverbSend = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    const limiter = ctx.createDynamicsCompressor();
    const voiceGain = ctx.createGain();
    const reverb = createReverb(ctx, { seconds: 1.5, seed: 11, later });
    master.gain.value = MASTER_GAIN;
    sfx.gain.value = SFX_BUS_GAIN * volumeGain(this.volumes.sfx);
    // More into the room than before, which now gives back less: the echo of the effects stays as loud.
    sfxSend.gain.value = 0.125;
    sfxTone.type = 'lowpass';
    sfxTone.frequency.value = SFX_ECHO_HZ;
    sfxTone.Q.value = 0.35;
    voiceGain.gain.value = VOICE_GAIN;
    reverbSend.gain.value = 0.3;
    reverb.output.gain.value = 0.72;
    glue.threshold.value = -26;
    glue.knee.value = 14;
    glue.ratio.value = 3;
    glue.attack.value = 0.006;
    glue.release.value = 0.16;
    // Measured against finished tracks of this kind of music: less around 250 Hz, more under 120.
    body.type = 'peaking';
    body.frequency.value = 250;
    body.Q.value = 0.8;
    body.gain.value = -4;
    deep.type = 'lowshelf';
    deep.frequency.value = 120;
    deep.gain.value = 5;
    // The echo of a bass only makes a room dull.
    sendTone.type = 'highpass';
    sendTone.frequency.value = 220;
    sendTone.Q.value = 0.5;
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = MUSIC_CUTOFF_HZ;
    musicFilter.Q.value = 0.35;
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 2.5;
    compressor.attack.value = 0.02;
    compressor.release.value = 0.25;
    // Brick-wall-ish safety limiter: never clip, never startle.
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.1;
    musicIn.connect(glue);
    glue.connect(music);
    music.connect(duck);
    duck.connect(body);
    body.connect(deep);
    deep.connect(musicFilter);
    duck.connect(sendTone);
    sendTone.connect(reverbSend);
    reverbSend.connect(reverb.input);
    reverb.output.connect(musicFilter);
    musicFilter.connect(master);
    sfx.connect(master);
    sfx.connect(sfxSend);
    sfxSend.connect(sfxTone);
    sfxTone.connect(reverb.input);
    voiceGain.connect(master);
    master.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(ctx.destination);
    return { master, sfx, music, musicIn, duck, musicFilter, reverbSend, compressor, limiter, voiceGain, fillRoom: reverb.fill };
  }

  _isHidden() {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  }

  _startScheduler() {
    if (!this.context || this.muted || this._isHidden() || this.musicTimer != null) return;
    if (typeof window === 'undefined' || !window.setInterval) return;
    // Timer jitter is absorbed by scheduling 250 ms ahead on the audio clock.
    this.musicTimer = window.setInterval(() => this.scheduler(), SCHEDULER_INTERVAL_MS);
  }

  _stopScheduler() {
    if (this.musicTimer == null) return;
    if (typeof window !== 'undefined' && window.clearInterval) window.clearInterval(this.musicTimer);
    else clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  _clearMuteSuspendTimer() {
    if (this._muteSuspendTimer == null) return;
    if (typeof window !== 'undefined' && window.clearTimeout) window.clearTimeout(this._muteSuspendTimer);
    else clearTimeout(this._muteSuspendTimer);
    this._muteSuspendTimer = null;
  }

  ensure({ force = false } = {}) {
    if (this.muted && !force) return;
    if (!this.context) {
      const AudioContext = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AudioContext) return;
      this.context = new AudioContext();
      // The echo is made afterwards (scheduler), so the first tap does not wait for it.
      const g = this._buildGraph(this.context, { later: true });
      this._graph = g;
      this.master = g.master;
      this.sfx = g.sfx;
      this.music = g.music;
      this.musicFilter = g.musicFilter;
      this.compressor = g.compressor;
      this.limiter = g.limiter;
      this.voiceGain = g.voiceGain;
      const seed = this.seed ?? (Date.now() >>> 0);
      this._sfxRng = mulberry32(hashSeed(seed, 'sfx'));
      this.engine = new MusicEngine(this.context, g, { seed });
      this.engine.setLevels(this.intensity, this.tension, this.calm);
      this.engine.setTheme(this._theme().id);
      g.master.gain.value = musicGainFor({ muted: this.muted, volumes: this.volumes }).masterGain;
      this._resync();
      this.updateMusicGain(true);
      this._startScheduler();
      this.visibilityHandler = () => {
        if (!this.context) return;
        const action = visibilityAction({ hidden: this._isHidden(), paused: this.paused, muted: this.muted });
        if (action === 'suspend') {
          this._clearMuteSuspendTimer();
          this._stopScheduler();
          this.sequencer.nextTime = 0;
          this.context.suspend?.().catch?.(() => {});
        } else if (action === 'resume') {
          this.context.resume?.().then(() => {
            if (!this.context || this.muted || this._isHidden()) return;
            this._resync();
            this._startScheduler();
          }).catch(() => {});
        }
      };
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.visibilityHandler);
      // Browser-initiated suspends (phone call, OS) must not cause a catch-up burst.
      this.context.onstatechange = () => {
        if (this.context && this.context.state === 'running' && !this.muted && !this._isHidden()) {
          this._resync();
          this._startScheduler();
          this._sayWaiting();
        }
      };
    }
    if (this._asleep() && (force || !this._isHidden())) {
      this.context.resume?.().catch?.(() => {});
    }
    this._startScheduler();
  }

  /** Not running and not gone: 'suspended', or iOS' 'interrupted' after a phone call. */
  _asleep() {
    return this.context.state !== 'running' && this.context.state !== 'closed';
  }

  _resync() {
    this.sequencer.nextTime = this.context.currentTime + 0.08;
    this.nextNoteTime = this.sequencer.nextTime;
  }

  /** Player mix: { master, music, sfx } as 0-10 steps; ramps click-free. */
  setVolumes(volumes = {}) {
    const clamp = (v, d) => Math.min(VOLUME_STEPS, Math.max(0, Math.round(Number.isFinite(Number(v)) ? Number(v) : d)));
    this.volumes = {
      master: clamp(volumes.master, this.volumes.master),
      music: clamp(volumes.music, this.volumes.music),
      sfx: clamp(volumes.sfx, this.volumes.sfx),
    };
    if (!this.context || !this._graph) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(musicGainFor({ muted: this.muted, volumes: this.volumes }).masterGain, now, 0.03);
    this.sfx.gain.setTargetAtTime(SFX_BUS_GAIN * volumeGain(this.volumes.sfx), now, 0.03);
    this.updateMusicGain();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._clearMuteSuspendTimer();
    if (this.master && this.context) {
      const { masterGain } = musicGainFor({ muted: this.muted, volumes: this.volumes });
      this.master.gain.setTargetAtTime(masterGain, this.context.currentTime, 0.025);
    }
    if (this.muted) {
      this.sequencer.nextTime = 0;
      this._stopScheduler();
      if (this.context && typeof this.context.suspend === 'function' && this.context.state !== 'suspended' && this.context.state !== 'closed') {
        const schedule = typeof window !== 'undefined' && window.setTimeout ? window.setTimeout.bind(window) : setTimeout;
        this._muteSuspendTimer = schedule(() => {
          this._muteSuspendTimer = null;
          if (this.muted && this.context && this.context.state !== 'suspended' && this.context.state !== 'closed') {
            this.context.suspend().catch(() => {});
          }
        }, MUTE_SUSPEND_DELAY_MS);
      }
    } else if (!this._isHidden()) {
      if (!this.context) {
        this.ensure();
      } else {
        if (this._asleep() && typeof this.context.resume === 'function') {
          this.context.resume().then(() => {
            if (!this.context || this.muted || this._isHidden()) return;
            this._resync();
            this._startScheduler();
          }).catch(() => {});
        }
        this._resync();
        this._startScheduler();
      }
    }
  }

  // The theme changes at the next bar line with a crossfade; gains follow immediately (they ramp, click-free).
  setMood(mood) {
    if (!MOODS.includes(mood) || mood === this.mood) return;
    this.mood = mood;
    this._applyTheme();
  }

  /** Theme for battles (from the level's biome). Takes effect on the next bar line when a battle is playing. */
  setTheme(themeId) {
    if (!THEMES[themeId]) return;
    this.battleTheme = themeId;
    this._applyTheme();
  }

  _applyTheme() {
    this.engine?.setTheme(this._theme().id);
    this.updateMusicGain();
  }

  /** Calm motion / reduced stimulation: caps energy and removes the tension layer. */
  setCalm(calm) {
    this.calm = Boolean(calm);
    this.engine?.setLevels(this.intensity, this.tension, this.calm);
  }

  setPaused(paused) {
    this.paused = paused;
    this.updateMusicGain();
    if (!paused && !this.muted && !this._isHidden() && this.context) {
      if (this._asleep()) {
        this.context.resume?.().then(() => {
          if (!this.context || this.muted || this._isHidden()) return;
          this._resync();
          this._startScheduler();
        }).catch(() => {});
      } else {
        this._startScheduler();
      }
    }
  }

  setDucked(ducked) {
    this.ducked = ducked;
    this.updateMusicGain();
  }

  /**
   * Feed the live battle state (cheap; call a few times per second). Computes the
   * adaptive targets: more rhythm and sparkle as the player expands or the fight
   * heats up, a soft tension layer when the player is clearly behind.
   */
  updateBattle(towers, streams = []) {
    if (this.mood !== 'battle') return;
    const { player, enemy, neutral } = countOwners(towers);
    const targets = battleTargets({ player, enemy, neutral, activeStreams: countPlayerStreams(streams), clashEnergy: this._clashEnergy });
    this._targetIntensity = targets.intensity;
    this._targetTension = targets.tension;
  }

  updateMusicGain(immediate = false) {
    if (!this.context || !this._graph) return;
    const { musicGain, filterHz } = musicGainFor({
      mood: this.mood, paused: this.paused, ducked: this.ducked, muted: this.muted,
      tension: this.tension, volumes: this.volumes,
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

  /** iOS can come back saying "running" while the clock stands still (WebKit 263627). */
  _watchClock() {
    const now = Date.now();
    const ctx = this.context;
    const audible = () => !this.muted && !this._isHidden();
    if (ctx.state !== 'running' || !audible() || ctx.currentTime !== this._clockTime) {
      this._clockTime = ctx.currentTime;
      this._clockMovedAt = now;
      return;
    }
    if (now - this._clockMovedAt < STALL_MS || now - this._shakenAt < STALL_RETRY_MS) return;
    this._shakenAt = now;
    ctx.suspend?.()?.then(() => { if (this.context === ctx && audible()) ctx.resume?.()?.catch?.(() => {}); })?.catch?.(() => {});
  }

  scheduler() {
    if (!this.context || !this._graph || !this.engine) return;
    this._graph.fillRoom?.();
    this._watchClock();
    this._smoothLevels(SCHEDULER_INTERVAL_MS / 1000);
    const o = this._seqOptions;
    o.hidden = document.hidden;
    o.running = this.context.state === 'running';
    // Nothing is written while the music cannot be heard.
    o.muted = this.muted || this.volumes.music === 0 || this.volumes.master === 0;
    // The audio clock stands still while suspended, so a silence is timed by the wall clock.
    const now = Date.now();
    if (this._playedAt !== null && now - this._playedAt > RESTART_AFTER_MS) this.engine.restart();
    if (advanceSequencer(this.sequencer, this.context.currentTime, o) !== 'skipped') {
      this._playedAt = now;
      // Notes are built a little at a time.
      this.engine.build(BUILD_MS[this.mood]);
    }
    this.nextNoteTime = this.sequencer.nextTime;
  }

  // Layers fade in/out over several seconds, never as a sudden jump.
  _smoothLevels(dt) {
    if (this.mood === 'battle') {
      this._clashEnergy = Math.max(0, this._clashEnergy - dt * 0.12);
    } else {
      this._targetIntensity = this.mood === 'celebrate' ? 0.85 : 0.3;
      this._targetTension = 0;
    }
    const intensity = smoothToward(this.intensity, this._targetIntensity, dt);
    const tension = smoothToward(this.tension, this._targetTension, dt, 0.08, 0.06);
    if (intensity !== this.intensity || tension !== this.tension) {
      this.intensity = intensity;
      this.tension = tension;
      this.engine.setLevels(intensity, tension, this.calm);
    }
  }

  // --- SFX ---------------------------------------------------------------

  // Plays a plan on the given context/graph at `at` (shared by live SFX and renderOffline()).
  _playPlan(ctx, g, plan, at, budget) {
    for (let i = 0; i < plan.length; i++) {
      const step = plan[i];
      const start = at + step.at;
      if (step.type === 'whoosh') playWhoosh(ctx, g.sfx, start, step.dur, step);
      else if (step.type === 'pop') playPop(ctx, g.sfx, start, step);
      else if (step.type === 'glide') playGlide(ctx, g.sfx, start, step.dur, { ...step, type: step.wave });
      else {
        if (!budget.acquire(start, start + soundingLength(step.voice, step.dur), true)) continue;
        playVoice(ctx, step.voice, g.sfx, step.midi ? midiToFrequency(step.midi) : 0, start, step.dur, step.vel, step);
      }
    }
  }

  // Music steps down briefly so a prominent effect is heard without a harsh gap.
  _dip(at, depth, hold = 0.35) {
    const p = this._graph.duck.gain;
    p.cancelScheduledValues(at);
    p.setTargetAtTime(depth, at, 0.02);
    p.setTargetAtTime(1, at + hold, 0.22);
  }

  _sfx(name, { opts = {}, minGap = 0, dip = 0 } = {}) {
    if (!this.context || !this._graph || this.muted) return;
    const now = this.context.currentTime;
    if (this.context.state !== 'running') {
      // The clock stands still: keep one effect for the wake-up (often the tap
      // that wakes it), not a pile that would all sound at once.
      if (this._frozenSfxAt === now) return;
      this._frozenSfxAt = now;
    }
    if (minGap && now - (this._lastSfxAt[name] || -1) < minGap) return;
    this._lastSfxAt[name] = now;
    const plan = sfxPlan(name, this._theme(), this._sfxRng, opts);
    this._playPlan(this.context, this._graph, plan, now + 0.005, this.sfxBudget);
    if (TELLING.has(name)) this._tellingUntil = now + Math.max(...plan.map((step) => step.at + (step.dur || 0)));
    if (dip) this._dip(now, Math.min(dip, SFX_DIP + 0.1));
  }

  click() { this._sfx('click'); }
  drag() { this._sfx('drag'); }
  send(kind = 'road') { this._sfx('send', { opts: { kind }, minGap: kind === 'air' ? 0.8 : 0.16 }); }
  capture(streak = 1) { this._sfx('capture', { opts: { streak }, dip: streak >= 3 ? 0.5 : 0.65 }); }
  clash() {
    this._clashEnergy = Math.min(1, this._clashEnergy + 0.1);
    this._sfx('clash', { minGap: 0.2 });
  }
  tierUp(tier = 2) { this._sfx('tierUp', { opts: { tier }, dip: 0.65 }); }
  lost() { this._sfx('lost', { dip: 0.7 }); }
  win() { this._sfx('win', { dip: 0.45 }); }
  lose() { this._sfx('lose', { dip: 0.55 }); }
  liftoff() { this._sfx('liftoff', { minGap: 0.8, dip: 0.7 }); }
  landing() { this._sfx('landing', { minGap: 0.5, dip: 0.7 }); }
  tunnel() { this._sfx('tunnel', { minGap: 0.5 }); }
  bridge() { this._sfx('bridge', { minGap: 0.4 }); }
  medal(tier = 'bronze') { this._sfx('medal', { opts: { tier }, dip: 0.6 }); }

  /**
   * Pip says a line as procedural "animalese" blips (pip-voice.js) on the SFX bus.
   * Dropped when muted, locked/suspended, still talking or rate limited.
   * @returns {boolean} true when the line started
   */
  pipSay(text, mood = 'auto') {
    if (!this.context || !this._graph || this.muted) return false;
    if (this.context.state !== 'running') {
      this._waitingLine = { text, mood, at: Date.now() };
      return false;
    }
    const now = this.context.currentTime;
    const at = Math.max(now, Math.min(this._tellingUntil, now + TURN_WAIT_S));
    const plan = this._pipGate.request(text, mood, at, { muted: this.muted });
    if (!plan) return false;
    playPipPlan(this.context, this._graph.sfx, plan, at + 0.02);
    this._dip(at, 0.75, plan.duration);
    return true;
  }

  /** The line that came too early, unless it has grown stale. */
  _sayWaiting() {
    const line = this._waitingLine;
    this._waitingLine = null;
    if (line && Date.now() - line.at < LINE_WAIT_MS) this.pipSay(line.text, line.mood);
  }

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
    if (!this.context) this.ensure({ force: true });
    if (!this.context || !this._graph || typeof MediaRecorder === 'undefined') throw new Error('Audio recording is unavailable');
    const destination = this.context.createMediaStreamDestination();
    this._graph.limiter.connect(destination);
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
    this._graph.limiter.disconnect(destination);
    return blob;
  }

  /**
   * Deterministic offline render of the production graph + engine on an
   * OfflineAudioContext (browser proof / CI loudness measurement / listening
   * examples). Options: seconds, theme (id; default from mood), mood, seed,
   * intensity, tension (fixed levels, or { intensityTo } for a ramp), paused,
   * ducked, muted, solo ('music'|'sfx'|'voice'|null), sfx (list of
   * { name, at, opts } effects), pip (list of { text, at, mood } Pip lines), voiceUrl, sampleRate, tail.
   * Returns { buffer, channels, stats, ... } with analyzeSamples() stats.
   */
  async renderOffline({
    seconds = 20, theme = null, mood = 'menu', seed = 1, intensity = 0.4, intensityTo = null, tension = 0,
    paused = false, ducked = false, muted = false, solo = null, sfx = [], pip = [], voiceUrl = null,
    sampleRate = 22050, tail = 1, lookahead = LOOKAHEAD_S, tick = SCHEDULER_INTERVAL_MS / 1000,
  } = {}) {
    const OfflineCtx = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
    if (!OfflineCtx) throw new Error('OfflineAudioContext is unavailable');
    validateRenderOptions({ mood, theme, solo });
    const themeId = theme || themeForMood(mood);
    const renderSeconds = seconds + tail;
    const ctx = new OfflineCtx(1, Math.ceil(renderSeconds * sampleRate), sampleRate);
    const g = this._buildGraph(ctx);
    const gains = musicGainFor({ mood, paused, ducked, muted, tension, volumes: this.volumes });
    g.master.gain.value = gains.masterGain;
    g.music.gain.value = gains.musicGain;
    g.musicFilter.frequency.value = gains.filterHz;
    g.sfx.gain.value = solo === 'music' || solo === 'voice' ? 0 : SFX_BUS_GAIN * volumeGain(this.volumes.sfx);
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
    const engine = new MusicEngine(ctx, g, { seed });
    engine.setTheme(themeId);
    engine.prepare(themeId);
    const seq = createSequencer(0.08);
    const options = {
      onStep: (step, time) => { if (time < seconds) engine.onStep(step, time); },
      stepSeconds: () => engine.stepSeconds(),
      lookahead, hidden: false, running: true, muted: false,
    };
    let now = 0;
    while (now < seconds) {
      const level = intensityTo == null ? intensity : intensity + (intensityTo - intensity) * (now / seconds);
      engine.setLevels(level, tension, false);
      advanceSequencer(seq, now, options);
      now += tick;
    }
    this._renderSfx(ctx, g, sfx, THEMES[themeId], seed, seconds);
    for (const line of pip) if (line.at < seconds) playPipPlan(ctx, g.sfx, planPipLine(line.text, line.mood), line.at);
    const buffer = await ctx.startRendering();
    const channels = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    const stats = analyzeSamples(channels, sampleRate);
    return { buffer, channels, stats, sampleRate, seconds: renderSeconds, theme: themeId, mood, solo, ducked, muted, paused, voiceUrl, seed, engine: engine.getStats() };
  }

  _renderSfx(ctx, g, list, theme, seed, seconds) {
    const budget = new VoiceBudget(SFX_VOICE_CAP, 2);
    const rng = mulberry32(hashSeed(seed, 'sfx'));
    for (const item of list) {
      if (item.at < seconds) this._playPlan(ctx, g, sfxPlan(item.name, theme, rng, item.opts || {}), item.at, budget);
    }
  }

  getStats() {
    const engine = this.engine ? this.engine.getStats() : null;
    return {
      state: this.context?.state || 'locked',
      mood: this.mood,
      theme: engine?.theme ?? this._theme().id,
      pendingTheme: engine?.pendingTheme ?? null,
      bpm: engine?.bpm ?? this._theme().bpm,
      bar: engine?.bar ?? 0,
      phrase: engine?.phrase ?? 0,
      role: engine?.role ?? null,
      muted: this.muted,
      paused: this.paused,
      ducked: this.ducked,
      calm: this.calm,
      intensity: this.intensity,
      tension: this.tension,
      musicGain: this.music?.gain.value || 0,
      voiceGain: this.voiceGain?.gain.value || 0,
      nextNoteIn: this.context ? Math.max(0, this.nextNoteTime - this.context.currentTime) : 0,
      pipLines: this._pipGate.lines,
      pipDropped: this._pipGate.dropped,
      voicesDenied: (engine?.voicesDenied ?? 0) + this.sfxBudget.denied,
      songs: engine?.songs ?? 0,
    };
  }

  destroy() {
    this._stopScheduler();
    this._clearMuteSuspendTimer();
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.context) this.context.onstatechange = null;
    this.voiceGain?.disconnect();
    this.context?.close().catch(() => {});
    this.context = null;
    this.engine = null;
    this._graph = null;
  }
}
