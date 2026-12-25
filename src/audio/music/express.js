// How a line is played, not which notes it has: a little louder where the harmony or the note
// itself is under tension, a tiny breath before a leap and between two equal notes, long notes
// leaning. The rules and their sizes follow the performance rules of KTH Stockholm (Friberg,
// Bresin and Sundberg 2006), which listeners liked better than an even performance when they
// stay this small. Pure.

/** How far a note is from the root of its chord, by semitones up: the melodic charge of those rules. */
const CHARGE = Object.freeze([0, 6.5, 2, 4.5, 4, 2.5, 6, 1, 5.5, 3, 3.5, 5]);
/** The same for the chords of the major scale, I to VII, seen from the home of the tune. */
const TENSION = Object.freeze([0, 1.4, 1.2, 0.8, 1.1, 0.7, 1.6]);
const mod = (n, m) => ((n % m) + m) % m;
const gainOf = (db) => 10 ** (db / 20);

/**
 * How tense the chord under `step` is, in dB, going there little by little from the chord before it.
 *
 * @internal
 */
export function tensionAt(song, step) {
  const s = song.beats * 4;
  const home = song.home ?? 0;
  const at = (half) => TENSION[mod(song.chords[mod(half >> 1, 8)][half & 1] - home, 7)];
  const bar = Math.floor(step / s);
  const inBar = step - bar * s;
  const half = bar * 2 + (inBar < 8 ? 0 : 1);
  const [from, length] = inBar < 8 ? [0, 8] : [8, s - 8];
  const through = (inBar - from) / length;
  return at(half) + (at(half + 1) - at(half)) * through * through;
}

/**
 * What each note of a line gets: `gain` on its loudness and `hold`, the share of its written
 * length that it sounds.
 * @param {number[][]} line `[step from the start of the phrase, midi, length]`
 * @param {{ song: any, from: number, rootOf: (step: number) => number }} under the tune, the step of it on which the
 *   line begins, and the root of the chord on a step of the line
 */
export function express(line, { song, from, rootOf }) {
  const middle = line.reduce((sum, note) => sum + note[1], 0) / Math.max(1, line.length);
  return line.map(([step, midi, dur], i) => {
    const next = line[i + 1];
    const leap = next ? Math.abs(next[1] - midi) : 0;
    const db = CHARGE[mod(midi - rootOf(step), 12)] * 0.22 + tensionAt(song, from + step) * 0.8
      + (midi - middle) * 0.12 + (dur >= 6 ? 0.8 : 0) - 1.6;
    const breath = !next ? 0.03 : leap === 0 ? 0.2 : leap > 7 ? 0.16 : leap > 4 ? 0.1 : 0.02;
    return { gain: gainOf(Math.max(-3, Math.min(3, db))), hold: 1 - Math.min(breath, 0.5 / dur) };
  });
}
