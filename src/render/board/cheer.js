/**
 * @file A won battle: the child's forts hop one after another, starting where
 * the last fort fell. Pure bookkeeping; the board does the hopping.
 */

/** Seconds between two forts, and the most the whole row may take. */
export const CHEER_STEP = 0.14;
export const CHEER_SPREAD = 0.7;

/** The child's forts, the one just taken first, then nearest first. */
export function cheerOrder(towers, positions, fromId) {
  const from = positions.get(fromId);
  const far = (id) => {
    const at = positions.get(id);
    return from && at ? Math.hypot(at.x - from.x, at.z - from.z) : 0;
  };
  return towers.filter((tower) => tower.owner === 'player').map((tower) => tower.id)
    .sort((a, b) => Number(b === fromId) - Number(a === fromId) || far(a) - far(b));
}

/** @param {(towerId: string) => void} hop */
export function createCheer(hop) {
  let queue = [];
  let wait = 0;
  let step = CHEER_STEP;
  return {
    start(ids) {
      queue = [...ids];
      step = Math.min(CHEER_STEP, CHEER_SPREAD / Math.max(1, queue.length - 1));
      wait = 0;
    },
    update(dt) {
      if (!queue.length) return;
      wait -= dt;
      while (queue.length && wait <= 0) {
        hop(queue.shift());
        wait += step;
      }
    },
    clear() { queue = []; },
  };
}
