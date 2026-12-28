import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { dailyIsland } from '../src/levels/daily.js';
import { isEnemy, PLAYER, NEUTRAL } from '../src/core/simulation.js';
import { moveEnemyBack } from '../src/levels/start-places.js';

/** The first island on which the player starts with two forts facing two computer colours. */
const FIRST_TWO_FRONTS = 55;

const enemiesOf = (level) => level.towers.filter((tower) => isEnemy(tower.owner));
const nextDoor = (level) => {
  const mine = new Set(level.towers.filter((tower) => tower.owner === PLAYER).map((tower) => tower.id));
  const theirs = new Set(enemiesOf(level).map((tower) => tower.id));
  return level.links.some(([a, b]) => (mine.has(a) && theirs.has(b)) || (mine.has(b) && theirs.has(a)));
};

test('a lone computer fort never starts next door to the player', () => {
  const lone = LEVELS.filter((level) => enemiesOf(level).length === 1);
  assert.ok(lone.length >= 90, `only ${lone.length} islands with one computer fort`);
  assert.deepEqual(lone.filter(nextDoor).map((level) => level.id), []);
});

test('next door only on two-front islands: two player forts against two or more computer colours', () => {
  for (const level of LEVELS.filter(nextDoor)) {
    const starts = level.towers.filter((tower) => tower.owner === PLAYER);
    const colours = new Set(enemiesOf(level).map((tower) => tower.owner));
    assert.ok(level.id >= FIRST_TWO_FRONTS, `island ${level.id}: too early to start next to the computer`);
    assert.ok(starts.length >= 2 && colours.size >= 2, `island ${level.id}: starts next to the computer`);
  }
});

test('the island of the day never starts next door to the computer', () => {
  for (let day = 0; day < 120; day++) {
    for (const unlocked of [1, 21, 41, 61, 81, 101]) {
      const date = new Date(2027, 0, 1 + day);
      assert.equal(nextDoor(dailyIsland(date, unlocked)), false, `${date.toDateString()}, island ${unlocked} reached`);
    }
  }
});

test('moving back swaps two forts and leaves roads and places as they were', () => {
  const level = {
    id: 41,
    aiStyle: 'balanced',
    towers: [
      { id: 'p', owner: PLAYER, troops: 20, x: 0.5, y: 0.9 },
      { id: 'e1', owner: 'enemy', troops: 14, x: 0.5, y: 0.6 },
      { id: 'n1', owner: NEUTRAL, troops: 6, x: 0.5, y: 0.3 },
    ],
    links: [['p', 'e1'], ['e1', 'n1']],
  };
  const moved = moveEnemyBack(level, 3);
  const at = (l, id) => l.towers.find((tower) => tower.id === id);
  const roads = (l) => l.links.map(([a, b]) => [a, b].map((id) => `${at(l, id).x},${at(l, id).y}`).sort().join(' ')).sort();
  assert.deepEqual(roads(moved), roads(level));
  assert.deepEqual([at(moved, 'e1').y, at(moved, 'n1').y], [0.3, 0.6]);
  assert.equal(nextDoor(moved), false);
  assert.deepEqual([at(moved, 'e1').troops, at(moved, 'n1').troops], [9, 3]);
  assert.equal(at(moved, 'p').troops, 35);
  assert.equal(at(level, 'e1').troops, 14, 'the level handed in is left alone');
});

test('a chapter or island that needs no move comes back as it was', () => {
  const level = LEVELS.find((entry) => entry.id === 41);
  assert.equal(moveEnemyBack(level, 4), level);
  assert.equal(moveEnemyBack(level, 3), level, 'already moved, so nothing is next door');
});
