import test from 'node:test';
import assert from 'node:assert/strict';
import { MASTER_LEVELS, generateMasterLevels, MASTER_DEFAULT_SEED } from '../src/levels/master-levels.js';
import { generateExtraLevels } from '../src/levels/generated-levels.js';
import {
  createGame, step, toggleStream, canReach, linkKey, linkKind, GROUP_SPEED, PLAYER, ENEMY, isEnemy,
} from '../src/core/simulation.js';
import { en } from '../src/ui/locales/en.js';

test('master campaign contains 80 deterministic levels with ids 121..200 across chapters 7..10', () => {
  assert.equal(MASTER_LEVELS.length, 80);
  assert.deepEqual(MASTER_LEVELS.map((l) => l.id), Array.from({ length: 80 }, (_, i) => 121 + i));
  assert.deepEqual(generateMasterLevels(MASTER_DEFAULT_SEED), MASTER_LEVELS);
  for (const level of MASTER_LEVELS) {
    assert.ok(level.chapter >= 7 && level.chapter <= 10);
    assert.ok(level.variant >= 1 && level.variant <= 20);
    assert.ok(typeof en.levels[level.id] === 'string' && en.levels[level.id].length > 0);
  }
});

test('chapters 7-10 feature bridges, tunnels, balloon treehouses, and combined grand strategy', () => {
  const byChapter = (ch) => MASTER_LEVELS.filter((l) => l.chapter === ch);

  for (const level of byChapter(7)) {
    assert.ok(Object.values(level.linkKinds).includes('bridge'), `L${level.id} missing bridge`);
  }
  for (const level of byChapter(8)) {
    assert.ok(Object.values(level.linkKinds).includes('tunnel'), `L${level.id} missing tunnel`);
  }
  for (const level of byChapter(9)) {
    assert.ok(level.balloonIds.length >= 1, `L${level.id} missing balloon fort`);
  }
  for (const level of byChapter(10)) {
    const kinds = Object.values(level.linkKinds);
    assert.ok(kinds.includes('bridge'), `L${level.id} missing bridge`);
    assert.ok(kinds.includes('tunnel'), `L${level.id} missing tunnel`);
    assert.ok(level.balloonIds.length >= 1, `L${level.id} missing balloon fort`);
  }
});

test('balloon treehouses are never a starting fort: always neutral, one per level, reachable', () => {
  for (const level of MASTER_LEVELS.filter((l) => l.balloonIds.length)) {
    assert.equal(level.balloonIds.length, 1, `L${level.id} has more than one balloon fort`);
    const tower = level.towers.find((t) => t.id === level.balloonIds[0]);
    assert.ok(tower, `L${level.id} balloon id not a tower`);
    assert.equal(tower.owner, 'neutral', `L${level.id} balloon fort ${tower.id} starts as ${tower.owner}; it must be won first`);
  }
});

test('sawtooth breather variants (1 and 11) have gentler aiCadence than peaks (9, 10, 19, 20)', () => {
  for (let ch = 7; ch <= 10; ch++) {
    const levels = MASTER_LEVELS.filter((l) => l.chapter === ch);
    const breathers = levels.filter((l) => l.variant === 1 || l.variant === 11);
    const peaks = levels.filter((l) => l.variant === 9 || l.variant === 10 || l.variant === 19 || l.variant === 20);
    const avgBreather = breathers.reduce((s, l) => s + l.aiCadence, 0) / breathers.length;
    const avgPeak = peaks.reduce((s, l) => s + l.aiCadence, 0) / peaks.length;
    assert.ok(avgBreather > avgPeak, `chapter ${ch} breathers must be gentler than peaks`);
  }
});

test('master campaign allocates enemy troop deltas across total enemy faction rather than per fort', () => {
  const baseLevels = generateExtraLevels(MASTER_DEFAULT_SEED);
  for (let i = 0; i < MASTER_LEVELS.length; i++) {
    const level = MASTER_LEVELS[i];
    const source = baseLevels[i];
    const enemyTroops = level.towers.filter((t) => isEnemy(t.owner)).map((t) => t.troops);
    const sourceEnemyTotal = source.towers.filter((t) => isEnemy(t.owner)).reduce((s, t) => s + t.troops, 0);
    const masterEnemyTotal = enemyTroops.reduce((s, t) => s + t, 0);
    const playerTotal = level.towers.filter((t) => t.owner === PLAYER).reduce((s, t) => s + t.troops, 0);

    assert.ok(Math.max(...enemyTroops) - Math.min(...enemyTroops) <= 1,
      `L${level.id}: uneven enemy fort distribution ${enemyTroops}`);
    assert.ok(masterEnemyTotal - sourceEnemyTotal <= 3,
      `L${level.id}: enemy delta ${masterEnemyTotal - sourceEnemyTotal} should not multiply by enemy count`);
    if (enemyTroops.length === 3) {
      assert.ok(playerTotal / masterEnemyTotal >= 0.75,
        `L${level.id}: 3-enemy ratio ${(playerTotal / masterEnemyTotal).toFixed(2)} (${playerTotal} vs ${masterEnemyTotal}) too steep`);
    }
  }
});

test('bridge links move faster (1.22x) than regular roads', () => {
  const level = {
    id: 901,
    name: 'Bridge Test',
    aiCadence: 10,
    towers: [
      { id: 'p', x: 0.2, y: 0.5, owner: PLAYER, troops: 10 },
      { id: 'n', x: 0.8, y: 0.5, owner: 'neutral', troops: 10 },
    ],
    links: [['p', 'n']],
    linkKinds: { [linkKey('p', 'n')]: 'bridge' },
  };
  const game = createGame(level);
  assert.equal(linkKind(game, 'p', 'n'), 'bridge');
  assert.equal(toggleStream(game, 'p', 'n', PLAYER), 'opened');
  step(game, 0.5);
  assert.equal(game.groups.length, 1);
  assert.ok(Math.abs(game.groups[0].progress - 0.5 * GROUP_SPEED * 1.22) < 1e-6);
});

test('tunnel links move faster (1.45x) and are immune to mid-road clashes', () => {
  const level = {
    id: 902,
    name: 'Tunnel Test',
    aiCadence: 10,
    towers: [
      { id: 'p', x: 0.2, y: 0.5, owner: PLAYER, troops: 10 },
      { id: 'e', x: 0.8, y: 0.5, owner: ENEMY, troops: 10 },
    ],
    links: [['p', 'e']],
    linkKinds: { [linkKey('p', 'e')]: 'tunnel' },
  };
  const game = createGame(level);
  assert.equal(linkKind(game, 'p', 'e'), 'tunnel');
  toggleStream(game, 'p', 'e', PLAYER);
  toggleStream(game, 'e', 'p', ENEMY);
  step(game, 0.5);
  step(game, 0.5);
  // Opposing tunnel groups pass right past each other without cancelling.
  assert.ok(game.groups.length >= 2);
  assert.equal(game.groups[0].kind, 'tunnel');
  assert.ok(game.groups.some((g) => g.progress > 0.5));
});

test('balloon treehouses can launch air-drop streams to non-linked forts', () => {
  const level = {
    id: 903,
    name: 'Balloon Test',
    aiCadence: 10,
    towers: [
      { id: 'p', x: 0.15, y: 0.5, owner: PLAYER, troops: 10 },
      { id: 'n', x: 0.5, y: 0.5, owner: 'neutral', troops: 10 },
      { id: 'e', x: 0.85, y: 0.5, owner: ENEMY, troops: 10 },
    ],
    links: [['p', 'n'], ['n', 'e']],
    balloonIds: ['p'],
  };
  const game = createGame(level);
  assert.equal(canReach(game, 'p', 'e'), true, 'balloon fort can reach distant enemy');
  assert.equal(canReach(game, 'e', 'p'), false, 'non-balloon fort cannot sky-drop back');
  assert.equal(linkKind(game, 'p', 'e'), 'air');
  assert.equal(toggleStream(game, 'p', 'e', PLAYER), 'opened');
  step(game, 0.5);
  assert.equal(game.groups[0].kind, 'air');
  assert.ok(Math.abs(game.groups[0].progress - 0.5 * GROUP_SPEED * 0.88) < 1e-6);
});
