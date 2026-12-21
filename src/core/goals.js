/**
 * @file "Pip's challenge" (R12): one optional mastery goal per level, from
 * chapter 2 on. Pure rules, no DOM: the UI feature and the bot oracle share it.
 *
 * Goals never change stars, unlocking or the simulation. They are derived
 * deterministically from level data (`assignGoal`) and judged from simulation
 * events plus the final state (`createGoalTracker`).
 *
 * Types:
 *   rescue  – the first fort the player captures is a specific grey fort
 *   noloss  – win without losing any fort
 *   use     – win after capturing a fort over a bridge, tunnel or balloon (`kind`)
 *   timer   – win within `seconds`
 *   home    – the home fort never drops below `min` troops (and is never lost)
 */
import { towerById, PLAYER, NEUTRAL } from './simulation.js';

export const GOAL_TYPES = Object.freeze(['noloss', 'timer', 'home', 'rescue', 'use']);
/** First level that gets a challenge (chapter 2 starts after 20 levels). */
export const FIRST_GOAL_LEVEL = 21;
/** Capture kinds that count for a `use` goal, mapped from the road kind. */
export const USE_KINDS = Object.freeze(['bridge', 'tunnel', 'air']);

/**
 * Per-level re-roll counts from `tools/verify-goals.mjs --write`: levels where the
 * bot oracle could not achieve the first pick get the next deterministic pick.
 * @type {Record<number, number>}
 */
export const GOAL_SALT = Object.freeze({
  28: 1, 29: 1, 122: 1, 124: 1, 138: 1, 165: 2, 167: 1, 169: 1, 173: 1, 178: 2, 179: 2, 186: 4, 192: 1, 197: 2,
});

function mix(id, salt) {
  let h = Math.imul(id + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}

/** The home fort: the player's fort with the most troops (first one on ties). */
export function homeFortId(level) {
  let best = null;
  for (const tower of level.towers) {
    if (tower.owner === PLAYER && (!best || tower.troops > best.troops)) best = tower;
  }
  return best ? best.id : null;
}

function neighbours(level, id) {
  const out = [];
  for (const [a, b] of level.links) { if (a === id) out.push(b); else if (b === id) out.push(a); }
  return out;
}

/** Grey forts directly linked to a player fort (a fair "rescue first" target). */
function rescueCandidates(level) {
  const owners = new Map(level.towers.map((tower) => [tower.id, tower.owner]));
  const neutrals = level.towers.filter((tower) => tower.owner === NEUTRAL);
  if (neutrals.length < 2) return [];
  return neutrals
    .filter((tower) => neighbours(level, tower.id).some((id) => owners.get(id) === PLAYER))
    .map((tower) => tower.id);
}

/**
 * Capture kinds a player can plausibly use on this level. A bridge/tunnel only
 * counts when it starts at one of the player's own forts (otherwise the enemy
 * falls, and the battle ends, before the child ever reaches it). The balloon
 * counts when at least two other forts remain to be dropped on.
 */
function useKinds(level) {
  const kinds = new Set();
  const owners = new Map(level.towers.map((tower) => [tower.id, tower.owner]));
  for (const [key, kind] of Object.entries(level.linkKinds || {})) {
    if (kind !== 'bridge' && kind !== 'tunnel') continue;
    const [a, b] = key.split('|');
    if ((owners.get(a) === PLAYER) !== (owners.get(b) === PLAYER)) kinds.add(kind);
  }
  const balloons = Array.isArray(level.balloonIds) ? level.balloonIds : [];
  const hasBalloon = balloons.length > 0 || level.towers.some((tower) => tower.special === 'balloon');
  if (hasBalloon && level.towers.filter((tower) => tower.owner !== PLAYER).length >= 3) kinds.add('air');
  return USE_KINDS.filter((kind) => kinds.has(kind));
}

const PAR_MIN_SECONDS = 45;
const PAR_MAX_SECONDS = 180;
const PAR_DEFAULT_SECONDS = 90;

/**
 * Complexity-based 3-star par time in seconds, bounded to realistic battle durations.
 * Uses fort counts, starting troop balance, and slow-cadence allowance instead of `level.id`.
 * Supports an optional `level.parSeconds` override for hand-tuned outliers.
 * @param {object} level
 * @returns {number}
 */
export function starParSeconds(level) {
  if (Number.isFinite(level?.parSeconds) && level.parSeconds > 0) {
    return Math.min(PAR_MAX_SECONDS, Math.max(PAR_MIN_SECONDS, Math.round(level.parSeconds)));
  }
  const towers = Array.isArray(level?.towers) ? level.towers : [];
  if (!towers.length) return PAR_DEFAULT_SECONDS;
  let nonPlayer = 0;
  let enemies = 0;
  let playerTroops = 0;
  let neutralTroops = 0;
  let enemyTroops = 0;
  for (const tower of towers) {
    const troops = Number.isFinite(tower.troops) ? tower.troops : 0;
    if (tower.owner === PLAYER) {
      playerTroops += troops;
    } else if (tower.owner === NEUTRAL) {
      nonPlayer += 1;
      neutralTroops += troops;
    } else {
      nonPlayer += 1;
      enemies += 1;
      enemyTroops += troops;
    }
  }
  const troopBalance = (enemyTroops + neutralTroops * 0.5) / Math.max(1, playerTroops);
  const cadenceBonus = Math.max(0, (Number(level.aiCadence) || 0) - 8) * 5;
  const raw = 15 + nonPlayer * 6 + enemies * 8 + troopBalance * 8 + cadenceBonus;
  return Math.min(PAR_MAX_SECONDS, Math.max(PAR_MIN_SECONDS, Math.round(raw)));
}

/** Target time for a timer challenge: 75% of star par, in clean 5 s steps, between 30 s and 150 s. */
export function timerSeconds(level) {
  const par = starParSeconds(level);
  return Math.min(150, Math.max(30, Math.ceil((par * 0.75) / 5) * 5));
}

/** Smallest home garrison to defend: a quarter of the start, 2..5. */
export function homeMinimum(level) {
  const home = level.towers.find((tower) => tower.id === homeFortId(level));
  return Math.max(2, Math.min(5, Math.floor((home ? home.troops : 8) / 4)));
}

/**
 * Goal types that make sense on this level, in stable order.
 * @param {object} level
 * @returns {string[]}
 */
export function eligibleTypes(level) {
  const types = ['noloss', 'timer', 'home'];
  // Rarer, more distinctive goals get two tickets so they actually show up.
  if (rescueCandidates(level).length) types.push('rescue', 'rescue');
  if (useKinds(level).length) types.push('use', 'use');
  return types;
}

/**
 * Deterministically assign this level's challenge (or `null` before chapter 2).
 * @param {object} level
 * @param {number} [salt] re-roll counter (see GOAL_SALT)
 * @returns {{type: string, target?: string, kind?: string, seconds?: number, fort?: string, min?: number}|null}
 */
export function assignGoal(level, salt = GOAL_SALT[level.id] || 0) {
  if (!level || level.id < FIRST_GOAL_LEVEL) return null;
  const types = eligibleTypes(level);
  const type = types[mix(level.id, salt) % types.length];
  const pickOf = (list) => list[mix(level.id, salt + 77) % list.length];
  switch (type) {
    case 'rescue': return { type, target: pickOf(rescueCandidates(level)) };
    case 'use': return { type, kind: pickOf(useKinds(level)) };
    case 'timer': return { type, seconds: timerSeconds(level) };
    case 'home': return { type, fort: homeFortId(level), min: homeMinimum(level) };
    default: return { type: 'noloss' };
  }
}

/**
 * Judge one battle. Feed it `capture` events and call `tick(game)` as time
 * passes (cheap, allocation-free), then `result(won, time)` at the end.
 *
 * @param {{type: string}|null} goal
 * @returns {{
 *   onCapture: (event: object) => void,
 *   tick: (game: object) => void,
 *   status: (time: number) => 'pending'|'ok'|'failed',
 *   result: (won: boolean, time: number) => boolean,
 *   progress: () => number
 * }}
 */
export function createGoalTracker(goal) {
  let firstCapture = null;
  let lost = 0;
  let used = false;
  let homeMin = Infinity;
  let homeTroops = null;

  return {
    onCapture(event) {
      if (!goal || !event || !event.tower) return;
      if (event.by === PLAYER && event.prev !== PLAYER) {
        if (firstCapture === null) firstCapture = event.tower.id;
        if (goal.type === 'use' && event.kind === goal.kind) used = true;
      } else if (event.prev === PLAYER && event.by !== PLAYER) {
        lost += 1;
      }
    },
    tick(game) {
      if (!goal || goal.type !== 'home') return;
      const home = towerById(game, goal.fort);
      homeTroops = home && home.owner === PLAYER ? home.troops : 0;
      if (homeTroops < homeMin) homeMin = homeTroops;
    },
    /** Live progress for the HUD: 'ok' (on track / done), 'failed' or 'pending'. */
    status(time) {
      if (!goal) return 'pending';
      switch (goal.type) {
        case 'rescue': return firstCapture === null ? 'pending' : firstCapture === goal.target ? 'ok' : 'failed';
        case 'noloss': return lost > 0 ? 'failed' : 'ok';
        case 'use': return used ? 'ok' : 'pending';
        case 'timer': return time > goal.seconds ? 'failed' : 'ok';
        case 'home': return homeMin < goal.min ? 'failed' : 'ok';
        default: return 'pending';
      }
    },
    /** Final verdict: only a win can meet a challenge. */
    result(won, time) {
      if (!goal || !won) return false;
      switch (goal.type) {
        case 'rescue': return firstCapture === goal.target;
        case 'noloss': return lost === 0;
        case 'use': return used;
        case 'timer': return time <= goal.seconds;
        case 'home': return homeMin >= goal.min;
        default: return false;
      }
    },
    /** Home fort garrison (for the HUD number), or null for other types. */
    progress() { return homeTroops; },
  };
}

/**
 * Record a challenge medal. Medals are only ever added, never removed.
 * @param {{medals: Record<string, boolean>}} store
 * @param {number} levelId
 * @returns {boolean} true when the medal is new
 */
export function awardMedal(store, levelId) {
  if (!store.medals || typeof store.medals !== 'object') store.medals = {};
  if (store.medals[levelId]) return false;
  store.medals[levelId] = true;
  return true;
}
