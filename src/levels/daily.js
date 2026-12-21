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
import {
  DAILY_BIOMES,
  DAILY_ID_BASE,
  DAILY_HISTORY_DAYS,
  BANDS,
  BAND_MAX,
  bandForUnlocked,
  dayIndexOf,
  dateKeyOf,
  recentDays,
  mix,
  biomeOfDay,
  isDailyId,
} from './daily-calendar.js';

export {
  DAILY_BIOMES,
  DAILY_ID_BASE,
  DAILY_HISTORY_DAYS,
  BANDS,
  BAND_MAX,
  bandForUnlocked,
  dayIndexOf,
  dateKeyOf,
  recentDays,
  biomeOfDay,
  isDailyId,
};

const FAMILIES = [
  'spiral', 'ring', 'web', 'bridge', 'star', 'zigzag',
  'diamond', 'grid', 'pincer', 'maze', 'crown', 'snake',
];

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
