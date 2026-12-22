// Warm procedural instruments (additive / FM / filtered noise). Each voice
// builds a tiny node graph that is scheduled at an absolute time, stops itself
// and is garbage-collected by the browser: no sample files, bounded node count
// (2..6 nodes per voice), no per-frame work. Everything is soft: attacks are
// >= 3 ms, high partials decay fast, noise is band-limited.

const FLOOR = 0.0001;

/** Exponential-decay envelope: quick linear attack, exponential release to the floor. */
function envelope(param, at, attack, peak, end) {
  param.setValueAtTime(FLOOR, at);
  param.linearRampToValueAtTime(Math.max(FLOOR * 2, peak), at + attack);
  param.exponentialRampToValueAtTime(FLOOR, end);
}

function osc(ctx, type, freq, at, stop, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  if (detune) o.detune.value = detune;
  o.start(at);
  o.stop(stop + 0.03);
  return o;
}

function partial(ctx, dest, type, freq, at, { attack, peak, end, detune = 0 }) {
  const o = osc(ctx, type, freq, at, end, detune);
  const g = ctx.createGain();
  envelope(g.gain, at, attack, peak, end);
  o.connect(g);
  g.connect(dest);
}

const noiseBuffers = new WeakMap();
/** One shared 1 s mono noise buffer per context (reused by every shaker/whoosh). */
function noiseBufferFor(ctx) {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let a = 0x9e3779b9; // fixed-seed LCG: identical noise on every device
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
      low += 0.7 * ((a / 4294967296) * 2 - 1 - low); // slight lowpass: soft, not hissy
      data[i] = low;
    }
    noiseBuffers.set(ctx, buffer);
  }
  return buffer;
}

function noiseBurst(ctx, dest, at, dur, { freq, q = 0.7, peak, attack = 0.008, type = 'bandpass' }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBufferFor(ctx);
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const g = ctx.createGain();
  envelope(g.gain, at, attack, peak, at + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(dest);
  src.start(at, 0);
  src.stop(at + dur + 0.03);
}

/**
 * Voice recipes. `d` is the note length in seconds; `v` = { detune (cents), bright (0.6..1.3) } is the
 * small per-note timbre variation that keeps repeated notes from sounding identical.
 */
const RECIPES = {
  // Thumb-piano: soft sine body + a short inharmonic tine.
  kalimba(ctx, dest, f, at, d, vel, v) {
    const end = at + Math.min(1.3, 0.55 + d * 0.5);
    partial(ctx, dest, 'sine', f, at, { attack: 0.003, peak: vel * 0.5, end, detune: v.detune });
    partial(ctx, dest, 'sine', f * 5.4, at, { attack: 0.002, peak: vel * 0.1 * v.bright, end: at + 0.09 });
  },
  // Wooden bar: tuned 4th partial gives the marimba "tok".
  marimba(ctx, dest, f, at, d, vel, v) {
    const end = at + Math.min(0.9, 0.3 + d * 0.3);
    partial(ctx, dest, 'sine', f, at, { attack: 0.004, peak: vel * 0.55, end, detune: v.detune });
    partial(ctx, dest, 'sine', f * 4, at, { attack: 0.002, peak: vel * 0.16 * v.bright, end: at + 0.07 });
    partial(ctx, dest, 'sine', f * 10, at, { attack: 0.001, peak: vel * 0.03, end: at + 0.025 });
  },
  // Glockenspiel / soft bell: 2-op FM with a decaying modulation index.
  bell(ctx, dest, f, at, d, vel, v) {
    const end = at + Math.min(2.0, 0.8 + d * 0.5);
    const carrier = osc(ctx, 'sine', f, at, end, v.detune);
    const mod = osc(ctx, 'sine', f * 3.5, at, end);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(f * 0.9 * v.bright, at);
    modGain.gain.exponentialRampToValueAtTime(FLOOR + f * 0.01, at + 0.35);
    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    const g = ctx.createGain();
    envelope(g.gain, at, 0.003, vel * 0.32, end);
    carrier.connect(g);
    g.connect(dest);
  },
  // Ukulele / harp-ish: plucked triangle whose lowpass closes quickly.
  pluck(ctx, dest, f, at, d, vel, v) {
    const end = at + Math.min(0.8, 0.3 + d * 0.3);
    const o = osc(ctx, 'triangle', f, at, end, v.detune);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.5;
    filter.frequency.setValueAtTime(Math.min(4200, f * 7) * v.bright, at);
    filter.frequency.exponentialRampToValueAtTime(Math.max(500, f * 1.8), at + 0.22);
    const g = ctx.createGain();
    envelope(g.gain, at, 0.004, vel * 0.5, end);
    o.connect(filter);
    filter.connect(g);
    g.connect(dest);
  },
  // Airy wooden flute: sine + faint octave, gentle swell, a touch of detuned chorus.
  flute(ctx, dest, f, at, d, vel, v) {
    const end = at + Math.max(0.25, d) + 0.12;
    const g = ctx.createGain();
    g.gain.setValueAtTime(FLOOR, at);
    g.gain.linearRampToValueAtTime(vel * 0.3, at + 0.05);
    g.gain.setValueAtTime(vel * 0.3, Math.max(at + 0.06, end - 0.14));
    g.gain.exponentialRampToValueAtTime(FLOOR, end);
    g.connect(dest);
    for (const [type, mult, level, cents] of [['sine', 1, 1, v.detune - 4], ['sine', 1, 0.6, v.detune + 5], ['triangle', 2, 0.1, 0]]) {
      const o = osc(ctx, type, f * mult, at, end, cents);
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og);
      og.connect(g);
    }
  },
  // Round bass: sine + a little octave, lowpassed so phone speakers still hear it.
  bass(ctx, dest, f, at, d, vel) {
    const end = at + Math.min(0.9, 0.25 + d * 0.12);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.connect(dest);
    partial(ctx, filter, 'sine', f, at, { attack: 0.012, peak: vel * 0.55, end });
    partial(ctx, filter, 'triangle', f * 2, at, { attack: 0.012, peak: vel * 0.18, end: at + 0.3 });
  },
  // Airy pad: two slightly detuned triangles through a lowpass, slow attack and release.
  pad(ctx, dest, f, at, d, vel) {
    const end = at + d;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(FLOOR, at);
    g.gain.linearRampToValueAtTime(vel * 0.16, at + Math.min(0.5, d * 0.3));
    g.gain.setValueAtTime(vel * 0.16, Math.max(at + 0.6, end - 0.6));
    g.gain.exponentialRampToValueAtTime(FLOOR, end);
    filter.connect(g);
    g.connect(dest);
    for (const detune of [-6, 6]) {
      const o = osc(ctx, 'triangle', f, at, end, detune);
      o.connect(filter);
    }
  },
  // Soft kick: sine thump with a quick pitch drop.
  kick(ctx, dest, f, at, d, vel) {
    const end = at + 0.22;
    const o = osc(ctx, 'sine', 120, at, end);
    o.frequency.exponentialRampToValueAtTime(46, at + 0.14);
    const g = ctx.createGain();
    envelope(g.gain, at, 0.004, vel * 0.5, end);
    o.connect(g);
    g.connect(dest);
  },
  // Brushed shaker: band-limited noise, soft attack.
  shaker(ctx, dest, f, at, d, vel, v) {
    noiseBurst(ctx, dest, at, 0.07, { freq: 4200 * v.bright, q: 0.8, peak: vel * 0.12, attack: 0.012 });
  },
  // Wood tick: short high sine "tok".
  tick(ctx, dest, f, at, d, vel, v) {
    const o = osc(ctx, 'sine', 880 * v.bright, at, at + 0.06);
    o.frequency.exponentialRampToValueAtTime(620, at + 0.05);
    const g = ctx.createGain();
    envelope(g.gain, at, 0.002, vel * 0.16, at + 0.055);
    o.connect(g);
    g.connect(dest);
  },
};

/** The instruments of a theme with a tune that have no recipe borrow the nearest one until their notes are built. */
const STAND_IN = Object.freeze({
  celesta: 'bell', pizz: 'pluck', felt: 'kalimba', clarinet: 'flute', organ: 'flute', brush: 'shaker', wood: 'tick',
});

/**
 * Plays one note. `bright` and `detune` default to neutral; callers pass seeded jitter.
 * Returns the approximate sounding length (seconds) so a voice budget can track it.
 */
export function playVoice(ctx, name, dest, freq, at, dur, vel, variation) {
  const recipe = RECIPES[STAND_IN[name] ?? name];
  if (!recipe) return 0;
  recipe(ctx, dest, freq, at, dur, vel, variation || NEUTRAL);
  return soundingLength(name, dur);
}

const NEUTRAL = Object.freeze({ detune: 0, bright: 1 });

/** Upper bound of how long a voice stays audible (used by VoiceBudget). */
export function soundingLength(name, dur) {
  switch (STAND_IN[name] ?? name) {
    case 'pad': return dur;
    case 'flute': return Math.max(0.25, dur) + 0.15;
    case 'kalimba': return Math.min(1.3, 0.55 + dur * 0.5);
    case 'bell': return Math.min(2.0, 0.8 + dur * 0.5);
    case 'marimba': return Math.min(0.9, 0.3 + dur * 0.3);
    case 'pluck': return Math.min(0.8, 0.3 + dur * 0.3);
    case 'bass': return Math.min(0.9, 0.25 + dur * 0.12);
    case 'kick': return 0.25;
    default: return 0.1;
  }
}

/** Filtered-noise sweep used for whooshes (balloon lift-off/landing, tunnels). */
export function playWhoosh(ctx, dest, at, dur, { from, to, peak, q = 1.2 }) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBufferFor(ctx);
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(FLOOR, at);
  g.gain.linearRampToValueAtTime(peak, at + dur * 0.45);
  g.gain.exponentialRampToValueAtTime(FLOOR, at + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(dest);
  src.start(at, 0);
  src.stop(at + dur + 0.03);
}

/** Soft "pop": a quick falling sine blip (balloon landing, bubble pops). */
export function playPop(ctx, dest, at, { freq = 700, peak = 0.12 } = {}) {
  const o = osc(ctx, 'sine', freq, at, at + 0.12);
  o.frequency.exponentialRampToValueAtTime(freq * 0.35, at + 0.09);
  const g = ctx.createGain();
  envelope(g.gain, at, 0.003, peak, at + 0.1);
  o.connect(g);
  g.connect(dest);
}

/** Rising/falling soft glide (lift-off, tunnel whoomp). */
export function playGlide(ctx, dest, at, dur, { from, to, peak = 0.08, type = 'sine' }) {
  const o = osc(ctx, type, from, at, at + dur);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(FLOOR, at);
  g.gain.linearRampToValueAtTime(peak, at + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(FLOOR, at + dur);
  o.connect(g);
  g.connect(dest);
}
