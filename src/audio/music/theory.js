// SPDX-License-Identifier: MIT
// Pure music theory + seeded randomness for the procedural score.
// No Web Audio and no unseeded randomness: every function is deterministic in its inputs,
// so `node --test` can verify scales, chords, motifs and seed behaviour.

/** FNV-1a over numbers/strings -> unsigned 32-bit seed. */
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const text = String(part);
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x2f;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: tiny, fast, good-enough PRNG. Returns a () => [0,1) function. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
export const chance = (rng, p) => rng() < p;
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const midiToFrequency = (note) => 440 * 2 ** ((note - 69) / 12);

/** Semitone offsets from the tonic. All are "kid-friendly": no minor-second clusters over the tonic. */
export const SCALES = Object.freeze({
  major: Object.freeze([0, 2, 4, 5, 7, 9, 11]),
  lydian: Object.freeze([0, 2, 4, 6, 7, 9, 11]),
  mixolydian: Object.freeze([0, 2, 4, 5, 7, 9, 10]),
  dorian: Object.freeze([0, 2, 3, 5, 7, 9, 10]),
  pentatonic: Object.freeze([0, 2, 4, 7, 9]),
  minorPentatonic: Object.freeze([0, 3, 5, 7, 10]),
});

const mod = (n, m) => ((n % m) + m) % m;

/** MIDI note for scale index `index` (may be negative or exceed the scale length: wraps by octave). */
export function scaleNote(scaleName, tonic, index) {
  const scale = SCALES[scaleName];
  const octave = Math.floor(index / scale.length);
  return tonic + octave * 12 + scale[mod(index, scale.length)];
}

/** Scale index whose note is closest to `midi` (ties resolve downwards). */
export function nearestScaleIndex(scaleName, tonic, midi) {
  const len = SCALES[scaleName].length;
  const guess = Math.round(((midi - tonic) / 12) * len);
  let best = guess;
  let bestDist = Infinity;
  for (let i = guess - len; i <= guess + len; i++) {
    const dist = Math.abs(scaleNote(scaleName, tonic, i) - midi);
    if (dist < bestDist) { best = i; bestDist = dist; }
  }
  return best;
}

/** Diatonic triad on 0-based `degree` of a 7-note scale (stacked thirds inside the scale). */
export function triad(scaleName, tonic, degree) {
  return [scaleNote(scaleName, tonic, degree), scaleNote(scaleName, tonic, degree + 2), scaleNote(scaleName, tonic, degree + 4)];
}

/** Soft "suspended" colour of a chord: root, 2nd/4th, 5th (used by the gentle tension layer). */
export function suspended(scaleName, tonic, degree) {
  return [scaleNote(scaleName, tonic, degree), scaleNote(scaleName, tonic, degree + 1), scaleNote(scaleName, tonic, degree + 4)];
}

/** Pitch classes (0..11) of a MIDI note list. */
const pitchClasses = (notes) => notes.map((n) => mod(n, 12));

/**
 * Snap `index` (in melody-scale space) to the nearest index whose pitch class is a chord tone.
 * Falls back to the original index if no chord tone lies within +-2 scale steps.
 */
export function snapToChord(scaleName, tonic, index, chordNotes) {
  const pcs = new Set(pitchClasses(chordNotes));
  for (const delta of [0, 1, -1, 2, -2]) {
    if (pcs.has(mod(scaleNote(scaleName, tonic, index + delta), 12))) return index + delta;
  }
  return index;
}

// One-bar rhythm templates on a 16-step grid (onsets). Strong beats are 0/4/8/12.
const RHYTHMS = Object.freeze([
  Object.freeze([0, 4, 8, 12]),
  Object.freeze([0, 4, 6, 8, 12]),
  Object.freeze([0, 3, 6, 8, 12]),
  Object.freeze([0, 2, 4, 8, 10]),
  Object.freeze([0, 4, 8, 10, 12]),
  Object.freeze([0, 6, 8, 14]),
  Object.freeze([2, 4, 8, 12]),
  Object.freeze([0, 4, 7, 8, 12]),
]);

/**
 * A motif is a rhythm plus a contour: scale-step offsets relative to the bar's anchor note.
 * Small steps dominate (kids' melodies are singable); one leap at most.
 */
export function makeMotif(rng) {
  const rhythm = pick(rng, RHYTHMS);
  const offsets = [];
  let at = 0;
  let leapUsed = false;
  for (let i = 0; i < rhythm.length; i++) {
    offsets.push(at);
    let move = pick(rng, [-1, -1, 0, 1, 1, 1, 2, -2]);
    if (!leapUsed && chance(rng, 0.18)) { move = pick(rng, [-3, 3, 4]); leapUsed = true; }
    at = clamp(at + move, -4, 5);
  }
  return Object.freeze({ rhythm, offsets: Object.freeze(offsets) });
}

/** Motif transformations used to build phrases from one idea. */
export function transformMotif(motif, kind) {
  if (kind === 'invert') return Object.freeze({ rhythm: motif.rhythm, offsets: Object.freeze(motif.offsets.map((o) => -o)) });
  if (kind === 'up') return Object.freeze({ rhythm: motif.rhythm, offsets: Object.freeze(motif.offsets.map((o) => o + 1)) });
  if (kind === 'down') return Object.freeze({ rhythm: motif.rhythm, offsets: Object.freeze(motif.offsets.map((o) => o - 1)) });
  return motif;
}
