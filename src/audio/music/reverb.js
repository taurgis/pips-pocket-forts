// CPU-friendly generated reverb: a 1.5 s stereo impulse response built in code,
// with early reflections that differ left and right and a tail in three bands:
// the top dies first and the rumble is left out. Rendered once per AudioContext
// into a ConvolverNode that music and effects share; no impulse files are shipped.

import { hashSeed, mulberry32 } from './theory.js';

/** Early reflections per side. */
const REFLECTIONS = 8;

/**
 * Stereo IR as plain Float32Arrays [left, right]. Deterministic in (sampleRate, seconds, seed).
 * Energy is normalized so the wet gain alone sets the reverb level.
 */
export function generateImpulse(sampleRate, seconds = 1.5, seed = 7, rt60 = 1.25) {
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const preDelay = Math.floor(sampleRate * 0.016);
  return [0, 1].map((c) => {
    const data = new Float32Array(length);
    const rng = mulberry32(hashSeed('ir', seed, c));
    let [high, mid, rumble] = [0, 0, 0];
    for (let i = preDelay; i < length; i++) {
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
    let sumSq = 0;
    for (let i = 0; i < length; i++) sumSq += data[i] * data[i];
    const norm = sumSq > 0 ? 1 / Math.sqrt(sumSq) : 1;
    for (let i = 0; i < length; i++) data[i] *= norm;
    // A few early reflections give a sense of a small, friendly room.
    for (let k = 0; k < REFLECTIONS; k++) {
      const index = Math.floor((0.006 + k * 0.0055 + rng() * 0.004) * sampleRate);
      if (index < length) data[index] += (k % 2 ? -0.3 : 0.3) * 0.8 ** k;
    }
    return data;
  });
}

/** Builds { input, output } around a ConvolverNode. Connect sources to input and output onward. */
export function createReverb(ctx, { seconds = 1.5, seed = 7 } = {}) {
  const [left, right] = generateImpulse(ctx.sampleRate, seconds, seed);
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  const convolver = ctx.createConvolver();
  convolver.normalize = false;
  convolver.buffer = buffer;
  const input = ctx.createGain();
  const output = ctx.createGain();
  input.connect(convolver);
  convolver.connect(output);
  return { input, output, convolver };
}
