/**
 * @file Where the computer starts on the islands with one enemy fort that was next door to the player.
 *
 * On those islands no opponent could make a game of it: over in seconds, or decided before a child
 * had looked around. The computer's fort swaps places with the nearest grey fort two roads away,
 * so there is one grey fort in between. Roads and places stay the same.
 * Measured values per chapter: docs/research/smarter-opponent.md, E3.
 */
import { isEnemy, PLAYER, NEUTRAL, TOWER_TIER_3 } from '../core/simulation.js';

/**
 * Per chapter: troops added to the computer's and to the player's first fort.
 * `most` keeps the player's fort below the third upgrade in chapter 10: an island there that starts
 * with an upgraded fort draws more than an old iPad's budget allows (tests/biome-integration.test.js).
 */
const START_PLACES = {
  3: { enemy: -5, player: 15 },
  6: { enemy: -5, player: 14 },
  7: { enemy: -3, player: 21 },
  10: { enemy: -10, player: 16, most: TOWER_TIER_3 - 1 },
};
/** The grey fort that moves in between, and the smallest garrison of the computer (level rules). */
const BETWEEN_TROOPS = 3;
const MIN_ENEMY_TROOPS = 8;
const MIN_DEFENSE_TROOPS = 10;
/**
 * Islands that need their own nudge. On 49 and 52 fewer than two bots still won without rushing,
 * so the player gets a little more.
 * Island 197 stays as it was: with the start capped as in the rest of chapter 10, hardly a bot won it
 * after the move. It keeps three extra troops instead.
 * On 187 the grey fort in between holds 5: with 3, no bot could win against "Tactician".
 */
const OWN = { 49: { player: 2 }, 52: { player: 2 }, 187: { between: 5 }, 197: { player: 3, stay: true } };

/** Road hops from the nearest player fort, per fort id. */
function hopsFromPlayer(level) {
  const hops = new Map(level.towers.filter((t) => t.owner === PLAYER).map((t) => [t.id, 0]));
  const queue = [...hops.keys()];
  for (let i = 0; i < queue.length; i++) {
    for (const [a, b] of level.links) {
      let next = null;
      if (a === queue[i]) next = b;
      else if (b === queue[i]) next = a;
      if (next && !hops.has(next)) {
        hops.set(next, hops.get(queue[i]) + 1);
        queue.push(next);
      }
    }
  }
  return hops;
}

/** The level with the computer one road further away, or the level itself where nothing has to move. */
export function moveEnemyBack(level, chapter) {
  const places = START_PLACES[chapter];
  if (!places) return level;
  const enemies = level.towers.filter((t) => isEnemy(t.owner));
  if (enemies.length !== 1) return level;
  const [enemy] = enemies;
  const hops = hopsFromPlayer(level);
  if (hops.get(enemy.id) !== 1) return level;
  const start = level.towers.find((t) => t.owner === PLAYER);
  const own = OWN[level.id] || {};
  if (own.stay) return { ...level, towers: level.towers.map((t) => (t === start ? { ...t, troops: t.troops + own.player } : t)) };
  const fromStart = (t) => Math.hypot(t.x - start.x, t.y - start.y);
  const [to] = level.towers
    .filter((t) => t.owner === NEUTRAL && hops.get(t.id) > 1)
    .sort((a, b) => hops.get(a.id) - hops.get(b.id) || fromStart(b) - fromStart(a) || (a.id < b.id ? -1 : 1));
  if (!to) return level;
  const least = level.aiStyle === 'defense' ? MIN_DEFENSE_TROOPS : MIN_ENEMY_TROOPS;
  const forPlayer = Math.min(places.most ?? Infinity, start.troops + places.player + (own.player || 0));
  const towers = level.towers.map((t) => {
    if (t.id === enemy.id) return { ...t, x: to.x, y: to.y, troops: Math.max(least, t.troops + places.enemy) };
    if (t.id === to.id) return { ...t, x: enemy.x, y: enemy.y, troops: own.between || BETWEEN_TROOPS };
    if (t === start) return { ...t, troops: forPlayer };
    return t;
  });
  // The two forts trade places, so their names trade places in the roads.
  const swap = (id) => {
    if (id === enemy.id) return to.id;
    return id === to.id ? enemy.id : id;
  };
  return { ...level, towers, links: level.links.map(([a, b]) => [swap(a), swap(b)]) };
}
