// SPDX-License-Identifier: MIT
/**
 * @file Pure logic for the "Incoming!" telegraph: which player forts are being
 * approached, and a rate-limited bubble lifecycle. No DOM, no game mutation.
 */
import { PLAYER, isEnemy } from '../../core/simulation.js';

export const MAX_BUBBLES = 3;
/** Minimum seconds between two NEW bubbles appearing. */
export const MIN_GAP = 1.2;
/** A fort that just lost its bubble waits this long before it can get another. */
export const REBOUND = 3;
/** Enemy troops marching on one fort that count as "a big wave" without a stream. */
export const BIG_GROUP = 4;

/**
 * Fill `out` (cleared first) with player fort ids that enemies are heading to:
 * an open enemy stream from a fort with troops, or a big wave of marching troops.
 * `counts` is a scratch Map reused between calls.
 * @param {object} game
 * @param {Set<string>} out
 * @param {Map<string, number>} counts
 * @returns {Set<string>} `out`
 */
export function scanThreats(game, out, counts) {
  out.clear();
  counts.clear();
  if (!game || game.phase !== 'playing') return out;
  const towers = game.towers;
  const find = (id) => { for (const tower of towers) if (tower.id === id) return tower; return null; };
  for (const stream of game.streams) {
    if (!isEnemy(stream.owner)) continue;
    const target = find(stream.to);
    const source = find(stream.from);
    if (target?.owner === PLAYER && source && source.troops >= 2) out.add(stream.to);
  }
  for (const group of game.groups) {
    if (!isEnemy(group.owner)) continue;
    counts.set(group.to, (counts.get(group.to) || 0) + group.count);
  }
  for (const [id, count] of counts) {
    if (count >= BIG_GROUP && find(id)?.owner === PLAYER) out.add(id);
  }
  return out;
}

/**
 * Bubble lifecycle. Call `sync(threats, now)` a few times per second.
 * @param {{onShow: (id: string) => void, onHide: (id: string) => void}} hooks
 * @param {{max?: number, minGap?: number, rebound?: number}} [options]
 */
export function createBubbleTracker(hooks, options = {}) {
  const max = options.max ?? MAX_BUBBLES;
  const minGap = options.minGap ?? MIN_GAP;
  const rebound = options.rebound ?? REBOUND;
  const active = new Set();
  const hiddenAt = new Map();
  let lastShow = -Infinity;
  return {
    sync(threats, now) {
      for (const id of active) {
        if (threats.has(id)) continue;
        active.delete(id);
        hiddenAt.set(id, now);
        hooks.onHide(id);
      }
      for (const id of threats) {
        if (active.has(id) || active.size >= max || now - lastShow < minGap) continue;
        if (now - (hiddenAt.get(id) ?? -Infinity) < rebound) continue;
        active.add(id);
        lastShow = now;
        hooks.onShow(id);
      }
    },
    clear() {
      for (const id of active) hooks.onHide(id);
      active.clear();
      hiddenAt.clear();
      lastShow = -Infinity;
    },
    has: (id) => active.has(id),
    get size() { return active.size; },
  };
}
