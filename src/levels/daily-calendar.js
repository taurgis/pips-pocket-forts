/**
 * @file Island of the day — pure calendar, biome, and progress-band helpers.
 *
 * Kept dependency-free so the menu button shell (`src/ui/features/daily.js` and
 * `daily-logic.js`) can render today's biome badge synchronously without pulling
 * `src/levels/daily-salts.js` or the level generator into the entry chunk.
 */

/** Same order as render/biomes `BIOME_IDS` (checked by tests; `levels/` may not import render/). */
export const DAILY_BIOMES = Object.freeze([
  'meadow', 'sunrise', 'rain', 'winter', 'night', 'neon', 'boss', 'candy', 'forest', 'desert', 'coast', 'crystal',
]);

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

/** Deterministic integer hash shared by biome selection and level generation. */
export function mix(a, b) {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Biome id of a day (same for everyone). */
export function biomeOfDay(dayIndex) {
  return DAILY_BIOMES[mix(dayIndex, 11) % DAILY_BIOMES.length];
}

/** True for ids produced by the daily island generator. */
export const isDailyId = (id) => Number.isInteger(id) && id >= DAILY_ID_BASE;
