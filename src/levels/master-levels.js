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
    return { key: linkKey(a, b), score: centerScore + lengthScore * 0.6 - index * 0.001 };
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
function pickBalloonFort(level) {
  const isPlayer = (id) => level.towers.find((tower) => tower.id === id).owner === 'player';
  const direct = level.links.filter(([a, b]) => isPlayer(a) !== isPlayer(b)).length;
  const secondPlayer = level.towers.find((tower) => tower.id === 'q' && tower.owner === 'player');
  if (secondPlayer && level.towers.length <= 8 && level.towers.length - 1 + direct <= 9) return [secondPlayer.id];
  const start = level.towers.find((tower) => tower.id === 'p');
  const neutrals = level.towers.filter((tower) => tower.owner === 'neutral');
  if (neutrals.length && start) {
    const dist = (t) => Math.hypot(t.x - start.x, t.y - start.y);
    return [neutrals.sort((a, b) => dist(a) - dist(b))[0].id];
  }
  const player = level.towers.find((tower) => tower.owner === 'player');
  return player ? [player.id] : [];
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

    // Clone towers and links cleanly with gentle player-friendly tuning for Ch 7..10.
    const towers = source.towers.map((tower) => {
      let troops = tower.troops;
      if (tower.owner === 'player' && tower.id === 'p') {
        troops = Math.min(82, Math.max(66, troops + (isBreather ? 8 : 4)));
      } else if (tower.owner !== 'neutral' && isBreather) {
        troops = Math.max(8, troops - 2);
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
