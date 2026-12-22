// Which phrase of a tune plays when, and safe variations of it. A phrase is four
// bars: a list of `[step from its start, midi, length]`. A question (bars 1-4 of
// the tune) and its answer (bars 5-8) always follow each other. Every variation
// is checked as it is made (`faults`) and is not used if it does not sing.
// Pure: no Web Audio, chance comes in as `rng`.

import { SCALES, hashSeed, mulberry32 } from './theory.js';

const MAJOR = SCALES.major;
const mod = (n, m) => ((n % m) + m) % m;

/** Eight phrases, then again. The first question and answer are always as written. */
export const ROLES = Object.freeze(['tune', 'tune', 'vary', 'tune', 'bells', 'vary', 'own', 'tune']);
export const BARS_PER_PHRASE = 4;

/** Scale index of a note of the key, counted from the tonic. */
const degreeOf = (theme, midi) => Math.floor((midi - theme.tonic) / 12) * 7 + MAJOR.indexOf(mod(midi - theme.tonic, 12));
const pitchOf = (theme, degree) => theme.tonic + 12 * Math.floor(degree / 7) + MAJOR[mod(degree, 7)];
const stepsOf = (theme) => theme.song.beats * 4;

/** Whether `midi` belongs to the chord that sounds on `step` (from the start of the tune). */
function inChord(theme, midi, step) {
  const s = stepsOf(theme);
  const chord = theme.song.chords[mod(Math.floor(step / s), 8)][step % s < 8 ? 0 : 1];
  return [0, 2, 4].includes(mod(degreeOf(theme, midi) - chord, 7));
}

/** One half of the written tune (0 the question, 1 the answer), counted from its start. */
export function phraseOf(theme, half) {
  const length = BARS_PER_PHRASE * stepsOf(theme);
  return theme.song.tune
    .filter(([step]) => Math.floor(step / length) === half)
    .map(([step, midi, dur]) => [step - half * length, midi, dur]);
}

/**
 * Why a phrase does not sing; an empty list is good. `start` is the step of the
 * tune on which it begins, `next` the first note after it.
 */
function faults(theme, line, start, next) {
  const s = stepsOf(theme);
  const found = [];
  line.forEach(([step, midi, dur], i) => {
    const after = line[i + 1];
    const [nextStep, nextMidi] = after ?? [BARS_PER_PHRASE * s, next];
    const move = nextMidi - midi;
    if (!MAJOR.includes(mod(midi - theme.tonic, 12))) found.push('key');
    if (nextStep - step - dur > (after ? 2 : s / 2)) found.push('silence');
    if (dur > (step >= 3 * s ? s : 8)) found.push('stands still');
    if (Math.abs(move) > 9) found.push('leap');
    if (after && Math.abs(move) > 5) {
      const then = (line[i + 2]?.[1] ?? next) - nextMidi;
      const arpeggio = inChord(theme, midi, start + step) && inChord(theme, nextMidi, start + nextStep);
      if (Math.sign(then) === Math.sign(move) && Math.abs(then) > 2) found.push('leap goes on');
      if (!arpeggio && Math.abs(move) > 7 && Math.abs(then) > 5) found.push('leap unfilled');
    }
    if (inChord(theme, midi, start + step)) return;
    const reached = i ? Math.abs(line[i - 1][1] - midi) : 9;
    const passing = reached > 0 && reached < 3 && dur <= 2 && (step % 4) + (step % 8) > 0;
    const strong = step % s === 0 || (step % s === 8 && theme.song.beats === 4);
    if (dur > 4) found.push('long off chord');
    if (Math.abs(move) > 2 && after && !passing) found.push('off chord left by leap');
    if (strong && Math.abs(move) !== 1 && Math.abs(move) !== 2) found.push('strong beat off chord');
  });
  for (let bar = 0; bar < BARS_PER_PHRASE; bar++) {
    if (!line.some(([step]) => step === bar * s)) found.push('no downbeat');
  }
  const pitches = line.map((note) => note[1]);
  if (Math.max(...pitches) - Math.min(...pitches) > 17) found.push('range');
  return found;
}

/** Each note holds until the next one, the last as long as `last`. */
const holdOn = (line, last) => line.map(([step, midi], i) => [step, midi, line[i + 1] ? Math.min(8, line[i + 1][0] - step) : last]);

/** The notes before this one may change; the last bar, which closes the phrase, may not. */
const lastBarAt = (theme, line) => line.findIndex(([step]) => step >= 3 * stepsOf(theme));

/** Up to three small changes: a step between two notes, a turn, a note left out, a lean from above. */
function vary(theme, half, rng, next) {
  const written = phraseOf(theme, half);
  const last = written.at(-1)[2];
  const s = stepsOf(theme);
  const start = half * BARS_PER_PHRASE * s;
  const kinds = ['fill', 'turn', 'drop', 'lean'];
  let line = written;
  let done = 0;
  for (let tries = 0; tries < 24 && done < 3; tries++) {
    const i = Math.floor(rng() * Math.max(1, lastBarAt(theme, line) - 1));
    const [step, midi] = line[i];
    const [nextStep, nextMidi] = line[i + 1];
    const gap = nextStep - step;
    const interval = degreeOf(theme, nextMidi) - degreeOf(theme, midi);
    const above = pitchOf(theme, degreeOf(theme, midi) + 1);
    const kind = kinds[Math.floor(rng() * kinds.length)];
    const head = line.slice(0, i);
    const tail = line.slice(i + 1);
    let out = null;
    if (kind === 'fill' && gap >= 4 && Math.abs(interval) === 2) {
      out = [...head, line[i], [step + (gap >> 2) * 2, pitchOf(theme, degreeOf(theme, midi) + interval / 2), 0], ...tail];
    }
    if (kind === 'turn' && gap >= 6) out = [...head, line[i], [nextStep - 4, above, 0], [nextStep - 2, midi, 0], ...tail];
    if (kind === 'drop' && step % 4 && step % s !== 8 && i > 0) out = [...head, ...tail];
    if (kind === 'lean' && gap >= 4 && step % s === 8) out = [...head, [step, above, 0], [step + 2, midi, 0], ...tail];
    if (!out) continue;
    out = holdOn(out, last);
    if (!faults(theme, out, start, next).length) {
      line = out;
      done++;
    }
  }
  return line;
}

/** A new line on the rhythm and chords of the tune; the last bar is the tune's own. */
function own(theme, half, rng, next) {
  const written = phraseOf(theme, half);
  const start = half * BARS_PER_PHRASE * stepsOf(theme);
  const cut = lastBarAt(theme, written);
  const pitches = written.map((note) => note[1]);
  const [low, high] = [Math.min(...pitches), Math.max(...pitches)];
  const before = phraseOf(theme, 1 - half).at(-1)[1];
  for (let attempt = 0; attempt < 60; attempt++) {
    let previous = degreeOf(theme, written[0][1]) + [0, 2, -2, 4][Math.floor(rng() * 4)];
    const line = written.map(([step, midi, dur], i) => {
      if (i >= cut) return [step, midi, dur];
      const strong = step % 8 === 0 || dur >= 4;
      let best = degreeOf(theme, midi);
      let score = Infinity;
      for (let degree = previous - 4; degree <= previous + 4; degree++) {
        const pitch = pitchOf(theme, degree);
        if (pitch < low || pitch > high || (strong && !inChord(theme, pitch, start + step))) continue;
        const value = Math.abs(Math.abs(degree - previous) - (strong ? 1.5 : 1)) + rng() * 2.2
          + (degree === previous ? 1 : 0) + (pitch === midi ? 1.2 : 0);
        if (value < score) [score, best] = [value, degree];
      }
      previous = best;
      return [step, pitchOf(theme, best), dur];
    });
    const same = line.filter(([, midi], i) => i < cut && midi === written[i][1]).length;
    if (Math.abs(line[0][1] - before) < 10 && same < cut * 0.5 && !faults(theme, line, start, next).length) return line;
  }
  return vary(theme, half, rng, next);
}

/** Only the notes on the two strong beats of each bar, so the tune shines through on bells. */
function bells(theme, half) {
  const written = phraseOf(theme, half);
  const s = stepsOf(theme);
  const start = half * BARS_PER_PHRASE * s;
  const kept = [];
  for (let bar = 0; bar < BARS_PER_PHRASE - 1; bar++) {
    for (const beat of [0, 8]) {
      const step = bar * s + beat;
      const sounding = written.filter((note) => note[0] <= step).at(-1);
      const near = [sounding, ...written.filter(([at]) => at > step && at < step + 8 && at < (bar + 1) * s)]
        .filter(([, midi]) => inChord(theme, midi, start + step));
      const previous = kept.at(-1)?.[1] ?? sounding[1];
      kept.push([step, (near.find(([, midi]) => Math.abs(midi - previous) < 8) ?? near[0] ?? sounding)[1], 0]);
    }
  }
  return holdOn([...kept, ...written.filter(([step]) => step >= 3 * s)], written.at(-1)[2]);
}

/** Phrase `index` of the piece: its role, which half of the tune, its notes and the first note after it. */
export function phraseAt(theme, seed, index) {
  const half = index % 2;
  const role = ROLES[index % ROLES.length];
  const next = phraseOf(theme, 1 - half)[0][1];
  const rng = mulberry32(hashSeed(seed, theme.id, 'phrase', index));
  let line;
  if (role === 'tune') line = phraseOf(theme, half);
  else if (role === 'bells') line = bells(theme, half);
  else line = (role === 'own' ? own : vary)(theme, half, rng, next);
  return { role, half, line, next };
}
