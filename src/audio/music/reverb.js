// SPDX-License-Identifier: MIT
// CPU-friendly generated reverb: a ~1 s stereo impulse response built in code
// (decaying, progressively darker noise + a few early reflections). Rendered
// once per AudioContext into a ConvolverNode; no impulse files are shipped.

import { hashSeed, mulberry32 } from './theory.js';

/**
 * Stereo IR as plain Float32Arrays [left, right]. Deterministic in (sampleRate, seconds, seed).
 * Energy is normalized so the wet gain alone sets the reverb level.
 */
export function generateImpulse(sampleRate, seconds = 1.0, seed = 7, rt60 = 0.9) {
  const length = Math.max(1, Math.floor(sampleRate * seconds));
  const channels = [new Float32Array(length), new Float32Array(length)];
  const preDelay = Math.floor(sampleRate * 0.012);
  channels.forEach((data, c) => {
    const rng = mulberry32(hashSeed('ir', seed, c));
    let low = 0;
    let sumSq = 0;
    for (let i = preDelay; i < length; i++) {
      const t = (i - preDelay) / sampleRate;
      const decay = Math.exp((-6.9 * t) / rt60);
      // The reverb tail darkens as it decays (high frequencies die first): soft, never hissy.
      const coeff = 0.55 - 0.4 * Math.min(1, t / seconds);
      low += coeff * ((rng() * 2 - 1) - low);
      const sample = low * decay;
      data[i] = sample;
      sumSq += sample * sample;
    }
    // A few early reflections give a sense of a small, friendly room.
    for (const [ms, gain] of [[17, 0.5], [29, 0.35], [43, 0.25], [61, 0.18]]) {
      const index = preDelay + Math.floor((sampleRate * (ms + c * 3)) / 1000);
      if (index < length) { data[index] += gain * (c ? -1 : 1); sumSq += gain * gain; }
    }
    const norm = sumSq > 0 ? 1 / Math.sqrt(sumSq) : 1;
    for (let i = 0; i < length; i++) data[i] *= norm;
  });
  return channels;
}

/** Builds { input, output } around a ConvolverNode. Connect sources to input and output onward. */
export function createReverb(ctx, { seconds = 1.0, seed = 7 } = {}) {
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
