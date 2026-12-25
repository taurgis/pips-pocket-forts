// CPU-friendly generated reverb: a 1.5 s stereo impulse response built in code,
// with early reflections that differ left and right and a tail in three bands:
// the top dies first and the rumble is left out. Rendered once per AudioContext
// into a ConvolverNode that music and effects share; no impulse files are shipped.
// Rendering takes long enough on an old tablet to hitch the first tap, so the
// live game makes it afterwards, a bit on every scheduler tick.

import { hashSeed, mulberry32 } from './theory.js';

/** Early reflections per side. */
const REFLECTIONS = 8;
/** How alike the room is in both ears, 0 to 1. */
const ALIKE = 0.5;
/** Samples in one bit of the room: a few milliseconds on an old tablet. */
const SLICE = 4096;

/**
 * Stereo IR as plain Float32Arrays [left, right]. Deterministic in (sampleRate, seconds, seed).
 * Energy is normalized so the wet gain alone sets the reverb level.
 */
export function generateImpulse(sampleRate, seconds = 1.5, seed = 7, rt60 = 1.25) {
  const [left, right] = [0, 1].map((c) => impulseSide(c, sampleRate, seconds, seed, rt60)(Infinity));
  return [left, sameRoom(left, right)];
}

/** The two ears hear the same room: what reaches one also reaches the other in part. Changes `right`. */
function sameRoom(left, right) {
  for (let n = 0; n < right.length; n++) right[n] = ALIKE * left[n] + Math.sqrt(1 - ALIKE * ALIKE) * right[n];
  return right;
}

/**
 * One ear (0 left, 1 right), made in as many goes as the caller likes: each call makes up
 * to `count` samples more and returns the side once it is complete.
 */
function impulseSide(c, sampleRate, seconds, seed, rt60 = 1.25) {
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const preDelay = Math.floor(sampleRate * 0.016);
  const data = new Float32Array(length);
  const rng = mulberry32(hashSeed('ir', seed, c));
  let [high, mid, rumble] = [0, 0, 0];
  let i = preDelay;

  return (count) => {
    for (const end = Math.min(length, i + count); i < end; i++) {
      const t = (i - preDelay) / sampleRate;
      const noise = rng() * 2 - 1;
      // Three bands, split by ever slower followers of the same noise.
      high += 0.62 * (noise - high);
      mid += 0.11 * (high - mid);
      rumble += 0.012 * (mid - rumble);
      const top = (noise - high) * Math.exp((-6.91 * t) / (rt60 * 0.38));
      const middle = (high - mid) * Math.exp((-6.91 * t) / (rt60 * 0.8));
      const bottom = (mid - rumble) * 1.6 * Math.exp((-6.91 * t) / rt60);
      data[i] = (top * 0.5 + middle + bottom) * Math.min(1, t / 0.03 + 0.15);
    }
    if (i < length) return null;
    let sumSq = 0;
    for (let n = 0; n < length; n++) sumSq += data[n] * data[n];
    const norm = sumSq > 0 ? 1 / Math.sqrt(sumSq) : 1;
    for (let n = 0; n < length; n++) data[n] *= norm;
    // A few early reflections give a sense of a small, friendly room.
    for (let k = 0; k < REFLECTIONS; k++) {
      const index = Math.floor((0.006 + k * 0.0055 + rng() * 0.004) * sampleRate);
      if (index < length) data[index] += (k % 2 ? -0.3 : 0.3) * 0.8 ** k;
    }
    return data;
  };
}

/**
 * Builds { input, output, convolver, fill } around a ConvolverNode. Connect sources to input
 * and output onward. With `later` the room is silent until `fill` has made it, bit by bit.
 */
export function createReverb(ctx, { seconds = 1.5, seed = 7, later = false } = {}) {
  const convolver = ctx.createConvolver();
  convolver.normalize = false;
  const input = ctx.createGain();
  const output = ctx.createGain();
  input.connect(convolver);
  convolver.connect(output);
  const sides = [];
  let side = null;

  /** Make a bit of the room. False when there was nothing left to make. */
  function fill() {
    if (sides.length === 2) return false;
    side ??= impulseSide(sides.length, ctx.sampleRate, seconds, seed);
    const made = side(SLICE);
    if (!made) return true;
    sides.push(sides.length ? sameRoom(sides[0], made) : made);
    side = null;
    if (sides.length === 2) {
      const buffer = ctx.createBuffer(2, made.length, ctx.sampleRate);
      sides.forEach((data, c) => buffer.getChannelData(c).set(data));
      convolver.buffer = buffer;
    }
    return true;
  }
  if (!later) while (fill());
  return { input, output, convolver, fill };
}
