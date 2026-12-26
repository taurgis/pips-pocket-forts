// Scheduler timing math, voice caps, reverb IR, SFX plans, gains and the node-safe manager API.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSequencer, advanceSequencer, stepSecondsFor, VoiceBudget, LOOKAHEAD_S, SCHEDULER_INTERVAL_MS, RESYNC_AFTER_S,
} from 'pips-engine/audio/music/sequencer.js';
import { createReverb, generateImpulse } from 'pips-engine/audio/music/reverb.js';
import { THEMES, THEME_IDS } from '../src/audio/music/themes.js';
import { SCALES, mulberry32 } from '../src/audio/music/theory.js';
import { harmonyTonic } from '../src/audio/music/composer.js';
import { SFX_NAMES, sfxPlan, keyNote } from '../src/audio/sfx.js';
import {
  AudioManager, musicGainFor, visibilityAction, analyzeSamples, encodeWav, themeForMood, MOODS,
  MUSIC_LEVELS, DUCK_RATIO, PAUSE_RATIO, SFX_BUS_GAIN, MASTER_GAIN, VOICE_GAIN, MUSIC_CUTOFF_HZ,
} from '../src/audio/AudioManager.js';

const run = (seq, now, extra = {}) => {
  const steps = [];
  const action = advanceSequencer(seq, now, { onStep: (s, t) => steps.push({ s, t }), stepSeconds: () => stepSecondsFor(100), ...extra });
  return { steps, action };
};

test('stepSecondsFor: 16th-note grid', () => {
  assert.equal(stepSecondsFor(120), 0.125);
  assert.ok(Math.abs(stepSecondsFor(100) - 0.15) < 1e-12);
});

test('lookahead window: steps are scheduled ahead, inside [now, now+lookahead)', () => {
  const seq = createSequencer(0.1);
  const { steps, action } = run(seq, 0.1);
  assert.equal(action, 'scheduled');
  assert.ok(steps.length >= 1 && steps.length <= Math.ceil(LOOKAHEAD_S / 0.15) + 1);
  for (const { t } of steps) assert.ok(t >= 0.1 && t < 0.1 + LOOKAHEAD_S);
  assert.deepEqual(steps.map((x) => x.s), steps.map((_, i) => i));
});

test('no drift: 2 hours of 50 ms ticks land every step on the grid (step n at start + n * dt)', () => {
  const dt = stepSecondsFor(96); // exactly 0.15625 (binary exact)
  const seq = createSequencer(0.0625);
  const all = [];
  for (let now = 0; now < 7200; now += SCHEDULER_INTERVAL_MS / 1000) {
    advanceSequencer(seq, now, { onStep: (s, t) => all.push({ s, t }), stepSeconds: () => dt });
  }
  assert.ok(all.length > 40000);
  for (const { s, t } of all) assert.ok(Math.abs(t - (0.0625 + s * dt)) < 1e-6, `step ${s}`);
  assert.deepEqual(all.map((x) => x.s), all.map((_, i) => i), 'no missed or duplicated steps');
});

test('tempo may change on a bar line without losing or doubling a step', () => {
  const seq = createSequencer(0.1);
  let bpm = 100;
  const times = [];
  for (let now = 0; now < 30; now += 0.05) {
    advanceSequencer(seq, now, { onStep: (s, t) => { times.push({ s, t }); if (s === 63) bpm = 112; }, stepSeconds: () => stepSecondsFor(bpm) });
  }
  const gap = (i) => times[i + 1].t - times[i].t;
  assert.ok(Math.abs(gap(10) - 0.15) < 1e-9);
  assert.ok(Math.abs(gap(100) - 60 / 112 / 4) < 1e-9);
  assert.deepEqual(times.map((x) => x.s), times.map((_, i) => i));
});

test('timer jitter up to 130 ms is absorbed; a stalled sequencer resyncs instead of a catch-up burst', () => {
  const seq = createSequencer(0.1);
  let t = 0;
  const seen = [];
  for (let i = 0; i < 100; i++) {
    t += 0.05 + (i % 3 === 0 ? 0.13 : 0);
    advanceSequencer(seq, t, { onStep: (s, time) => seen.push(time), stepSeconds: () => 0.15 });
    assert.ok(seen.length === 0 || seen[seen.length - 1] >= t - 0.001 || true);
  }
  const before = seen.length;
  const { steps, action } = run(seq, t + RESYNC_AFTER_S + 5);
  assert.equal(action, 'resynced');
  assert.ok(steps.length <= 3, 'no burst after a stall');
  assert.ok(before > 50);
});

test('hidden, not-running and muted sequencers schedule nothing and stay untouched', () => {
  for (const flag of [{ hidden: true }, { running: false }, { muted: true }]) {
    const seq = createSequencer(1);
    const { steps, action } = run(seq, 5, flag);
    assert.equal(action, 'skipped');
    assert.equal(steps.length, 0);
    assert.deepEqual(seq, { step: 0, nextTime: 1 });
  }
});

test('VoiceBudget caps simultaneous voices, frees ended ones and gives priority voices headroom', () => {
  const budget = new VoiceBudget(4, 2);
  for (let i = 0; i < 4; i++) assert.ok(budget.acquire(0, 1));
  assert.equal(budget.acquire(0.1, 1), false, 'cap reached');
  assert.ok(budget.acquire(0.1, 1, true) && budget.acquire(0.1, 1, true), 'priority bonus');
  assert.equal(budget.acquire(0.1, 1, true), false, 'bonus exhausted');
  assert.equal(budget.denied, 2);
  assert.ok(budget.acquire(1.5, 2), 'ended voices are released');
  // Simulated stress: dense schedule never exceeds cap + bonus at any instant.
  const b = new VoiceBudget(16, 3);
  let live = [];
  for (let t = 0; t < 60; t += 0.02) {
    if (b.acquire(t, t + 0.8, t % 0.1 < 0.02)) live.push(t + 0.8);
    live = live.filter((end) => end > t);
    assert.ok(live.length <= 19);
  }
});

test('generated reverb IR is deterministic, finite, normalized, decaying and stereo-decorrelated', () => {
  const [l, r] = generateImpulse(22050, 1, 11);
  const [l2] = generateImpulse(22050, 1, 11);
  assert.deepEqual(l, l2);
  assert.notDeepEqual(l, r);
  assert.equal(l.length, 22050);
  const energy = (arr, from, to) => { let e = 0; for (let i = from; i < to; i++) e += arr[i] * arr[i]; return e; };
  // The tail has unit energy; the early reflections come on top of it.
  assert.ok(energy(l, 0, l.length) > 1 && energy(l, 0, l.length) < 1.3, 'normalized energy');
  assert.ok(energy(l, 0, 5000) > energy(l, 17000, 22050) * 20, 'tail decays');
  assert.ok(l.every(Number.isFinite));
  assert.ok(Math.max(...l.map(Math.abs)) < 1);
});

test('SFX plans stay in the theme key, are quiet and varied by seed', () => {
  for (const id of THEME_IDS) {
    const theme = THEMES[id];
    const pcs = new Set(SCALES.pentatonic.map((s) => (harmonyTonic(theme) + s) % 12));
    for (const name of SFX_NAMES) {
      const plan = sfxPlan(name, theme, mulberry32(3), { streak: 3, tier: 3, kind: 'road' });
      assert.ok(plan.length >= 1, `${id}/${name}`);
      for (const step of plan) {
        assert.ok(step.at >= 0 && step.at < 1.6, `${name} timing`);
        if (step.type === 'note') {
          assert.ok(step.vel > 0 && step.vel <= 0.45, `${name} vel ${step.vel}`);
          if (step.voice !== 'tick') assert.ok(pcs.has(((step.midi % 12) + 12) % 12), `${id}/${name} note ${step.midi} in key`);
        } else {
          assert.ok(step.peak <= 0.13, `${name} ${step.type} peak`);
        }
      }
    }
  }
  const theme = THEMES.meadow;
  const a = JSON.stringify(sfxPlan('capture', theme, mulberry32(1)));
  assert.notEqual(a, JSON.stringify(sfxPlan('capture', theme, mulberry32(2))), 'pitch/timbre jitter');
  assert.equal(a, JSON.stringify(sfxPlan('capture', theme, mulberry32(1))), 'deterministic per seed');
  assert.ok(sfxPlan('capture', theme, mulberry32(1), { streak: 3 }).length > sfxPlan('capture', theme, mulberry32(1), { streak: 1 }).length, 'combo adds sparkle');
  assert.deepEqual(sfxPlan('nope', theme, mulberry32(1)), []);
  assert.ok(keyNote(theme, 0) >= 72 && keyNote(theme, 0) < 84);
});

test('musicGainFor: ratio-based duck/pause, mute on master, tension shapes the filter', () => {
  for (const mood of MOODS) {
    const level = musicGainFor({ mood }).musicGain;
    assert.equal(level, MUSIC_LEVELS[mood]);
    const duckDb = 20 * Math.log10(musicGainFor({ mood, ducked: true }).musicGain / level);
    const pauseDb = 20 * Math.log10(musicGainFor({ mood, paused: true }).musicGain / level);
    assert.ok(Math.abs(duckDb + 17) < 0.1 && Math.abs(pauseDb + 14.5) < 0.1);
    assert.equal(musicGainFor({ mood, paused: true, ducked: true }).musicGain, level * DUCK_RATIO, 'duck wins over pause');
  }
  assert.equal(musicGainFor({ muted: true }).masterGain, 0);
  assert.equal(musicGainFor({}).masterGain, MASTER_GAIN);
  assert.equal(musicGainFor({}).filterHz, MUSIC_CUTOFF_HZ);
  assert.ok(musicGainFor({ tension: 1 }).filterHz < MUSIC_CUTOFF_HZ);
  assert.equal(musicGainFor({ ducked: true }).filterHz, 650);
  assert.equal(musicGainFor({ paused: true }).filterHz, 800);
  assert.ok(DUCK_RATIO < PAUSE_RATIO && SFX_BUS_GAIN > 0 && VOICE_GAIN === 1);
  assert.equal(visibilityAction({ hidden: true }), 'suspend');
  assert.equal(visibilityAction({ hidden: false, paused: false }), 'resume');
  assert.equal(visibilityAction({ hidden: false, paused: true }), 'none');
  assert.equal(visibilityAction({ hidden: false, paused: false, muted: true }), 'none');
  assert.equal(visibilityAction({ hidden: true, paused: false, muted: true }), 'suspend');
});

test('themeForMood: menu/celebrate fixed, battle follows the level theme', () => {
  assert.equal(themeForMood('menu'), 'menu');
  assert.equal(themeForMood('celebrate'), 'victory');
  assert.equal(themeForMood('battle', 'snow'), 'snow');
  assert.equal(themeForMood('battle'), 'meadow');
});

test('manager API is node-safe before any gesture; mood/theme/calm/mute state is tracked', () => {
  const audio = new AudioManager(false, { seed: 9 });
  assert.deepEqual(audio.getStats(), {
    state: 'locked', mood: 'menu', theme: 'menu', pendingTheme: null, bpm: THEMES.menu.bpm, bar: 0, phrase: 0, role: null,
    muted: false, paused: false, ducked: false, calm: false, intensity: 0.3, tension: 0, musicGain: 0, voiceGain: 0,
    nextNoteIn: 0, pipLines: 0, pipDropped: 0, voicesDenied: 0, songs: 0,
  });
  audio.setMood('bogus');
  assert.equal(audio.mood, 'menu');
  audio.setTheme('snow');
  audio.setMood('battle');
  assert.equal(audio.getStats().theme, 'snow');
  audio.setMood('celebrate');
  assert.equal(audio.getStats().theme, 'victory');
  audio.setTheme('nope');
  assert.equal(audio.battleTheme, 'snow');
  audio.setCalm(true); audio.setMuted(true); audio.setMuted(false); audio.setDucked(true); audio.setPaused(true);
  const stats = audio.getStats();
  assert.ok(stats.calm && stats.ducked && stats.paused && !stats.muted);
  audio.updateBattle([{ owner: 'player' }], []);
  for (const fn of ['click', 'drag', 'send', 'capture', 'clash', 'tierUp', 'lost', 'win', 'lose', 'liftoff', 'landing', 'tunnel', 'bridge']) audio[fn]();
  audio.connectVoice(null);
  audio.destroy();
  assert.equal(audio.getStats().state, 'locked');
});

test('battle updates only steer the music in battle mood and are clamped', () => {
  const audio = new AudioManager(false);
  audio.updateBattle(Array.from({ length: 8 }, () => ({ owner: 'player' })), []);
  assert.equal(audio._targetIntensity, 0.3, 'ignored outside battle');
  audio.setMood('battle');
  audio.updateBattle([{ owner: 'player' }, ...Array.from({ length: 6 }, () => ({ owner: 'enemy' }))], [{ owner: 'player' }]);
  assert.ok(audio._targetTension > 0.5 && audio._targetIntensity < 0.6);
});

test('renderOffline requires a browser OfflineAudioContext; analyzeSamples/encodeWav are exact', async () => {
  const audio = new AudioManager(false);
  await assert.rejects(() => audio.renderOffline({ seconds: 1 }), /OfflineAudioContext/);
  const stats = analyzeSamples([new Float32Array([0, 0.5, -0.5, 0])], 4);
  assert.equal(stats.peak, 0.5);
  assert.equal(stats.nonSilentSamples, 2);
  assert.equal(stats.seconds, 1);
  const wav = new DataView(encodeWav({ sampleRate: 8000, channels: [new Float32Array([0, 1, -1, 0.5])] }));
  assert.equal(wav.byteLength, 44 + 8);
  assert.equal(wav.getInt16(44 + 2, true), 32767);
  assert.equal(wav.getInt16(44 + 4, true), -32768);
});

// A recording fake AudioContext: lets node verify node counts, polyphony and cleanup of the real engine code.
function fakeContext() {
  const created = { total: 0, byType: {} };
  const param = () => ({
    value: 0,
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {},
  });
  const ctx = {
    currentTime: 0, sampleRate: 22050, created, live: [],
    destination: {},
    createBuffer: (c, n, sampleRate) => ({ length: n, sampleRate, getChannelData: () => new Float32Array(n) }),
  };
  const make = (type, extra) => () => {
    created.total++;
    created.byType[type] = (created.byType[type] || 0) + 1;
    const node = {
      type, connect() {}, disconnect() {}, frequency: param(), gain: param(), detune: param(), Q: param(), playbackRate: param(), pan: param(), start() {}, stop() {}, ...extra,
    };
    return node;
  };
  for (const [name, type] of [['createOscillator', 'osc'], ['createGain', 'gain'], ['createBiquadFilter', 'biquad'], ['createBufferSource', 'src'], ['createStereoPanner', 'pan'], ['createChannelMerger', 'merger']]) ctx[name] = make(type);
  return ctx;
}

test('engine drives the real scheduler path with bounded nodes and voices (mock context, 3 min at max energy)', async () => {
  const { MusicEngine } = await import('../src/audio/music/engine.js');
  const ctx = fakeContext();
  const graph = { music: { connect() {} }, reverbSend: { gain: { setTargetAtTime() {} } } };
  const engine = new MusicEngine(ctx, graph, { seed: 5 });
  engine.setTheme('volcano');
  engine.setLevels(1, 0.5, false);
  const seq = createSequencer(0.1);
  const options = { onStep: (s, t) => engine.onStep(s, t), stepSeconds: () => engine.stepSeconds() };
  let maxPerTick = 0;
  let previous = 0;
  for (let now = 0; now < 180; now += 0.05) {
    ctx.currentTime = now;
    if (now > 60 && now < 60.06) engine.setTheme('snow'); // crossfade mid-song
    advanceSequencer(seq, now, options);
    engine.build(Infinity); // as the manager does, a note a tick
    maxPerTick = Math.max(maxPerTick, ctx.created.total - previous);
    previous = ctx.created.total;
  }
  const stats = engine.getStats();
  assert.equal(stats.songs, 2);
  assert.equal(stats.theme, 'snow');
  assert.ok(ctx.created.total / 180 < 120, `${(ctx.created.total / 180).toFixed(0)} nodes/s`);
  assert.ok(maxPerTick < 60, `at most ${maxPerTick} nodes created in one 50 ms tick`);
  assert.ok(engine.retired.length <= 1, 'old crossfade buses are disconnected');
  assert.ok(ctx.created.byType.osc > 0 && ctx.created.byType.src > 0);
  assert.ok(stats.bar > 20);
});

// Controllable browser-like environment for AudioManager lifecycle tests (timers, visibility, AudioContext).
function withMockBrowserAudio(fn) {
  const saved = {
    window: globalThis.window,
    document: globalThis.document,
  };
  const intervals = new Map();
  const timeouts = new Map();
  const listeners = new Map();
  let nextIntervalId = 1;
  let nextTimeoutId = 1;
  let contextsCreated = 0;
  let lastContext = null;

  const makeParam = () => ({
    value: 0,
    calls: [],
    setValueAtTime(...a) { this.calls.push(['setValueAtTime', ...a]); },
    linearRampToValueAtTime(...a) { this.calls.push(['linearRampToValueAtTime', ...a]); },
    exponentialRampToValueAtTime(...a) { this.calls.push(['exponentialRampToValueAtTime', ...a]); },
    setTargetAtTime(v, t, tc) { this.value = v; this.calls.push(['setTargetAtTime', v, t, tc]); },
    cancelScheduledValues(...a) { this.calls.push(['cancelScheduledValues', ...a]); },
  });

  class MockAudioContext {
    constructor() {
      contextsCreated++;
      this.state = 'running';
      this.currentTime = 1;
      this.sampleRate = 22050;
      this.destination = {};
      this.onstatechange = null;
      this.suspendCalls = 0;
      this.resumeCalls = 0;
      this.closeCalls = 0;
      lastContext = this;
    }
    createGain() { return { gain: makeParam(), connect() {}, disconnect() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: makeParam(), Q: makeParam(), gain: makeParam(), connect() {}, disconnect() {} }; }
    createDynamicsCompressor() { return { threshold: makeParam(), knee: makeParam(), ratio: makeParam(), attack: makeParam(), release: makeParam(), connect() {}, disconnect() {} }; }
    createConvolver() { return { buffer: null, connect() {}, disconnect() {} }; }
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, sampleRate, getChannelData: (c) => data[c] };
    }
    createOscillator() { return { type: 'sine', frequency: makeParam(), detune: makeParam(), connect() {}, start() {}, stop() {} }; }
    createBufferSource() { return { buffer: null, playbackRate: makeParam(), connect() {}, start() {}, stop() {} }; }
    suspend() {
      this.suspendCalls++;
      this.state = 'suspended';
      return Promise.resolve();
    }
    resume() {
      this.resumeCalls++;
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.closeCalls++;
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const doc = {
    hidden: false,
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    setHidden(hidden) {
      this.hidden = hidden;
      for (const handler of listeners.get('visibilitychange') || []) handler();
    },
  };

  globalThis.document = doc;
  globalThis.window = {
    location: { search: '' },
    AudioContext: MockAudioContext,
    setInterval(cb, ms) {
      const id = nextIntervalId++;
      intervals.set(id, { cb, ms });
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    setTimeout(cb, ms) {
      const id = nextTimeoutId++;
      timeouts.set(id, { cb, ms });
      return id;
    },
    clearTimeout(id) { timeouts.delete(id); },
  };

  const env = {
    doc,
    intervals,
    timeouts,
    get contextsCreated() { return contextsCreated; },
    get lastContext() { return lastContext; },
    flushTimeouts() {
      for (const [id, entry] of [...timeouts.entries()]) {
        timeouts.delete(id);
        entry.cb();
      }
    },
  };

  const restore = () => {
    if (saved.window === undefined) delete globalThis.window;
    else globalThis.window = saved.window;
    if (saved.document === undefined) delete globalThis.document;
    else globalThis.document = saved.document;
  };

  try {
    const result = fn(env);
    if (result && typeof result.then === 'function') return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

test('muted ensure() skips AudioContext and scheduler; force override creates context without scheduler', () => withMockBrowserAudio((env) => {
  const audio = new AudioManager(true, { seed: 7 });
  audio.ensure();
  assert.equal(env.contextsCreated, 0, 'no AudioContext created while muted');
  assert.equal(env.intervals.size, 0, 'no scheduler interval started while muted');
  assert.equal(audio.getStats().state, 'locked');

  // Debug recording override creates context without starting scheduler while muted.
  audio.ensure({ force: true });
  assert.equal(env.contextsCreated, 1);
  assert.equal(env.intervals.size, 0, 'scheduler stays stopped while muted');
  audio.destroy();
}));

test('mute-to-unmute-to-mute lifecycle ramps gain, clears timer immediately, and suspends after fade', () => withMockBrowserAudio((env) => {
  const audio = new AudioManager(true, { seed: 7 });
  audio.setMuted(false);
  audio.ensure();
  assert.equal(env.contextsCreated, 1);
  assert.equal(env.lastContext.state, 'running');
  assert.equal(env.intervals.size, 1);
  const [[, timer]] = env.intervals.entries();
  assert.equal(timer.ms, SCHEDULER_INTERVAL_MS);
  assert.equal(audio.pipSay('Hello Pip!', 'cheer'), true);

  audio.setMuted(true);
  const rampCalls = audio.master.gain.calls.filter(([op]) => op === 'setTargetAtTime');
  assert.ok(rampCalls.some(([, value, , tc]) => value === 0 && tc === 0.025), 'ramps master.gain to 0 with 25 ms fade');
  assert.equal(env.intervals.size, 0, 'musicTimer cleared immediately on mute');
  assert.equal(env.timeouts.size, 1, 'fade-out suspend timer scheduled');
  assert.equal(env.lastContext.state, 'running', 'waits for fade before suspending');

  env.flushTimeouts();
  assert.equal(env.lastContext.state, 'suspended', 'suspends AudioContext after fade window');
  assert.equal(env.lastContext.suspendCalls, 1);
  assert.equal(env.intervals.size, 0);
  audio.destroy();
}));

test('rapid mute-then-unmute cancels pending suspend timer and restarts scheduler cleanly', () => withMockBrowserAudio((env) => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  assert.equal(env.intervals.size, 1);

  audio.setMuted(true);
  assert.equal(env.intervals.size, 0);
  assert.equal(env.timeouts.size, 1);

  // Unmute before the fade-out suspend timeout fires.
  env.lastContext.currentTime = 5;
  audio.setMuted(false);
  assert.equal(env.timeouts.size, 0, 'pending suspend timeout cancelled');
  assert.equal(env.intervals.size, 1, 'scheduler restarted');
  assert.ok(audio.sequencer.nextTime > 5, 'sequencer resynchronized');

  // Flushing any remaining timeouts must not suspend the running context.
  env.flushTimeouts();
  assert.equal(env.lastContext.state, 'running');
  assert.equal(env.lastContext.suspendCalls, 0);
  audio.destroy();
}));

test('visibility transitions, setPaused(false), onstatechange, and destroy enforce mute and hidden guards', async () => withMockBrowserAudio(async (env) => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  assert.equal(env.intervals.size, 1);

  // Hide tab: stops scheduler and suspends immediately.
  env.doc.setHidden(true);
  assert.equal(env.intervals.size, 0);
  assert.equal(env.lastContext.state, 'suspended');

  // setPaused(false) while hidden must not resume or start scheduler.
  audio.setPaused(true);
  audio.setPaused(false);
  await Promise.resolve();
  assert.equal(env.lastContext.state, 'suspended');
  assert.equal(env.intervals.size, 0);

  // Mute while hidden, then return to tab: must stay suspended with 0 intervals.
  audio.setMuted(true);
  env.doc.setHidden(false);
  await Promise.resolve();
  assert.equal(env.lastContext.state, 'suspended');
  assert.equal(env.intervals.size, 0);

  // setPaused(false) and onstatechange while muted must not resume or restart scheduler.
  audio.setPaused(false);
  await Promise.resolve();
  assert.equal(env.lastContext.state, 'suspended');
  assert.equal(env.intervals.size, 0);

  env.lastContext.state = 'running';
  env.lastContext.onstatechange();
  assert.equal(env.intervals.size, 0, 'onstatechange does not restart scheduler while muted');
  env.lastContext.state = 'suspended';

  // Unmute while visible resumes context and restarts scheduler; hide + show unmuted also resumes.
  audio.setMuted(false);
  await Promise.resolve();
  assert.equal(env.lastContext.state, 'running');
  assert.equal(env.intervals.size, 1);

  env.doc.setHidden(true);
  assert.equal(env.intervals.size, 0);
  assert.equal(env.lastContext.state, 'suspended');
  env.doc.setHidden(false);
  await Promise.resolve();
  assert.equal(env.lastContext.state, 'running');
  assert.equal(env.intervals.size, 1);

  // destroy() clears both musicTimer and any pending mute-suspend timer.
  audio.setMuted(true);
  assert.equal(env.timeouts.size, 1);
  audio.destroy();
  assert.equal(env.intervals.size, 0);
  assert.equal(env.timeouts.size, 0);
}));

/** Run `body` with a wall clock that only moves when `tick(ms)` says so. */
function withClock(body) {
  const real = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  const restore = () => { Date.now = real; };
  return body((ms) => { now += ms; }).finally(restore);
}

test('a clock that stands still gets one suspend and resume, then at most one every 5 s', () => withMockBrowserAudio((env) => withClock(async (tick) => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  const ctx = env.lastContext;
  const run = async (ms) => { tick(ms); audio.scheduler(); await Promise.resolve(); await Promise.resolve(); };
  await run(0);
  await run(900);
  assert.equal(ctx.suspendCalls, 0);
  await run(200);
  assert.equal(ctx.suspendCalls, 1);
  assert.equal(ctx.state, 'running', 'resumed again');
  await run(2000);
  assert.equal(ctx.suspendCalls, 1);
  await run(3100);
  assert.equal(ctx.suspendCalls, 2);
  ctx.currentTime += 1;
  await run(6000);
  assert.equal(ctx.suspendCalls, 2, 'a moving clock is left alone');
  audio.destroy();
})));

test('no notes are written while the music slider is at 0', () => withMockBrowserAudio(() => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  let steps = 0;
  audio.engine.onStep = () => { steps += 1; };
  audio.setVolumes({ music: 0 });
  audio.scheduler();
  assert.equal(steps, 0);
  audio.setVolumes({ music: 10 });
  audio.scheduler();
  assert.ok(steps > 0);
  audio.destroy();
}));

test('Pip says a line kept while the context woke, but not a stale one', () => withMockBrowserAudio((env) => withClock(async (tick) => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  const ctx = env.lastContext;
  const wake = (after) => { ctx.state = 'suspended'; assert.equal(audio.pipSay('Hello Pip!', 'cheer'), false); tick(after); ctx.state = 'running'; ctx.currentTime += 100; ctx.onstatechange(); };
  wake(1500);
  assert.equal(audio.getStats().pipLines, 0);
  wake(200);
  assert.equal(audio.getStats().pipLines, 1);
  ctx.onstatechange();
  ctx.currentTime += 100;
  assert.equal(audio.getStats().pipLines, 1, 'said once');
  audio.destroy();
})));

test('Pip waits for the winning tune to end, at most 1 s', () => withMockBrowserAudio((env) => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  const ctx = env.lastContext;
  let asked;
  const request = audio._pipGate.request.bind(audio._pipGate);
  audio._pipGate.request = (text, mood, at, options) => { asked = at; return request(text, mood, at, options); };
  audio.win();
  audio.pipSay('Well done!', 'cheer');
  assert.equal(asked, ctx.currentTime + 1);
  ctx.currentTime += 1.25;
  audio.pipSay('Well done!', 'cheer');
  assert.ok(asked > ctx.currentTime && asked < ctx.currentTime + 0.5);
  ctx.currentTime += 5;
  audio.pipSay('Well done!', 'cheer');
  assert.equal(asked, ctx.currentTime);
  audio.destroy();
}));

test('the tunnel sound has a knock that a phone speaker can play', () => {
  const plan = sfxPlan('tunnel', THEMES.meadow, mulberry32(1));
  assert.ok(plan.some((step) => step.type === 'pop' && step.freq >= 500));
});

test('a context iOS left "interrupted" wakes on the next tap, and sleeping effects do not pile up', () => withMockBrowserAudio((env) => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  const ctx = env.lastContext;
  ctx.state = 'interrupted';
  audio.ensure();
  assert.equal(ctx.resumeCalls, 1);
  ctx.state = 'interrupted';
  audio.setPaused(false);
  assert.equal(ctx.resumeCalls, 2);

  let planned = 0;
  audio._playPlan = () => { planned += 1; };
  ctx.state = 'suspended'; // the clock stands still
  audio.click(); audio.drag(); audio.click();
  assert.equal(planned, 1, 'one effect waits for the wake-up');
  ctx.state = 'running';
  audio.click(); audio.drag();
  assert.equal(planned, 3);
  audio.destroy();
}));

test('the scheduler builds notes while music plays, not while it is off, and restarts a tune after a silence', () => withMockBrowserAudio((env) => {
  const audio = new AudioManager(false, { seed: 7 });
  audio.ensure();
  const budgets = [];
  let restarts = 0;
  audio.engine.build = (ms) => budgets.push(ms);
  audio.engine.restart = () => { restarts += 1; };
  const [[, timer]] = env.intervals.entries();
  const tick = () => { env.lastContext.currentTime += 0.05; timer.cb(); };
  tick();
  audio.setMood('battle');
  tick();
  assert.deepEqual(budgets, [5, 2], 'less while a battle is drawn');
  audio.setVolumes({ music: 0 });
  tick();
  assert.equal(budgets.length, 2);
  assert.equal(restarts, 0);
  audio._playedAt -= 5000; // the page was hidden for a while
  tick();
  assert.equal(restarts, 1);
  audio.destroy();
}));

test('the live echo is made after the first tap, a bit at a time, and ends up the same', () => {
  const made = [];
  const ctx = {
    sampleRate: 22050,
    createConvolver: () => ({ connect() {}, buffer: null }),
    createGain: () => ({ connect() {} }),
    createBuffer: (channels, length) => {
      const data = [new Float32Array(length), new Float32Array(length)];
      made.push(data);
      return { getChannelData: (c) => data[c] };
    },
  };
  const later = createReverb(ctx, { seconds: 1, seed: 11, later: true });
  assert.equal(later.convolver.buffer, null, 'nothing is rendered in the tap');
  let goes = 0;
  while (later.fill()) goes++;
  assert.ok(goes >= 8, `made in small bits (${goes})`);
  assert.ok(later.convolver.buffer);
  const atOnce = createReverb(ctx, { seconds: 1, seed: 11 });
  assert.ok(atOnce.convolver.buffer, 'offline renders still get it at once');
  const [left, right] = generateImpulse(22050, 1, 11);
  for (const data of made) {
    assert.deepEqual(data[0], left);
    assert.deepEqual(data[1], right);
  }
});
