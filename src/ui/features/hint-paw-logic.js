// SPDX-License-Identifier: MIT
/**
 * @file Pure logic for Pip's hint paw: `suggestMove` (read-only move finder) and
 * the offer tracker (when the paw may appear). No DOM, no game mutation.
 */
import {
  PLAYER, NEUTRAL, GROUP_SPEED, NEUTRAL_REGROWTH_INTERVAL, REGROWTH_INTERVAL,
  canReach, hasStream, isEnemy, linkKind,
} from '../../core/simulation.js';

/** Seconds without an open stream before the paw is offered. */
export const IDLE_OFFER_SECONDS = 20;
/** After this many losses on one island the paw is offered almost at once. */
export const LOSSES_FOR_OFFER = 2;
const EARLY_OFFER_SECONDS = 3;

// Mirrors the travel speed multipliers of simulation.js (display-only estimate).
const SPEED_MUL = { road: 1, bridge: 1.22, tunnel: 1.45, air: 0.88 };
const MIN_SOURCE_TROOPS = 4;

/** Seconds a troop needs to cross one link (road fraction ÷ speed). */
function travelSeconds(game, fromId, toId) {
  return 1 / (GROUP_SPEED * (SPEED_MUL[linkKind(game, fromId, toId)] || 1));
}

function troopsPerSecond(game, tower) {
  if (tower.owner === NEUTRAL) return 1 / (game.rules?.neutralRegrowth || NEUTRAL_REGROWTH_INTERVAL);
  return 1 / (game.rules?.enemyRegrowth || REGROWTH_INTERVAL);
}

function groupsTo(game, toId, ownerTest) {
  let count = 0;
  for (const group of game.groups) if (group.to === toId && ownerTest(group.owner)) count += group.count;
  return count;
}

const isPlayerOwner = (owner) => owner === PLAYER;

/**
 * Pick one sensible move for the player WITHOUT touching the game.
 * Uses only information visible on screen (troop numbers, roads, marching
 * troops). Defence first (a threatened fort gets a helper), otherwise the
 * attack/capture with the best surplus: sender troops (+ own troops already
 * marching) minus target troops (+ its growth during the trip).
 *
 * @param {object} game simulation state (read only)
 * @returns {{from: string, to: string, kind: 'defend'|'capture'|'attack', margin: number}|null}
 */
export function suggestMove(game) {
  if (!game || game.phase !== 'playing') return null;
  const towers = game.towers;

  let best = null;
  let bestScore = -Infinity;
  const consider = (from, to, kind, margin, score) => {
    if (score > bestScore || (score === bestScore && best && `${from}>${to}` < `${best.from}>${best.to}`)) {
      bestScore = score;
      best = { from, to, kind, margin };
    }
  };

  // 1) Defend a fort that enemy troops are about to overrun.
  for (const fort of towers) {
    if (fort.owner !== PLAYER) continue;
    const threat = groupsTo(game, fort.id, isEnemy);
    if (threat < fort.troops - 1) continue;
    for (const helper of towers) {
      if (helper.owner !== PLAYER || helper.id === fort.id || helper.troops < 6) continue;
      if (!canReach(game, helper.id, fort.id) || hasStream(game, helper.id, fort.id)) continue;
      consider(helper.id, fort.id, 'defend', helper.troops - threat, 1000 + helper.troops);
    }
  }
  if (best) return best;

  // 2) Capture or attack the juiciest reachable fort.
  for (const source of towers) {
    if (source.owner !== PLAYER || source.troops < MIN_SOURCE_TROOPS) continue;
    for (const target of towers) {
      if (target.owner === PLAYER || !canReach(game, source.id, target.id) || hasStream(game, source.id, target.id)) continue;
      const trip = travelSeconds(game, source.id, target.id);
      const needed = target.troops + troopsPerSecond(game, target) * trip + 1;
      const force = source.troops + groupsTo(game, target.id, isPlayerOwner);
      const margin = force - needed;
      if (margin < 0) continue;
      const neutral = target.owner === NEUTRAL;
      consider(source.id, target.id, neutral ? 'capture' : 'attack', margin,
        (neutral ? 40 : 0) + Math.min(margin, 20) - trip * 4 - target.troops * 0.3);
    }
  }
  return best;
}

/**
 * Decides when Pip's paw may be offered. State lives in memory for the session
 * (losses per island); it never touches the save file.
 */
export function createOfferTracker() {
  const losses = new Map();
  let levelId = null;
  let usedAtIdle = -Infinity;
  return {
    startLevel(id) { levelId = id; usedAtIdle = -Infinity; },
    endLevel(id, won) { if (won) losses.delete(id); else losses.set(id, (losses.get(id) || 0) + 1); },
    lossCount(id = levelId) { return losses.get(id) || 0; },
    /** The paw was shown to the player and handled; wait another full idle spell. */
    markUsed(idleSeconds) { usedAtIdle = idleSeconds; },
    /** The player opened a stream: the idle clock restarts. */
    playerActed() { usedAtIdle = -Infinity; },
    /** @param {number} idleSeconds seconds without an open player stream */
    shouldOffer(idleSeconds) {
      if (idleSeconds < usedAtIdle + IDLE_OFFER_SECONDS) return false;
      if (idleSeconds >= IDLE_OFFER_SECONDS) return true;
      return (losses.get(levelId) || 0) >= LOSSES_FOR_OFFER && idleSeconds >= EARLY_OFFER_SECONDS;
    },
  };
}
