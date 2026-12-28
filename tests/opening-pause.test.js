import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { createGame, step, on, PLAYER } from '../src/core/simulation.js';
import { createAdaptiveAI } from '../src/core/adaptive-ai.js';
import { stepOpponent } from '../src/core/opponent.js';
import { twoFronts, CALM_SECONDS } from '../src/core/next-door.js';
import { getDifficulty, createPlayerModel } from '../src/core/player-model.js';

const DT = 1 / 60;
const SKILLS = [20, 30, 90];

/** When the computer first sends troops anywhere and at the player, in a battle in which the child does nothing. */
function firstMoves(level, skill) {
  const game = createGame(level);
  const ai = createAdaptiveAI({ seed: level.id * 1009 });
  const difficulty = getDifficulty(createPlayerModel({ skill }), 'auto');
  const first = { any: Infinity, player: Infinity };
  on(game, 'stream', (event) => {
    if (event.owner === PLAYER || event.action !== 'opened') return;
    first.any = Math.min(first.any, game.time);
    if (game.towerMap.get(event.to).owner === PLAYER) first.player = Math.min(first.player, game.time);
  });
  while (game.phase === 'playing' && game.time < 40 && first.player === Infinity) {
    step(game, DT);
    stepOpponent(game, ai, DT, difficulty);
  }
  return first;
}

test('on a two-front island the computer leaves the player alone at the start and does everything else', () => {
  const islands = LEVELS.filter(twoFronts);
  assert.equal(islands.length, 100);
  let early = 0;
  for (const level of islands) {
    for (const skill of SKILLS) {
      const first = firstMoves(level, skill);
      assert.ok(first.player >= CALM_SECONDS, `island ${level.id}, skill ${skill}: attacked after ${first.player.toFixed(1)} s`);
      if (first.any < CALM_SECONDS) early++;
    }
  }
  assert.ok(early >= islands.length, `the computer moved early in only ${early} battles`);
});
