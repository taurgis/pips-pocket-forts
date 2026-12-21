// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, toggleStream, hasStream, step, on, MAX_TROOPS, PLAYER, ENEMY, NEUTRAL } from '../src/core/simulation.js';

const level = (towers, links, dummy = true) => ({
  id: 99, name: 'Test', aiCadence: 8,
  towers: dummy ? [...towers, { id: 'dummy', x: 0.5, y: 0.5, owner: ENEMY, troops: 1 }] : towers,
  links,
});
const run = (game, seconds, dt = 1 / 60) => { for (let i = 0; i < Math.ceil(seconds / dt); i++) step(game, dt); };

test('a stream dispatches immediately, then once per second, and toggles off', () => {
  const game = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 5 },
    { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 20 },
  ], [['a', 'b']]));
  let dispatched = 0;
  on(game, 'send', () => { dispatched++; });
  assert.equal(toggleStream(game, 'a', 'b', PLAYER), 'opened');
  assert.equal(hasStream(game, 'a', 'b'), true);
  step(game, DT());
  assert.equal(game.towers[0].troops, 4);
  assert.equal(game.groups.length, 1);
  run(game, 1.01);
  assert.equal(game.towers[0].troops, 3);
  assert.equal(toggleStream(game, 'a', 'b', PLAYER), 'severed');
  const sentBeforeSever = dispatched;
  run(game, 2);
  assert.equal(dispatched, sentBeforeSever);
});

function DT() { return 1 / 60; }

test('illegal streams never change state', () => {
  const game = createGame(level([
    { id: 'a', x: 0, y: 0, owner: NEUTRAL, troops: 5 },
    { id: 'b', x: 1, y: 0, owner: PLAYER, troops: 5 },
    { id: 'c', x: 0.5, y: 1, owner: NEUTRAL, troops: 2 },
  ], [['a', 'b']]));
  assert.equal(toggleStream(game, 'a', 'b', PLAYER), false);
  assert.equal(toggleStream(game, 'b', 'c', PLAYER), false);
  assert.equal(toggleStream(game, 'b', 'b', PLAYER), false);
  assert.equal(game.streams.length, 0);
});

test('regrowth is bounded and an empty stream sends new growth immediately', () => {
  const game = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 1 },
    { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 50 },
  ], [['a', 'b']]));
  toggleStream(game, 'a', 'b', PLAYER);
  step(game, DT());
  assert.equal(game.towers[0].troops, 0);
  run(game, 2.05);
  assert.equal(game.towers[0].troops, 0);
  assert.equal(game.groups.length, 2);
  game.towers[0].troops = MAX_TROOPS;
  game.streams.length = 0;
  run(game, 20);
  assert.equal(game.towers[0].troops, MAX_TROOPS);
});

test('arrival combat captures, reinforces, and emits win and lose exactly once', () => {
  const winning = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 40 },
    { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 3 },
  ], [['a', 'b']], false));
  let wins = 0;
  on(winning, 'win', () => wins++);
  toggleStream(winning, 'a', 'b', PLAYER);
  run(winning, 30);
  assert.equal(winning.phase, 'won');
  assert.equal(wins, 1);
  assert.equal(winning.towers[1].owner, PLAYER);

  const losing = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 1 },
    { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 20 },
  ], [['a', 'b']], false));
  let losses = 0;
  on(losing, 'lose', () => losses++);
  toggleStream(losing, 'b', 'a', ENEMY);
  run(losing, 20);
  assert.equal(losing.phase, 'lost');
  assert.equal(losses, 1);
});

test('capturing a source severs its outgoing streams', () => {
  const game = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 10 },
    { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 3 },
  ], [['a', 'b']]));
  toggleStream(game, 'a', 'b', PLAYER);
  game.towers[0].owner = ENEMY;
  step(game, 0.1);
  assert.equal(game.streams.length, 0);
});
