/**
 * @file Daily play-time bookkeeping for the Grown-ups corner.
 *
 * Time is counted per LOCAL calendar day, only while a battle is actually
 * being played, and never leaves the device. A limit never interrupts a
 * battle: callers ask `restKind()` only when a battle has ended.
 * Pure functions on the save object (`store.parental`, `store.playToday`, `store.playLog`).
 */

import { fileDay } from 'pips-engine/platform/play-log.js';

export const LIMIT_CHOICES = [0, 15, 30, 45, 60];
export const BREAK_CHOICES = [0, 3, 5, 10];
/** Extra minutes a grown-up can add once the daily limit is reached. */
export const EXTRA_MINUTES = 15;

/** @param {Date|number} [now] @returns {string} Local day as YYYY-MM-DD. */
export function localDay(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Start a fresh counter when the local day changed; the day that is over goes into the log. @param {object} store @param {Date|number} now */
export function rollDay(store, now = new Date()) {
  const day = localDay(now);
  if (!store.playToday || store.playToday.day !== day) {
    Object.assign(store, fileDay(store, now, 'islands'));
    store.playToday = { day, seconds: 0, bonus: 0, islands: 0, sinceBreak: 0 };
  }
  return store.playToday;
}

/** Minutes allowed today including grown-up extensions (0 = no limit). */
function allowedSeconds(store, now = new Date()) {
  const limit = store.parental?.limitMin || 0;
  if (!limit) return 0;
  return (limit + rollDay(store, now).bonus) * 60;
}

/** Add played seconds; returns true the moment the limit is crossed. */
export function addPlayTime(store, seconds, now = new Date()) {
  const today = rollDay(store, now);
  const allowed = allowedSeconds(store, now);
  const before = today.seconds;
  today.seconds += Math.max(0, Math.min(5, seconds));
  return allowed > 0 && before < allowed && today.seconds >= allowed;
}

/** @returns {boolean} True when today's allowance is used up. */
export function limitReached(store, now = new Date()) {
  const allowed = allowedSeconds(store, now);
  return allowed > 0 && rollDay(store, now).seconds >= allowed;
}

/** Count one finished island (won or lost). */
export function registerIsland(store, now = new Date()) {
  const today = rollDay(store, now);
  today.islands += 1;
  today.sinceBreak += 1;
}

/**
 * What kind of rest should follow the island that just ended?
 * `'limit'` is the hard stop (grown-up needed), `'break'` a soft reminder
 * (resets the break counter once offered).
 *
 * @returns {'limit'|'break'|null}
 */
export function restKind(store, now = new Date()) {
  if (limitReached(store, now)) return 'limit';
  const every = store.parental?.breakEvery || 0;
  const today = rollDay(store, now);
  if (every > 0 && today.sinceBreak >= every) {
    today.sinceBreak = 0;
    return 'break';
  }
  return null;
}

/**
 * A grown-up grants a little more time today. An island may have run well past
 * the limit, so the extra minutes count from the time already played.
 */
export function grantExtraTime(store, now = new Date()) {
  const today = rollDay(store, now);
  const limit = store.parental?.limitMin || 0;
  const over = limit ? Math.ceil(today.seconds / 60) - limit : 0;
  today.bonus = Math.max(today.bonus, over) + EXTRA_MINUTES;
}

/** Whole minutes played today. */
export function minutesToday(store, now = new Date()) {
  return Math.floor(rollDay(store, now).seconds / 60);
}
