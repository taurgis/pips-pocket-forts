/**
 * @file A calm start on the two-front islands: two or more computer colours, and a road from a
 * player's fort to a computer fort as the island starts. There the computer attacked after about 6 s.
 */
import { PLAYER, isEnemy } from './simulation.js';

/** Seconds of battle before the computer attacks the player there. It does everything else. */
export const CALM_SECONDS = 12;
/** The answer per level, so that the roads are looked through once and not every game step. */
const answers = new WeakMap();

export function twoFronts(level) {
  if (!level?.links) return false;
  let answer = answers.get(level);
  if (answer === undefined) {
    const owner = new Map(level.towers.map((tower) => [tower.id, tower.owner]));
    const colours = new Set(level.towers.map((tower) => tower.owner).filter(isEnemy));
    const faces = (a, b) => owner.get(a) === PLAYER && isEnemy(owner.get(b));
    answer = colours.size > 1 && level.links.some(([a, b]) => faces(a, b) || faces(b, a));
    answers.set(level, answer);
  }
  return answer;
}

/**
 * Does the computer leave the player's forts alone at this moment of the battle? A rule for the
 * islands of the game, which all belong to a chapter; the small made-up ones of the tests do not.
 */
export function sparesPlayer(game) {
  return game.time < CALM_SECONDS && Boolean(game.level?.chapter) && twoFronts(game.level);
}
