// SPDX-License-Identifier: MIT
/**
 * @file Pure logic for "think time" (plan mode): a small queue of stream
 * toggles the child draws while time is frozen. Nothing touches the game until
 * `applyQueue` runs on resume, and every entry then goes through the real
 * `toggleStream` (same validation as a live tap). No DOM.
 */
import { canReach, hasStream, toggleStream, towerById } from '../../core/simulation.js';

export const MAX_QUEUED = 12;

/**
 * Could the player's toggle `from → to` be legal right now? (Mirrors the
 * checks in `toggleStream` without mutating anything.)
 * @param {object} game
 * @param {string} from
 * @param {string} to
 * @returns {boolean}
 */
export function canQueue(game, from, to) {
  if (!game || game.phase !== 'playing' || from === to) return false;
  const source = towerById(game, from);
  const target = towerById(game, to);
  return Boolean(source && target && source.owner === 'player' && canReach(game, from, to));
}

/**
 * @param {number} [max]
 */
export function createPlanQueue(max = MAX_QUEUED) {
  /** @type {Array<{from: string, to: string, severs: boolean}>} */
  const items = [];
  const indexOf = (from, to) => items.findIndex((item) => item.from === from && item.to === to);
  return {
    items,
    /**
     * Queue (or un-queue, when already queued) a stream toggle.
     * @returns {'queued'|'unqueued'|'invalid'|'full'}
     */
    toggle(game, from, to) {
      const at = indexOf(from, to);
      if (at >= 0) { items.splice(at, 1); return 'unqueued'; }
      if (!canQueue(game, from, to)) return 'invalid';
      if (items.length >= max) return 'full';
      items.push({ from, to, severs: hasStream(game, from, to) });
      return 'queued';
    },
    has: (from, to) => indexOf(from, to) >= 0,
    /**
     * Open/sever every queued stream through `toggleStream`, then empty the queue.
     * @returns {{opened: number, severed: number, rejected: number}}
     */
    apply(game) {
      const tally = { opened: 0, severed: 0, rejected: 0 };
      for (const item of items) {
        const result = toggleStream(game, item.from, item.to, 'player');
        if (result === 'opened') tally.opened += 1;
        else if (result === 'severed') tally.severed += 1;
        else tally.rejected += 1;
      }
      items.length = 0;
      return tally;
    },
    clear() { items.length = 0; },
    get size() { return items.length; },
  };
}
