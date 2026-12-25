// What the instruments are made of: a partial that dies away, a knock of noise, a blown tone,
// and the wood round a string. Pure arithmetic, see instruments.js.

const TAU = Math.PI * 2;
/** Samples in one wave of a table. */
export const TABLE = 2048;

/**
 * The bodies: `[Hz, how narrow, dB]` for every place where the wood sings along or, below
 * zero, swallows sound. They stay where they are while the string goes up and down, so
 * no two notes have the same colour. The figures are round ones in the range that is
 * measured on such instruments, not one instrument's.
 */
const BODIES = Object.freeze({
  // A violin or viola: the air in it, the plates, the hill of the bridge.
  violin: [[275, 3, 4], [360, 5, -4], [460, 4, 5], [560, 4, 4], [760, 4, -5], [1050, 3, 2], [1500, 3, -3], [2500, 1.1, 8]],
  // A small double bass, plucked: it also carries the overtones that a tablet can play.
  bass: [[105, 2, 4], [165, 4, 3], [240, 3, -4], [420, 2.5, 3], [800, 1.6, 4]],
  // A piano's board behind felt.
  board: [[180, 2, 2], [300, 3, -2.5], [520, 2, 2], [1100, 2, -2], [1900, 1.2, 4]],
});

/** How much louder or softer the body makes a partial of `hz`. */
export function bodyGain(name, hz) {
  let db = 0;
  for (const [at, narrow, up] of BODIES[name]) {
    const off = narrow * (hz / at - at / hz);
    db += up / (1 + off * off);
  }
  return 10 ** (db / 20);
}

/** The body itself, knocked by the pluck: its lowest tones, over at once. */
export const thump = (name, level) => BODIES[name].filter(([, , up]) => up > 0).slice(0, 3)
  .map(([hz, narrow], i) => (o, sr) => mode(o, sr, hz * 1.013, level / (i + 1), 0.05 + 0.02 * narrow, { phase: i, rise: 0.002 }));

/**
 * A decaying partial, made with a turning pointer: two multiplications a sample.
 * `t60` is the time in which it falls 60 dB, `rise` the time it takes to speak. `after` is
 * the share of a string's sound that stays behind when the first quick part has gone: the
 * string then swings along the soundboard instead of against it, and hardly loses anything.
 */
export function mode(out, sr, hz, level, t60, { phase = 0, rise = 0, after = 0 } = {}) {
  if (hz > sr * 0.45) return;
  if (after) {
    mode(out, sr, hz, level * after, t60, { phase, rise });
    mode(out, sr, hz, level * (1 - after), t60 * 0.32, { phase, rise });
    return;
  }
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
export function knock(out, sr, rng, { hz, q, level, t60, rise = 0.0006 }) {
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
export function waveTable(sr, hz, amps) {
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
export function blown(out, sr, pitch, amps, { attack, vibrato, speed, late, hold, phase = 0 }) {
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
