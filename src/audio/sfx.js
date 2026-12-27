// Sound-effect recipes as *pure plans*: (name, key, rng) -> list of steps.
// A plan step is { type: 'note'|'whoosh'|'pop'|'glide', at (s from now), ... }.
// Every note comes from the current theme's pentatonic scale, so effects are
// always in key with the music. Small seeded jitter in pitch (+-8 cents), timbre
// and voice choice keeps repeated sounds from feeling mechanical. Levels are
// deliberately low: nothing here may startle a child.

import { scaleNote } from './music/theory.js';
import { harmonyTonic } from './music/composer.js';

export const SFX_NAMES = Object.freeze([
  'click', 'drag', 'send', 'capture', 'clash', 'tierUp', 'lost', 'win', 'lose', 'liftoff', 'landing', 'tunnel', 'bridge', 'medal', 'tick',
]);

/** Note `index` of the theme's melody scale in the SFX register (C5..C7 depending on the key). */
export function keyNote(theme, index, octaveShift = 0) {
  return scaleNote(theme.melody, harmonyTonic(theme) + 24 + octaveShift * 12, index);
}

const jitter = (rng) => ({ detune: (rng() - 0.5) * 16, bright: 0.85 + rng() * 0.3 });
const note = (voice, midi, at, dur, vel, rng) => ({ type: 'note', voice, midi, at, dur, vel, ...jitter(rng) });
const choose = (rng, list) => list[Math.floor(rng() * list.length) % list.length];

/**
 * Builds the plan for one effect. `opts`: { streak, tier, kind }.
 * Returns an array (possibly empty for unknown names).
 */
export function sfxPlan(name, theme, rng, opts = {}) {
  const k = (i, o = 0) => keyNote(theme, i, o);
  switch (name) {
    case 'click': {
      const i = choose(rng, [0, 1, 2]);
      return [note(choose(rng, ['marimba', 'kalimba']), k(i), 0, 0.1, 0.34, rng)];
    }
    case 'drag':
      return [note('kalimba', k(0), 0, 0.12, 0.34, rng), note('kalimba', k(choose(rng, [2, 3])), 0.07, 0.16, 0.34, rng)];
    case 'send':
      return opts.kind === 'bridge' ? sfxPlan('bridge', theme, rng)
        : opts.kind === 'tunnel' ? sfxPlan('tunnel', theme, rng)
          // A wide band (low q) carries more noise, so it is heard without a higher peak.
          : opts.kind === 'air' ? [{ type: 'whoosh', at: 0, dur: 0.35, from: 500, to: 1800, peak: 0.13, q: 0.3 }]
            : [note('marimba', k(choose(rng, [0, 1, 2, 3])), 0, 0.06, 0.13, rng)];
    case 'capture': {
      const streak = Math.max(1, opts.streak || 1);
      const count = Math.min(5, 3 + (streak > 1 ? 1 : 0) + (streak > 2 ? 1 : 0));
      const steps = [0, 2, 3, 4, 5, 7];
      const lift = streak >= 3 ? 1 : 0;
      const plan = [];
      for (let n = 0; n < count; n++) {
        const last = n === count - 1;
        plan.push(note(last ? 'bell' : 'kalimba', k(steps[n] + lift, 0), n * 0.065, 0.16, last ? 0.3 : 0.34, rng));
      }
      if (streak >= 3) plan.push(note('bell', k(7, 0), count * 0.065 + 0.05, 0.3, 0.22, rng), note('bell', k(9, 0), count * 0.065 + 0.14, 0.3, 0.16, rng));
      return plan;
    }
    case 'clash':
      // The wood tick alone was lost under the music; a soft pop gives it a body.
      return [note('tick', 0, 0, 0.04, 0.45, rng), { type: 'pop', at: 0, freq: 500 + rng() * 80, peak: 0.1 }];
    case 'tierUp': {
      const tier = opts.tier || 2;
      const plan = [note('bell', k(2), 0, 0.2, 0.3, rng), note('bell', k(4), 0.09, 0.3, 0.3, rng)];
      if (tier >= 3) plan.push(note('bell', k(5), 0.18, 0.4, 0.28, rng));
      return plan;
    }
    case 'medal': {
      // Rising do-mi-sol bell figure, then a soft shimmer; the tier only adds shimmer (<= ~0.7 s).
      const tier = opts.tier === 'gold' ? 3 : opts.tier === 'silver' ? 2 : 1;
      const plan = [0, 2, 4].map((s, n) => note('bell', k(s), n * 0.11, 0.28, 0.3, rng));
      plan.push(note('kalimba', k(0, -1), 0.22, 0.4, 0.26, rng));
      for (let i = 0; i < tier + 1; i++) plan.push(note('bell', k(4 + i, 1), 0.36 + i * 0.07, 0.3, 0.12, rng));
      return plan;
    }
    case 'lost':
      return [note('flute', k(3, -1), 0, 0.2, 0.34, rng), note('flute', k(1, -1), 0.17, 0.3, 0.3, rng)];
    case 'win': {
      const run = [0, 1, 2, 3, 4, 5, 7];
      const plan = run.map((s, n) => note(n % 2 ? 'bell' : 'kalimba', k(s), n * 0.09, 0.2, 0.34, rng));
      const end = run.length * 0.09 + 0.05;
      plan.push(note('bell', k(7, 0), end, 0.9, 0.32, rng), note('bell', k(4, 0), end, 0.9, 0.26, rng), note('marimba', k(0, -1), end, 0.6, 0.34, rng));
      return plan;
    }
    case 'lose': {
      // An encouraging "try again" phrase: it falls gently, then settles on a warm home note.
      const plan = [4, 3, 1].map((s, n) => note('flute', k(s, -1), n * 0.16, 0.3, 0.32, rng));
      plan.push(note('kalimba', k(0, -1), 0.55, 0.6, 0.3, rng), note('bell', k(0, 0), 0.6, 0.8, 0.18, rng));
      return plan;
    }
    case 'liftoff':
      return [
        { type: 'whoosh', at: 0, dur: 0.95, from: 280, to: 2000, peak: 0.07 },
        { type: 'glide', at: 0, dur: 0.8, from: 220, to: 660, peak: 0.05, wave: 'sine' },
        note('bell', k(4), 0.55, 0.3, 0.22, rng), note('bell', k(7), 0.68, 0.4, 0.2, rng),
      ];
    case 'landing':
      return [
        { type: 'whoosh', at: 0, dur: 0.7, from: 1800, to: 300, peak: 0.06 },
        { type: 'pop', at: 0.62, freq: 620 + rng() * 120, peak: 0.12 },
        note('marimba', k(0), 0.66, 0.3, 0.34, rng), note('kalimba', k(2), 0.76, 0.3, 0.28, rng),
      ];
    case 'tunnel':
      return [
        { type: 'glide', at: 0, dur: 0.4, from: 260, to: 120, peak: 0.07, wave: 'sine' },
        // The thud is below what a phone speaker plays: a wooden knock and a click carry it there.
        { type: 'pop', at: 0, freq: 760, peak: 0.12 }, { type: 'pop', at: 0.01, freq: 1150, peak: 0.08 },
        note('tick', 0, 0, 0.04, 0.45, rng),
        note('marimba', k(0, -2), 0.02, 0.25, 0.4, rng), note('marimba', k(2, -2), 0.16, 0.25, 0.3, rng),
      ];
    case 'bridge':
      // Two wooden planks: "tok-tok" with slightly different pitches.
      return [note('tick', 0, 0, 0.04, 0.4, rng), note('marimba', k(1, -1), 0, 0.1, 0.3, rng), note('marimba', k(3, -1), 0.07, 0.1, 0.26, rng)];
    case 'tick':
      // The answer to a touch that does nothing else: shorter and softer than a button.
      return [note('marimba', k(5), 0, 0.04, 0.14, rng), note('tick', 0, 0, 0.02, 0.14, rng)];
    default:
      return [];
  }
}
