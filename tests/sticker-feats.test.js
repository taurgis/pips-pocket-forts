// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, toggleStream, emit, linkKey } from '../src/core/simulation.js';
import {
  FEATS, FEAT_IDS, FEAT_GROUPS, createStickerTracker, recordFeat,
} from '../src/core/sticker-feats.js';
import { LEVELS } from '../src/levels/index.js';
import { simulateLevel } from '../src/core/level-runner.js';

const DT = 1 / 30;
const tower = (id, x, y, owner, troops, extra = {}) => ({ id, x, y, owner, troops, ...extra });

function setup(towers, links, { kinds, balloons, tiers = false } = {}) {
  const level = { id: 999, towers, links, linkKinds: kinds, balloonIds: balloons };
  const game = createGame(level, { enableTiers: tiers });
  const got = [];
  const tracker = createStickerTracker(game, (id, towerId) => got.push([id, towerId]));
  return { game, tracker, got, ids: () => got.map((entry) => entry[0]) };
}

function run(sim, seconds) {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i += 1) {
    step(sim.game, DT);
    sim.tracker.tick(sim.game);
  }
}

function runUntil(sim, predicate, max = 60) {
  for (let t = 0; t < max && !predicate(); t += DT) {
    step(sim.game, DT);
    sim.tracker.tick(sim.game);
  }
}
const ownerOf = (sim, id) => sim.game.towers.find((t) => t.id === id).owner;

const open = (sim, from, to, owner = 'player') => toggleStream(sim.game, from, to, owner);

test('catalogue: 28 unique feats on 5 pages, every id and group is well formed', () => {
  assert.equal(FEATS.length, 28);
  assert.equal(new Set(FEAT_IDS).size, 28);
  for (const feat of FEATS) {
    assert.match(feat.id, /^[a-z][A-Za-z0-9]{1,23}$/);
    assert.ok(FEAT_GROUPS.includes(feat.group));
    assert.ok([1, 2, 3].includes(feat.level));
  }
  for (const group of FEAT_GROUPS) assert.ok(FEATS.some((feat) => feat.group === group));
});

test('first capture, one fort: never earned by merely finishing a level', () => {
  const sim = setup([tower('P', 0.2, 0.5, 'player', 12), tower('E', 0.8, 0.5, 'enemy', 1)], [['P', 'E']]);
  open(sim, 'P', 'E');
  run(sim, 8);
  assert.equal(sim.game.phase, 'won');
  assert.deepEqual(sim.ids(), ['first'], 'a plain one-fort win yields only the first-capture sticker');
});

test('a quiet game earns nothing (no streams, tiers on, two minutes)', () => {
  const sim = setup(
    [tower('P', 0.2, 0.5, 'player', 10), tower('N', 0.5, 0.5, 'neutral', 3), tower('E', 0.8, 0.5, 'enemy', 10)],
    [['P', 'N'], ['N', 'E']],
    { tiers: true },
  );
  run(sim, 120);
  assert.deepEqual(sim.ids(), [], 'waiting around while forts grow is not a feat');
});

test('bridge, tunnel and balloon captures', () => {
  const kinds = { [linkKey('P', 'B')]: 'bridge', [linkKey('P', 'T')]: 'tunnel' };
  const sim = setup(
    [tower('P', 0.5, 0.5, 'player', 60, { special: 'balloon' }), tower('B', 0.2, 0.5, 'neutral', 1), tower('T', 0.8, 0.5, 'neutral', 1), tower('A', 0.5, 0.1, 'neutral', 1), tower('E', 0.95, 0.95, 'enemy', 60)],
    [['P', 'B'], ['P', 'T']],
    { kinds, balloons: ['P'] },
  );
  open(sim, 'P', 'B'); open(sim, 'P', 'T'); open(sim, 'P', 'A'); // A has no road: the balloon drops in
  run(sim, 6);
  assert.ok(sim.ids().includes('bridge'));
  assert.ok(sim.ids().includes('tunnel'));
  assert.ok(sim.ids().includes('balloon'));
  assert.ok(sim.ids().includes('explorer'), 'bridge + tunnel + air in one battle');
});

test('take a balloon fort', () => {
  const sim = setup([tower('P', 0.2, 0.5, 'player', 20), tower('B', 0.8, 0.5, 'enemy', 1, { special: 'balloon' }), tower('E', 0.9, 0.9, 'enemy', 30)], [['P', 'B']]);
  open(sim, 'P', 'B');
  run(sim, 6);
  assert.ok(sim.ids().includes('takeBalloon'));
});

test('double attack and pincer (from opposite sides); same side is a double but no pincer', () => {
  const opposite = setup(
    [tower('A', 0.1, 0.5, 'player', 30), tower('B', 0.9, 0.5, 'player', 30), tower('E', 0.5, 0.5, 'enemy', 2), tower('F', 0.5, 0.95, 'enemy', 40)],
    [['A', 'E'], ['B', 'E'], ['E', 'F']],
  );
  open(opposite, 'A', 'E'); open(opposite, 'B', 'E');
  run(opposite, 6);
  assert.ok(opposite.ids().includes('double'));
  assert.ok(opposite.ids().includes('pincer'));

  const sameSide = setup(
    [tower('A', 0.1, 0.4, 'player', 30), tower('B', 0.1, 0.6, 'player', 30), tower('E', 0.6, 0.5, 'enemy', 2), tower('F', 0.9, 0.5, 'enemy', 40)],
    [['A', 'E'], ['B', 'E'], ['E', 'F']],
  );
  open(sameSide, 'A', 'E'); open(sameSide, 'B', 'E');
  run(sameSide, 6);
  assert.ok(sameSide.ids().includes('double'));
  assert.ok(!sameSide.ids().includes('pincer'));
});

test('twin, chain, neutral sweep and kingdom from a quick run of captures', () => {
  const sim = setup(
    [tower('P', 0.5, 0.5, 'player', 80), tower('N1', 0.1, 0.5, 'neutral', 1), tower('N2', 0.9, 0.5, 'neutral', 1), tower('N3', 0.5, 0.1, 'neutral', 1), tower('N4', 0.5, 0.9, 'neutral', 1), tower('E', 0.95, 0.95, 'enemy', 50)],
    [['P', 'N1'], ['P', 'N2'], ['P', 'N3'], ['P', 'N4'], ['N4', 'E']],
  );
  for (const id of ['N1', 'N2', 'N3', 'N4']) open(sim, 'P', id);
  run(sim, 8);
  const ids = sim.ids();
  for (const id of ['twin', 'chain', 'neutralSweep', 'kingdom', 'juggler']) assert.ok(ids.includes(id), id);
});

test('twin/chain need quick captures: slow ones do not count', () => {
  const sim = setup(
    [tower('P', 0.2, 0.5, 'player', 80), tower('N1', 0.5, 0.5, 'neutral', 1), tower('N2', 0.8, 0.5, 'neutral', 1), tower('E', 0.9, 0.9, 'enemy', 50)],
    [['P', 'N1'], ['N1', 'N2'], ['N2', 'E']],
  );
  open(sim, 'P', 'N1');
  run(sim, 5);
  open(sim, 'N1', 'N2');
  run(sim, 8);
  assert.ok(sim.ids().includes('first'));
  assert.ok(!sim.ids().includes('twin'));
  assert.ok(!sim.ids().includes('chain'));
});

test('clash and hold the road (5 clashes within 10 s)', () => {
  const sim = setup([tower('P', 0.1, 0.5, 'player', 30), tower('E', 0.9, 0.5, 'enemy', 30)], [['P', 'E']]);
  open(sim, 'P', 'E'); open(sim, 'E', 'P', 'enemy');
  run(sim, 9);
  assert.ok(sim.ids().includes('clash'));
  assert.ok(sim.ids().includes('hold'));
});

test('helper: sending troops to a fort that enemy troops are marching on', () => {
  const sim = setup(
    [tower('A', 0.1, 0.5, 'player', 30), tower('B', 0.5, 0.5, 'player', 3), tower('E', 0.9, 0.5, 'enemy', 30)],
    [['A', 'B'], ['B', 'E']],
  );
  open(sim, 'E', 'B', 'enemy');
  run(sim, 1);
  open(sim, 'A', 'B');
  run(sim, 2);
  assert.ok(sim.ids().includes('helper'));
});

test('just enough: a well-garrisoned fort falls to a tight attack (little marching in behind)', () => {
  const sim = setup([tower('P', 0.2, 0.5, 'player', 30), tower('N', 0.8, 0.5, 'neutral', 9), tower('E', 0.9, 0.9, 'enemy', 40)], [['P', 'N'], ['N', 'E']]);
  run(sim, 0.5); // the tracker sees the garrison of 9
  sim.game.towers.find((t) => t.id === 'N').troops = 0; // it empties quickly (e.g. a friend attacked it)
  open(sim, 'P', 'N');
  run(sim, 4);
  assert.equal(ownerOf(sim, 'N'), 'player');
  assert.ok(sim.ids().includes('justEnough'));
});

test('giant: a fort that held a big crowd falls', () => {
  const sim = setup([tower('P', 0.2, 0.5, 'player', 70), tower('E', 0.8, 0.5, 'enemy', 14), tower('F', 0.9, 0.9, 'enemy', 40)], [['P', 'E'], ['E', 'F']]);
  run(sim, 0.5);
  sim.game.towers.find((t) => t.id === 'E').troops = 0;
  open(sim, 'P', 'E');
  run(sim, 8);
  assert.ok(sim.ids().includes('giant'));
});

test('a calm, small fort is neither giant nor just-enough', () => {
  const sim = setup([tower('P', 0.2, 0.5, 'player', 30), tower('E', 0.8, 0.5, 'enemy', 2), tower('F', 0.9, 0.9, 'enemy', 40)], [['P', 'E'], ['E', 'F']]);
  open(sim, 'P', 'E');
  run(sim, 8);
  assert.deepEqual(sim.ids(), ['first']);
});

test('rainbow: forts of two different enemies', () => {
  const sim = setup(
    [tower('P', 0.5, 0.5, 'player', 40), tower('R', 0.1, 0.5, 'enemy', 1), tower('G', 0.9, 0.5, 'enemy2', 1), tower('X', 0.5, 0.95, 'enemy3', 60)],
    [['P', 'R'], ['P', 'G'], ['P', 'X']],
  );
  open(sim, 'P', 'R'); open(sim, 'P', 'G');
  run(sim, 6);
  assert.ok(sim.ids().includes('rainbow'));
});

test('snipe: strike a fort that is draining itself; no snipe when it is not', () => {
  const draining = setup([tower('P', 0.1, 0.5, 'player', 30), tower('E', 0.5, 0.5, 'enemy', 3), tower('F', 0.9, 0.5, 'neutral', 40)], [['P', 'E'], ['E', 'F']]);
  open(draining, 'E', 'F', 'enemy');
  open(draining, 'P', 'E');
  run(draining, 10);
  assert.ok(draining.ids().includes('snipe'));

  const calm = setup([tower('P', 0.1, 0.5, 'player', 30), tower('E', 0.5, 0.5, 'enemy', 3), tower('F', 0.9, 0.5, 'neutral', 40)], [['P', 'E'], ['E', 'F']]);
  open(calm, 'P', 'E');
  run(calm, 10);
  assert.ok(calm.ids().includes('first'));
  assert.ok(!calm.ids().includes('snipe'));
});

test('rescue: retake your fort within 10 seconds, not after a long time', () => {
  const make = () => setup(
    [tower('A', 0.1, 0.5, 'player', 40), tower('C', 0.5, 0.1, 'player', 40), tower('B', 0.5, 0.5, 'player', 0), tower('E', 0.9, 0.5, 'enemy', 60)],
    [['A', 'B'], ['C', 'B'], ['B', 'E']],
  );
  const quick = make();
  open(quick, 'E', 'B', 'enemy');
  runUntil(quick, () => ownerOf(quick, 'B') === 'enemy');
  assert.equal(ownerOf(quick, 'B'), 'enemy');
  open(quick, 'E', 'B', 'enemy'); // stop the enemy stream
  open(quick, 'A', 'B'); open(quick, 'C', 'B');
  runUntil(quick, () => ownerOf(quick, 'B') === 'player', 9);
  assert.ok(quick.ids().includes('rescue'));

  const slow = make();
  open(slow, 'E', 'B', 'enemy');
  runUntil(slow, () => ownerOf(slow, 'B') === 'enemy');
  open(slow, 'E', 'B', 'enemy');
  run(slow, 14);
  open(slow, 'A', 'B'); open(slow, 'C', 'B');
  runUntil(slow, () => ownerOf(slow, 'B') === 'player', 20);
  assert.equal(ownerOf(slow, 'B'), 'player');
  assert.ok(!slow.ids().includes('rescue'));
});

test('stop the big attack: announced, launched, and your fort is still yours; not when called off or lost', () => {
  const announce = (sim, phase) => emit(sim.game, 'aiIntent', { phase, owner: 'enemy', target: 'P', sources: ['E'], strength: 10, delay: 3 });
  const make = () => setup([tower('P', 0.2, 0.5, 'player', 30), tower('E', 0.8, 0.5, 'enemy', 30)], [['P', 'E']]);

  const held = make();
  announce(held, 'gathering'); run(held, 3); announce(held, 'launch'); run(held, 15);
  assert.ok(held.ids().includes('stopBig'));

  const cancelled = make();
  announce(cancelled, 'gathering'); run(cancelled, 3); announce(cancelled, 'cancel'); run(cancelled, 20);
  assert.ok(!cancelled.ids().includes('stopBig'), 'a called-off attack is not your merit');

  const lost = make();
  announce(lost, 'gathering'); run(lost, 1); announce(lost, 'launch');
  lost.game.towers[0].owner = 'enemy';
  run(lost, 20);
  assert.ok(!lost.ids().includes('stopBig'));

  const stale = make();
  announce(stale, 'gathering'); run(stale, 30);
  assert.ok(!stale.ids().includes('stopBig'), 'never launched: nothing to stop');
});

test('last fort standing: one fort left, attacked, still yours after 15 s', () => {
  const sim = setup(
    [tower('A', 0.2, 0.5, 'player', 70), tower('B', 0.5, 0.5, 'player', 0), tower('E', 0.8, 0.5, 'enemy', 80)],
    [['A', 'B'], ['B', 'E'], ['A', 'E']],
  );
  open(sim, 'E', 'B', 'enemy');
  runUntil(sim, () => ownerOf(sim, 'B') === 'enemy');
  open(sim, 'E', 'B', 'enemy');
  open(sim, 'E', 'A', 'enemy');
  run(sim, 20);
  assert.equal(ownerOf(sim, 'A'), 'player');
  assert.ok(sim.ids().includes('lastFort'));
});

test('grow a fort (tier 2 / tier 3) only counts once the player is playing', () => {
  const idle = setup([tower('P', 0.2, 0.5, 'player', 11), tower('E', 0.8, 0.5, 'enemy', 5)], [['P', 'E']], { tiers: true });
  run(idle, 6);
  assert.ok(!idle.ids().includes('tier2'));

  const sim = setup([tower('P', 0.2, 0.5, 'player', 11), tower('Q', 0.5, 0.5, 'player', 27), tower('E', 0.8, 0.5, 'enemy', 50)], [['P', 'Q'], ['Q', 'E']], { tiers: true });
  open(sim, 'P', 'Q');
  run(sim, 6);
  assert.ok(sim.ids().includes('tier2'));
  const big = setup([tower('Q', 0.5, 0.5, 'player', 27), tower('R', 0.2, 0.5, 'player', 5), tower('E', 0.8, 0.5, 'enemy', 50)], [['Q', 'R'], ['R', 'E']], { tiers: true });
  open(big, 'R', 'E');
  run(big, 4);
  assert.ok(big.ids().includes('tier3'));
});

test('win feats: flawless, quick win, comeback — only for wins, only when clever', () => {
  const towers = () => [tower('P', 0.5, 0.5, 'player', 80), tower('N1', 0.1, 0.5, 'neutral', 1), tower('N2', 0.9, 0.5, 'neutral', 1), tower('N3', 0.5, 0.1, 'neutral', 1), tower('E', 0.5, 0.9, 'enemy', 1)];
  const links = [['P', 'N1'], ['P', 'N2'], ['P', 'N3'], ['P', 'E']];
  const fast = setup(towers(), links);
  for (const id of ['N1', 'N2', 'N3', 'E']) open(fast, 'P', id);
  run(fast, 10);
  assert.equal(fast.game.phase, 'won');
  assert.ok(fast.ids().includes('flawless'));
  assert.ok(fast.ids().includes('quickWin'));

  const slow = setup(towers(), links);
  run(slow, 100);
  for (const t of slow.game.towers) if (t.id !== 'P') t.troops = 1;
  for (const id of ['N1', 'N2', 'N3', 'E']) open(slow, 'P', id);
  run(slow, 10);
  assert.equal(slow.game.phase, 'won');
  assert.ok(slow.ids().includes('flawless'));
  assert.ok(!slow.ids().includes('quickWin'), 'a slow win is not a quick win');

  const comeback = setup(
    [tower('P', 0.5, 0.5, 'player', 40), tower('N', 0.1, 0.5, 'neutral', 1), tower('E1', 0.9, 0.5, 'enemy', 30), tower('E2', 0.9, 0.2, 'enemy', 30), tower('E3', 0.9, 0.8, 'enemy', 30)],
    [['P', 'N'], ['P', 'E1']],
  );
  open(comeback, 'P', 'N');
  run(comeback, 5);
  assert.ok(comeback.ids().includes('first'));
  for (const t of comeback.game.towers) if (t.owner === 'enemy') t.owner = 'player';
  run(comeback, 1);
  assert.equal(comeback.game.phase, 'won');
  assert.ok(comeback.ids().includes('comebackWin'));
  assert.ok(!comeback.ids().includes('flawless'), 'only 1 capture');
});

test('a lost battle yields no win feats and a fort lost breaks flawless', () => {
  const sim = setup(
    [tower('P', 0.2, 0.5, 'player', 6), tower('N', 0.5, 0.5, 'neutral', 1), tower('E', 0.8, 0.5, 'enemy', 99)],
    [['P', 'N'], ['N', 'E'], ['P', 'E']],
  );
  open(sim, 'P', 'N');
  run(sim, 5);
  open(sim, 'P', 'N');
  open(sim, 'E', 'P', 'enemy');
  open(sim, 'E', 'N', 'enemy');
  runUntil(sim, () => sim.game.phase === 'lost', 120);
  assert.equal(sim.game.phase, 'lost');
  for (const id of ['flawless', 'quickWin', 'comebackWin']) assert.ok(!sim.ids().includes(id), id);
});

test('each feat fires once per battle and reports the fort where it happened', () => {
  const sim = setup([tower('P', 0.5, 0.5, 'player', 80), tower('N1', 0.1, 0.5, 'neutral', 1), tower('N2', 0.9, 0.5, 'neutral', 1), tower('E', 0.5, 0.9, 'enemy', 40)], [['P', 'N1'], ['P', 'N2']]);
  open(sim, 'P', 'N1'); open(sim, 'P', 'N2');
  run(sim, 6);
  assert.equal(new Set(sim.ids()).size, sim.ids().length);
  assert.ok(['N1', 'N2'].includes(sim.got.find(([id]) => id === 'first')[1]));
  assert.deepEqual(sim.tracker.list(), sim.ids());
});

test('tracker survives a throwing callback and junk events', () => {
  const sim = setup([tower('P', 0.2, 0.5, 'player', 12), tower('E', 0.8, 0.5, 'enemy', 1)], [['P', 'E']]);
  const game = createGame({ id: 1, towers: [tower('P', 0.2, 0.5, 'player', 12), tower('E', 0.8, 0.5, 'enemy', 1)], links: [['P', 'E']] });
  createStickerTracker(game, () => { throw new Error('ui broke'); });
  toggleStream(game, 'P', 'E', 'player');
  for (let i = 0; i < 300; i += 1) step(game, DT);
  assert.equal(game.phase, 'won');
  emit(sim.game, 'aiIntent', undefined);
  emit(sim.game, 'aiIntent', { phase: 'gathering', owner: 'player', target: 'zzz' });
  emit(sim.game, 'clash', { ownerA: 'enemy', ownerB: 'enemy' });
});

test('recordFeat counts per feat, flags the first time, ignores unknown ids', () => {
  const store = { stickers: {} };
  assert.equal(recordFeat(store, 'bridge'), true);
  assert.equal(recordFeat(store, 'bridge'), false);
  assert.equal(recordFeat(store, 'nope'), false);
  assert.deepEqual(store.stickers, { bridge: 2 });
  const bare = {};
  assert.equal(recordFeat(bare, 'first'), true);
  assert.deepEqual(bare.stickers, { first: 1 });
});

function trackedRun(level, profile) {
  let tracker = null;
  simulateLevel(level, {
    profile,
    onGame: (game) => { tracker = createStickerTracker(game); },
    onStep: (game) => tracker.tick(game),
  });
  return tracker.list();
}

test('deterministic: the same bot run earns the same stickers in the same order', () => {
  for (const id of [1, 5, 31, 142]) {
    const level = LEVELS.find((l) => l.id === id);
    assert.deepEqual(trackedRun(level, 'aggressive'), trackedRun(level, 'aggressive'), `level ${id}`);
  }
});

test('bots earn a broad set of stickers over the early campaign (real levels, real AI)', () => {
  const seen = new Set();
  for (const id of [1, 4, 9, 18, 31, 55, 142, 163]) {
    const level = LEVELS.find((l) => l.id === id);
    for (const profile of ['rush', 'kid']) for (const feat of trackedRun(level, profile)) seen.add(feat);
  }
  assert.ok(seen.size >= 12, `only ${seen.size} feats: ${[...seen].join(', ')}`);
  assert.ok(seen.has('first'));
});
