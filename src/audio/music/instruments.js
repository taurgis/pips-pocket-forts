// The instruments of the background music. A note is computed once into a short
// mono buffer (bank.js keeps it) and then played like a sampler, which allows
// 10 to 40 partials where a live voice has 2 or 3, costs no download and needs
// no licence. Pure arithmetic: no Web Audio, no files and only seeded chance, so
// `node --test` computes the same note as every device.
//
// A note is built in small layers (one partial, one knock) so that the game can
// spread the work over several frames.

import { hashSeed, mulberry32, midiToFrequency } from './theory.js';

const TAU = Math.PI * 2;
/** The tail is cut where it stays this far under the peak (-60 dB). */
const SILENCE = 0.001;
const TABLE = 2048;
/** Where the repeating stretch of a held tone starts: the attack and the vibrato are done. */
const HOLD_FROM_S = 0.75;
/** How long the end of that stretch is blended into the sound before its start. */
const SEAM_S = 0.04;

/**
 * `seconds`: the longest the buffer gets (`soft`: the same for the soft take);
 * `rate`: samples a second. `loop`: the whole buffer repeats without a seam.
 * `hold`: a blown tone of any length; after `HOLD_FROM_S` the buffer repeats a
 * stretch that holds four or five waves of the vibrato.
 */
export const INSTRUMENTS = Object.freeze({
  kalimba: Object.freeze({ seconds: 1.2, soft: 0.85, rate: 24000 }),
  marimba: Object.freeze({ seconds: 0.95, soft: 0.65, rate: 24000 }),
  celesta: Object.freeze({ seconds: 1.3, rate: 24000 }),
  felt: Object.freeze({ seconds: 2.8, rate: 24000 }),
  pizz: Object.freeze({ seconds: 0.7, rate: 24000 }),
  bass: Object.freeze({ seconds: 0.9, rate: 22050 }),
  flute: Object.freeze({ seconds: 1.55, rate: 22050, hold: 0.8 }),
  clarinet: Object.freeze({ seconds: 1.584, rate: 22050, hold: 0.834 }),
  organ: Object.freeze({ seconds: 1.584, rate: 22050, hold: 0.834 }),
  pad: Object.freeze({ seconds: 1.2, rate: 22050, loop: true }),
  brush: Object.freeze({ seconds: 0.15, rate: 32000 }),
  wood: Object.freeze({ seconds: 0.08, rate: 24000 }),
});

/**
 * A decaying partial, made with a turning pointer: two multiplications a sample.
 * `t60` is the time in which it falls 60 dB, `rise` the time it takes to speak.
 */
function mode(out, sr, hz, level, t60, { phase = 0, rise = 0 } = {}) {
  if (hz > sr * 0.45) return;
  const decay = Math.exp(-6.91 / (t60 * sr));
  const turn = (TAU * hz) / sr;
  const cos = Math.cos(turn) * decay;
  const sin = Math.sin(turn) * decay;
  let x = Math.cos(phase) * level;
  let y = Math.sin(phase) * level;
  const end = Math.min(out.length, Math.ceil(t60 * 1.15 * sr));
  const ramp = Math.max(1, rise * sr);
  for (let i = 0; i < end; i++) {
    out[i] += i < ramp ? (i / ramp) * y : y;
    const next = x * cos - y * sin;
    y = x * sin + y * cos;
    x = next;
  }
}

/** A short burst of filtered noise: the mallet, the thumb, the hammer or the breath. */
function knock(out, sr, rng, { hz, q, level, t60, rise = 0.0006 }) {
  const turn = (TAU * Math.min(hz, sr * 0.45)) / sr;
  const alpha = Math.sin(turn) / (2 * q);
  const b0 = alpha / (1 + alpha);
  const a1 = (-2 * Math.cos(turn)) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);
  const decay = Math.exp(-6.91 / (t60 * sr));
  const end = Math.min(out.length, Math.ceil(t60 * 1.2 * sr));
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  let envelope = level * 3;
  for (let i = 0; i < end; i++) {
    const x = rng() * 2 - 1;
    const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    out[i] += y * envelope * Math.min(1, i / (rise * sr + 1));
    envelope *= decay;
  }
}

/** One wave of a sum of harmonics, `amps[0]` the lowest. */
function waveTable(sr, hz, amps) {
  const table = new Float32Array(TABLE + 1);
  amps.forEach((amp, k) => {
    if (!amp || hz * (k + 1) > sr * 0.42) return;
    for (let i = 0; i <= TABLE; i++) table[i] += amp * Math.sin((TAU * (k + 1) * i) / TABLE + k * k * 0.7);
  });
  return table;
}

/**
 * A blown tone: the two lowest harmonics speak first, the upper ones follow, and
 * a small vibrato starts after a quarter of a second.
 */
function blown(out, sr, pitch, amps, { attack, vibrato, speed, late, hold, phase = 0 }) {
  // A whole number of waves in the repeating stretch.
  const hz = Math.round(pitch * hold) / hold;
  const dark = waveTable(sr, hz, amps.slice(0, 2));
  const full = waveTable(sr, hz, amps);
  const step = hz / sr;
  const brighten = late * amps.length * 0.5 + attack;
  let turn = phase;
  let wobble = 0;
  for (let i = 0; i < out.length; i++) {
    const time = i / sr;
    if (!(i & 31)) wobble = vibrato * Math.min(1, Math.max(0, (time - 0.25) / 0.5)) * Math.sin(TAU * speed * time);
    turn += step * (1 + wobble);
    if (turn >= 1) turn -= 1;
    const x = turn * TABLE;
    const j = x | 0;
    const u = x - j;
    const rise = Math.min(1, time / attack);
    const open = Math.min(1, time / brighten);
    const low = dark[j] + (dark[j + 1] - dark[j]) * u;
    const high = full[j] + (full[j + 1] - full[j]) * u;
    out[i] += rise * rise * (3 - 2 * rise) * (1 + wobble * 12) * (low * (1 - open) + high * open);
  }
}

/**
 * The layers of each instrument. `f` is the pitch, `low` is above 1 under middle
 * C (low notes ring longer), `h` is how hard it is struck: harder is brighter.
 * The partials follow the object: a free metal bar rings at 1 : 2.76 : 5.40 :
 * 8.93 (celesta), a tine held at one end near 1 : 6.27 : 17.5 (thumb piano),
 * a marimba bar is tuned near 1 : 4 : 10.
 */
const LAYERS = {
  kalimba: ({ f, low, h, cap, random }) => {
    const t = Math.min(2 * low ** 0.45, cap * 1.2);
    return [
      (o, sr) => mode(o, sr, f, 0.75, t, { rise: 0.0015 }),
      (o, sr) => mode(o, sr, f * 1.002, 0.16, t * 0.7, { phase: 2, rise: 0.0015 }),
      (o, sr) => mode(o, sr, f * 2.01, 0.09, t * 0.45),
      (o, sr) => mode(o, sr, f * 5.9, 0.16 * h, 0.2, { phase: random() * 0.4 }),
      (o, sr) => mode(o, sr, f * 6.35, 0.07 * h, 0.14, { phase: random() * 0.4 }),
      (o, sr) => mode(o, sr, f * 15.6, 0.05 * h, 0.05),
      (o, sr, rng) => knock(o, sr, rng, { hz: 2600, q: 1, level: 0.12 * h, t60: 0.012 }),
      (o, sr, rng) => knock(o, sr, rng, { hz: 7000, q: 0.8, level: 0.09 * h, t60: 0.008 }),
      (o, sr, rng) => knock(o, sr, rng, { hz: 240, q: 2.5, level: 0.2, t60: 0.07 }),
    ];
  },
  marimba: ({ f, low, h, cap, random }) => {
    const t = Math.min(1.5 * low ** 0.6, cap * 1.2);
    return [
      (o, sr) => mode(o, sr, f, 0.8, t, { rise: 0.002 }),
      (o, sr) => mode(o, sr, f * 1.0015, 0.2, t * 0.8, { phase: 1, rise: 0.002 }),
      (o, sr) => mode(o, sr, f * 3.94, 0.26 * h, t * 0.2, { phase: random() * 0.4 }),
      (o, sr) => mode(o, sr, f * 9.4, 0.1 * h, t * 0.07, { phase: random() * 0.4 }),
      (o, sr) => mode(o, sr, f * 16.6, 0.035 * h, 0.04),
      (o, sr, rng) => knock(o, sr, rng, { hz: 1500, q: 0.8, level: 0.16 * h, t60: 0.018 }),
      (o, sr, rng) => knock(o, sr, rng, { hz: 5200, q: 0.7, level: 0.1 * h, t60: 0.009 }),
      (o, sr, rng) => knock(o, sr, rng, { hz: 330, q: 2, level: 0.12, t60: 0.05 }),
    ];
  },
  celesta: ({ f, low, h, cap, random }) => {
    const t = Math.min(2.2 * low ** 0.3, cap * 1.2);
    return [
      (o, sr) => mode(o, sr, f, 0.7, t, { rise: 0.0012 }),
      (o, sr) => mode(o, sr, f * 1.0012, 0.2, t, { phase: 2 }),
      (o, sr) => mode(o, sr, f * 2.76, 0.14 * h, t * 0.3, { phase: random() * 0.4 }),
      (o, sr) => mode(o, sr, f * 4, 0.09 * h, t * 0.35),
      (o, sr) => mode(o, sr, f * 5.4, 0.08 * h, t * 0.12),
      (o, sr) => mode(o, sr, f * 8.93, 0.04 * h, t * 0.05),
      (o, sr, rng) => knock(o, sr, rng, { hz: 4200, q: 0.9, level: 0.08 * h, t60: 0.012 }),
      (o, sr, rng) => knock(o, sr, rng, { hz: 8000, q: 0.8, level: 0.05 * h, t60: 0.006 }),
    ];
  },
  // A felted piano: stiff strings, three to a note and a little apart.
  felt: ({ f, midi, low, h, cap }) => {
    const t = Math.min(4.2 * low ** 0.55, cap * 1.2);
    const stiffness = 0.00035 * 2 ** ((midi - 60) / 16);
    const partials = Array.from({ length: 14 }, (_, i) => {
      const k = i + 1;
      const hz = f * k * Math.sqrt(1 + stiffness * k * k);
      const amp = (0.62 * k ** -(h === 1 ? 1.45 : 2.1) * Math.exp(-hz / (h === 1 ? 3600 : 1900)) * Math.abs(Math.sin(Math.PI * k * 0.13))) / 0.4;
      return (o, sr) => {
        for (const [ratio, part, phase] of [[1, 0.5, 0], [1.0006, 0.35, 0.7], [0.9993, 0.25, 1.9]]) {
          mode(o, sr, hz * ratio, amp * part, t / (1 + 0.32 * k), { phase, rise: 0.004 });
        }
      };
    });
    return [
      ...partials,
      (o, sr, rng) => knock(o, sr, rng, { hz: 180, q: 1.2, level: 0.4, t60: 0.06, rise: 0.003 }),
      (o, sr, rng) => knock(o, sr, rng, { hz: 900, q: 0.8, level: 0.1 * h, t60: 0.03, rise: 0.002 }),
    ];
  },
  // Strings plucked with the finger.
  pizz: ({ f, low, h, cap }) => [
    ...Array.from({ length: 12 }, (_, i) => {
      const k = i + 1;
      const amp = (0.6 * k ** -1.15 * Math.abs(Math.sin(Math.PI * k * 0.17))) / 0.5;
      const t = Math.min(0.95 * low ** 0.4, cap * 1.2) / (1 + 0.3 * (k - 1));
      return (o, sr) => mode(o, sr, f * k * (1 + 0.0002 * k * k), amp * Math.exp((-f * k) / (h === 1 ? 5200 : 3000)), t, { phase: 0.9 * k, rise: 0.004 });
    }),
    (o, sr, rng) => knock(o, sr, rng, { hz: 1900, q: 0.9, level: 0.09 * h, t60: 0.014 }),
    (o, sr, rng) => knock(o, sr, rng, { hz: 6000, q: 0.8, level: 0.05 * h, t60: 0.008 }),
    (o, sr, rng) => knock(o, sr, rng, { hz: 300, q: 2, level: 0.12, t60: 0.05 }),
  ],
  // Overtones, so that a phone speaker, which cannot play the lowest note, still follows the line.
  bass: ({ f, cap }) => [
    ...Array.from({ length: 10 }, (_, i) => {
      const k = i + 1;
      const amp = (0.8 * k ** -1.25 * Math.abs(Math.sin(Math.PI * k * 0.21))) / 0.6;
      return (o, sr) => mode(o, sr, f * k * (1 + 0.00012 * k * k), amp, Math.min(2.6, cap * 1.2) / (1 + 0.42 * (k - 1)), { phase: 0.3 * k, rise: 0.012 });
    }),
    (o, sr, rng) => knock(o, sr, rng, { hz: 700, q: 1, level: 0.14, t60: 0.03, rise: 0.002 }),
    (o, sr, rng) => knock(o, sr, rng, { hz: 2400, q: 0.9, level: 0.05, t60: 0.02 }),
  ],
  flute: ({ f, hold }) => [
    (o, sr) => blown(o, sr, f, [0.34, 0.075, 0.024, 0.008], { attack: 0.05, vibrato: 0.0028, speed: 5, late: 0.03, hold }),
    (o, sr, rng) => knock(o, sr, rng, { hz: Math.min(f * 3, 5200), q: 0.8, level: 0.014, t60: 9, rise: 0.02 }),
    (o, sr, rng) => knock(o, sr, rng, { hz: Math.min(f * 4, 6000), q: 0.9, level: 0.1, t60: 0.07, rise: 0.008 }),
  ],
  // Mostly odd harmonics.
  clarinet: ({ f, h, hold }) => [
    (o, sr) => blown(o, sr, f, (h === 1 ? [1, 0.05, 0.42, 0.06, 0.2, 0.06, 0.1, 0.03, 0.05] : [1, 0.04, 0.26, 0.04, 0.09, 0.03, 0.04]).map((a) => a * 0.34), { attack: 0.045, vibrato: 0.0022, speed: 4.8, late: 0.022, hold }),
    (o, sr, rng) => knock(o, sr, rng, { hz: Math.min(f * 3, 5200), q: 0.8, level: 0.02, t60: 9, rise: 0.02 }),
  ],
  organ: ({ f, hold }) => {
    const amps = [1, 0.55, 0.28, 0.34, 0.06, 0.12, 0, 0.12].map((a) => a * 0.17);
    return [
      (o, sr) => blown(o, sr, f * 2 ** (4 / 1200), amps, { attack: 0.022, vibrato: 0.0016, speed: 6, late: 0.004, hold }),
      (o, sr) => blown(o, sr, f * 2 ** (-5 / 1200), amps, { attack: 0.03, vibrato: 0.0016, speed: 6, late: 0.004, hold, phase: 0.31 }),
      (o, sr, rng) => knock(o, sr, rng, { hz: Math.min(f * 3, 5200), q: 0.8, level: 0.02, t60: 9, rise: 0.02 }),
    ];
  },
  // Four voices a little apart, the outer two softer, so their beating stays gentle.
  // Each pitch is moved to a whole number of waves in the loop, so it has no seam.
  pad: ({ f, seconds }) => [[-9, 0.5], [-3, 1], [3, 1], [9, 0.5]].map(([cents, share], voice) => (o, sr) => {
    const whole = Math.round(f * 2 ** (cents / 1200) * seconds) / seconds;
    const table = waveTable(sr, whole, [1, 0.4, 0.2, 0.1, 0.05].map((a) => a * 0.13 * share));
    const step = (whole / sr) * TABLE;
    let x = voice * 517;
    for (let i = 0; i < o.length; i++) {
      const j = x | 0;
      o[i] += table[j] + (table[j + 1] - table[j]) * (x - j);
      x += step;
      if (x >= TABLE) x -= TABLE;
    }
  }),
  wood: () => [
    (o, sr) => mode(o, sr, 1250, 0.4, 0.05),
    (o, sr) => mode(o, sr, 2380, 0.2, 0.03),
    (o, sr, rng) => knock(o, sr, rng, { hz: 3500, q: 0.8, level: 0.15, t60: 0.012 }),
  ],
  brush: () => [
    (o, sr, rng) => knock(o, sr, rng, { hz: 6500, q: 0.6, level: 0.16, t60: 0.13, rise: 0.022 }),
    (o, sr, rng) => knock(o, sr, rng, { hz: 9500, q: 0.6, level: 0.09, t60: 0.06, rise: 0.012 }),
    (o, sr, rng) => knock(o, sr, rng, { hz: 3200, q: 0.8, level: 0.05, t60: 0.07, rise: 0.015 }),
  ],
};

/** Blend the end of the repeating stretch into what leads up to its start, so it has no seam. */
function seam(data, sr, from) {
  const start = Math.round(from * sr);
  const length = data.length - start;
  const blend = Math.round(SEAM_S * sr);
  for (let i = 0; i < blend; i++) {
    const at = data.length - blend + i;
    const share = (i + 1) / blend;
    data[at] = data[at] * (1 - share) + data[at - length] * share;
  }
}

/** Peak at 1, the silent end cut off and faded so the cut does not click. A loop keeps its length. */
function finish(data, sr, loop) {
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const gain = peak > 0 ? 1 / peak : 1;
  for (let i = 0; i < data.length; i++) data[i] *= gain;
  if (loop) {
    if (loop[0] > 0) seam(data, sr, loop[0]);
    return data;
  }
  let end = data.length;
  while (end > 1 && Math.abs(data[end - 1]) < SILENCE) end--;
  const out = data.slice(0, end);
  const fade = Math.floor(Math.min(sr * 0.06, out.length * 0.2));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

/**
 * The work for one note. Call `step()` until it returns true; then `data` holds
 * the samples at `sampleRate`, with their peak at 1. `loop` is null, or the
 * stretch in seconds that may repeat for as long as the note is held.
 * @param {keyof typeof INSTRUMENTS} name
 * @param {number} midi
 * @param {boolean} hard
 */
export function noteJob(name, midi, hard) {
  const spec = INSTRUMENTS[name];
  const seconds = hard || !spec.soft ? spec.seconds : spec.soft;
  const random = mulberry32(hashSeed('note', name, midi, hard ? 1 : 0));
  const hold = spec.hold ? spec.hold : 0;
  const layers = LAYERS[name]({
    f: midiToFrequency(midi), midi, low: 2 ** ((60 - midi) / 12), h: hard ? 1 : 0.45, cap: seconds, seconds, hold, random,
  });
  const length = hold ? HOLD_FROM_S + hold : seconds;
  const out = new Float32Array(Math.round(length * spec.rate));
  const loop = spec.loop ? [0, out.length / spec.rate] : hold ? [HOLD_FROM_S, out.length / spec.rate] : null;
  let next = 0;
  const job = {
    sampleRate: spec.rate,
    loop,
    data: /** @type {Float32Array | null} */ (null),
    step() {
      if (next < layers.length) {
        layers[next++](out, spec.rate, random);
        return false;
      }
      job.data ??= finish(out, spec.rate, job.loop);
      return true;
    },
  };
  return job;
}

/** One note at once, for tests and tools. */
export function renderNote(name, midi, hard = true) {
  const job = noteJob(name, midi, hard);
  while (!job.step());
  return job;
}
