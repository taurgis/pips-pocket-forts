import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  createGame, toggleStream, hasStream, step, on, towerById,
  MAX_TROOPS, PLAYER, ENEMY, NEUTRAL,
} from '../src/core/simulation.js';
import { LEVELS } from '../src/levels/index.js';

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

test('mid-road clash preserves (i, j) pairing order, payloads, immunity, and bucket hygiene', () => {
  const game = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 10 },
    { id: 'b', x: 1, y: 0, owner: ENEMY, troops: 10 },
    { id: 'c', x: 0, y: 1, owner: PLAYER, troops: 10 },
    { id: 'd', x: 1, y: 1, owner: ENEMY, troops: 10 },
  ], [['a', 'b'], ['c', 'd']]));

  const clashes = [];
  on(game, 'clash', (payload) => clashes.push(payload));

  const g0 = { from: 'a', to: 'b', owner: PLAYER, count: 3, progress: 0.6, kind: 'road' };
  const g1 = { from: 'c', to: 'd', owner: PLAYER, count: 1, progress: 0.55, kind: 'road' };
  const g2 = { from: 'b', to: 'a', owner: ENEMY, count: 1, progress: 0.45, kind: 'road' };
  const g3 = { from: 'd', to: 'c', owner: ENEMY, count: 1, progress: 0.5, kind: 'road' };
  const g4 = { from: 'b', to: 'a', owner: ENEMY, count: 1, progress: 0.5, kind: 'road' };
  const sameOwner = { from: 'b', to: 'a', owner: PLAYER, count: 2, progress: 0.6, kind: 'road' };
  const tunnelGroup = { from: 'b', to: 'a', owner: ENEMY, count: 2, progress: 0.6, kind: 'tunnel' };
  const airGroup = { from: 'b', to: 'a', owner: ENEMY, count: 2, progress: 0.6, kind: 'air' };

  const groupsRef = game.groups;
  game.groups.push(g0, g1, g2, g3, g4, sameOwner, tunnelGroup, airGroup);

  step(game, DT());

  // Exact (i, j) order: g0 clashes with g2 then g4 before g1 clashes with g3.
  assert.equal(clashes.length, 3);
  assert.equal(clashes[0].from, 'a');
  assert.equal(clashes[0].to, 'b');
  assert.equal(clashes[0].ownerA, PLAYER);
  assert.equal(clashes[0].ownerB, ENEMY);
  assert.equal(clashes[1].from, 'a');
  assert.equal(clashes[1].to, 'b');
  assert.equal(clashes[2].from, 'c');
  assert.equal(clashes[2].to, 'd');

  // Surviving groups keep exact object identity and array is compacted in place.
  assert.equal(game.groups, groupsRef);
  assert.equal(g0.count, 1);
  assert.equal(game.groups.includes(g0), true);
  assert.equal(game.groups.includes(sameOwner), true);
  assert.equal(game.groups.includes(tunnelGroup), true);
  assert.equal(game.groups.includes(airGroup), true);
  assert.equal(game.groups.includes(g1), false);
  assert.equal(game.groups.includes(g2), false);
  assert.equal(game.groups.includes(g3), false);
  assert.equal(game.groups.includes(g4), false);

  // Subsequent step with far-apart opposing groups must not inherit stale max progress.
  clashes.length = 0;
  game.groups.length = 0;
  game.groups.push(
    { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.1, kind: 'road' },
    { from: 'b', to: 'a', owner: ENEMY, count: 1, progress: 0.1, kind: 'road' },
  );
  step(game, DT());
  assert.equal(clashes.length, 0);
  assert.equal(game.groups.length, 2);
});

test('simultaneous arrivals resolve in ascending progress order and preserve group identity', () => {
  const game = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 10 },
    { id: 'b', x: 1, y: 0, owner: NEUTRAL, troops: 2 },
    { id: 'c', x: 0.5, y: 1, owner: ENEMY, troops: 10 },
  ], [['a', 'b'], ['c', 'b']]), { enableClash: false });

  const captures = [];
  on(game, 'capture', (payload) => captures.push(payload));

  const remaining = { from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0.2, kind: 'road' };
  // Inserted out of order: enemy arrives slightly earlier (higher progress after step),
  // then player arrives with equal-or-higher progress.
  const latePlayer = { from: 'a', to: 'b', owner: PLAYER, count: 4, progress: 0.999, kind: 'road' };
  const earlyEnemy = { from: 'c', to: 'b', owner: ENEMY, count: 3, progress: 0.995, kind: 'road' };
  const groupsRef = game.groups;
  game.groups.push(latePlayer, remaining, earlyEnemy);

  step(game, DT());

  assert.equal(game.groups, groupsRef);
  assert.deepEqual(game.groups, [remaining]);
  // Ascending progress order: earlyEnemy (progress ~1.0017) resolves before latePlayer (progress ~1.0057).
  // Neutral starts at 2: enemy(3) captures with 1 left, then player(4) captures with 3 left.
  assert.equal(captures.length, 2);
  assert.equal(captures[0].by, ENEMY);
  assert.equal(captures[1].by, PLAYER);
  assert.equal(towerById(game, 'b').owner, PLAYER);
  assert.equal(towerById(game, 'b').troops, 3);
});

test('stream pruning compacts in place before dispatch and synthetic states work without towerMap', () => {
  const game = createGame(level([
    { id: 'a', x: 0, y: 0, owner: PLAYER, troops: 5 },
    { id: 'b', x: 1, y: 0, owner: PLAYER, troops: 5 },
    { id: 'c', x: 0.5, y: 1, owner: NEUTRAL, troops: 10 },
  ], [['a', 'c'], ['b', 'c']]));

  toggleStream(game, 'a', 'c', PLAYER);
  toggleStream(game, 'b', 'c', PLAYER);
  const streamsRef = game.streams;

  // Flip tower 'a' so its stream must be pruned before tower 'b' dispatches.
  game.towers[0].owner = ENEMY;
  let streamsSeenOnSend = -1;
  on(game, 'send', () => {
    streamsSeenOnSend = game.streams.length;
  });

  step(game, DT());
  assert.equal(game.streams, streamsRef);
  assert.equal(game.streams.length, 1);
  assert.equal(game.streams[0].from, 'b');
  assert.equal(streamsSeenOnSend, 1);

  // Synthetic game state without towerMap falls back cleanly.
  const synthetic = {
    rules: { tiers: false, enemyRegrowth: 2, neutralRegrowth: 2.6, clash: true },
    towers: [
      { id: 'p', x: 0, y: 0, owner: PLAYER, troops: 5, growth: 0, initialTroops: 5, tier: 1 },
      { id: 'e', x: 1, y: 0, owner: ENEMY, troops: 5, growth: 0, initialTroops: 5, tier: 1 },
    ],
    links: [{ a: 'p', b: 'e', kind: 'road' }],
    groups: [],
    streams: [{ from: 'p', to: 'e', owner: PLAYER, timer: 0, kind: 'road' }],
    time: 0,
    phase: 'playing',
    comebackActive: false,
    listeners: {},
  };
  assert.equal(towerById(synthetic, 'p')?.id, 'p');
  step(synthetic, DT());
  assert.equal(synthetic.groups.length, 1);
  assert.equal(synthetic.towers[0].troops, 4);
});

test('step scales sub-quadratically between 60 and 250 groups on Level 200', () => {
  const level200 = LEVELS.find((entry) => entry.id === 200);
  assert.ok(level200, 'Level 200 must exist');

  const seedGroups = (game, count) => {
    game.groups.length = 0;
    for (let i = 0; i < count; i++) {
      const link = game.links[i % game.links.length];
      const forward = (i % 2) === 0;
      game.groups.push({
        from: forward ? link.a : link.b,
        to: forward ? link.b : link.a,
        owner: forward ? PLAYER : ENEMY,
        count: 1,
        progress: 0.02 + ((i * 0.013) % 0.30),
        kind: link.kind || 'road',
      });
    }
  };

  const resetProgress = (game) => {
    for (let i = 0; i < game.groups.length; i++) {
      if (game.groups[i].progress > 0.35) {
        game.groups[i].progress = 0.02 + ((i * 0.013) % 0.30);
      }
    }
  };

  const measure = (groupCount) => {
    const game = createGame(level200);
    seedGroups(game, groupCount);
    for (let i = 0; i < 300; i++) {
      step(game, DT());
      if ((i % 16) === 15) resetProgress(game);
    }
    seedGroups(game, groupCount);
    const steps = 1500;
    const start = performance.now();
    for (let i = 0; i < steps; i++) {
      step(game, DT());
      if ((i % 16) === 15) resetProgress(game);
    }
    const elapsedUs = ((performance.now() - start) * 1000) / steps;
    assert.equal(game.groups.length, groupCount);
    return elapsedUs;
  };

  const us60 = measure(60);
  const us250 = measure(250);
  const ratio = us250 / us60;
  // Quadratic scaling for 250/60 is ~17.4x (baseline ~13.8-14.8x); linear is ~4.2x.
  assert.ok(
    ratio < 9,
    `expected sub-quadratic scaling between 60 (${us60.toFixed(2)} us) and 250 (${us250.toFixed(2)} us) groups, got ${ratio.toFixed(2)}x`,
  );
});
