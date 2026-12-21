/**
 * @file Island of the day (R17) — pure, deterministic, offline.
 *
 * One island per LOCAL calendar date, generated with the campaign generator
 * (`buildExtraLevel`: geometry validator, multi-enemy routes, clarity pass), so
 * every clarity rule (degree <= 3, no crossing roads, <= 3 direct first moves)
 * holds exactly as in chapters 3..6. Unlike the campaign's enemy-backbone
 * layout, the daily island uses the generator's `neutralsFirst` variant: the
 * neutral forts sit between you and the computer, so you never start next to it. No clock, storage, DOM or engine is read
 * here: callers pass the date and the player's progress.
 *
 * Same for everyone on a date: the biome, topology family, mirror/rotation and
 * the layout seed. The *progress band* (chapter of the highest unlocked island,
 * capped to 1..6) only scales difficulty: which generator chapter is used
 * (enemy colours, second start) and the fair-start budget (+troops for the
 * player, -troops for the computer, slower AI for early bands). The computer
 * never gets a rule bonus.
 *
 * Always winnable: `tools/daily-oracle.mjs` runs the bot oracle over a long
 * date range and bakes a deterministic `salt` into `daily-salts.js` for any
 * (day, band) where fewer than two profiles win. `dailyIsland` re-rolls the
 * layout with that salt — no clock or randomness at runtime.
 */
import { buildExtraLevel } from './extra-generator.js';
import { DAILY_SALTS } from './daily-salts.js';

/** Same order as render/biomes `BIOME_IDS` (checked by tests; `levels/` may not import render/). */
export const DAILY_BIOMES = Object.freeze([
  'meadow', 'sunrise', 'rain', 'winter', 'night', 'neon', 'boss', 'candy', 'forest', 'desert', 'coast', 'crystal',
]);
const FAMILIES = [
  'spiral', 'ring', 'web', 'bridge', 'star', 'zigzag',
  'diamond', 'grid', 'pincer', 'maze', 'crown', 'snake',
];
/** Level ids of daily islands never collide with the campaign (1..200). */
export const DAILY_ID_BASE = 100000;
export const DAILY_HISTORY_DAYS = 7;

/**
 * Per-band tuning. `chapter` picks the generator tier (3..6); `player`/`enemy`
 * shift starting troops; `cadence` is the AI's thinking interval (higher = gentler).
 * Bands 1-2 are children who have only seen the hand-made islands, so they get
 * a single enemy colour and a generous lead.
 */
export const BANDS = Object.freeze([
  null,
  { chapter: 3, single: true, player: 10, enemy: -3, cadence: 10, styles: ['balanced', 'expansion'] },
  { chapter: 3, single: true, player: 8, enemy: -2, cadence: 10, styles: ['balanced', 'expansion', 'defense'] },
  { chapter: 3, single: false, player: 6, enemy: -2, cadence: 9, styles: ['balanced', 'expansion', 'defense'] },
  { chapter: 4, single: false, player: 10, enemy: -3, cadence: 10, styles: ['balanced', 'expansion', 'defense'] },
  { chapter: 5, single: false, player: 10, enemy: -3, cadence: 10, styles: ['balanced', 'expansion', 'defense'] },
  { chapter: 5, single: false, player: 10, enemy: -3, cadence: 9, styles: ['balanced', 'expansion', 'defense'] },
]);
export const BAND_MAX = BANDS.length - 1;

/** Progress band 1..6 from the highest unlocked island id (1..200). */
export function bandForUnlocked(unlocked) {
  const id = Math.max(1, Math.floor(Number(unlocked)) || 1);
  return Math.min(BAND_MAX, Math.max(1, Math.ceil(id / 20)));
}

/** Whole days since 1970-01-01 for the LOCAL calendar date of `date` (DST-proof). */
export function dayIndexOf(date) {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

/** `YYYY-MM-DD` of a day index. */
export function dateKeyOf(dayIndex) {
  return new Date(dayIndex * 86400000).toISOString().slice(0, 10);
}

/** The last `count` day indexes, newest first, ending today. */
export function recentDays(date, count = DAILY_HISTORY_DAYS) {
  const today = dayIndexOf(date);
  return Array.from({ length: count }, (_, i) => today - i);
}

function mix(a, b) {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Biome id of a day (same for everyone). */
export function biomeOfDay(dayIndex) {
  return DAILY_BIOMES[mix(dayIndex, 11) % DAILY_BIOMES.length];
}

/** Salt baked for this (day, band) by the oracle tool; 0 when the base island is fine. */
export function saltFor(dayIndex, band) {
  return DAILY_SALTS[`${dayIndex}:${band}`] || 0;
}

const MAX_DEGREE = 3;
const MAX_ATTEMPTS = 24; // two passes over the 12 families

function maxDegree(level) {
  const degree = new Map();
  for (const [a, b] of level.links) {
    degree.set(a, (degree.get(a) || 0) + 1);
    degree.set(b, (degree.get(b) || 0) + 1);
  }
  return Math.max(0, ...degree.values());
}

const isEnemyOwner = (owner) => typeof owner === 'string' && owner.startsWith('enemy');

/**
 * Build the island of `dayIndex` for a progress band.
 * @param {number} dayIndex see `dayIndexOf`
 * @param {number} band 1..6 see `bandForUnlocked`
 * @param {number} [salt] layout re-roll; defaults to the baked oracle salt
 * @returns {object} plain level definition (JSON-safe) with `daily` metadata
 */
export function generateDaily(dayIndex, band, salt = saltFor(dayIndex, band)) {
  const tune = BANDS[Math.min(BAND_MAX, Math.max(1, band | 0))];
  const base = mix(dayIndex, 7 + salt * 131);
  const id = DAILY_ID_BASE + dayIndex;
  const aiStyle = tune.styles[mix(base, 2) % tune.styles.length];
  const variant = (mix(base, 3) % 20) + 1;
  // Campaign chapters 3..6 tolerate a fort with 4 roads; the daily island keeps the
  // stricter 3 (docs/research/level-clarity.md): some topology families cannot get
  // there, so walk to the next family (deterministic order from the date).
  const start = mix(base, 1);
  let level;
  let family;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    family = FAMILIES[(start + attempt) % FAMILIES.length];
    level = buildExtraLevel(mix(base, 4 + attempt * 17), {
      id, chapter: tune.chapter, variant, family, aiStyle, singleEnemy: tune.single, neutralsFirst: true,
    });
    if (maxDegree(level) <= MAX_DEGREE) break;
  }
  const towers = level.towers.map((tower) => {
    if (tower.owner === 'player') return { ...tower, troops: tower.troops + tune.player };
    if (isEnemyOwner(tower.owner)) return { ...tower, troops: Math.max(6, tower.troops + tune.enemy) };
    return tower;
  });
  const biome = biomeOfDay(dayIndex);
  return {
    id,
    name: `Island of ${dateKeyOf(dayIndex)}`,
    aiCadence: tune.cadence,
    chapter: tune.chapter,
    family,
    variant,
    aiStyle,
    towers,
    links: level.links.map(([a, b]) => [a, b]),
    biome,
    daily: { dayIndex, date: dateKeyOf(dayIndex), band, salt, biome },
  };
}

/** Island of the day for a Date and the player's highest unlocked island. */
export function dailyIsland(date, unlocked) {
  return generateDaily(dayIndexOf(date), bandForUnlocked(unlocked));
}

/** True for ids produced by this module. */
export const isDailyId = (id) => Number.isInteger(id) && id >= DAILY_ID_BASE;
