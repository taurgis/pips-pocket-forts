import test from 'node:test';
import assert from 'node:assert/strict';
import { MASTER_LEVELS, generateMasterLevels, MASTER_DEFAULT_SEED } from '../src/levels/master-levels.js';
import {
  createGame, step, toggleStream, canReach, linkKey, linkKind, GROUP_SPEED, PLAYER, ENEMY,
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

test('chapters 7, 8, and 10 include at least one player-adjacent bridge or tunnel on every level', () => {
  for (const level of MASTER_LEVELS.filter((l) => l.chapter === 7 || l.chapter === 8 || l.chapter === 10)) {
    const owners = new Map(level.towers.map((t) => [t.id, t.owner]));
    const touchesPlayer = Object.entries(level.linkKinds).some(([key, kind]) => {
      if (kind !== 'bridge' && kind !== 'tunnel') return false;
      const [a, b] = key.split('|');
      return (owners.get(a) === PLAYER) !== (owners.get(b) === PLAYER);
    });
    assert.ok(touchesPlayer, `L${level.id} has no bridge/tunnel connecting a player fort to a non-player fort`);
  }
});

test('balloon treehouses follow R5-compliant placement: one per level, neutral or R5 player fort q', () => {
  for (const level of MASTER_LEVELS.filter((l) => l.balloonIds.length)) {
    assert.equal(level.balloonIds.length, 1, `L${level.id} has more than one balloon fort`);
    const tower = level.towers.find((t) => t.id === level.balloonIds[0]);
    assert.ok(tower, `L${level.id} balloon id not a tower`);
    assert.ok(
      tower.owner === 'neutral' || tower.owner === PLAYER,
      `L${level.id} balloon fort ${tower.id} starts as ${tower.owner}; must be neutral or player`,
    );
    if (tower.owner === PLAYER) {
      const byId = new Map(level.towers.map((t) => [t.id, t]));
      const direct = level.links.filter(([a, b]) => (byId.get(a).owner === PLAYER) !== (byId.get(b).owner === PLAYER)).length;
      const n = level.towers.length;
      assert.ok(n <= 8, `L${level.id} player balloon exceeds 8 forts (${n})`);
      assert.ok((n - 1) + direct <= 9, `L${level.id} player balloon exceeds R5 first moves (${(n - 1) + direct})`);
      const hasOneHopNeutral = level.links.some(([a, b]) => (
        (byId.get(a).owner === PLAYER && byId.get(b).owner === 'neutral')
        || (byId.get(b).owner === PLAYER && byId.get(a).owner === 'neutral')
      ));
      assert.equal(hasOneHopNeutral, false, `L${level.id} should prefer a 1-hop neutral fort over a player balloon`);
    }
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
