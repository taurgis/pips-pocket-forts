// Pure generative composer: (theme, seed, bar index) -> note events. This file
// makes up the tune too; themes with a written tune go to song.js.
//
// Structure: 8-bar phrases, 4 chords per phrase (played twice), a motif that is
// developed over the phrase (statement, sequence, inversion, answer). A phrase
// "role" (intro / statement / develop / break / return) and per-phrase picks of
// progression, lead and arp instruments, bass and percussion patterns make
// every phrase different while the key and tempo stay put. All randomness comes
// from mulberry32 seeded with hashSeed(seed, theme, phrase), so a given seed
// reproduces the exact same song and different seeds give different songs.

import {
  hashSeed, mulberry32, pick, chance, clamp,
  scaleNote, nearestScaleIndex, triad, suspended, snapToChord, makeMotif, transformMotif,
} from './theory.js';
import { composeSongBar } from './song.js';
import { THEMES } from './themes.js';

export const STEPS_PER_BAR = 16;
export const BARS_PER_PHRASE = 8;

// Layer names double as keys of the adaptive weight table.
export const LAYERS = Object.freeze(['pad', 'keys', 'arp', 'melody', 'counter', 'bass', 'shaker', 'kick', 'tick', 'bell', 'fill', 'tension']);

const MELODY_LOW = 57;
const MELODY_HIGH = 88;
const foldInto = (note, low, high) => {
  let n = note;
  while (n > high) n -= 12;
  while (n < low) n += 12;
  return n;
};

/** Harmony tonic folded into 48..59 so chord roots, bass and pads sit in a warm range. */
export const harmonyTonic = (theme) => 48 + (((theme.tonic % 12) + 12) % 12);

const ROLES = Object.freeze(['statement', 'develop', 'break', 'return']);

/** Phrase-level plan: every choice that stays constant for 8 bars. Pure and cached by createSong. */
export function planPhrase(theme, seed, phraseIndex) {
  const rng = mulberry32(hashSeed(seed, theme.id, 'phrase', phraseIndex));
  const role = phraseIndex === 0 ? 'intro' : ROLES[Math.floor(rng() * ROLES.length)];
  const progression = pick(rng, theme.progressions);
  const lead = pick(rng, theme.leads);
  const arps = theme.arps.filter((name) => name !== lead);
  const motifA = makeMotif(rng);
  const motifB = makeMotif(rng);
  return Object.freeze({
    phraseIndex,
    role,
    progression,
    lead,
    arp: arps.length ? pick(rng, arps) : 'pluck',
    arpPattern: pick(rng, theme.arpPatterns),
    bassPattern: pick(rng, theme.bass),
    percPattern: pick(rng, theme.perc),
    motifA,
    motifB,
    bellOnTop: chance(rng, 0.5),
    fillKind: pick(rng, ['roll', 'run', 'none']),
    transposeSecond: pick(rng, [0, 1, -1, 2]),
    leadOctaveJitter: chance(rng, 0.25) ? 12 : 0,
    // Extra seed for per-note micro choices (rest probability etc.).
    noteSeed: hashSeed(seed, theme.id, 'notes', phraseIndex),
  });
}

/** Chord for bar `barInPhrase` of a phrase (degree + MIDI tones). */
function chordForBar(theme, plan, barInPhrase) {
  let degree = plan.progression[barInPhrase % plan.progression.length];
  if (barInPhrase === BARS_PER_PHRASE - 1 && plan.role !== 'break') degree = theme.cadence;
  const base = harmonyTonic(theme);
  const tones = triad(theme.harmony, base, degree);
  const root = scaleNote(theme.harmony, base, degree);
  return { degree, root, tones, sus: suspended(theme.harmony, base, degree) };
}

// Which melody variant plays in which bar of the 8-bar phrase.
const MELODY_PLAN = Object.freeze(['A', 'A+', 'B', 'answer', 'A', 'seq', 'B+', 'end']);

function melodyEvents(theme, plan, chord, barInPhrase, rng) {
  if (plan.role === 'break') return [];
  if (plan.role === 'intro' && barInPhrase < 2) return [];
  const variant = MELODY_PLAN[barInPhrase];
  let motif = plan.motifA;
  if (variant === 'B' || variant === 'B+') motif = plan.motifB;
  if (variant === 'A+') motif = transformMotif(plan.motifA, 'up');
  if (variant === 'seq') motif = transformMotif(plan.motifA, plan.transposeSecond < 0 ? 'down' : 'up');
  if (variant === 'answer') motif = transformMotif(plan.motifA, 'invert');
  const leadTonic = harmonyTonic(theme) + theme.leadOctave + plan.leadOctaveJitter;
  const anchorMidi = chord.root + 12 + plan.leadOctaveJitter;
  const anchor = nearestScaleIndex(theme.melody, leadTonic, anchorMidi);
  const events = [];
  const count = motif.rhythm.length;
  for (let i = 0; i < count; i++) {
    const step = motif.rhythm[i];
    let index = anchor + motif.offsets[i] + (plan.role === 'develop' && barInPhrase >= 4 ? 1 : 0);
    const strong = step % 8 === 0;
    const last = i === count - 1;
    if (strong || (variant === 'end' && last)) index = snapToChord(theme.melody, leadTonic, index, chord.tones);
    if (variant === 'end' && last) index = nearestScaleIndex(theme.melody, leadTonic, chord.root + 12);
    // Sparse rests keep the tune breathing; strong beats never rest.
    if (!strong && chance(rng, 0.12)) continue;
    const next = i + 1 < count ? motif.rhythm[i + 1] : STEPS_PER_BAR;
    const dur = (variant === 'end' || variant === 'answer') && last ? 7 : clamp(next - step, 1, 6);
    const note = foldInto(scaleNote(theme.melody, leadTonic, index), MELODY_LOW, MELODY_HIGH);
    events.push({ step, layer: 'melody', voice: plan.lead, midi: note, dur, vel: strong ? 0.9 : 0.72 });
  }
  return events;
}

function arpEvents(theme, plan, chord) {
  const tones = [chord.tones[0] + 12, chord.tones[1] + 12, chord.tones[2] + 12, chord.tones[0] + 24, chord.tones[1] + 24];
  const events = [];
  for (let i = 0; i < plan.arpPattern.length; i++) {
    const midi = foldInto(tones[plan.arpPattern[i]], 55, 86);
    events.push({ step: i * 2, layer: 'arp', voice: plan.arp, midi, dur: 2, vel: i % 4 === 0 ? 0.62 : 0.4 });
  }
  return events;
}

function bassEvents(plan, chord) {
  const events = [];
  for (const hit of plan.bassPattern) {
    const offset = hit.kind === 'fifth' ? 7 : hit.kind === 'oct' ? 12 : 0;
    events.push({ step: hit.step, layer: 'bass', voice: 'bass', midi: foldInto(chord.root - 12, 36, 47) + offset, dur: hit.step === 0 ? 6 : 3, vel: hit.step === 0 ? 0.9 : 0.7 });
  }
  return events;
}

function percEvents(plan, barInPhrase) {
  const events = [];
  if (plan.role === 'intro' && barInPhrase < 4) return events;
  for (const step of plan.percPattern.kick) events.push({ step, layer: 'kick', voice: 'kick', midi: 0, dur: 2, vel: step === 0 ? 0.85 : 0.6 });
  for (const step of plan.percPattern.shaker) events.push({ step, layer: 'shaker', voice: 'shaker', midi: 0, dur: 1, vel: 0.5 });
  for (const step of plan.percPattern.tick) events.push({ step, layer: 'tick', voice: 'tick', midi: 0, dur: 1, vel: 0.5 });
  return events;
}

function fillEvents(theme, plan, chord, barInPhrase) {
  if (barInPhrase !== BARS_PER_PHRASE - 1 || plan.fillKind === 'none') return [];
  if (plan.fillKind === 'roll') {
    return [10, 12, 13, 14, 15].map((step, i) => ({ step, layer: 'fill', voice: 'shaker', midi: 0, dur: 1, vel: 0.32 + i * 0.08 }));
  }
  const base = nearestScaleIndex(theme.melody, harmonyTonic(theme) + 24, chord.root + 24);
  return [10, 12, 14, 15].map((step, i) => ({
    step, layer: 'fill', voice: 'marimba', midi: foldInto(scaleNote(theme.melody, harmonyTonic(theme) + 24, base + 3 - i), MELODY_LOW, MELODY_HIGH), dur: 1, vel: 0.55,
  }));
}

function bellEvents(theme, plan, chord, barInPhrase) {
  // A sparse counter-line: a long glockenspiel note on the chord's 5th, or a twinkle pair in "bellOnTop" phrases.
  const high = foldInto(chord.tones[2] + 24, 72, 90);
  const events = [{ step: 8, layer: 'bell', voice: 'bell', midi: high, dur: 6, vel: 0.5 }];
  if (plan.bellOnTop && barInPhrase % 2 === 1) events.push({ step: 12, layer: 'bell', voice: 'bell', midi: foldInto(chord.tones[0] + 24, 72, 90), dur: 4, vel: 0.4 });
  return events;
}

function tensionEvents(chord) {
  // Gentle, never scary: a soft low marimba heartbeat on the root + a suspended shimmer. No dissonance.
  const events = [0, 4, 8, 12].map((step) => ({ step, layer: 'tension', voice: 'marimba', midi: chord.root, dur: 2, vel: step % 8 === 0 ? 0.7 : 0.45 }));
  for (const midi of chord.sus) events.push({ step: 0, layer: 'tension', voice: 'pad', midi: midi + 12, dur: 14, vel: 0.5 });
  return events;
}

/**
 * Compose one bar. Returns { barIndex, phraseIndex, barInPhrase, chord, plan, byStep }
 * where byStep[s] lists the events starting on step s (0..15). Cheap enough to
 * call once per bar on the audio scheduler. A theme with a tune is arranged by
 * song.js, in the same shape.
 */
export function composeBar(theme, seed, barIndex, planCache = null) {
  if (theme.song) return composeSongBar(theme, seed, barIndex, planCache);
  const phraseIndex = Math.floor(barIndex / BARS_PER_PHRASE);
  const barInPhrase = barIndex % BARS_PER_PHRASE;
  let plan = planCache && planCache.get(phraseIndex);
  if (!plan) {
    plan = planPhrase(theme, seed, phraseIndex);
    if (planCache) {
      planCache.set(phraseIndex, plan);
      if (planCache.size > 4) planCache.delete(planCache.keys().next().value);
    }
  }
  const chord = chordForBar(theme, plan, barInPhrase);
  const rng = mulberry32(hashSeed(plan.noteSeed, 'bar', barInPhrase));
  const byStep = Array.from({ length: STEPS_PER_BAR }, () => []);
  const all = [
    { step: 0, layer: 'pad', voice: 'pad', midi: 0, dur: 16, vel: 0.6, tones: chord.tones },
    ...arpEvents(theme, plan, chord),
    ...melodyEvents(theme, plan, chord, barInPhrase, rng),
    ...bassEvents(plan, chord),
    ...percEvents(plan, barInPhrase),
    ...bellEvents(theme, plan, chord, barInPhrase),
    ...fillEvents(theme, plan, chord, barInPhrase),
    ...tensionEvents(chord),
  ];
  for (const event of all) byStep[event.step].push(event);
  return { barIndex, phraseIndex, barInPhrase, chord, plan, byStep };
}

/** Convenience: the song for a theme/seed pair with a bar cache (used by the engine and tests). */
export function createSong(themeId, seed) {
  const theme = THEMES[themeId];
  if (!theme) throw new Error(`Unknown theme: ${themeId}`);
  const planCache = new Map();
  return {
    theme,
    seed,
    bar: (barIndex) => composeBar(theme, seed, barIndex, planCache),
  };
}

