/**
 * @file Master strategic campaign generator — levels 121..200 (Chapters 7..10).
 *
 * Uses Kishōtenketsu + Sawtooth pacing for children (~7+):
 * - Chapter 7 (121–140): **Wooden Arch Bridges** (`linkKinds: 'bridge'`) — faster crossing (+22% speed).
 * - Chapter 8 (141–160): **Secret Tunnels** (`linkKinds: 'tunnel'`) — fast underground flanking (+45% speed, clash-immune).
 * - Chapter 9 (161–180): **Balloon Treehouses** (`balloonIds`) — sky-drop bypasses directly to ANY fort on the island.
 * - Chapter 10 (181–200): **Grand Strategy** — combines Bridges, Tunnels, and Balloon Treehouses.
 *
 * Inside every 20-level chapter, variants 1 and 11 act as Sawtooth breather/intro
 * waves (softer AI cadence and modest enemy garrison) to keep learning joyful and
 * prevent frustration spikes.
 */

import { generateExtraLevels, DEFAULT_SEED } from './generated-levels.js';
import { linkKey } from '../core/simulation.js';
import { en } from '../ui/locales/en.js';

export const MASTER_DEFAULT_SEED = 2026;

// Master chapters reuse chapter 3..6 layouts, so each chapter shifts the fair-start budget:
// the new mechanics (bridges, tunnels, balloons) are the difficulty, not a bigger lead.
// Index = chapter - 7. The computer still gets no production or rule bonus.
const MASTER_PLAYER_DELTA = [0, -2, -2, -2];
const MASTER_ENEMY_DELTA = [1, 3, 2, 3];
const MASTER_THREE_ENEMY_PLAYER_DELTA = 0;
const MASTER_THREE_ENEMY_ENEMY_DELTA = 0;
const MASTER_MIN_START = 12;
export const MASTER_START_ID = 121;
export const MASTER_COUNT = 80;

/**
 * Pick 1–2 undirected link keys deterministically for bridge or tunnel styling.
 * Prefers links touching neutral/enemy forts in the center of the board so players
 * immediately see and benefit from the shortcut.
 */
function pickSpecialLinks(level, count) {
  const byId = new Map(level.towers.map((tower) => [tower.id, tower]));
  const scored = level.links.map(([a, b], index) => {
    const towerA = byId.get(a);
    const towerB = byId.get(b);
    const midX = (towerA.x + towerB.x) / 2;
    const midY = (towerA.y + towerB.y) / 2;
    const centerScore = -Math.hypot(midX - 0.5, midY - 0.5);
    const lengthScore = Math.hypot(towerA.x - towerB.x, towerA.y - towerB.y);
    const touchesNeutral = towerA.owner === 'neutral' || towerB.owner === 'neutral';
    const directPlayerEnemy = (towerA.owner === 'player' && towerB.owner !== 'player' && towerB.owner !== 'neutral')
      || (towerB.owner === 'player' && towerA.owner !== 'player' && towerA.owner !== 'neutral');
    const roleBonus = (touchesNeutral ? 0.5 : 0) - (directPlayerEnemy ? 1.2 : 0);
    return { key: linkKey(a, b), score: roleBonus + centerScore + lengthScore * 0.6 - index * 0.001 };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.min(count, scored.length)).map((entry) => entry.key);
}

/**
 * Choose ONE fort as the Balloon Treehouse launchpad. When the second start `q`
 * is a player fort AND the island is small enough that a sky-drop to every fort
 * stays readable (<= 8 forts, (n-1) + direct road moves <= 9; see
 * docs/research/level-clarity.md rule 5) it launches from the start, so the
 * mechanic is visible at once. On larger islands the launchpad is the neutral
 * fort nearest the player's start: capturing it is then a clear goal instead of
 * handing the child a sky-drop to every fort from the first second.
 */
/**
 * Pick the balloon treehouse: always a NEUTRAL fort, never a starting fort, so
 * the sky-drop is an extra option the player has to win first (a tactical
 * choice, not a free head start). Prefers the neutral fort fewest road hops
 * from the player's forts (reachable in the early game), then the lower
 * garrison, then id for determinism. Returns [] when there is no neutral fort.
 *
 * @param {{towers: Array<{id: string, owner: string, troops?: number}>, links: Array<[string, string]>}} level
 * @returns {string[]} zero or one tower id
 */
function pickBalloonFort(level) {
  const hops = new Map();
  const queue = [];
  for (const tower of level.towers) {
    if (tower.owner === 'player') { hops.set(tower.id, 0); queue.push(tower.id); }
  }
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    for (const [a, b] of level.links) {
      const next = a === id ? b : b === id ? a : null;
      if (next !== null && !hops.has(next)) { hops.set(next, hops.get(id) + 1); queue.push(next); }
    }
  }
  const neutrals = level.towers
    .filter((tower) => tower.owner === 'neutral' && hops.has(tower.id))
    .sort((x, y) => (hops.get(x.id) - hops.get(y.id))
      || ((x.troops || 0) - (y.troops || 0))
      || (x.id < y.id ? -1 : 1));
  return neutrals.length ? [neutrals[0].id] : [];
}

/**
 * Generate the 80 Master Campaign levels (IDs 121..200, Chapters 7..10)
 * deterministically from `seed`. Every layout reuses geometry-validated graphs
 * from `levels-extra.js` with Sawtooth breather pacing and special mechanics.
 *
 * @param {number} [seed=MASTER_DEFAULT_SEED] - Seed for reproducible layouts.
 * @returns {Array<Object>} Plain JSON-serializable level definitions.
 */
export function generateMasterLevels(seed = MASTER_DEFAULT_SEED) {
  const baseLevels = generateExtraLevels(seed || DEFAULT_SEED);
  const master = [];

  for (let i = 0; i < MASTER_COUNT; i++) {
    const source = baseLevels[i];
    const id = MASTER_START_ID + i;
    const chapter = 7 + Math.floor(i / 20);
    const variant = (i % 20) + 1;

    // Sawtooth wave: variants 1 and 11 are breather/onboarding drops;
    // variants 9, 10, 19, 20 are micro-arc peaks.
    const isBreather = variant === 1 || variant === 11;
    const isPeak = variant === 9 || variant === 10 || variant === 19 || variant === 20;

    const enemyColors = new Set(
      source.towers.filter((tower) => tower.owner !== 'player' && tower.owner !== 'neutral').map((tower) => tower.owner),
    ).size;
    const threeEnemy = enemyColors >= 3;
    const playerDelta = threeEnemy ? MASTER_THREE_ENEMY_PLAYER_DELTA : MASTER_PLAYER_DELTA[chapter - 7];
    const enemyDelta = threeEnemy ? MASTER_THREE_ENEMY_ENEMY_DELTA : MASTER_ENEMY_DELTA[chapter - 7];

    // Clone towers and links cleanly with gentle player-friendly tuning for Ch 7..10.
    const towers = source.towers.map((tower) => {
      let troops = tower.troops;
      if (tower.owner === 'player' && tower.id === 'p') {
        // Master chapters keep the fair-start ladder from generated-levels.js;
        // only the sawtooth breathers get a small head start.
        troops = Math.max(MASTER_MIN_START, troops + playerDelta + (isBreather ? 6 : 0));
      } else if (tower.owner !== 'neutral' && tower.owner !== 'player') {
        troops = Math.max(8, troops + enemyDelta - (isBreather ? 2 : 0));
      }
      return { ...tower, troops };
    });

    const links = source.links.map(([a, b]) => [a, b]);
    const level = {
      id,
      name: en.levels[id] || `Master Island ${id}`,
      aiCadence: Math.max(5, Math.min(9, (isBreather ? 8 : isPeak ? 6 : 7) - (chapter >= 10 && isPeak ? 1 : 0))),
      chapter,
      variant,
      family: source.family,
      aiStyle: source.aiStyle,
      aiPersonality: source.aiPersonality,
      towers,
      links,
      linkKinds: {},
      balloonIds: [],
    };

    if (chapter === 7) {
      // Wooden Arch Bridges chapter.
      for (const key of pickSpecialLinks(level, isPeak ? 2 : 1)) {
        level.linkKinds[key] = 'bridge';
      }
    } else if (chapter === 8) {
      // Secret Tunnels chapter.
      for (const key of pickSpecialLinks(level, isPeak ? 2 : 1)) {
        level.linkKinds[key] = 'tunnel';
      }
    } else if (chapter === 9) {
      // Balloon Treehouses chapter.
      level.balloonIds = pickBalloonFort(level);
    } else {
      // Chapter 10: Grand Strategy — Bridges + Tunnels + Balloon Treehouses.
      const picked = pickSpecialLinks(level, 2);
      if (picked[0]) level.linkKinds[picked[0]] = 'bridge';
      if (picked[1]) level.linkKinds[picked[1]] = 'tunnel';
      level.balloonIds = pickBalloonFort(level);
    }

    master.push(level);
  }

  return master;
}

export const MASTER_LEVELS = generateMasterLevels(MASTER_DEFAULT_SEED);
