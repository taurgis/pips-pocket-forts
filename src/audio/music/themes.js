// Theme catalogue for the procedural score. Pure, frozen data.
//
// Every theme fixes a key, harmony + melody scales, tempo (all 84–116 BPM) and
// rhythm-section patterns on a 16-step bar grid. Nothing here is scary: only
// major, lydian, mixolydian and dorian harmony with pentatonic or diatonic
// melodies.
//
// Two kinds of theme. Most are made up as they play, from chord progressions
// (0-based degrees of the 7-note harmony scale) and the pool of instruments the
// composer may swap between phrases. The start screen, the meadow and the snow
// islands have a written tune (tunes.js) and a fixed band (song.js).

import { TUNES } from './tunes.js';

const deepFreeze = (value) => {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
};

// Shared rhythm-section vocabulary (steps on a 16-step bar).
const BASS = {
  steady: [{ step: 0, kind: 'root' }, { step: 8, kind: 'fifth' }],
  bounce: [{ step: 0, kind: 'root' }, { step: 6, kind: 'root' }, { step: 8, kind: 'fifth' }, { step: 14, kind: 'oct' }],
  walk: [{ step: 0, kind: 'root' }, { step: 4, kind: 'fifth' }, { step: 8, kind: 'root' }, { step: 12, kind: 'oct' }],
  sway: [{ step: 0, kind: 'root' }, { step: 10, kind: 'fifth' }],
};
const PERC = {
  gentle: { kick: [0, 8], shaker: [4, 12], tick: [] },
  pulse: { kick: [0, 8], shaker: [2, 6, 10, 14], tick: [4, 12] },
  skip: { kick: [0, 6, 8], shaker: [4, 12, 14], tick: [10] },
  drive: { kick: [0, 4, 8, 12], shaker: [2, 6, 10, 14], tick: [3, 11] },
  shuffle: { kick: [0, 10], shaker: [2, 6, 10, 14], tick: [4, 8, 12] },
};
const ARPS = {
  up: [0, 1, 2, 3, 2, 1, 2, 1],
  rock: [0, 2, 1, 2, 0, 2, 1, 2],
  wide: [0, 2, 3, 2, 4, 2, 3, 2],
  sparkle: [0, 1, 2, 4, 3, 2, 1, 2],
  lull: [0, 2, 1, 2, 0, 1, 2, 1],
};

const MAJOR_PROGS = [[0, 4, 5, 3], [0, 5, 3, 4], [0, 3, 0, 4], [5, 3, 0, 4], [0, 2, 3, 4]];
const LYDIAN_PROGS = [[0, 1, 5, 4], [0, 4, 1, 0], [0, 5, 1, 4], [0, 1, 4, 5]];
const MIXO_PROGS = [[0, 6, 3, 0], [0, 6, 0, 3], [0, 3, 6, 3], [0, 4, 6, 3]];
const DORIAN_PROGS = [[0, 3, 0, 6], [0, 6, 3, 0], [0, 2, 6, 3], [0, 3, 6, 2]];

const make = (theme) => ({
  swing: 0, reverb: 0.3, leadOctave: 12, cadence: 4, ...theme,
});

/**
 * A theme with a written tune. `band` says which instrument does what; `low` is
 * the weight of the bass; `level` turns the whole theme up or down. `harmony` is major for the chords of the tune;
 * `melody` stays pentatonic, which the sound effects are pitched from.
 */
const song = (id, { band, reverb, perc, level = 1 }) => {
  const { tonic, bpm, beats, chords, tune } = TUNES[id];
  return make({ id, tonic, bpm, harmony: 'major', melody: 'pentatonic', reverb, perc, level, swing: (band.swing ?? 0) * 2, song: { beats, chords, tune, band } });
};

export const THEMES = deepFreeze({
  // The start screen: the same tune as in Pip's Wind-Ups.
  menu: song('menu', {
    reverb: 0.38, level: 1.408, perc: [PERC.gentle, PERC.pulse],
    band: { lead: 'kalimba', lead2: 'marimba', keys: 'felt', arp: 'marimba', counter: 'clarinet', top: 'celesta', swing: 0.04, low: 0.68 },
  }),
  meadow: song('meadow', {
    reverb: 0.3, perc: [PERC.pulse, PERC.skip], level: 1.585,
    band: { lead: 'marimba', lead2: 'clarinet', keys: 'pizz', arp: 'kalimba', counter: 'felt', top: 'celesta', low: 0.62 },
  }),
  beach: make({
    id: 'beach', level: 1.161, tonic: 65, harmony: 'lydian', melody: 'pentatonic', bpm: 100, swing: 0.14,
    progressions: LYDIAN_PROGS, leads: ['pluck', 'marimba', 'flute'], arps: ['pluck', 'kalimba'],
    arpPatterns: [ARPS.rock, ARPS.up, ARPS.sparkle], bass: [BASS.sway, BASS.bounce], perc: [PERC.shuffle, PERC.pulse],
  }),
  forest: make({
    id: 'forest', level: 1.17, tonic: 69, harmony: 'dorian', melody: 'pentatonic', bpm: 94,
    progressions: DORIAN_PROGS, leads: ['flute', 'kalimba', 'marimba'], arps: ['kalimba', 'pluck'],
    arpPatterns: [ARPS.lull, ARPS.up, ARPS.rock], bass: [BASS.steady, BASS.sway], perc: [PERC.gentle, PERC.skip],
  }),
  snow: song('snow', {
    reverb: 0.42, perc: [PERC.gentle, PERC.pulse], level: 1.212,
    band: { lead: 'celesta', lead2: 'felt', keys: 'pad', arp: 'kalimba', counter: 'clarinet', top: 'celesta', low: 0.55 },
  }),
  night: make({
    id: 'night', level: 1.356, tonic: 62, harmony: 'dorian', melody: 'pentatonic', bpm: 84, reverb: 0.46, cadence: 3,
    progressions: DORIAN_PROGS, leads: ['kalimba', 'bell', 'flute'], arps: ['kalimba', 'pluck'],
    arpPatterns: [ARPS.lull, ARPS.sparkle], bass: [BASS.sway, BASS.steady], perc: [PERC.gentle],
  }),
  desert: make({
    id: 'desert', level: 1.162, tonic: 60, harmony: 'mixolydian', melody: 'pentatonic', bpm: 100, swing: 0.08,
    progressions: MIXO_PROGS, leads: ['marimba', 'pluck', 'flute'], arps: ['pluck', 'marimba'],
    arpPatterns: [ARPS.rock, ARPS.wide, ARPS.up], bass: [BASS.bounce, BASS.walk], perc: [PERC.skip, PERC.shuffle],
  }),
  volcano: make({
    id: 'volcano', level: 1.158, tonic: 62, harmony: 'dorian', melody: 'pentatonic', bpm: 112,
    progressions: DORIAN_PROGS, leads: ['marimba', 'pluck', 'bell'], arps: ['marimba', 'pluck'],
    arpPatterns: [ARPS.rock, ARPS.up, ARPS.wide], bass: [BASS.walk, BASS.bounce], perc: [PERC.drive, PERC.skip],
  }),
  crystal: make({
    id: 'crystal', level: 1.389, tonic: 66, harmony: 'lydian', melody: 'pentatonic', bpm: 98, reverb: 0.42,
    progressions: LYDIAN_PROGS, leads: ['bell', 'kalimba', 'marimba'], arps: ['bell', 'kalimba'],
    arpPatterns: [ARPS.sparkle, ARPS.up, ARPS.wide], bass: [BASS.steady, BASS.sway], perc: [PERC.pulse, PERC.gentle],
  }),
  candy: make({
    id: 'candy', level: 1.076, tonic: 70, harmony: 'major', melody: 'pentatonic', bpm: 112, swing: 0.1,
    progressions: MAJOR_PROGS, leads: ['bell', 'pluck', 'marimba'], arps: ['pluck', 'bell'],
    arpPatterns: [ARPS.rock, ARPS.sparkle, ARPS.up], bass: [BASS.bounce, BASS.steady], perc: [PERC.skip, PERC.pulse],
  }),
  victory: make({
    id: 'victory', level: 1.18, tonic: 60, harmony: 'major', melody: 'pentatonic', bpm: 108, reverb: 0.4,
    progressions: [[0, 3, 4, 0], [0, 5, 3, 4]], leads: ['bell', 'marimba', 'kalimba'], arps: ['pluck', 'bell'],
    arpPatterns: [ARPS.sparkle, ARPS.up], bass: [BASS.bounce, BASS.walk], perc: [PERC.pulse, PERC.skip],
  }),
});

export const THEME_IDS = Object.freeze(Object.keys(THEMES));
/** Themes used for levels (menu and victory are driven by mood instead). */
export const LEVEL_THEME_IDS = Object.freeze(THEME_IDS.filter((id) => id !== 'menu' && id !== 'victory'));

const BIOME_THEME = Object.freeze({
  meadow: 'meadow', sunrise: 'meadow', rain: 'forest', winter: 'snow', night: 'night', neon: 'crystal',
  boss: 'volcano', candy: 'candy', forest: 'forest', desert: 'desert', coast: 'beach', crystal: 'crystal',
});

/** Score theme for a biome id (unknown ids get the friendly meadow theme). */
export const themeForBiome = (biomeId) => BIOME_THEME[biomeId] || 'meadow';
