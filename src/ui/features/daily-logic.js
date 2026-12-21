// SPDX-License-Identifier: MIT
/**
 * @file Island of the day — pure presentation logic (no DOM, no storage).
 * The level itself comes from `src/levels/daily.js`; this file only turns days
 * into calendar entries, labels and the small biome "stamp" art.
 */
import { biomeForLevel } from '../../render/biomes/biome-variants.js';
import { recentDays, biomeOfDay, dateKeyOf, bandForUnlocked } from '../../levels/daily.js';

const HEX = /^#[0-9a-f]{6}$/i;
const safe = (color, fallback) => (typeof color === 'string' && HEX.test(color) ? color : fallback);
const INK = '#173f45';

/** Label like "Mon 21 Dec" in `locale` for a day index (UTC, so DST can never shift it). */
export function dayLabel(dayIndex, locale, options = { weekday: 'short', day: 'numeric', month: 'short' }) {
  const date = new Date(dayIndex * 86400000);
  try {
    // Western digits everywhere (Arabic would otherwise default to Arabic-Indic
    // digits while the board and the rest of the UI use 0-9).
    return new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { ...options, timeZone: 'UTC' }).format(date);
  } catch {
    return dateKeyOf(dayIndex);
  }
}

/** Key for "won this session" bookkeeping. */
export const playedKey = (dayIndex, band) => `${dayIndex}:${band}`;

/**
 * Calendar entries for the sheet: today first, then six earlier days. No streak,
 * no "missed" state: an entry is only ever "played this session" or not.
 * @param {Date} now
 * @param {number} unlocked highest unlocked campaign island
 * @param {Set<string>} played keys from `playedKey`
 */
export function calendarEntries(now, unlocked, played) {
  const band = bandForUnlocked(unlocked);
  return recentDays(now).map((dayIndex, offset) => ({
    dayIndex,
    offset,
    today: offset === 0,
    biome: biomeOfDay(dayIndex),
    played: played.has(playedKey(dayIndex, band)),
  }));
}

/**
 * Round "island badge" SVG in a biome's colours (sky, hill, a small flag).
 * Only validated hex colours and constants go in, so it is safe for innerHTML.
 * @param {string} biomeId
 * @param {{ stamp?: boolean }} [options] stamp: a thicker ring with a check
 */
export function badgeSvg(biomeId, { stamp = false } = {}) {
  const b = biomeForLevel({ biome: biomeId });
  const sky = safe(b.sky, '#b9e3d7');
  const ground = safe(b.grass, '#83cfa0');
  const light = safe(b.grassLight, '#a8e3b4');
  const ring = stamp ? 6 : 4;
  const mark = stamp
    ? '<circle cx="76" cy="76" r="15" fill="#fff" stroke="#173f45" stroke-width="3.5"/><path d="m69 76 5 5 9-11" fill="none" stroke="#173f45" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'
    : '';
  // No clipPath: ids inside a display:none menu do not resolve in every browser, so the
  // hills are paths whose ends lie on the circle.
  return `<svg class="pd-badge-svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><circle cx="50" cy="50" r="44" fill="${sky}"/><path d="M6 50Q30 40 50 54T94 50A44 44 0 0 1 6 50Z" fill="${ground}"/><path d="M94 50Q80 62 60 70Q50 84 62 93.6A44 44 0 0 0 94 50Z" fill="${light}"/><path d="M50 60V30" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><path d="M50 31l20 7-20 8z" fill="#ff6f61" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/><circle cx="50" cy="50" r="44" fill="none" stroke="${INK}" stroke-width="${ring}"/>${mark}</svg>`;
}
