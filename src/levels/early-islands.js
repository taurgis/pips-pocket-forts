/**
 * @file A computer that does something on the early islands.
 *
 * Its forts started so small next to the player's that it hardly ever attacked. From island 11 it
 * looks ahead (`ai-lookahead.js`) and starts with more troops. Islands 1-10 teach the game and stay
 * as they were, and so do the islands where this made games drag on or too hard.
 * Measured values: docs/research/smarter-opponent.md, section 9.
 */

/** First island with the look-ahead computer. */
const FROM = 11;
const LAST = 40;
/** These drag on or become too hard with it, so they keep the old computer and their troops. */
const KEEPS_OLD = new Set([28, 29, 32, 34, 36, 37, 40]);
/** Troops added to each computer fort: at most 6 up to island 20 and 8 after it. */
const EXTRA_TROOPS = {
  11: 6, 13: 6, 14: 2, 15: 6, 16: 6, 17: 6, 18: 6, 19: 4, 20: 6,
  21: 8, 22: 8, 23: 8, 24: 8, 25: 4, 26: 6, 27: 8, 30: 8,
  31: 4, 33: 6, 35: 8, 38: 8, 39: 8,
};

/** An authored island (1-40) as it starts now. */
export function withEarlyChallenge(level) {
  if (level.id < FROM || level.id > LAST || KEEPS_OLD.has(level.id)) return level;
  const extra = EXTRA_TROOPS[level.id] || 0;
  const towers = level.towers.map((tower) => (tower.owner === 'player' || tower.owner === 'neutral'
    ? tower : { ...tower, troops: tower.troops + extra }));
  return { ...level, towers, lookahead: true };
}
