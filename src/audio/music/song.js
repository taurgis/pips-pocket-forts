// The arrangement of a theme with a tune: (theme, seed, bar index) -> note events,
// in the same shape as composer.js, so the engine needs no second path.
//
// The piece goes in phrases of four bars. Each phrase has a role for the tune
// (lines.js) and a part for the band: it starts with tune, chords and bass, other
// layers join every four bars, then it thins out and another instrument takes the
// tune. Where the tune holds or breathes, the accompaniment keeps moving, and no
// accompanying note is struck a semitone from a sounding tune note.
//
// The battle is layered on top, as for the other islands (adaptive.js): the drums
// of the theme, a small roll at the end of an answer and, when the player is
// behind, the tension layer. The tune is in `melody`, so it always plays.
// Pure: a phrase depends only on the theme, the seed and its number.
//
// Taken from Pip's Wind-Ups (which also has three quarter time); lines.js is the
// same file in both games.

import { hashSeed, mulberry32, triad, suspended, scaleNote, nearestScaleIndex } from './theory.js';
import { phraseAt, ROLES, BARS_PER_PHRASE } from 'pips-engine/audio/music/lines.js';
import { express } from 'pips-engine/audio/music/express.js';

// The band per phrase of four bars, in step with ROLES; chords are always there. `lead`: 1 the first
// instrument, 2 the second, 3 the first with a bell an octave up, 4 bells.
const PARTS = Object.freeze([
  { lead: 1, bass: 1, gain: 0.86 },
  { lead: 1, bass: 2, arp: true, gain: 0.9 },
  { lead: 1, bass: 2, arp: true, counter: true, perc: true, gain: 0.98, grace: true },
  { lead: 1, bass: 2, arp: true, counter: true, perc: true, top: true, thirds: true, gain: 1.04, grace: true },
  { lead: 4, bass: 1, arp: true, counter: true, gain: 0.84 },
  { lead: 2, bass: 1, arp: true, gain: 0.86, grace: true },
  { lead: 2, bass: 2, arp: true, counter: true, perc: true, gain: 0.96 },
  { lead: 3, bass: 2, arp: true, counter: true, perc: true, top: true, gain: 1.04 },
]);

const STEPS = 16;
/** The step on which the second chord of a bar comes in. */
const HALF = 8;

/** The layers that sound however calm the battle is: only they count as the band moving. */
const ALWAYS = new Set(['melody', 'keys', 'arp', 'counter', 'bass']);

const BROKEN = Object.freeze([[0, 2, 1, 2, 0, 2, 1, 2], [0, 1, 2, 3, 2, 1, 2, 1], [2, 1, 0, 1, 2, 3, 2, 1]]);

/** The bass is this much louder than its velocity says, before the theme's `low` turns it down. */
const BASS_TRIM = 0.8 / 0.6;

/** Where the heartbeat of the tension layer lies. */
const HEARTBEAT = Object.freeze([52, 63]);

const fold = (note, low, high) => {
  let n = note;
  while (n > high) n -= 12;
  while (n < low) n += 12;
  return n;
};

/** A clarinet or a felt piano takes a high tune an octave down. */
function octaveFor(theme, instrument) {
  if (instrument === 'clarinet') return -12;
  return instrument === 'felt' && Math.max(...theme.song.tune.map((note) => note[1])) > 84 ? -12 : 0;
}

/** The instrument that plays the tune in this part. */
function leadOf(band, lead) {
  if (lead === 4) return band.lead === 'celesta' ? 'kalimba' : 'celesta';
  return lead === 2 ? band.lead2 : band.lead;
}

/**
 * Every part and instrument of a theme with the lowest and highest note it can
 * get, the most audible first: `[voice, layer, low, high]`. bank.js builds these.
 */
export function songRanges(theme) {
  const { band, tune } = theme.song;
  const pitches = tune.map((note) => note[1]);
  const [low, high] = [Math.min(...pitches), Math.max(...pitches)];
  // A variation goes at most a step above or below the written tune.
  const lead = (voice) => [voice, 'melody', low - 2 + octaveFor(theme, voice), high + 2 + octaveFor(theme, voice)];
  const chordsAt = (voice) => (voice === 'pizz' ? [60, 74] : [54, 67]);
  const ranges = [
    lead(band.lead),
    ['bass', 'bass', 33, 52],
    [band.keys, 'keys', ...chordsAt(band.keys)],
    [band.arp, 'arp', 58, 76],
    // Under a clarinet, the second voice goes lower.
    [band.counter, 'counter', [band.lead, band.lead2].includes('clarinet') ? 49 : 57, 74],
    lead(band.lead2),
    lead(leadOf(band, 4)),
    // The second voice under the tune.
    [band.lead2, 'counter', low - 9 + octaveFor(theme, band.lead), high - 3 + octaveFor(theme, band.lead)],
    [band.top, 'bell', 74, 96],
  ];
  // The pad also holds the tension layer's chord; the rest is the drums.
  ranges.push(['pad', 'pad', 55, 70], ['brush', 'shaker', 60, 60], ['wood', 'tick', 60, 60]);
  // The tension layer's heartbeat. The start screen never has a battle.
  if (theme.id !== 'menu') ranges.push(['marimba', 'tension', ...HEARTBEAT]);
  return ranges;
}

/** The notes of a phrase counted from one bar of it, moved by `up` semitones. */
const inBar = (line, bar, s, up) => line.map(([step, midi, dur]) => [step - bar * s, midi + up, dur]);

/** How hard each step of a bar is played: the first and third beat most. */
function accent(step) {
  if (step === 0) return 1;
  if (step === HALF) return 0.94;
  if (step % 4 === 0) return 0.88;
  return step % 2 === 0 ? 0.8 : 0.74;
}

/** What one bar of a phrase knows, and `put`, the only way a note gets into it. */
function openBar(phraseCtx, bar) {
  const { theme, seed, index, part, phrase, before, up, base } = phraseCtx;
  const s = STEPS;
  const inPiece = index * BARS_PER_PHRASE + bar;
  const inTune = (phrase.half * BARS_PER_PHRASE + bar) % 8;
  const degrees = theme.song.chords[inTune];
  const same = degrees[0] === degrees[1];
  const tones = degrees.map((degree) => triad('major', base, degree));
  const roots = degrees.map((degree) => scaleNote('major', base, degree));
  const byStep = Array.from({ length: s }, () => []);
  const onsets = new Set();
  const sung = inBar(phrase.line, bar, s, up);
  // With the last bar of the phrase before, whose long note may still sound.
  const near = bar ? sung : [...inBar(before, BARS_PER_PHRASE, s, up), ...sung];
  const rubs = (midi, step) => near.some(([at, pitch, dur]) => step < at + dur && step + 2 > at && [1, 11].includes(Math.abs(pitch - midi) % 12));

  // A phrase swells to its third bar and breathes out; its last beats lag a little.
  const swell = (step) => 0.84 + 0.2 * Math.sin(Math.PI * Math.min(1, ((bar + step / s) / BARS_PER_PHRASE) * 1.02) ** 1.3);
  const late = (step) => (bar === BARS_PER_PHRASE - 1 && step >= HALF ? 0.022 * ((step - HALF) / HALF) ** 2 : 0);

  /** One note; `off` in seconds, `force`: also where it rubs against the tune. */
  const put = (layer, voice, midi, step, dur, velocity, { off = 0, side, force = false } = {}) => {
    if (step >= s || (!force && rubs(midi, step))) return;
    if (ALWAYS.has(layer) && voice !== 'pad') onsets.add(step);
    const loud = Math.min(1, velocity * part.gain * swell(step));
    const vel = loud ** 1.35 * (loud > 0.62 ? 1 : 1.25) * (layer === 'bass' ? BASS_TRIM * theme.song.band.low : 1);
    byStep[step].push({ step, layer, voice, midi, dur, vel, side: side ?? midi % 2, off: off + late(step) });
  };

  return {
    ...phraseCtx, s, bar, inTune, degrees, same, tones, roots, near, byStep, onsets, rubs, put,
    rng: mulberry32(hashSeed(seed, theme.id, 'bar', inPiece)),
    chordOf: (step) => tones[step < HALF ? 0 : 1],
    melody: sung.filter(([step]) => step >= 0 && step < s),
    /** The halves of the bar with a chord of their own, and how long each lasts. */
    halves: (same ? [0] : [0, 1]).map((j) => ({ j, step: j * HALF, length: same ? s : j ? s - HALF : HALF })),
  };
}

/** The tune, with a grace note now and then, a bell an octave up or thirds under it. */
function sing({ theme, part, name, up, base, rng, s, melody, inTune, chordOf, put }) {
  const { band } = theme.song;
  const each = express(melody, { song: theme.song, from: inTune * s, rootOf: (step) => chordOf(step)[0] });
  melody.forEach(([step, midi, length], k) => {
    const dur = Math.max(1.1, length * each[k].hold);
    const velocity = (part.lead === 4 ? 0.8 : 0.9) * accent(step) * each[k].gain;
    if (part.grace && dur >= 3 && step % 4 === 0 && rng() < 0.3) {
      // A grace note from the step above, not where it would rub against the chord.
      const above = scaleNote('major', base, nearestScaleIndex('major', base, midi) + 1);
      const clear = !chordOf(step).some((tone) => [1, 11].includes(Math.abs(tone - above) % 12));
      if (clear) put('melody', name, above, step, 1, velocity * 0.5, { off: -0.075, side: 1, force: true });
    }
    put('melody', name, midi, step, dur, velocity, { side: k % 2, force: true });
    if (part.lead === 3 && step % 4 === 0) put('bell', band.top, fold(midi - up + 12, 74, 96), step, 6, velocity * 0.5, { off: 0.004 });
    if (!part.thirds || step % 4 || dur < 2) return;
    for (let pitch = midi - 3; pitch > midi - 10; pitch--) {
      if (!chordOf(step).some((tone) => (tone - pitch) % 12 === 0)) continue;
      put('counter', band.lead2, pitch, step, dur, velocity * 0.55, { off: 0.006, side: 1 });
      break;
    }
  });
}

/** Chords, the lowest first, a little apart as a hand plays them, and a pad under some. */
function chords({ theme, part, section, s, same, tones, halves, put }) {
  const { band } = theme.song;
  const strum = (chord, step, dur, velocity) => {
    const [low, high] = band.keys === 'pizz' ? [60, 74] : [54, 67];
    chord.map((tone) => fold(tone, low, high)).sort((a, b) => a - b)
      .forEach((midi, k) => put('keys', band.keys, midi, step, dur, velocity * (k === 2 ? 1 : 0.86), { off: 0.011 * k, side: k % 2 }));
  };
  strum(tones[0], 0, same ? s : HALF, 0.5);
  if (!same) strum(tones[1], HALF, HALF, 0.47);
  else if (section % 2) strum(tones[0], 10, 5, 0.38);
  if (!band.pad && !(part.lead === 4 && band.keys !== 'pad')) return;
  for (const { j, step, length } of halves) {
    tones[j].forEach((tone, k) => put('pad', 'pad', fold(tone, 55, 70), step, length, 0.6, { side: k % 2 }));
  }
}

/** The root, and in fuller parts a walk to the next one. */
function bass({ theme, part, base, inTune, same, roots, rng, put }) {
  const low = (note) => fold(note - 12, 33, 45);
  const play = (midi, step, dur, velocity, force) => put('bass', 'bass', midi, step, dur, velocity, { off: 0.004, force });
  play(low(roots[0]), 0, 8, 0.92, true);
  if (!same) play(low(roots[1]), HALF, 7, 0.82, true);
  if (part.bass !== 2) return;
  if (same) play(low(roots[0]) + 7, 10, 4, 0.6);
  const then = low(scaleNote('major', base, theme.song.chords[(inTune + 1) % 8][0]));
  const now = low(roots[1]);
  if (rng() < 0.5 && then !== now) play(scaleNote('major', base, nearestScaleIndex('major', base, then) + (then > now ? -1 : 1)), 14, 2, 0.55);
}

/** Broken chords, softer than the tune, resting where the tune is busy. */
function broken({ theme, seed, part, section, round, melody, rng, chordOf, put }) {
  if (!part.arp) return;
  const { band } = theme.song;
  const pattern = BROKEN[(seed + section + round) % BROKEN.length];
  const busy = new Set(melody.map((note) => note[0]));
  for (let k = 0; k < 8; k++) {
    const step = k * 2;
    if ((busy.has(step) && k % 4) || rng() < 0.1) continue;
    const chord = chordOf(step);
    const midi = fold([...chord, chord[0] + 12][pattern[k]] + 12, 58, 76);
    put('arp', band.arp, midi, step, 2, (k % 4 === 0 ? 0.42 : 0.33) * (0.9 + rng() * 0.2), { off: 0.003, side: k % 2 });
  }
}

/**
 * Where the tune holds or breathes, the accompaniment keeps moving. `lastOn` is
 * the step of the last new note, counted from this bar; returns it for the next.
 */
function keepMoving({ theme, s, onsets, chordOf, rubs, put }, lastOn) {
  const most = 60 / theme.bpm > 0.62 ? 2 : 4;
  let last = lastOn;
  for (let step = 0; step < s; step += 2) {
    if (onsets.has(step) || onsets.has(step + 1) || onsets.has(step - 1)) {
      last = step;
      continue;
    }
    if (step - last < most || [...onsets].some((on) => on > step && on - last <= most)) continue;
    const chord = chordOf(step);
    const from = (step >> 1) % 4;
    const midi = [from, from + 1, from + 2].map((j) => fold([...chord, chord[0] + 12][j % 4] + 12, 58, 74)).find((note) => !rubs(note, step));
    if (midi !== undefined) put('arp', theme.song.band.arp, midi, step, 4, 0.36, { off: 0.003 });
    last = step;
  }
  return Math.max(last, ...onsets) - s;
}

/**
 * A second voice: long notes that move by step under the tune. `held` is its
 * last note; returns the new one.
 */
function secondVoice({ theme, part, name, base, tones, halves, rng, put }, held) {
  if (!part.counter) return held;
  const { counter } = theme.song.band;
  const lower = name === 'clarinet' ? 8 : 0;
  let previous = held;
  for (const { j, step, length } of halves) {
    const inside = (pitch) => tones[j].some((tone) => (tone - pitch) % 12 === 0);
    const want = previous ?? 64 + (base % 12) - 4 - lower;
    let best = null;
    for (let pitch = 57 - lower; pitch <= 72 - lower; pitch++) {
      if (!inside(pitch)) continue;
      const closer = best === null ? -1 : Math.abs(pitch - want) - Math.abs(best - want);
      if (closer < 0 || (closer === 0 && rng() < 0.5)) best = pitch;
    }
    if (best === previous && rng() < 0.5) {
      // Not the same note twice: the next one of the chord above it, if it fits.
      for (let pitch = best + 1; pitch <= 74 - lower; pitch++) {
        if (!inside(pitch)) continue;
        best = pitch;
        break;
      }
    }
    previous = best;
    put('counter', counter, best, step, length * 0.95, counter === 'marimba' ? 0.42 : 0.52, { off: 0.012 });
  }
  return previous;
}

/** Bells high up, now and then. */
function chimes({ theme, part, s, inTune, tones, put }) {
  if (!part.top) return;
  const { top } = theme.song.band;
  const chord = tones[1];
  if (inTune % 2) put('bell', top, fold(chord[2] + 24, 79, 92), HALF + 2, 6, 0.36, { off: 0.01 });
  if (inTune % 4 !== 3) return;
  for (let k = 0; k < 3; k++) put('bell', top, fold(chord[k] + 24, 74, 96), s - 6 + k * 2, 4, 0.3 + 0.04 * k, { off: 0.01 });
}

/** The drums of the theme, which come and go with the battle; none the first time round. */
function drums({ theme, seed, index, byStep }) {
  if (index === 0) return;
  const pattern = theme.perc[hashSeed(seed, theme.id, 'perc', index) % theme.perc.length];
  const hit = (layer, step, velocity) => byStep[step].push({ step, layer, voice: layer, midi: 0, dur: layer === 'kick' ? 2 : 1, vel: velocity });
  for (const step of pattern.kick) hit('kick', step, step === 0 ? 0.85 : 0.6);
  for (const step of pattern.shaker) hit('shaker', step, 0.5);
  for (const step of pattern.tick) hit('tick', step, 0.5);
}

/** A small roll into the next question, after every other answer. */
function roll({ seed, theme, index, bar, phrase, byStep }) {
  if (bar !== BARS_PER_PHRASE - 1 || phrase.half !== 1 || hashSeed(seed, theme.id, 'roll', index) % 2) return;
  [10, 12, 13, 14, 15].forEach((step, i) => byStep[step].push({ step, layer: 'fill', voice: 'shaker', midi: 0, dur: 1, vel: 0.32 + i * 0.08 }));
}

/** A semitone apart, in any octave. */
const rubbing = (a, b) => [1, 11].includes(Math.abs(a - b) % 12);

/**
 * What the battle adds when the player is behind: a soft heartbeat on the root
 * and a held suspended chord. A note that would rub against the tune, or a tone
 * of the held chord against the chord under it, is left out or replaced.
 */
function tension({ base, degrees, halves, tones, roots, near, byStep, rubs }) {
  for (const step of [0, 4, 8, 12]) {
    const midi = fold(roots[step < HALF ? 0 : 1], ...HEARTBEAT);
    if (!rubs(midi, step)) byStep[step].push({ step, layer: 'tension', voice: 'marimba', midi, dur: 2, vel: step % 8 === 0 ? 0.7 : 0.45 });
  }
  for (const { j, step, length } of halves) {
    const dur = length - 2;
    const free = (note) => !tones[j].some((tone) => rubbing(tone, note))
      && !near.some(([at, pitch, held]) => step < at + held && step + length > at && rubbing(pitch, note));
    const [root, second, fifth] = suspended('major', base, degrees[j]);
    const held = [root, [second, scaleNote('major', base, degrees[j] + 3)].find(free), fifth].filter((note) => note !== undefined && free(note));
    if (held.length) byStep[step].push({ step, layer: 'tension', voice: 'pad', midi: 0, tones: held.map((note) => fold(note + 12, 55, 70)), dur, vel: 0.5 });
  }
}

/** The events of the four bars of phrase `index`: `bars[bar][step]` lists what starts there. */
function arrangePhrase(theme, seed, index) {
  const section = index % ROLES.length;
  const round = Math.floor(index / ROLES.length);
  // Only the first time does the piece open this bare; later rounds add one soft layer.
  const part = round && section === 0 ? { ...PARTS[0], ...(round % 2 ? { arp: true } : { counter: true }) } : PARTS[section];
  const phrase = phraseAt(theme, seed, index);
  const name = leadOf(theme.song.band, part.lead);
  const phraseCtx = {
    theme, seed, index, section, round, part, phrase, name,
    before: index ? phraseAt(theme, seed, index - 1).line : [],
    up: octaveFor(theme, name),
    base: 48 + (theme.tonic % 12),
  };
  // What carries over from bar to bar: the second voice and the last new note.
  let held = null;
  let lastOn = -4;

  const bars = Array.from({ length: BARS_PER_PHRASE }, (_, bar) => {
    const open = openBar(phraseCtx, bar);
    sing(open);
    chords(open);
    bass(open);
    broken(open);
    lastOn = keepMoving(open, lastOn);
    held = secondVoice(open, held);
    chimes(open);
    drums(open);
    roll(open);
    tension(open);
    return open.byStep;
  });

  return { index, section, role: phrase.role, half: phrase.half, line: phrase.line, lead: name, bars };
}

/** composeBar for a theme with a song. */
export function composeSongBar(theme, seed, barIndex, planCache = null) {
  const phraseIndex = Math.floor(barIndex / BARS_PER_PHRASE);
  const barInPhrase = barIndex % BARS_PER_PHRASE;
  let plan = planCache?.get(phraseIndex);
  if (!plan) {
    plan = arrangePhrase(theme, seed, phraseIndex);
    if (planCache) {
      planCache.set(phraseIndex, plan);
      if (planCache.size > 4) planCache.delete(planCache.keys().next().value);
    }
  }
  const [degree] = theme.song.chords[(plan.half * BARS_PER_PHRASE + barInPhrase) % 8];
  const base = 48 + (theme.tonic % 12);
  const chord = { degree, root: scaleNote('major', base, degree), tones: triad('major', base, degree), sus: suspended('major', base, degree) };
  return { barIndex, phraseIndex, barInPhrase, chord, plan, byStep: plan.bars[barInPhrase] };
}
