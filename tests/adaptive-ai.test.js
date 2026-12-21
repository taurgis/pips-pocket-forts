import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, step, toggleStream, towerById, connected, hasStream, isEnemy, PLAYER,
} from '../src/core/simulation.js';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_PLAYER_MODEL, createPlayerModel, updatePlayerModel, getDifficulty,
  shouldUpdatePlayerModel, MAX_EASE, MAX_RAMP,
} from '../src/core/player-model.js';
import { createAdaptiveAI, stepAdaptiveAI } from '../src/core/adaptive-ai.js';

const tower = (id, owner, troops) => ({ id, x: 0, y: 0, owner, troops });
const makeLevel = (towers, links, aiCadence = 1) => ({
  id: 'test', name: 'Test', aiCadence, towers, links,
});
const winResult = { won: true, duration: 90, captures: 4, towersLost: 1 };
const lossResult = { won: false, duration: 90, captures: 1, towersLost: 2 };

function assertLegalAIStreams(game) {
  for (const stream of game.streams) {
    const source = towerById(game, stream.from);
    assert.ok(source, `missing source ${stream.from}`);
    assert.ok(isEnemy(stream.owner), `non-AI stream owner ${stream.owner}`);
    assert.equal(source.owner, stream.owner, 'stream source must still be owned by its AI color');
    assert.notEqual(stream.from, stream.to);
    assert.ok(connected(game, stream.from, stream.to), 'streams must follow a link');
  }
}

function gameSnapshot(game) {
  return {
    towers: game.towers,
    groups: game.groups,
    streams: game.streams,
    time: game.time,
    phase: game.phase,
  };
}

test('player model creates fresh serializable data and clamps invalid saves', () => {
  assert.deepEqual(createPlayerModel(), DEFAULT_PLAYER_MODEL);
  assert.deepEqual(createPlayerModel(null), DEFAULT_PLAYER_MODEL);
  assert.notStrictEqual(createPlayerModel(DEFAULT_PLAYER_MODEL), DEFAULT_PLAYER_MODEL);

  const low = createPlayerModel({ skill: -20, battles: -4, wins: -2, losses: NaN });
  assert.deepEqual(low, { skill: 0, battles: 0, wins: 0, losses: 0, streak: 0 });
  const high = createPlayerModel({ skill: 500, battles: 1e12, wins: 1e12, losses: 1e12 });
  assert.equal(high.skill, 100);
  assert.equal(high.battles, 1000000);
  assert.equal(high.wins, 1000000);
  assert.equal(high.losses, 1000000);

  assert.equal(createPlayerModel({ streak: 99 }).streak, 8, 'streak is bounded');
  assert.equal(createPlayerModel({ streak: -99 }).streak, -8, 'streak is bounded');
  assert.equal(createPlayerModel({ streak: 'x' }).streak, 0, 'old saves without a streak load as 0');

  const invalid = createPlayerModel({ skill: NaN, battles: '4', wins: Infinity, losses: null });
  assert.equal(invalid.skill, DEFAULT_PLAYER_MODEL.skill);
  assert.equal(invalid.battles, 0);
  assert.equal(invalid.wins, 0);
  assert.equal(invalid.losses, 0);
  assert.doesNotThrow(() => JSON.stringify(high));

  const saved = { skill: 55, battles: 8, wins: 5, losses: 3 };
  const before = JSON.stringify(saved);
  createPlayerModel(saved);
  assert.equal(JSON.stringify(saved), before, 'save normalization must not mutate its input');
});

test('player model updates are pure and losses lower skill more than wins raise it', () => {
  const model = { skill: 50, battles: 8, wins: 5, losses: 3, streak: 0 };
  const modelBefore = JSON.stringify(model);
  const winBefore = JSON.stringify(winResult);
  const lossBefore = JSON.stringify(lossResult);

  const won = updatePlayerModel(model, winResult);
  const lost = updatePlayerModel(model, lossResult);
  assert.notStrictEqual(won, model);
  assert.notStrictEqual(lost, model);
  assert.equal(JSON.stringify(model), modelBefore);
  assert.equal(JSON.stringify(winResult), winBefore);
  assert.equal(JSON.stringify(lossResult), lossBefore);

  const winDelta = won.skill - model.skill;
  const lossDelta = model.skill - lost.skill;
  assert.ok(winDelta >= 1.0 && winDelta <= 1.8, `win delta ${winDelta} must be in 1.0..1.8`);
  assert.ok(lossDelta >= 2.0 && lossDelta <= 3.0, `loss delta ${lossDelta} must be in 2.0..3.0`);
  assert.ok(lossDelta > winDelta, 'losses should lower skill faster than wins raise it');
  assert.deepEqual(
    { battles: won.battles, wins: won.wins, losses: won.losses, streak: won.streak },
    { battles: 9, wins: 6, losses: 3, streak: 1 },
  );
  assert.deepEqual(
    { battles: lost.battles, wins: lost.wins, losses: lost.losses, streak: lost.streak },
    { battles: 9, wins: 5, losses: 4, streak: -1 },
  );
  assert.deepEqual(updatePlayerModel(model, null), model);
  assert.deepEqual(updatePlayerModel(model, { won: 'invalid' }), model);
});

test('player model win and loss deltas stay within rebalanced ranges across extremes', () => {
  const base = { skill: 50, battles: 0, wins: 0, losses: 0, streak: 0 };
  const minWin = updatePlayerModel(base, { won: true, duration: 400, captures: 0, towersLost: 10 });
  const maxWin = updatePlayerModel(base, { won: true, duration: 30, captures: 20, towersLost: 0 });
  const minLoss = updatePlayerModel(base, { won: false, duration: 400, captures: 5, towersLost: 0 });
  const maxLoss = updatePlayerModel(base, { won: false, duration: 30, captures: 0, towersLost: 10 });

  assert.equal(minWin.skill, 51);
  assert.equal(maxWin.skill, 51.8);
  assert.equal(minLoss.skill, 48);
  assert.equal(maxLoss.skill, 47);
});

test('chapter caps limit upward skill growth in chapters 1 and 2 without lowering higher skill', () => {
  let ch1 = createPlayerModel({ skill: 30 });
  for (let i = 0; i < 20; i++) ch1 = updatePlayerModel(ch1, { ...winResult, chapter: 1 });
  assert.equal(ch1.skill, 45, 'chapter 1 wins cap raw skill at 45');

  let ch2 = createPlayerModel({ skill: 45 });
  for (let i = 0; i < 20; i++) ch2 = updatePlayerModel(ch2, { ...winResult, chapter: 2 });
  assert.equal(ch2.skill, 60, 'chapter 2 wins cap raw skill at 60');

  // Winning in an earlier chapter must never reduce a player who already has higher skill.
  const highInCh1 = updatePlayerModel(createPlayerModel({ skill: 72 }), { ...winResult, chapter: 1 });
  assert.equal(highInCh1.skill, 72);
  const highInCh2 = updatePlayerModel(createPlayerModel({ skill: 72 }), { ...winResult, chapter: 2 });
  assert.equal(highInCh2.skill, 72);

  // Losses still lower skill normally in chapters 1 and 2.
  const ch1Loss = updatePlayerModel(createPlayerModel({ skill: 45 }), { ...lossResult, chapter: 1 });
  assert.ok(ch1Loss.skill < 45);

  // Chapter 3+ and omitted chapter have no early-chapter ceiling.
  const ch3 = updatePlayerModel(createPlayerModel({ skill: 60 }), { ...winResult, chapter: 3 });
  assert.ok(ch3.skill > 60);
  const noChapter = updatePlayerModel(createPlayerModel({ skill: 60 }), winResult);
  assert.ok(noChapter.skill > 60);
});

test('losing-streak recovery drops effective skill sharply and one win steps streak toward zero', () => {
  assert.equal(MAX_EASE, 28);
  assert.equal(MAX_RAMP, 8);

  let model = createPlayerModel({ skill: 100, streak: 0 });
  for (let i = 0; i < 5; i++) {
    model = updatePlayerModel(model, { won: false, duration: 120, captures: 1, towersLost: 2 });
  }
  assert.equal(model.streak, -5);
  const afterFiveLosses = getDifficulty(model, 'auto');
  assert.ok(afterFiveLosses.skill <= 70, `effective skill ${afterFiveLosses.skill} should be <= 70 after 5 losses`);

  const afterOneWin = updatePlayerModel(model, { won: true, duration: 60, captures: 6, towersLost: 0 });
  assert.equal(afterOneWin.streak, -4, 'win from negative streak steps toward zero instead of jumping to +1');
  const diffAfterWin = getDifficulty(afterOneWin, 'auto');
  assert.ok(diffAfterWin.skill <= 80, `effective skill ${diffAfterWin.skill} should stay <= 80 after 1 win`);

  // Also verify worst-case (longest, 0-tower-loss) defeats still meet the recovery floor.
  let mild = createPlayerModel({ skill: 100, streak: 0 });
  for (let i = 0; i < 5; i++) {
    mild = updatePlayerModel(mild, { won: false, duration: 360, captures: 0, towersLost: 0 });
  }
  assert.ok(getDifficulty(mild, 'auto').skill <= 70);
  const mildWin = updatePlayerModel(mild, { won: true, duration: 30, captures: 10, towersLost: 0 });
  assert.ok(getDifficulty(mildWin, 'auto').skill <= 80);
});

test('shouldUpdatePlayerModel gates updates by mode, replay win status, easy try, and daily', () => {
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'auto', battleEasy: false, daily: false, won: true, alreadyBeaten: false }), true);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'auto', battleEasy: false, daily: false, won: false, alreadyBeaten: false }), true);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'auto', battleEasy: false, daily: false, won: false, alreadyBeaten: true }), true);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'auto', battleEasy: false, daily: false, won: true, alreadyBeaten: true }), false);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'relaxed', battleEasy: false, daily: false, won: true, alreadyBeaten: false }), false);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'relaxed', battleEasy: false, daily: false, won: false, alreadyBeaten: false }), false);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'tactician', battleEasy: false, daily: false, won: true, alreadyBeaten: false }), false);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'tactician', battleEasy: false, daily: false, won: false, alreadyBeaten: false }), false);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'auto', battleEasy: true, daily: false, won: true, alreadyBeaten: false }), false);
  assert.equal(shouldUpdatePlayerModel({ aiMode: 'auto', battleEasy: false, daily: true, won: true, alreadyBeaten: false }), false);

  // Static guard: finishBattle in src/main.js wires the gate and passes level.chapter.
  const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const finishStart = mainSource.indexOf('function finishBattle(won)');
  const finishEnd = mainSource.indexOf('function showResult()', finishStart);
  const finishBody = mainSource.slice(finishStart, finishEnd);
  assert.ok(finishBody.includes('shouldUpdatePlayerModel({ aiMode: store.aiMode, battleEasy, daily, won, alreadyBeaten })'));
  assert.ok(finishBody.includes('chapter: level.chapter'));
  assert.ok(finishBody.includes('skillDelta: store.playerModel.skill - previousSkill'));
});

test('player model skill and battle counters remain bounded over repeated results', () => {
  let high = createPlayerModel({ skill: 99 });
  high = updatePlayerModel(high, winResult);
  high = updatePlayerModel(high, winResult);
  assert.equal(high.skill, 100);
  assert.equal(high.battles, 2);
  assert.equal(high.wins, 2);

  let low = createPlayerModel({ skill: 1 });
  low = updatePlayerModel(low, lossResult);
  low = updatePlayerModel(low, lossResult);
  assert.equal(low.skill, 0);
  assert.equal(low.battles, 2);
  assert.equal(low.losses, 2);

  let model = createPlayerModel();
  for (let i = 0; i < 150; i++) model = updatePlayerModel(model, winResult);
  for (let i = 0; i < 300; i++) model = updatePlayerModel(model, lossResult);
  assert.equal(model.skill, 0);
  assert.deepEqual(
    { battles: model.battles, wins: model.wins, losses: model.losses },
    { battles: 450, wins: 150, losses: 300 },
  );
});

test('difficulty modes are deterministic, bounded, and monotonic in decision quality', () => {
  const lowModel = createPlayerModel({ skill: 0 });
  const highModel = createPlayerModel({ skill: 100 });
  for (const mode of ['auto', 'relaxed', 'tactician', 'unknown']) {
    const difficulty = getDifficulty(lowModel, mode);
    assert.ok(difficulty.skill >= 0 && difficulty.skill <= 100);
    assert.ok(difficulty.cadenceScale >= 0.65 && difficulty.cadenceScale <= 1.35);
    assert.ok(difficulty.noise >= 0.03 && difficulty.noise <= 0.35);
    assert.ok(difficulty.coordination >= 0 && difficulty.coordination <= 1);
    assert.ok(difficulty.prediction >= 0.1 && difficulty.prediction <= 1);
    assert.equal(typeof difficulty.label, 'string');
    assert.deepEqual(difficulty, getDifficulty(lowModel, mode));
  }

  const low = getDifficulty(lowModel, 'auto');
  const high = getDifficulty(highModel, 'auto');
  assert.ok(high.skill > low.skill);
  assert.ok(high.cadenceScale < low.cadenceScale);
  assert.ok(high.noise < low.noise);
  assert.ok(high.coordination > low.coordination);
  assert.ok(high.prediction > low.prediction);

  const relaxed = getDifficulty(lowModel, 'relaxed');
  const tactician = getDifficulty(lowModel, 'tactician');
  assert.ok(tactician.skill > relaxed.skill);
  assert.ok(tactician.noise < relaxed.noise);
  assert.ok(tactician.coordination > relaxed.coordination);
  assert.deepEqual(getDifficulty(lowModel, 'unknown'), getDifficulty(lowModel, 'auto'));
});

test('AI only opens connected streams owned by an enemy color and never edits towers', () => {
  const game = createGame(makeLevel([
    tower('p', PLAYER, 30),
    tower('e1', 'enemy', 20),
    tower('e2', 'enemy2', 18),
    tower('n1', 'neutral', 3),
    tower('n2', 'neutral', 2),
    tower('isolated', 'neutral', 0),
  ], [['e1', 'n1'], ['n1', 'p'], ['e2', 'n2'], ['n2', 'p'], ['e1', 'e2']]));
  const ai = createAdaptiveAI({ seed: 19 });
  const difficulty = getDifficulty(null, 'tactician');
  const towersBefore = JSON.stringify(game.towers);
  const actions = [];

  for (let i = 0; i < 4; i++) {
    actions.push(...stepAdaptiveAI(game, ai, 1, difficulty));
    assertLegalAIStreams(game);
    assert.equal(JSON.stringify(game.towers), towersBefore);
  }
  assert.ok(actions.some((action) => action.action === 'opened'));
  for (const action of actions) {
    assert.ok(isEnemy(action.owner));
    assert.equal(towerById(game, action.from).owner, action.owner);
    assert.ok(connected(game, action.from, action.to));
    assert.ok(action.action === 'opened' || action.action === 'severed');
    if (action.action === 'opened') assert.ok(hasStream(game, action.from, action.to));
    assert.notEqual(action.to, 'isolated');
  }
});

test('AI reacts to visible incoming groups by severing danger and reinforcing an ally', () => {
  const game = createGame(makeLevel([
    tower('p', PLAYER, 20),
    tower('fort', 'enemy', 8),
    tower('helper', 'enemy', 20),
    tower('n', 'neutral', 1),
  ], [['p', 'fort'], ['fort', 'helper'], ['fort', 'n']]));
  toggleStream(game, 'fort', 'n', 'enemy');
  game.groups.push({ from: 'p', to: 'fort', owner: PLAYER, count: 12, progress: 0.25 });
  const towersBefore = JSON.stringify(game.towers);
  const groupsBefore = JSON.stringify(game.groups);

  const actions = stepAdaptiveAI(
    game, createAdaptiveAI({ seed: 3 }), 2, getDifficulty(null, 'relaxed'),
  );
  assert.ok(actions.some((action) => (
    action.from === 'fort' && action.to === 'n' && action.action === 'severed'
  )));
  assert.equal(hasStream(game, 'fort', 'n'), false);
  assert.equal(hasStream(game, 'helper', 'fort'), true);
  assert.equal(JSON.stringify(game.towers), towersBefore);
  assert.equal(JSON.stringify(game.groups), groupsBefore);
  assertLegalAIStreams(game);
});

test('higher skill coordinates multiple sources and has less scoring noise', () => {
  const makeGame = () => createGame(makeLevel([
    tower('p', PLAYER, 5),
    tower('a', 'enemy', 12),
    tower('b', 'enemy', 12),
    tower('n', 'neutral', 26),
  ], [['a', 'n'], ['b', 'n']]));
  const relaxedGame = makeGame();
  const tacticianGame = makeGame();
  const relaxedAI = createAdaptiveAI({ seed: 7 });
  const tacticianAI = createAdaptiveAI({ seed: 7 });
  // Pin the coordination knob: a lone commander cannot combine sources, a coordinated one can.
  const relaxed = { ...getDifficulty(null, 'relaxed'), coordination: 0 };
  const tactician = getDifficulty(null, 'tactician');

  // Large dt guarantees both profiles make decisions; cadence cannot explain the result.
  stepAdaptiveAI(relaxedGame, relaxedAI, 30, relaxed);
  stepAdaptiveAI(tacticianGame, tacticianAI, 30, tactician);
  assert.ok(relaxedAI.decisions > 0);
  assert.ok(tacticianAI.decisions > 0);
  assert.equal(relaxedGame.streams.length, 0, 'one source alone cannot win this attack');
  assert.deepEqual(
    tacticianGame.streams.map((stream) => `${stream.from}>${stream.to}`).sort(),
    ['a>n', 'b>n'],
  );
  assert.ok(tactician.coordination > relaxed.coordination);
  assert.ok(tactician.noise < relaxed.noise);
  assertLegalAIStreams(tacticianGame);
});

test('AI expansion utility prefers a winnable neutral chokepoint over a leaf', () => {
  const game = createGame(makeLevel([
    tower('p1', PLAYER, 5),
    tower('p2', PLAYER, 5),
    tower('e', 'enemy', 30),
    tower('leaf', 'neutral', 1),
    tower('hub', 'neutral', 2),
  ], [['e', 'leaf'], ['e', 'hub'], ['hub', 'p1'], ['hub', 'p2']]));
  const difficulty = { cadenceScale: 1, noise: 0, coordination: 0.5, prediction: 1 };
  stepAdaptiveAI(game, createAdaptiveAI({ seed: 11 }), 1, difficulty);
  assert.equal(hasStream(game, 'e', 'hub'), true);
  assert.equal(hasStream(game, 'e', 'leaf'), false);
  assertLegalAIStreams(game);
});

test('AI is deterministic with the same seed, game, difficulty, and dt sequence', () => {
  const level = makeLevel([
    tower('p', PLAYER, 25),
    tower('e1', 'enemy', 20),
    tower('e2', 'enemy2', 18),
    tower('n1', 'neutral', 4),
    tower('n2', 'neutral', 5),
    tower('n3', 'neutral', 2),
  ], [['e1', 'n1'], ['e1', 'n2'], ['e2', 'n2'], ['e2', 'n3'], ['n1', 'p'], ['n2', 'p'], ['e1', 'e2']]);
  const gameA = createGame(level);
  const gameB = createGame(level);
  const aiA = createAdaptiveAI({ seed: 'repeatable-seed' });
  const aiB = createAdaptiveAI({ seed: 'repeatable-seed' });
  const difficulty = getDifficulty(createPlayerModel({ skill: 55 }), 'auto');

  for (let i = 0; i < 12; i++) {
    const dt = 0.5 + (i % 3) * 0.5;
    step(gameA, dt);
    step(gameB, dt);
    const actionsA = stepAdaptiveAI(gameA, aiA, dt, difficulty);
    const actionsB = stepAdaptiveAI(gameB, aiB, dt, difficulty);
    assert.deepEqual(actionsA, actionsB);
    assert.deepEqual(gameSnapshot(gameA), gameSnapshot(gameB));
    assert.equal(aiA.rngState, aiB.rngState);
    assert.equal(aiA.timer, aiB.timer);
    assert.equal(aiA.decisions, aiB.decisions);
  }
});

test('AI timer tracks normalized cycle progress in [0, 1) and avoids 0.0s snap-fire when cadence shrinks', () => {
  // Chapter 4 has no chapter ramp (cadenceMul = 1). aiCadence = 10 -> baseCadence = 4.5s.
  // In even mode cadence = 4.5s; in anti-rush cadence = 4.5 * 0.72 = 3.24s.
  const game = createGame({
    id: 501,
    chapter: 4,
    name: 'Timer Transition',
    aiCadence: 10,
    towers: [
      tower('p1', PLAYER, 20),
      tower('e1', 'enemy', 20),
      tower('n1', 'neutral', 4),
    ],
    links: [['p1', 'e1'], ['e1', 'n1']],
  });
  const ai = createAdaptiveAI({ seed: 42 });
  const difficulty = { cadenceScale: 1, noise: 0, coordination: 0.5, prediction: 0.5 };
  const dt = 1 / 60;

  // Advance to 80% of the initial 4.5s cycle (3.6s > 3.24s anti-rush cadence).
  for (let i = 0; i < 216; i++) {
    stepAdaptiveAI(game, ai, dt, difficulty);
    assert.ok(ai.timer >= 0 && ai.timer < 1, `timer must remain in [0, 1), got ${ai.timer}`);
  }
  assert.equal(ai.decisions, 0);
  assert.ok(Math.abs(ai.timer - 0.8) < 1e-6, `expected ~0.8 progress, got ${ai.timer}`);

  // Player opens a rush stream directly at the enemy fort -> director enters anti-rush (cadence shrinks to 3.24s).
  // With raw-second timers this would snap-fire at 0.0s delay; normalized progress preserves the remaining 20% (~0.648s).
  toggleStream(game, 'p1', 'e1', PLAYER);
  stepAdaptiveAI(game, ai, dt, difficulty);
  assert.equal(ai.decisions, 0, 'must not snap-fire on the transition frame');
  assert.ok(ai.timer > 0.8 && ai.timer < 0.81, `expected fractional progress advance, got ${ai.timer}`);

  let framesUntilDecision = 1;
  while (ai.decisions === 0 && framesUntilDecision < 100) {
    stepAdaptiveAI(game, ai, dt, difficulty);
    framesUntilDecision++;
  }
  assert.equal(ai.decisions, 1);
  // 20% of 3.24s = 0.648s = ~39 frames at 60 Hz.
  assert.ok(framesUntilDecision >= 35 && framesUntilDecision <= 42, `expected ~39 frames, got ${framesUntilDecision}`);
  assert.ok(ai.timer >= 0 && ai.timer < 1, `timer stays in [0, 1) after decision, got ${ai.timer}`);

  // Large dt spike also leaves ai.timer strictly inside [0, 1).
  stepAdaptiveAI(game, ai, 60, difficulty);
  assert.ok(ai.timer >= 0 && ai.timer < 1, `timer stays in [0, 1) after large dt, got ${ai.timer}`);
});
