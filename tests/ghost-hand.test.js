import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMechanicIntros, tutorialKind, pickSuggestion, createGhostMachine,
} from '../src/ui/features/ghost-hand-logic.js';
import { LEVELS } from '../src/levels/index.js';
import { createGame, linkKind } from '../src/core/simulation.js';

test('mechanic intros come from level data and are the first of their kind', () => {
  const intros = findMechanicIntros(LEVELS);
  for (const name of ['bridge', 'tunnel', 'balloon']) assert.ok(Number.isInteger(intros[name]), name);
  assert.equal(tutorialKind(LEVELS[0], intros), 'basic');
  assert.equal(tutorialKind(LEVELS.find((l) => l.id === intros.tunnel), intros), 'tunnel');
  assert.equal(tutorialKind(LEVELS.find((l) => l.id === 10), intros), null);
  assert.equal(tutorialKind(null, intros), null);
  const earlier = LEVELS.filter((l) => l.id < intros.bridge && l.linkKinds && Object.values(l.linkKinds).includes('bridge'));
  assert.equal(earlier.length, 0);
});

test('suggestion is a legal, read-only, mechanic-accurate first move on levels 1-3 and every intro', () => {
  const intros = findMechanicIntros(LEVELS);
  const ids = new Set([1, 2, 3, intros.bridge, intros.tunnel, intros.balloon]);
  for (const level of LEVELS.filter((l) => ids.has(l.id))) {
    const game = createGame(level);
    const before = JSON.stringify(game.towers.map((t) => [t.id, t.owner, t.troops]));
    const kind = tutorialKind(level, intros);
    const move = pickSuggestion(game, kind);
    assert.ok(move, `level ${level.id} has a suggestion`);
    assert.equal(game.streams.length, 0);
    assert.equal(JSON.stringify(game.towers.map((t) => [t.id, t.owner, t.troops])), before);
    const from = game.towers.find((t) => t.id === move.from);
    const to = game.towers.find((t) => t.id === move.to);
    assert.equal(from.owner, 'player');
    assert.notEqual(to.owner, 'player');
    const adjacent = game.links.some((l) => (l.a === move.from && l.b === move.to) || (l.b === move.from && l.a === move.to));
    assert.ok(adjacent || from.special === 'balloon', `level ${level.id} move is reachable`);
    if (kind === 'bridge' || kind === 'tunnel') {
      assert.equal(linkKind(game, move.from, move.to), kind, `level ${level.id} intro demonstrates ${kind}`);
    } else if (kind === 'balloon') {
      assert.equal(from.special, 'balloon', `level ${level.id} intro launches from player balloon fort`);
      assert.equal(adjacent, false, `level ${level.id} intro sky-drops to a non-linked fort`);
      assert.equal(linkKind(game, move.from, move.to), 'air', `level ${level.id} intro uses air route`);
    }
  }
});

test('bridge/tunnel intros prefer a link of that kind when one is available (neutral and enemy fallback)', () => {
  const neutralGame = {
    towers: [
      { id: 'p', owner: 'player', troops: 30 },
      { id: 'a', owner: 'neutral', troops: 4 },
      { id: 'b', owner: 'neutral', troops: 9 },
    ],
    links: [{ a: 'p', b: 'a', kind: 'road' }, { a: 'p', b: 'b', kind: 'bridge' }],
    streams: [],
  };
  assert.deepEqual(pickSuggestion(neutralGame, 'basic'), { from: 'p', to: 'a' });
  assert.deepEqual(pickSuggestion(neutralGame, 'bridge'), { from: 'p', to: 'b' });

  const enemyGame = {
    towers: [
      { id: 'p', owner: 'player', troops: 24 },
      { id: 'q', owner: 'player', troops: 12 },
      { id: 'e1', owner: 'enemy', troops: 10 },
      { id: 'e2', owner: 'enemy2', troops: 14 },
    ],
    links: [
      { a: 'p', b: 'e1', kind: 'road' },
      { a: 'q', b: 'e1', kind: 'tunnel' },
      { a: 'p', b: 'e2', kind: 'bridge' },
    ],
    streams: [],
  };
  assert.deepEqual(pickSuggestion(enemyGame, 'basic'), { from: 'p', to: 'e1' });
  assert.deepEqual(pickSuggestion(enemyGame, 'tunnel'), { from: 'q', to: 'e1' });
  assert.deepEqual(pickSuggestion(enemyGame, 'bridge'), { from: 'p', to: 'e2' });

  assert.equal(pickSuggestion(null), null);
  assert.equal(pickSuggestion({ towers: [{ id: 'x', owner: 'neutral', troops: 1 }], links: [] }), null);
});

test('state machine: delay, hide on stream, return after idle, retire after two successes', () => {
  const m = createGhostMachine();
  m.start('basic'); m.begin();
  m.tick(1.9); assert.equal(m.visible, false);
  m.tick(0.2); assert.equal(m.visible, true);
  m.streamOpened(); assert.equal(m.visible, false);
  m.idle(7); assert.equal(m.visible, false);
  m.idle(8); assert.equal(m.visible, true);
  m.streamOpened();
  m.captured(); assert.equal(m.armed, true);
  m.idle(8); assert.equal(m.visible, true);
  m.captured(); assert.equal(m.armed, false); assert.equal(m.visible, false);
  m.idle(30); assert.equal(m.visible, false);
  m.start('basic'); assert.equal(m.armed, false, 'stays retired in the session');
  m.start('tunnel'); assert.equal(m.armed, true, 'other tutorial keys are independent');
  m.start(null); assert.equal(m.armed, false);
});

test('paused machine does not show', () => {
  const m = createGhostMachine();
  m.start('basic'); m.begin(); m.paused = true;
  m.tick(10); assert.equal(m.visible, false);
  m.paused = false; m.tick(2.1); assert.equal(m.visible, true);
});
