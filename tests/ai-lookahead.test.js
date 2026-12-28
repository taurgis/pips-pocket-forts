import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, on, toggleStream, towerById, hasStream, PLAYER, ENEMY, NEUTRAL } from '../src/core/simulation.js';
import { createAdaptiveAI, INTENT_DELAY } from '../src/core/adaptive-ai.js';
import { createBoard, copyBoard } from '../src/core/ai-playout.js';
import { plansFor, choosePlan, DEFAULTS } from '../src/core/ai-plans.js';
import { stepLookaheadAI, mindFor } from '../src/core/ai-lookahead.js';
import { usesLookahead, stepOpponent } from '../src/core/opponent.js';
import { getDifficulty, createPlayerModel } from '../src/core/player-model.js';
import { LEVELS } from '../src/levels/index.js';
import { generateDaily } from '../src/levels/daily.js';

const DT = 1 / 60;
const tower = (id, owner, troops) => ({ id, x: 0, y: 0, owner, troops });
const level = (towers, links, extra = {}) => ({ id: 't', name: 'T', aiCadence: 2, chapter: 3, towers, links, ...extra });
const SHARP = getDifficulty(createPlayerModel({ skill: 90 }), 'auto');

function run(game, ai, seconds, difficulty = SHARP, onStep) {
  for (let i = 0; i < Math.round(seconds / DT) && game.phase === 'playing'; i++) {
    step(game, DT);
    stepLookaheadAI(game, ai, DT, difficulty);
    onStep?.(i);
  }
}

test('the copy the opponent thinks on is the same island, and playing it out leaves the game alone', () => {
  const game = createGame(LEVELS[129]);
  toggleStream(game, 'p', game.links.find((l) => l.a === 'p').b, PLAYER);
  for (let i = 0; i < 90; i++) step(game, DT);
  const before = JSON.stringify([game.towers, game.groups, game.streams]);
  const board = copyBoard(game, createBoard());
  assert.deepEqual(board.towers, game.towers);
  assert.deepEqual(board.groups, game.groups);
  assert.deepEqual(board.streams, game.streams);
  const scratch = createBoard();
  for (const owner of new Set(game.towers.map((t) => t.owner).filter((o) => o.startsWith('enemy')))) {
    choosePlan(board, scratch, owner);
  }
  assert.ok(scratch.runs > 0);
  assert.equal(JSON.stringify([game.towers, game.groups, game.streams]), before);
  assert.equal(JSON.stringify([board.towers, board.groups, board.streams]), before);
});

test('look-ahead: same seed, same game; a different skill thinks differently', () => {
  const play = (skill) => {
    const game = createGame(LEVELS[129]);
    const ai = createAdaptiveAI({ seed: 130 * 1009 });
    const log = [];
    on(game, 'stream', (e) => log.push(`${game.time.toFixed(3)}:${e.owner}:${e.from}>${e.to}:${e.action}`));
    on(game, 'aiIntent', (e) => log.push(`${game.time.toFixed(3)}:${e.phase}:${e.target}`));
    run(game, ai, 40, getDifficulty(createPlayerModel({ skill }), 'auto'), (i) => {
      if (i === 300) toggleStream(game, 'p', game.links.find((l) => l.a === 'p').b, PLAYER);
    });
    return log.join(';') + `|${ai.rngState}`;
  };
  assert.equal(play(40), play(40));
  assert.notEqual(play(40), play(90));
});

test('look-ahead: at most one play-out a game step, and only lines change the game', () => {
  for (const id of [45, 130, 185]) {
    const game = createGame(LEVELS[id - 1]);
    const ai = createAdaptiveAI({ seed: id });
    let runs = 0;
    for (let i = 0; i < 60 * 30 && game.phase === 'playing'; i++) {
      step(game, DT);
      const troops = game.towers.map((t) => `${t.owner}:${t.troops}`).join();
      const groups = game.groups.length;
      stepLookaheadAI(game, ai, DT, SHARP);
      assert.equal(game.towers.map((t) => `${t.owner}:${t.troops}`).join(), troops);
      assert.equal(game.groups.length, groups);
      assert.ok(ai.mind.scratch.runs - runs <= 1, `level ${id}: ${ai.mind.scratch.runs - runs} play-outs in one step`);
      runs = ai.mind.scratch.runs;
      for (const s of game.streams) if (s.owner !== PLAYER) assert.equal(towerById(game, s.from).owner, s.owner);
    }
    assert.ok(runs > 0, `level ${id}: it thought`);
  }
});

test('look-ahead: takes a neutral fort while the player waits', () => {
  const game = createGame(level(
    [tower('p', PLAYER, 10), tower('n', NEUTRAL, 4), tower('e', ENEMY, 12)],
    [['p', 'n'], ['n', 'e']],
  ));
  run(game, createAdaptiveAI({ seed: 1 }), 15);
  assert.equal(towerById(game, 'n').owner, ENEMY);
});

test('look-ahead: does not empty a fort that is being attacked', () => {
  const game = createGame(level(
    [tower('p', PLAYER, 30), tower('e', ENEMY, 16), tower('n', NEUTRAL, 12)],
    [['p', 'e'], ['e', 'n']],
  ));
  toggleStream(game, 'p', 'e', PLAYER);
  const ai = createAdaptiveAI({ seed: 1 });
  run(game, ai, 6, SHARP, () => assert.equal(hasStream(game, 'e', 'n'), false));
});

test('look-ahead: helps a threatened fort in time', () => {
  const game = createGame(level(
    [tower('p', PLAYER, 24), tower('front', ENEMY, 8), tower('back', ENEMY, 40)],
    [['p', 'front'], ['front', 'back']],
  ));
  toggleStream(game, 'p', 'front', PLAYER);
  let helped = false;
  run(game, createAdaptiveAI({ seed: 1 }), 12, SHARP, () => { helped ||= hasStream(game, 'back', 'front'); });
  assert.ok(helped);
  assert.equal(towerById(game, 'front').owner, ENEMY);
});

test('look-ahead: finishes off a player it can beat, and announces the attack first', () => {
  const game = createGame(level(
    [tower('p', PLAYER, 5), tower('e1', ENEMY, 30), tower('e2', ENEMY, 30)],
    [['p', 'e1'], ['p', 'e2']],
  ));
  const seen = [];
  on(game, 'aiIntent', (e) => seen.push({ phase: e.phase, at: game.time }));
  on(game, 'stream', (e) => { if (e.action === 'opened') seen.push({ phase: 'line', at: game.time }); });
  run(game, createAdaptiveAI({ seed: 1 }), 40);
  assert.equal(game.phase, 'lost');
  assert.equal(seen[0].phase, 'gathering');
  const line = seen.find((s) => s.phase === 'line');
  assert.ok(line.at - seen[0].at >= INTENT_DELAY - DT, `line ${line.at - seen[0].at} s after the warning`);
});

test('look-ahead: an announced attack is called off when its forts are lost', () => {
  const game = createGame(level(
    // `far` keeps the computer in the game when the attackers change hands.
    [tower('p', PLAYER, 5), tower('e1', ENEMY, 30), tower('e2', ENEMY, 30), tower('far', ENEMY, 5)],
    [['p', 'e1'], ['p', 'e2']],
  ));
  const phases = [];
  on(game, 'aiIntent', (e) => phases.push(e.phase));
  const ai = createAdaptiveAI({ seed: 1 });
  run(game, ai, 20, SHARP, () => {
    if (ai.pending.length) for (const id of ai.pending[0].sources) towerById(game, id).owner = NEUTRAL;
  });
  assert.equal(phases[0], 'gathering');
  assert.ok(phases.includes('cancel'));
  assert.equal(game.streams.filter((s) => s.owner === ENEMY).length, 0);
});

test('look-ahead: listing plans never opens a line both ways between own forts', () => {
  const game = createGame(level(
    [tower('p', PLAYER, 10), tower('a', ENEMY, 20), tower('b', ENEMY, 10)],
    [['p', 'a'], ['a', 'b']],
  ));
  toggleStream(game, 'a', 'b', ENEMY);
  const back = plansFor(game, ENEMY, DEFAULTS).filter((plan) => plan.open.some(([from, to]) => from === 'b' && to === 'a'));
  assert.deepEqual(back, []);
});

test('slips and the imagined player follow the skill', () => {
  const { reply, quiet, sibling } = DEFAULTS;
  assert.deepEqual(mindFor(30), { slip: 0.6 - 0.65 * 0.3, replyAfter: 6, reply, quiet, sibling });
  assert.ok(mindFor(90).slip < 0.02);
  assert.equal(mindFor(90).replyAfter, 3);
  assert.equal(mindFor(100).slip, 0);
});

test('a child who keeps winning meets an opponent that also judges better', () => {
  const { reply, quiet, sibling } = DEFAULTS;
  assert.deepEqual([mindFor(45).reply, mindFor(45).quiet, mindFor(45).sibling], [reply, quiet, sibling]);
  assert.ok(mindFor(60).quiet > quiet && mindFor(60).quiet < mindFor(75).quiet);
  assert.deepEqual([mindFor(90).reply, mindFor(90).quiet, mindFor(90).sibling], [0.7, 0.3, 0.25]);
  assert.deepEqual(mindFor(100), { ...mindFor(90), slip: 0, replyAfter: 3 });
});

test('which opponent plays: the look-ahead one from island 11 for a child who is doing fine', () => {
  const skilled = (skill, streak = 0, mode = 'auto') => getDifficulty(createPlayerModel({ skill, streak }), mode);
  const island = (id) => LEVELS[id - 1];
  assert.equal(usesLookahead(island(10), skilled(60)), false);
  assert.equal(usesLookahead(island(11), skilled(30)), true);
  assert.equal(usesLookahead(island(11), skilled(60, -2)), false);
  assert.equal(usesLookahead(island(40), skilled(60)), false, 'an early island that keeps the old one');
  assert.equal(usesLookahead(island(41), skilled(30)), true);
  assert.equal(usesLookahead(island(200), skilled(90)), true);
  assert.equal(usesLookahead(island(41), skilled(30, 0, 'tactician')), true);
  assert.equal(usesLookahead(island(41), skilled(90, 0, 'relaxed')), false, 'Relaxed and the easier try stay as they were');
  assert.equal(usesLookahead(island(41), skilled(20)), false);
  assert.equal(usesLookahead(island(41), skilled(60, -1)), true);
  assert.equal(usesLookahead(island(41), skilled(60, -2)), false, 'after two losses in a row it plays as before');
  assert.equal(usesLookahead(island(41), skilled(95, -5)), false);
  assert.equal(usesLookahead({ ...island(41), chapter: undefined }, skilled(60)), false);
  assert.equal(usesLookahead(island(41), { cadenceScale: 1 }), false, 'the menu demo keeps the old one');
  assert.equal(usesLookahead(island(41), undefined), false);
  // The island of the day borrows chapter 3 for beginners: progress decides there.
  assert.equal(usesLookahead(generateDaily(20000, 1), skilled(60)), false);
  assert.equal(usesLookahead(generateDaily(20000, 2), skilled(60)), false);
  assert.equal(usesLookahead(generateDaily(20000, 3), skilled(60)), true);
  assert.equal(usesLookahead(generateDaily(20000, 6), skilled(60)), true);
});

test('switching the setting during a battle drops the half-finished think', () => {
  const game = createGame(LEVELS[129]);
  const ai = createAdaptiveAI({ seed: 7 });
  for (let i = 0; i < 600 && !ai.mind?.turn; i++) { step(game, DT); stepOpponent(game, ai, DT, SHARP); }
  assert.ok(ai.mind.turn);
  stepOpponent(game, ai, DT, getDifficulty(createPlayerModel(), 'relaxed'));
  assert.equal(ai.mind.turn, null);
  assert.equal(ai.mind.queue.length, 0);
});
