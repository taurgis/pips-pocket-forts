// Data-driven toy-island campaign — 120 graphs with normalized (0..1) coordinates.
// Owners: player (turquoise), neutral (sage), enemy (coral), enemy2 (berry), enemy3 (sunny).
// aiCadence is the base AI decision interval; the adaptive director changes decision quality,
// never troop counts or combat rules. Early maps are zero-loss child tested; later maps support
// rush, defensive, careful, and slow child-like strategies. Verify with tools/verify-levels.mjs.
// UI names are localized in src/locales/; these English names are the data fallback.
//
// The shipped LEVELS array merges two sources:
//   - ids 1..40: the original hand-tuned graphs below (ORIGINAL_LEVELS). Their towers,
//     links, aiCadence, troops and names are preserved verbatim; deterministic campaign
//     metadata (chapter, variant, family, aiStyle, difficulty) is added at module load.
//   - ids 41..120: EXTRA_LEVELS from src/levels/generated-levels.js (seeded generator, chapters 3..6).
//     Their metadata is preserved and only `difficulty` is added from the same band table.
// Every level carries { id, name, aiCadence, chapter, variant, family, aiStyle,
// difficulty, towers, links }. Chapters group ids into six blocks of 20
// (chapter = ceil(id / 20), variant = position within the chapter, 1..20).
// Biome is deliberately NOT pinned on level data: src/render/biomes/biome-variants.js already
// maps every id to a deterministic theme ((id - 1) % BIOME_IDS.length).
import {
  generateExtraLevels,
  DEFAULT_SEED,
  EXTRA_FAMILIES,
  EXTRA_AI_STYLES,
} from './extra-generator.js';
import { generateMasterLevels, MASTER_DEFAULT_SEED } from './master-generator.js';
import { withEarlyChallenge } from './early-islands.js';

const RAW_ORIGINAL_LEVELS = [
  {
    id: 1,
    name: 'Sunny Start',
    aiCadence: 8,
    towers: [
      { id: 'p1', x: 0.15, y: 0.50, owner: 'player', troops: 40 },
      { id: 'n1', x: 0.42, y: 0.50, owner: 'neutral', troops: 2 },
      { id: 'n2', x: 0.68, y: 0.55, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.88, y: 0.40, owner: 'enemy', troops: 4 },
    ],
    links: [
      ['p1', 'n1'], ['n1', 'n2'], ['n2', 'e1'],
    ],
  },
  {
    id: 2,
    name: 'Crossroads Camp',
    aiCadence: 8,
    towers: [
      { id: 'p1', x: 0.20, y: 0.80, owner: 'player', troops: 46 },
      { id: 'n1', x: 0.50, y: 0.55, owner: 'neutral', troops: 3 },
      { id: 'n2', x: 0.80, y: 0.70, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.35, y: 0.30, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.75, y: 0.20, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n2'], ['n1', 'n3'], ['n2', 'e1'],
    ],
  },
  {
    id: 3,
    name: 'Pincer Cove',
    aiCadence: 14,
    towers: [
      { id: 'p1', x: 0.15, y: 0.50, owner: 'player', troops: 56 },
      { id: 'n1', x: 0.42, y: 0.72, owner: 'neutral', troops: 3 },
      { id: 'n2', x: 0.42, y: 0.28, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.80, y: 0.50, owner: 'enemy', troops: 2 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n2'], ['n1', 'e1'], ['n2', 'e1'],
    ],
  },
  {
    id: 4,
    name: 'Four Corners',
    aiCadence: 11,
    towers: [
      { id: 'p1', x: 0.20, y: 0.80, owner: 'player', troops: 43 },
      { id: 'n1', x: 0.47, y: 0.60, owner: 'neutral', troops: 3 },
      { id: 'n2', x: 0.76, y: 0.70, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.50, y: 0.35, owner: 'neutral', troops: 3 },
      { id: 'n4', x: 0.80, y: 0.42, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.85, y: 0.14, owner: 'enemy', troops: 12 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n2'], ['n1', 'n3'], ['n2', 'n4'],
      ['n3', 'n4'], ['n3', 'e1'],
    ],
  },
  {
    id: 5,
    name: 'Two Fronts',
    aiCadence: 12,
    towers: [
      { id: 'p1', x: 0.50, y: 0.86, owner: 'player', troops: 44 },
      { id: 'n1', x: 0.28, y: 0.60, owner: 'neutral', troops: 3 },
      { id: 'n2', x: 0.72, y: 0.60, owner: 'neutral', troops: 3 },
      { id: 'n3', x: 0.14, y: 0.34, owner: 'neutral', troops: 4 },
      { id: 'n4', x: 0.86, y: 0.34, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.50, y: 0.16, owner: 'enemy', troops: 14 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n3'], ['n2', 'n4'], ['n2', 'e1'],
      ['n1', 'e1'],
    ],
  },
  {
    id: 6,
    name: 'Webble Wood',
    aiCadence: 10,
    towers: [
      { id: 'p1', x: 0.14, y: 0.76, owner: 'player', troops: 48 },
      { id: 'n1', x: 0.40, y: 0.56, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.70, y: 0.72, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.30, y: 0.30, owner: 'neutral', troops: 3 },
      { id: 'n4', x: 0.60, y: 0.40, owner: 'neutral', troops: 5 },
      { id: 'n5', x: 0.86, y: 0.46, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.80, y: 0.14, owner: 'enemy', troops: 12 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n3'], ['n1', 'n4'], ['n2', 'n5'],
      ['n4', 'n5'], ['n4', 'e1'],
    ],
  },
  {
    id: 7,
    name: 'Tower Town',
    aiCadence: 5,
    towers: [
      { id: 'p1', x: 0.18, y: 0.82, owner: 'player', troops: 40 },
      { id: 'p2', x: 0.44, y: 0.92, owner: 'player', troops: 16 },
      { id: 'n1', x: 0.45, y: 0.58, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.74, y: 0.70, owner: 'neutral', troops: 5 },
      { id: 'n3', x: 0.62, y: 0.38, owner: 'neutral', troops: 5 },
      { id: 'n4', x: 0.30, y: 0.32, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.84, y: 0.22, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'p2'], ['p2', 'n1'], ['n1', 'n3'], ['n3', 'n4'], ['n1', 'n4'],
      ['n2', 'e1'], ['n3', 'e1'],
    ],
  },
  {
    id: 8,
    name: 'Giggle Gap',
    aiCadence: 11,
    towers: [
      { id: 'p1', x: 0.12, y: 0.50, owner: 'player', troops: 80 },
      { id: 'n1', x: 0.32, y: 0.74, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.32, y: 0.26, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.55, y: 0.55, owner: 'neutral', troops: 4 },
      { id: 'n4', x: 0.58, y: 0.18, owner: 'neutral', troops: 3 },
      { id: 'n5', x: 0.78, y: 0.62, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.88, y: 0.30, owner: 'enemy', troops: 4 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n3'], ['n2', 'n3'], ['n2', 'n4'],
      ['n3', 'n5'], ['n4', 'n5'], ['n5', 'e1'], ['n4', 'e1'],
    ],
  },
  {
    id: 9,
    name: 'Acorn Alley',
    aiCadence: 12,
    towers: [
      { id: 'p1', x: 0.16, y: 0.80, owner: 'player', troops: 48 },
      { id: 'n1', x: 0.42, y: 0.62, owner: 'neutral', troops: 3 },
      { id: 'n2', x: 0.72, y: 0.78, owner: 'neutral', troops: 3 },
      { id: 'n3', x: 0.30, y: 0.36, owner: 'neutral', troops: 2 },
      { id: 'n4', x: 0.60, y: 0.42, owner: 'neutral', troops: 3 },
      { id: 'n5', x: 0.86, y: 0.50, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.82, y: 0.16, owner: 'enemy', troops: 16 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n3'], ['n1', 'n4'], ['n2', 'n5'],
      ['n3', 'n4'], ['n4', 'n5'], ['n5', 'e1'],
    ],
  },
  {
    id: 10,
    name: 'The Big Push',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.14, y: 0.84, owner: 'player', troops: 50 },
      { id: 'p2', x: 0.42, y: 0.93, owner: 'player', troops: 18 },
      { id: 'n1', x: 0.44, y: 0.62, owner: 'neutral', troops: 5 },
      { id: 'n2', x: 0.74, y: 0.74, owner: 'neutral', troops: 6 },
      { id: 'n3', x: 0.28, y: 0.36, owner: 'neutral', troops: 4 },
      { id: 'n4', x: 0.62, y: 0.42, owner: 'neutral', troops: 5 },
      { id: 'n5', x: 0.86, y: 0.52, owner: 'neutral', troops: 5 },
      { id: 'e1', x: 0.80, y: 0.16, owner: 'enemy', troops: 6 }, // mini-boss
    ],
    links: [
      ['p1', 'p2'], ['p1', 'n1'], ['p2', 'n2'], ['n1', 'n3'], ['n1', 'n4'],
      ['n2', 'n5'], ['n4', 'n5'], ['n4', 'e1'], ['n5', 'e1'],
    ],
  },
  {
    id: 11,
    name: 'Bramble Bridge',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.15, y: 0.50, owner: 'player', troops: 46 },
      { id: 'n1', x: 0.38, y: 0.62, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.38, y: 0.38, owner: 'neutral', troops: 4 },
      { id: 'b1', x: 0.60, y: 0.50, owner: 'neutral', troops: 6 }, // the chokepoint
      { id: 'e1', x: 0.85, y: 0.50, owner: 'enemy', troops: 4 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n2'], ['n1', 'b1'], ['n2', 'b1'], ['b1', 'e1'],
    ],
  },
  {
    id: 12,
    name: 'Ring-a-Ding Road',
    aiCadence: 5,
    towers: [
      { id: 'p1', x: 0.10, y: 0.90, owner: 'player', troops: 47 },
      { id: 'r1', x: 0.50, y: 0.24, owner: 'neutral', troops: 2 },
      { id: 'r2', x: 0.76, y: 0.38, owner: 'neutral', troops: 2 },
      { id: 'r3', x: 0.76, y: 0.62, owner: 'neutral', troops: 2 },
      { id: 'r4', x: 0.50, y: 0.76, owner: 'neutral', troops: 2 },
      { id: 'r5', x: 0.24, y: 0.62, owner: 'neutral', troops: 2 },
      { id: 'r6', x: 0.24, y: 0.38, owner: 'neutral', troops: 2 },
      { id: 'e1', x: 0.50, y: 0.50, owner: 'enemy', troops: 18 }, // fort in the middle of the ring
    ],
    links: [
      ['p1', 'r4'], ['r1', 'r2'], ['r2', 'r3'], ['r3', 'r4'], ['r4', 'r5'],
      ['r5', 'r6'], ['r6', 'r1'], ['e1', 'r1'], ['e1', 'r3'], ['e1', 'r5'],
    ],
  },
  {
    id: 13,
    name: 'Starlight Star',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.50, y: 0.90, owner: 'player', troops: 44 },
      { id: 'hub', x: 0.50, y: 0.52, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.50, y: 0.10, owner: 'enemy', troops: 6 },
      { id: 'nE', x: 0.88, y: 0.50, owner: 'neutral', troops: 4 },
      { id: 'nW', x: 0.12, y: 0.50, owner: 'neutral', troops: 4 },
    ],
    links: [
      ['p1', 'hub'], ['hub', 'nE'], ['hub', 'nW'], ['nE', 'e1'], ['nW', 'e1'],
    ],
  },
  {
    id: 14,
    name: 'Twin Towers',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.16, y: 0.50, owner: 'player', troops: 46 },
      { id: 'n1', x: 0.40, y: 0.66, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.40, y: 0.34, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.78, y: 0.72, owner: 'enemy', troops: 8 },   // red
      { id: 'e2', x: 0.78, y: 0.28, owner: 'enemy2', troops: 8 },  // green
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'e1'], ['n2', 'e2'], ['n2', 'e1'],
    ],
  },
  {
    id: 15,
    name: 'Fortress Fun',
    aiCadence: 7,
    towers: [
      { id: 'p1', x: 0.14, y: 0.78, owner: 'player', troops: 48 },
      { id: 'p2', x: 0.34, y: 0.92, owner: 'player', troops: 16 },
      { id: 'n1', x: 0.42, y: 0.60, owner: 'neutral', troops: 5 },
      { id: 'n2', x: 0.66, y: 0.66, owner: 'neutral', troops: 5 },
      { id: 'n3', x: 0.36, y: 0.34, owner: 'neutral', troops: 4 },
      { id: 'n4', x: 0.60, y: 0.40, owner: 'neutral', troops: 5 },
      { id: 'e1', x: 0.84, y: 0.24, owner: 'enemy2', troops: 24 }, // green mini-boss
    ],
    links: [
      ['p1', 'p2'], ['p2', 'n1'], ['p1', 'n3'], ['n1', 'n2'], ['n1', 'n4'],
      ['n3', 'n4'], ['n2', 'n4'], ['n2', 'e1'],
    ],
  },
  {
    id: 16,
    name: 'Double Bridge',
    aiCadence: 3,
    towers: [
      { id: 'p1', x: 0.12, y: 0.50, owner: 'player', troops: 48 },
      { id: 'b1', x: 0.38, y: 0.66, owner: 'neutral', troops: 5 },
      { id: 'b2', x: 0.38, y: 0.34, owner: 'neutral', troops: 5 },
      { id: 'm1', x: 0.62, y: 0.50, owner: 'neutral', troops: 6 },
      { id: 'e1', x: 0.88, y: 0.50, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'b1'], ['p1', 'b2'], ['b1', 'b2'], ['b1', 'm1'], ['b2', 'm1'], ['m1', 'e1'],
    ],
  },
  {
    id: 17,
    name: 'Snail Spiral',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.08, y: 0.88, owner: 'player', troops: 56 },
      { id: 'n1', x: 0.34, y: 0.90, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.60, y: 0.84, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.84, y: 0.70, owner: 'neutral', troops: 4 },
      { id: 'n4', x: 0.88, y: 0.42, owner: 'neutral', troops: 5 },
      { id: 'n5', x: 0.70, y: 0.20, owner: 'neutral', troops: 4 },
      { id: 'n6', x: 0.40, y: 0.24, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.16, y: 0.48, owner: 'enemy', troops: 2 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'e1'], ['n1', 'n2'], ['n2', 'n3'], ['n3', 'n4'], ['n4', 'n5'],
      ['n5', 'n6'], ['n6', 'e1'],
    ],
  },
  {
    id: 18,
    name: 'Three Color Picnic',
    aiCadence: 14,
    towers: [
      { id: 'p1', x: 0.14, y: 0.50, owner: 'player', troops: 77 },
      { id: 'n1', x: 0.38, y: 0.68, owner: 'neutral', troops: 2 },
      { id: 'n2', x: 0.38, y: 0.32, owner: 'neutral', troops: 2 },
      { id: 'e1', x: 0.82, y: 0.78, owner: 'enemy', troops: 8 },   // red
      { id: 'e2', x: 0.84, y: 0.50, owner: 'enemy2', troops: 8 },  // green
      { id: 'e3', x: 0.82, y: 0.22, owner: 'enemy3', troops: 8 },  // yellow
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n2'], ['n1', 'e1'], ['n2', 'e3'],
      ['e1', 'e2'], ['e2', 'e3'],
    ],
  },
  {
    id: 19,
    name: 'Mega Web',
    aiCadence: 5,
    towers: [
      { id: 'p1', x: 0.12, y: 0.50, owner: 'player', troops: 58 },
      { id: 'n1', x: 0.30, y: 0.75, owner: 'neutral', troops: 2 },
      { id: 'n2', x: 0.30, y: 0.25, owner: 'neutral', troops: 2 },
      { id: 'n3', x: 0.52, y: 0.55, owner: 'neutral', troops: 3 },
      { id: 'n4', x: 0.54, y: 0.30, owner: 'neutral', troops: 2 },
      { id: 'n5', x: 0.70, y: 0.76, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.88, y: 0.20, owner: 'enemy', troops: 2 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n3'], ['n2', 'n4'], ['n3', 'n4'],
      ['n3', 'n5'], ['n4', 'e1'],
    ],
  },
  {
    id: 20,
    name: 'The Big Challenge',
    aiCadence: 5,
    towers: [
      { id: 'p1', x: 0.12, y: 0.80, owner: 'player', troops: 56 },
      { id: 'p2', x: 0.36, y: 0.94, owner: 'player', troops: 22 },
      { id: 'n1', x: 0.42, y: 0.60, owner: 'neutral', troops: 5 },
      { id: 'n2', x: 0.68, y: 0.72, owner: 'neutral', troops: 6 },
      { id: 'n3', x: 0.30, y: 0.34, owner: 'neutral', troops: 5 },
      { id: 'n4', x: 0.58, y: 0.40, owner: 'neutral', troops: 5 },
      { id: 'n5', x: 0.82, y: 0.50, owner: 'neutral', troops: 6 },
      { id: 'e1', x: 0.84, y: 0.18, owner: 'enemy', troops: 26 },   // red boss
      { id: 'e2', x: 0.60, y: 0.14, owner: 'enemy2', troops: 6 },  // green escort
    ],
    links: [
      ['p1', 'p2'], ['p2', 'n1'], ['p1', 'n3'], ['n1', 'n2'], ['n1', 'n4'],
      ['n2', 'n5'], ['n4', 'n5'], ['n4', 'e2'], ['n5', 'e1'], ['n3', 'e2'],
    ],
  },
  {
    id: 21,
    name: 'Zigzag Zoom',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.1, y: 0.85, owner: 'player', troops: 50 },
      { id: 'n1', x: 0.32, y: 0.68, owner: 'neutral', troops: 2 },
      { id: 'n2', x: 0.54, y: 0.86, owner: 'neutral', troops: 2 },
      { id: 'n3', x: 0.76, y: 0.68, owner: 'neutral', troops: 2 },
      { id: 'e1', x: 0.9, y: 0.42, owner: 'enemy', troops: 2 },
    ],
    links: [
      ['p1', 'n1'],       ['p1', 'n2'],       ['n1', 'n2'],       ['n2', 'n3'],       ['n3', 'e1'],
    ],
  },
  {
    id: 22,
    name: 'Diamond Cove',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.5, y: 0.9, owner: 'player', troops: 50 },
      { id: 'nT', x: 0.5, y: 0.62, owner: 'neutral', troops: 4 },
      { id: 'nL', x: 0.22, y: 0.42, owner: 'neutral', troops: 4 },
      { id: 'nR', x: 0.78, y: 0.42, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.5, y: 0.14, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'nT'], ['nT', 'nL'], ['nT', 'nR'], ['nL', 'e1'], ['nR', 'e1'],
    ],
  },
  {
    id: 23,
    name: 'Crosswalk Crossing',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.5, y: 0.88, owner: 'player', troops: 50 },
      { id: 'hub', x: 0.5, y: 0.5, owner: 'neutral', troops: 5 },
      { id: 'nL', x: 0.16, y: 0.5, owner: 'neutral', troops: 4 },
      { id: 'nR', x: 0.84, y: 0.5, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.5, y: 0.14, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'hub'], ['p1', 'nR'], ['hub', 'nL'], ['hub', 'e1'], ['nL', 'e1'],
      ['nR', 'e1'],
    ],
  },
  {
    id: 24,
    name: 'Hourglass Hideaway',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.15, y: 0.8, owner: 'player', troops: 50 },
      { id: 'a', x: 0.38, y: 0.64, owner: 'neutral', troops: 2 },
      { id: 'b', x: 0.64, y: 0.64, owner: 'neutral', troops: 2 },
      { id: 'mid', x: 0.51, y: 0.42, owner: 'neutral', troops: 3 },
      { id: 'c', x: 0.38, y: 0.2, owner: 'neutral', troops: 2 },
      { id: 'd', x: 0.64, y: 0.2, owner: 'neutral', troops: 2 },
      { id: 'e1', x: 0.85, y: 0.42, owner: 'enemy', troops: 8 },
    ],
    links: [
      ['p1', 'a'], ['a', 'b'], ['b', 'mid'], ['mid', 'c'], ['mid', 'd'],
      ['d', 'e1'], ['b', 'e1'],
    ],
  },
  {
    id: 25,
    name: 'Twin Bridges',
    aiCadence: 6,
    towers: [
      { id: 'p1', x: 0.12, y: 0.5, owner: 'player', troops: 58 },
      { id: 'b1', x: 0.36, y: 0.7, owner: 'neutral', troops: 5 },
      { id: 'b2', x: 0.36, y: 0.3, owner: 'neutral', troops: 5 },
      { id: 'm1', x: 0.62, y: 0.7, owner: 'neutral', troops: 5 },
      { id: 'm2', x: 0.62, y: 0.3, owner: 'neutral', troops: 5 },
      { id: 'e1', x: 0.86, y: 0.5, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'b1'],       ['p1', 'b2'],       ['b1', 'b2'],       ['b1', 'm1'],       ['b2', 'm2'],       ['m1', 'm2'],       ['m1', 'e1'],       ['m2', 'e1'],
    ],
  },
  {
    id: 26,
    name: 'Color Carnival',
    aiCadence: 12,
    towers: [
      { id: 'p1', x: 0.15, y: 0.75, owner: 'player', troops: 50 },
      { id: 'n1', x: 0.4, y: 0.6, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.65, y: 0.75, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.4, y: 0.35, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.82, y: 0.45, owner: 'enemy2', troops: 16 },
    ],
    links: [
      ['p1', 'n1'], ['n1', 'n2'], ['n1', 'n3'], ['n2', 'e1'], ['n3', 'e1'],
      ['n2', 'n3'],
    ],
  },
  {
    id: 27,
    name: 'Big Ring',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.06, y: 0.93, owner: 'player', troops: 56 },
      { id: 'r1', x: 0.52, y: 0.86, owner: 'neutral', troops: 4 },
      { id: 'r2', x: 0.832, y: 0.68, owner: 'neutral', troops: 4 },
      { id: 'r3', x: 0.832, y: 0.32, owner: 'neutral', troops: 4 },
      { id: 'r4', x: 0.52, y: 0.14, owner: 'neutral', troops: 4 },
      { id: 'r5', x: 0.208, y: 0.32, owner: 'neutral', troops: 4 },
      { id: 'r6', x: 0.208, y: 0.68, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.52, y: 0.5, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'r6'], ['p1', 'r1'], ['r1', 'r2'], ['r2', 'r3'], ['r3', 'r4'],
      ['r4', 'r5'], ['r5', 'r6'], ['r1', 'e1'], ['r3', 'e1'], ['r5', 'e1'],
    ],
  },
  {
    id: 28,
    name: 'Star Power',
    aiCadence: 12,
    towers: [
      { id: 'p1', x: 0.5, y: 0.9, owner: 'player', troops: 52 },
      { id: 'hub', x: 0.5, y: 0.52, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.5, y: 0.14, owner: 'enemy', troops: 18 },
      { id: 'nE', x: 0.88, y: 0.5, owner: 'neutral', troops: 2 },
      { id: 'nW', x: 0.12, y: 0.5, owner: 'neutral', troops: 2 },
      { id: 'nNE', x: 0.8, y: 0.82, owner: 'neutral', troops: 2 },
    ],
    links: [
      ['p1', 'hub'], ['hub', 'nE'], ['hub', 'nW'], ['nW', 'e1'], ['nE', 'e1'],
      ['p1', 'nNE'],
    ],
  },
  {
    id: 29,
    name: 'Marmalade Maze',
    aiCadence: 8,
    towers: [
      { id: 'p1', x: 0.06, y: 0.92, owner: 'player', troops: 80 },
      { id: 'a', x: 0.28, y: 0.78, owner: 'neutral', troops: 4 },
      { id: 'b', x: 0.54, y: 0.78, owner: 'neutral', troops: 4 },
      { id: 'c', x: 0.8, y: 0.78, owner: 'neutral', troops: 4 },
      { id: 'd', x: 0.28, y: 0.48, owner: 'neutral', troops: 4 },
      { id: 'e', x: 0.54, y: 0.48, owner: 'neutral', troops: 4 },
      { id: 'f', x: 0.8, y: 0.48, owner: 'neutral', troops: 4 },
      { id: 'g', x: 0.28, y: 0.18, owner: 'neutral', troops: 4 },
      { id: 'h', x: 0.54, y: 0.18, owner: 'neutral', troops: 5 },
      { id: 'e1', x: 0.8, y: 0.18, owner: 'enemy', troops: 3 },
    ],
    links: [
      ['p1', 'a'], ['a', 'b'], ['b', 'c'], ['a', 'd'], ['c', 'f'],
      ['b', 'e'], ['e', 'f'], ['d', 'g'], ['g', 'h'], ['f', 'e1'],
      ['h', 'e1'], ['e', 'e1'],
    ],
  },
  {
    id: 30,
    name: 'Bumblebee Gate',
    aiCadence: 11,
    towers: [
      { id: 'p1', x: 0.12, y: 0.5, owner: 'player', troops: 54 },
      { id: 'n1', x: 0.34, y: 0.64, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.34, y: 0.36, owner: 'neutral', troops: 4 },
      { id: 'gate', x: 0.56, y: 0.5, owner: 'neutral', troops: 8 },
      { id: 'e1', x: 0.84, y: 0.5, owner: 'enemy', troops: 26 },
    ],
    links: [
      ['p1', 'n1'],       ['p1', 'n2'],       ['n1', 'n2'],       ['n1', 'gate'],       ['n2', 'gate'],       ['gate', 'e1'],
    ],
  },
  {
    id: 31,
    name: 'Four Color Fiesta',
    aiCadence: 12,
    towers: [
      { id: 'p1', x: 0.12, y: 0.5, owner: 'player', troops: 77 },
      { id: 'n1', x: 0.36, y: 0.7, owner: 'neutral', troops: 6 },
      { id: 'n2', x: 0.36, y: 0.3, owner: 'neutral', troops: 6 },
      { id: 'e1', x: 0.78, y: 0.8, owner: 'enemy', troops: 6 },
      { id: 'e2', x: 0.88, y: 0.52, owner: 'enemy2', troops: 6 },
      { id: 'e3', x: 0.78, y: 0.22, owner: 'enemy3', troops: 6 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'e1'], ['n1', 'e2'], ['n2', 'e2'],
      ['n2', 'e3'],
    ],
  },
  {
    id: 32,
    name: 'Silly Snake',
    aiCadence: 10,
    towers: [
      { id: 'p1', x: 0.06, y: 0.9, owner: 'player', troops: 70 },
      { id: 's1', x: 0.32, y: 0.92, owner: 'neutral', troops: 2 },
      { id: 's2', x: 0.56, y: 0.82, owner: 'neutral', troops: 2 },
      { id: 's3', x: 0.8, y: 0.9, owner: 'neutral', troops: 2 },
      { id: 's4', x: 0.9, y: 0.66, owner: 'neutral', troops: 2 },
      { id: 'e1', x: 0.64, y: 0.12, owner: 'enemy', troops: 2 },
    ],
    links: [
      ['p1', 's1'], ['s1', 's2'], ['s2', 's3'], ['s3', 's4'], ['s4', 'e1'],
      ['s2', 's4'],
    ],
  },
  {
    id: 33,
    name: 'Funnel Forest',
    aiCadence: 6,
    towers: [
      { id: 'p1', x: 0.08, y: 0.68, owner: 'player', troops: 70 },
      { id: 'n0', x: 0.1, y: 0.4, owner: 'neutral', troops: 4 },
      { id: 'n1', x: 0.32, y: 0.56, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.56, y: 0.44, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.78, y: 0.58, owner: 'neutral', troops: 5 },
      { id: 'e1', x: 0.92, y: 0.8, owner: 'enemy', troops: 6 },
    ],
    links: [
      ['p1', 'n0'],       ['p1', 'n1'],       ['n0', 'n1'],       ['n0', 'n2'],       ['n1', 'n2'],       ['n2', 'n3'],       ['n3', 'e1'],
    ],
  },
  {
    id: 34,
    name: 'Island Hop',
    aiCadence: 6,
    towers: [
      { id: 'p1', x: 0.06, y: 0.66, owner: 'player', troops: 68 },
      { id: 'a', x: 0.28, y: 0.84, owner: 'neutral', troops: 2 },
      { id: 'b', x: 0.28, y: 0.54, owner: 'neutral', troops: 2 },
      { id: 'm', x: 0.5, y: 0.69, owner: 'neutral', troops: 3 },
      { id: 'c', x: 0.7, y: 0.84, owner: 'neutral', troops: 2 },
      { id: 'd', x: 0.72, y: 0.54, owner: 'neutral', troops: 2 },
      { id: 'e1', x: 0.93, y: 0.7, owner: 'enemy', troops: 2 },
    ],
    links: [
      ['p1', 'a'], ['p1', 'b'], ['a', 'm'], ['b', 'm'], ['m', 'c'],
      ['c', 'd'], ['c', 'e1'], ['d', 'e1'],
    ],
  },
  {
    id: 35,
    name: 'Crown Castle',
    aiCadence: 4,
    towers: [
      { id: 'p1', x: 0.08, y: 0.9, owner: 'player', troops: 57 },
      { id: 'c1', x: 0.5, y: 0.79, owner: 'neutral', troops: 4 },
      { id: 'c2', x: 0.733, y: 0.693, owner: 'neutral', troops: 4 },
      { id: 'c3', x: 0.83, y: 0.46, owner: 'neutral', troops: 4 },
      { id: 'c4', x: 0.733, y: 0.227, owner: 'neutral', troops: 4 },
      { id: 'c5', x: 0.5, y: 0.13, owner: 'neutral', troops: 4 },
      { id: 'c6', x: 0.267, y: 0.227, owner: 'neutral', troops: 4 },
      { id: 'c7', x: 0.17, y: 0.46, owner: 'neutral', troops: 4 },
      { id: 'c8', x: 0.267, y: 0.693, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.5, y: 0.46, owner: 'enemy', troops: 4 },
    ],
    links: [
      ['p1', 'c7'],       ['p1', 'c8'],       ['c1', 'c2'],       ['c2', 'c3'],       ['c3', 'c4'],       ['c4', 'c5'],       ['c5', 'c6'],       ['c6', 'c7'],       ['c7', 'c8'],       ['c8', 'c1'],       ['c1', 'e1'],       ['c3', 'e1'],       ['c6', 'e1'],
    ],
  },
  {
    id: 36,
    name: 'Double Star',
    aiCadence: 7,
    towers: [
      { id: 'p1', x: 0.06, y: 0.88, owner: 'player', troops: 70 },
      { id: 'hubA', x: 0.3, y: 0.55, owner: 'neutral', troops: 5 },
      { id: 'hubB', x: 0.72, y: 0.45, owner: 'neutral', troops: 5 },
      { id: 'n1', x: 0.32, y: 0.86, owner: 'neutral', troops: 4 },
      { id: 'n2', x: 0.55, y: 0.75, owner: 'neutral', troops: 4 },
      { id: 'n3', x: 0.9, y: 0.7, owner: 'neutral', troops: 4 },
      { id: 'n4', x: 0.52, y: 0.22, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.9, y: 0.2, owner: 'enemy2', troops: 4 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'hubA'], ['hubA', 'n2'], ['hubA', 'hubB'], ['hubB', 'n3'],
      ['hubB', 'e1'], ['n3', 'e1'], ['n4', 'e1'],
    ],
  },
  {
    id: 37,
    name: 'Lollipop Labyrinth',
    aiCadence: 9,
    towers: [
      { id: 'p1', x: 0.06, y: 0.9, owner: 'player', troops: 82 },
      { id: 'a', x: 0.28, y: 0.76, owner: 'neutral', troops: 4 },
      { id: 'b', x: 0.54, y: 0.76, owner: 'neutral', troops: 4 },
      { id: 'c', x: 0.8, y: 0.76, owner: 'neutral', troops: 4 },
      { id: 'd', x: 0.28, y: 0.44, owner: 'neutral', troops: 4 },
      { id: 'e', x: 0.54, y: 0.44, owner: 'neutral', troops: 4 },
      { id: 'f', x: 0.8, y: 0.44, owner: 'neutral', troops: 4 },
      { id: 'g', x: 0.28, y: 0.14, owner: 'neutral', troops: 4 },
      { id: 'h', x: 0.54, y: 0.14, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.8, y: 0.14, owner: 'enemy', troops: 4 },
    ],
    links: [
      ['p1', 'a'], ['a', 'b'], ['b', 'c'], ['a', 'd'], ['c', 'f'],
      ['b', 'e'], ['e', 'f'], ['d', 'g'], ['e', 'h'], ['g', 'h'],
      ['f', 'e1'], ['h', 'e1'],
    ],
  },
  {
    id: 38,
    name: 'Triple Trouble',
    aiCadence: 5,
    towers: [
      { id: 'p1', x: 0.14, y: 0.5, owner: 'player', troops: 76 },
      { id: 'n1', x: 0.38, y: 0.66, owner: 'neutral', troops: 2 },
      { id: 'n2', x: 0.38, y: 0.34, owner: 'neutral', troops: 2 },
      { id: 'e1', x: 0.8, y: 0.76, owner: 'enemy', troops: 2 },
      { id: 'e2', x: 0.86, y: 0.5, owner: 'enemy2', troops: 6 },
      { id: 'e3', x: 0.8, y: 0.24, owner: 'enemy3', troops: 2 },
    ],
    links: [
      ['p1', 'n1'], ['p1', 'n2'], ['n1', 'n2'], ['n1', 'e1'], ['n2', 'e3'],
      ['e1', 'e2'], ['e2', 'e3'],
    ],
  },
  {
    id: 39,
    name: 'Mega Ring',
    aiCadence: 11,
    towers: [
      { id: 'p1', x: 0.05, y: 0.93, owner: 'player', troops: 58 },
      { id: 'r1', x: 0.52, y: 0.86, owner: 'neutral', troops: 4 },
      { id: 'r2', x: 0.7888, y: 0.7488, owner: 'neutral', troops: 4 },
      { id: 'r3', x: 0.9, y: 0.48, owner: 'neutral', troops: 4 },
      { id: 'r4', x: 0.7888, y: 0.2112, owner: 'neutral', troops: 4 },
      { id: 'r5', x: 0.52, y: 0.1, owner: 'neutral', troops: 4 },
      { id: 'r6', x: 0.2512, y: 0.2112, owner: 'neutral', troops: 4 },
      { id: 'r7', x: 0.14, y: 0.48, owner: 'neutral', troops: 4 },
      { id: 'r8', x: 0.2512, y: 0.7088, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 0.52, y: 0.48, owner: 'enemy', troops: 24 },
    ],
    links: [
      ['p1', 'r8'], ['r1', 'r2'], ['r2', 'r3'], ['r3', 'r4'], ['r4', 'r5'],
      ['r5', 'r6'], ['r6', 'r7'], ['r7', 'r8'], ['r8', 'r1'], ['r1', 'e1'],
      ['r3', 'e1'],
    ],
  },
  {
    id: 40,
    name: 'The Grand Picnic',
    aiCadence: 8,
    towers: [
      { id: 'p1', x: 0.1, y: 0.8, owner: 'player', troops: 58 },
      { id: 'p2', x: 0.32, y: 0.94, owner: 'player', troops: 24 },
      { id: 'n1', x: 0.44, y: 0.62, owner: 'neutral', troops: 5 },
      { id: 'n2', x: 0.66, y: 0.76, owner: 'neutral', troops: 6 },
      { id: 'n3', x: 0.3, y: 0.36, owner: 'neutral', troops: 5 },
      { id: 'n4', x: 0.6, y: 0.42, owner: 'neutral', troops: 6 },
      { id: 'n5', x: 0.84, y: 0.56, owner: 'neutral', troops: 6 },
      { id: 'e1', x: 0.86, y: 0.18, owner: 'enemy', troops: 16 },
      { id: 'e2', x: 0.6, y: 0.16, owner: 'enemy2', troops: 2 },
    ],
    links: [
      ['p1', 'p2'], ['p1', 'n1'], ['p1', 'n3'], ['n1', 'n2'], ['n1', 'n4'],
      ['n2', 'n5'], ['n4', 'n5'], ['n4', 'e2'], ['n5', 'e1'], ['n3', 'e2'],
    ],
  },
];

// ---------------------------------------------------------------------------
// Campaign metadata: ten chapters of 20 levels (200 total), topology families,
// AI styles, and a nondecreasing 1..10 difficulty curve across ids 1..200.
// ---------------------------------------------------------------------------
export const CHAPTER_SIZE = 20;
export const CHAPTER_COUNT = 10;
export const LEVEL_COUNT = CHAPTER_SIZE * CHAPTER_COUNT;
export const DIFFICULTY_MAX = 10;
// The 12 topology families and 5 AI styles are shared with the extra-level
// generator so UI labels and tests use one source of truth.
export const FAMILIES = EXTRA_FAMILIES;
export const AI_STYLES = EXTRA_AI_STYLES;

export function chapterOf(id) { return Math.ceil(id / CHAPTER_SIZE); }
export function variantOf(id) { return ((id - 1) % CHAPTER_SIZE) + 1; }

// Difficulty bands per chapter, indexed by variant group (1-5, 6-10, 11-15,
// 16-20). Nondecreasing across all 200 levels so macro difficulty climbs
// smoothly while individual chapters use Sawtooth cadence/troop breathers.
const DIFFICULTY_BANDS = [
  null,
  [1, 1, 2, 2],   // chapter 1 (ids 1..20)
  [2, 3, 3, 4],   // chapter 2 (ids 21..40)
  [4, 4, 5, 5],   // chapter 3 (ids 41..60)
  [5, 5, 6, 6],   // chapter 4 (ids 61..80)
  [6, 6, 7, 7],   // chapter 5 (ids 81..100)
  [7, 7, 8, 8],   // chapter 6 (ids 101..120)
  [8, 8, 8, 9],   // chapter 7 (ids 121..140) — Wooden Arch Bridges
  [9, 9, 9, 9],   // chapter 8 (ids 141..160) — Secret Tunnels
  [9, 9, 10, 10], // chapter 9 (ids 161..180) — Balloon Treehouses
  [10, 10, 10, 10], // chapter 10 (ids 181..200) — Grand Strategy
];

export function difficultyFor(chapter, variant) {
  const band = DIFFICULTY_BANDS[chapter];
  if (!band) return 1;
  const group = Math.max(0, Math.min(3, Math.floor((variant - 1) / 5)));
  return band[group];
}

// Hand-assigned deterministic metadata for the original 40 levels. `family`
// describes the graph's topology (best fit among the 12 shared families);
// `aiStyle` describes its behavioral lean. This table only ADDS metadata — the
// towers, links, aiCadence, troops and names above are left untouched.
const ORIGINAL_META = {
  1: { family: 'snake', aiStyle: 'balanced' }, // straight first path
  2: { family: 'web', aiStyle: 'balanced' }, // crossroads mesh
  3: { family: 'pincer', aiStyle: 'balanced' }, // two arms converge
  4: { family: 'grid', aiStyle: 'balanced' }, // four-corner mesh
  5: { family: 'pincer', aiStyle: 'balanced' }, // two fronts
  6: { family: 'web', aiStyle: 'expansion' }, // neutral-rich mesh
  7: { family: 'web', aiStyle: 'balanced' }, // two player hubs
  8: { family: 'pincer', aiStyle: 'expansion' }, // two arms, wide neutrals
  9: { family: 'web', aiStyle: 'expansion' },
  10: { family: 'web', aiStyle: 'defense' }, // mini-boss fort
  11: { family: 'bridge', aiStyle: 'defense' }, // chokepoint bridge
  12: { family: 'ring', aiStyle: 'expansion' }, // ring race around a fort
  13: { family: 'star', aiStyle: 'balanced' }, // hub and spokes
  14: { family: 'pincer', aiStyle: 'coordination' }, // two enemy colors
  15: { family: 'web', aiStyle: 'defense' }, // green mini-boss
  16: { family: 'bridge', aiStyle: 'defense' }, // double bridge chokepoint
  17: { family: 'spiral', aiStyle: 'balanced' },
  18: { family: 'web', aiStyle: 'chaos' }, // three enemy colors
  19: { family: 'web', aiStyle: 'expansion' },
  20: { family: 'web', aiStyle: 'coordination' }, // boss + escort
  21: { family: 'zigzag', aiStyle: 'balanced' },
  22: { family: 'diamond', aiStyle: 'balanced' },
  23: { family: 'star', aiStyle: 'balanced' }, // crosswalk hub
  24: { family: 'diamond', aiStyle: 'defense' }, // hourglass chokepoint
  25: { family: 'bridge', aiStyle: 'balanced' },
  26: { family: 'web', aiStyle: 'balanced' },
  27: { family: 'ring', aiStyle: 'expansion' },
  28: { family: 'star', aiStyle: 'balanced' },
  29: { family: 'maze', aiStyle: 'balanced' }, // winding 3x3 grid
  30: { family: 'bridge', aiStyle: 'defense' }, // gate chokepoint
  31: { family: 'web', aiStyle: 'chaos' }, // four-color fiesta
  32: { family: 'snake', aiStyle: 'balanced' },
  33: { family: 'pincer', aiStyle: 'expansion' }, // funnel
  34: { family: 'bridge', aiStyle: 'balanced' }, // two clusters joined
  35: { family: 'crown', aiStyle: 'defense' }, // ring around a central fort
  36: { family: 'star', aiStyle: 'balanced' }, // double hub
  37: { family: 'maze', aiStyle: 'balanced' },
  38: { family: 'web', aiStyle: 'chaos' }, // triple trouble
  39: { family: 'ring', aiStyle: 'expansion' },
  40: { family: 'web', aiStyle: 'coordination' }, // grand finale, two enemies
};

// The hand-made opening islands gave some computer forts 2-6 troops, no more
// than the neutral forts next to them. Neutrals regrow almost as fast, so the
// computer could not make a single winnable move and sat idle for minutes
// (owner report: "the AI does nothing"). Give every opening computer fort a
// first move: at least its strongest neutral neighbour + 4. The player still
// starts with 40-56 troops.
export const OPENING_ENEMY_MARGIN = 4;

function withOpeningMove(level) {
  const byId = new Map(level.towers.map((tower) => [tower.id, tower]));
  const towers = level.towers.map((tower) => {
    if (tower.owner === 'player' || tower.owner === 'neutral') return tower;
    let strongest = 0;
    for (const [a, b] of level.links) {
      const other = a === tower.id ? byId.get(b) : (b === tower.id ? byId.get(a) : null);
      if (other && other.owner === 'neutral') strongest = Math.max(strongest, other.troops);
    }
    const troops = Math.max(tower.troops, strongest + OPENING_ENEMY_MARGIN);
    return troops === tower.troops ? tower : { ...tower, troops };
  });
  return { ...level, towers };
}

function withCampaignMetadata(level) {
  level = withEarlyChallenge(withOpeningMove(level));
  const chapter = chapterOf(level.id);
  const variant = variantOf(level.id);
  const meta = ORIGINAL_META[level.id];
  return {
    ...level,
    chapter,
    variant,
    family: meta.family,
    aiStyle: meta.aiStyle,
    difficulty: difficultyFor(chapter, variant),
  };
}

// Authored campaign levels (chapters 1..2, ids 1..40), enriched once at module
// load. Procedural chapters 3..6 and 7..10 are generated and cached lazily on
// first demand so startup never blocks on procedural graph generation.
export const ORIGINAL_LEVELS = RAW_ORIGINAL_LEVELS.map(withCampaignMetadata);

const EXTRA_START_ID = ORIGINAL_LEVELS.length + 1; // 41
const EXTRA_END_ID = 120;

let extraCache = null;
let masterCache = null;

function getExtraLevels() {
  if (!extraCache) {
    extraCache = generateExtraLevels(DEFAULT_SEED).map((level) => ({
      ...level,
      difficulty: difficultyFor(level.chapter, level.variant),
    }));
  }
  return extraCache;
}

function getMasterLevels() {
  if (!masterCache) {
    masterCache = generateMasterLevels(MASTER_DEFAULT_SEED).map((level) => ({
      ...level,
      difficulty: difficultyFor(level.chapter, level.variant),
    }));
  }
  return masterCache;
}

/**
 * Look up a single campaign level by 1-based id (1..LEVEL_COUNT).
 * Triggers generation only for the requested tier (extra: 41..120, master: 121..200).
 */
export function getLevel(id) {
  if (!Number.isInteger(id) || id < 1 || id > LEVEL_COUNT) return undefined;
  if (id <= ORIGINAL_LEVELS.length) return ORIGINAL_LEVELS[id - 1];
  if (id <= EXTRA_END_ID) return getExtraLevels()[id - EXTRA_START_ID];
  return getMasterLevels()[id - EXTRA_END_ID - 1];
}

/**
 * All levels in one chapter (1..CHAPTER_COUNT), in id order.
 * Chapters 1..2 read ORIGINAL_LEVELS; chapters 3..6 and 7..10 lazily cache their tier.
 */
export function levelsOfChapter(chapter) {
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > CHAPTER_COUNT) return [];
  const startIndex = (chapter - 1) * CHAPTER_SIZE;
  if (chapter <= 2) return ORIGINAL_LEVELS.slice(startIndex, startIndex + CHAPTER_SIZE);
  if (chapter <= 6) {
    const offset = startIndex - ORIGINAL_LEVELS.length;
    return getExtraLevels().slice(offset, offset + CHAPTER_SIZE);
  }
  const offset = startIndex - EXTRA_END_ID;
  return getMasterLevels().slice(offset, offset + CHAPTER_SIZE);
}
