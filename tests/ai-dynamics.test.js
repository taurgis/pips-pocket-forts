import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, step, on, toggleStream, towerById, hasStream, regrowthPerSecond, enemyRegrowthForChapter,
  REGROWTH_INTERVAL, MAX_TROOPS, PLAYER, ENEMY, NEUTRAL,
} from '../src/core/simulation.js';
import { createAdaptiveAI, stepAdaptiveAI, computeDirectorState, chapterRamp, INTENT_DELAY } from '../src/core/adaptive-ai.js';
import { buildContext, project, arrivalSeconds } from '../src/core/ai-forecast.js';
import { PERSONALITIES, personalityFor, hash01 } from '../src/core/ai-personality.js';
import {
  createPlayerModel, updatePlayerModel, getDifficulty, streakAdjustment, MAX_EASE, MAX_RAMP,
} from '../src/core/player-model.js';
import { LEVELS } from '../src/levels/index.js';

const tower = (id, owner, troops, extra = {}) => ({ id, x: 0, y: 0, owner, troops, ...extra });
const level = (towers, links, extra = {}) => ({ id: 't', name: 'T', aiCadence: 2, towers, links, ...extra });
const SMART = { cadenceScale: 1, noise: 0, coordination: 0.8, prediction: 1 };

// ---------------------------------------------------------------------------
// Forecasting: troops at arrival = current + production x time - incoming.
// ---------------------------------------------------------------------------
test('forecast: garrison at arrival adds production and subtracts marching attackers', () => {
  const game = createGame(level([tower('a', PLAYER, 20), tower('b', ENEMY, 10)], [['a', 'b']]));
  const rate = regrowthPerSecond(game, towerById(game, 'b'));
  game.groups.push({ from: 'a', to: 'b', owner: PLAYER, count: 6, progress: 0.5, kind: 'road' });
  const eta = arrivalSeconds(game.groups[0]);
  assert.ok(Math.abs(eta - 1.25) < 1e-9, 'half-way on a road with speed 0.4/s arrives in 1.25 s');
  const ctx = buildContext(game, ENEMY);
  const forecast = project(ctx, 'b', 5);
  assert.equal(forecast.owner, ENEMY);
  assert.ok(Math.abs(forecast.troops - (10 + rate * 5 - 6)) < 1e-6, `got ${forecast.troops}`);
});

test('forecast: enough marching troops flip the fort and leave the attacker\'s remainder', () => {
  const game = createGame(level([tower('a', PLAYER, 20), tower('b', ENEMY, 10)], [['a', 'b']]));
  game.groups.push({ from: 'a', to: 'b', owner: PLAYER, count: 14, progress: 0.5, kind: 'road' });
  const forecast = project(buildContext(game, ENEMY), 'b', 3);
  assert.equal(forecast.owner, PLAYER);
  assert.ok(forecast.troops > 2 && forecast.troops < 6);
});

test('forecast: a fort draining itself through its own stream is predicted weaker', () => {
  const game = createGame(level([
    tower('a', PLAYER, 20), tower('b', ENEMY, 12), tower('c', NEUTRAL, 3),
  ], [['a', 'b'], ['b', 'c']]));
  const calm = project(buildContext(game, ENEMY), 'a', 6).troops;
  toggleStream(game, 'a', 'b', PLAYER);
  const draining = project(buildContext(game, ENEMY), 'a', 6).troops;
  assert.ok(draining < calm - 3, `draining ${draining} vs calm ${calm}`);
});

test('forecast: bridges and tunnels arrive sooner than roads', () => {
  const base = { id: 't', aiCadence: 2, towers: [tower('a', PLAYER, 9), tower('b', ENEMY, 9)], links: [['a', 'b']] };
  const kinds = ['road', 'bridge', 'tunnel'].map((kind) => {
    const game = createGame({ ...base, linkKinds: { 'a|b': kind } });
    game.groups.push({ from: 'a', to: 'b', owner: PLAYER, count: 1, progress: 0, kind });
    return arrivalSeconds(game.groups[0]);
  });
  assert.ok(kinds[0] > kinds[1] && kinds[1] > kinds[2]);
});

// ---------------------------------------------------------------------------
// Target utility: snipe weakened forts, do not waste troops, contest balloons.
// ---------------------------------------------------------------------------
test('utility: AI strikes a fort that is draining itself instead of a bigger quiet one', () => {
  const game = createGame(level([
    tower('e', ENEMY, 30),
    tower('drain', PLAYER, 6), tower('quiet', PLAYER, 14), tower('feed', PLAYER, 40),
  ], [['e', 'drain'], ['e', 'quiet'], ['drain', 'feed']]));
  toggleStream(game, 'drain', 'feed', PLAYER);
  const ai = createAdaptiveAI({ seed: 5 });
  stepAdaptiveAI(game, ai, 3, SMART);
  assert.ok(hasStream(game, 'e', 'drain'), 'snipes the draining fort');
  assert.equal(hasStream(game, 'e', 'quiet'), false);
});

test('utility: AI does not suicide into a fort it cannot beat', () => {
  const game = createGame(level([tower('e', ENEMY, 8), tower('p', PLAYER, 60)], [['e', 'p']]));
  const ai = createAdaptiveAI({ seed: 5 });
  const actions = stepAdaptiveAI(game, ai, 6, SMART);
  assert.equal(actions.filter((a) => a.action === 'opened').length, 0);
});

test('utility: AI contests a neutral Balloon Treehouse before an equal ordinary neutral', () => {
  const game = createGame(level([
    tower('e', ENEMY, 24), tower('plain', NEUTRAL, 5), tower('sky', NEUTRAL, 5, { special: 'balloon' }),
    tower('p', PLAYER, 12),
  ], [['e', 'plain'], ['e', 'sky'], ['p', 'e']], { balloonIds: ['sky'] }));
  const ai = createAdaptiveAI({ seed: 2 });
  const actions = stepAdaptiveAI(game, ai, 3, { ...SMART, coordination: 0 });
  const first = actions.find((a) => a.action === 'opened');
  assert.equal(first.to, 'sky');
});

test('utility: an owned balloon fort sky-drops on a weak fort it has no road to', () => {
  const game = createGame(level([
    tower('b', ENEMY, 30, { special: 'balloon' }), tower('far', PLAYER, 2), tower('mid', NEUTRAL, 18),
  ], [['b', 'mid']], { balloonIds: ['b'] }));
  const ai = createAdaptiveAI({ seed: 2 });
  stepAdaptiveAI(game, ai, 4, { ...SMART, coordination: 0 });
  assert.ok(hasStream(game, 'b', 'far'), 'air raid on the weak far fort');
});

test('maintenance: stops feeding a capture that is already decided (no wasted troops)', () => {
  const game = createGame(level([
    tower('e', ENEMY, 30), tower('n', NEUTRAL, 4), tower('p', PLAYER, 5),
  ], [['e', 'n'], ['p', 'e']]));
  toggleStream(game, 'e', 'n', ENEMY);
  for (let i = 0; i < 8; i++) game.groups.push({ from: 'e', to: 'n', owner: ENEMY, count: 1, progress: 0.2, kind: 'road' });
  const ai = createAdaptiveAI({ seed: 4 });
  stepAdaptiveAI(game, ai, 3, SMART);
  assert.equal(hasStream(game, 'e', 'n'), false);
});

// ---------------------------------------------------------------------------
// Defense and coordination.
// ---------------------------------------------------------------------------
test('defense: reinforces a threatened fort only when help can arrive in time', () => {
  const makeGame = (attackers) => {
    const game = createGame(level([
      tower('p', PLAYER, 20), tower('fort', ENEMY, 8), tower('helper', ENEMY, 30),
    ], [['p', 'fort'], ['fort', 'helper']]));
    game.groups.push({ from: 'p', to: 'fort', owner: PLAYER, count: attackers, progress: 0.3, kind: 'road' });
    return game;
  };
  const saved = makeGame(7);
  stepAdaptiveAI(saved, createAdaptiveAI({ seed: 1 }), 4, SMART);
  assert.ok(hasStream(saved, 'helper', 'fort'), 'winnable defense is reinforced');
  const hopeless = makeGame(80);
  stepAdaptiveAI(hopeless, createAdaptiveAI({ seed: 1 }), 4, SMART);
  assert.equal(hasStream(hopeless, 'helper', 'fort'), false, 'a doomed fort is not fed more troops');
});

test('coordination: two forts hit the player together; the plan is announced 1.5 s before it starts', () => {
  const game = createGame(level([
    tower('a', ENEMY, 16), tower('b', ENEMY, 16), tower('p', PLAYER, 9),
  ], [['a', 'p'], ['b', 'p']]));
  const events = [];
  on(game, 'aiIntent', (payload) => events.push(payload));
  const ai = createAdaptiveAI({ seed: 3 });
  stepAdaptiveAI(game, ai, 2, SMART);
  assert.equal(events.length, 1);
  assert.equal(events[0].phase, 'gathering');
  assert.equal(events[0].target, 'p');
  assert.deepEqual(events[0].sources.slice().sort(), ['a', 'b']);
  assert.equal(events[0].delay, INTENT_DELAY);
  assert.ok(events[0].strength > 0);
  assert.equal(ai.intent.phase, 'gathering');
  assert.equal(game.streams.length, 0, 'no stream opens while gathering');

  let launched = [];
  for (let i = 0; i < 60 && !launched.length; i++) {
    step(game, 0.05);
    launched = stepAdaptiveAI(game, ai, 0.05, SMART).filter((a) => a.to === 'p');
  }
  assert.equal(events.at(-1).phase, 'launch');
  assert.ok(launched.length >= 2, 'both forts launch together');
  assert.ok(game.time >= INTENT_DELAY - 0.2, `launched after ${game.time}s`);
});

test('telegraphing is skipped for ordinary neutral grabs (only attacks on the player are announced)', () => {
  const game = createGame(level([
    tower('a', ENEMY, 20), tower('b', ENEMY, 20), tower('n', NEUTRAL, 12),
  ], [['a', 'n'], ['b', 'n']]));
  const events = [];
  on(game, 'aiIntent', (payload) => events.push(payload));
  stepAdaptiveAI(game, createAdaptiveAI({ seed: 3 }), 3, SMART);
  assert.equal(events.length, 0);
});

test('a pending announced attack is cancelled when its sources are lost', () => {
  const game = createGame(level([
    tower('a', ENEMY, 16), tower('b', ENEMY, 16), tower('p', PLAYER, 9),
  ], [['a', 'p'], ['b', 'p']]));
  const events = [];
  on(game, 'aiIntent', (payload) => events.push(payload));
  const ai = createAdaptiveAI({ seed: 3 });
  stepAdaptiveAI(game, ai, 2, SMART);
  towerById(game, 'a').owner = PLAYER;
  towerById(game, 'b').owner = PLAYER;
  for (let i = 0; i < 40; i++) stepAdaptiveAI(game, ai, 0.1, SMART);
  assert.equal(events.at(-1).phase, 'cancel');
  assert.equal(game.streams.length, 0);
});

// ---------------------------------------------------------------------------
// Personalities.
// ---------------------------------------------------------------------------
test('personalities are deterministic, bounded, and differ per style and colour', () => {
  const lv = { id: 77, aiStyle: 'defense' };
  assert.deepEqual(personalityFor(lv, 'enemy'), personalityFor({ ...lv }, 'enemy'));
  assert.equal(personalityFor(lv, 'enemy').id, 'turtle');
  assert.equal(personalityFor({ id: 3, aiStyle: 'expansion' }, 'enemy').id, 'builder');
  assert.notEqual(personalityFor(lv, 'enemy2').id, personalityFor(lv, 'enemy').id, 'second colour plays differently');
  for (const style of ['balanced', 'expansion', 'defense', 'coordination', 'chaos', undefined, 'nonsense']) {
    for (let id = 1; id <= 60; id++) {
      const persona = personalityFor({ id, aiStyle: style }, 'enemy');
      const base = PERSONALITIES[persona.id];
      for (const key of Object.keys(base)) {
        if (key === 'id' || key === 'plans') continue;
        const ratio = persona[key] / base[key];
        assert.ok(ratio >= 0.88 - 1e-9 && ratio <= 1.12 + 1e-9, `${style}/${id}/${key} jitter ${ratio}`);
      }
    }
  }
  // Seeded variety: the same style does not give every level the same persona or weights.
  const ids = new Set();
  const weights = new Set();
  for (let id = 1; id <= 40; id++) {
    const persona = personalityFor({ id, aiStyle: 'chaos' }, 'enemy');
    ids.add(persona.id);
    weights.add(persona.expand.toFixed(4));
  }
  assert.ok(ids.size >= 3, 'chaos levels span several personalities');
  assert.ok(weights.size >= 20, 'weights are jittered per level');
  assert.equal(hash01('a', 'b'), hash01('a', 'b'));
  assert.equal(personalityFor({ id: 5, aiPersonality: 'sniper' }, 'enemy').id, 'sniper', 'explicit override');
  for (const level of LEVELS) assert.ok(PERSONALITIES[personalityFor(level, 'enemy').id], `level ${level.id}`);
});

test('personalities change behaviour: a builder grabs the neutral, a rusher goes for the player', () => {
  const make = (aiPersonality) => {
    const game = createGame(level([
      tower('e', ENEMY, 30), tower('n', NEUTRAL, 4), tower('p', PLAYER, 3),
    ], [['e', 'n'], ['e', 'p']], { aiPersonality }));
    const ai = createAdaptiveAI({ seed: 9 });
    stepAdaptiveAI(game, ai, 6, { ...SMART, coordination: 0 });
    return game.streams.map((s) => `${s.from}>${s.to}`).sort().join(',');
  };
  assert.equal(make('builder'), 'e>n');
  assert.equal(make('rusher'), 'e>p');
  assert.equal(make('rusher'), make('rusher'), 'same personality, same seed: same play');
});

// ---------------------------------------------------------------------------
// Dynamic difficulty: subtle, bounded, never troops.
// ---------------------------------------------------------------------------
test('DDA bounds: director, chapter ramp and streak adjustment stay inside documented limits', () => {
  const lv = (chapter) => ({ id: 1, chapter, aiCadence: 5 });
  const cases = [
    [[tower('p', PLAYER, 5), tower('e', ENEMY, 5)], 'even'],
    [[tower('p', PLAYER, 5), tower('e', ENEMY, 5), tower('e2', ENEMY, 5)], 'comeback'],
    [[tower('p', PLAYER, 5), tower('p2', PLAYER, 5), tower('e', ENEMY, 5), tower('e2', ENEMY, 5), tower('e3', ENEMY, 5)], 'relief'],
    [[tower('p', PLAYER, 5), tower('p2', PLAYER, 5), tower('p3', PLAYER, 5), tower('e', ENEMY, 5)], 'pushback'],
  ];
  for (const [towers, mode] of cases) {
    const game = createGame({ ...lv(5), towers, links: [] });
    const dir = computeDirectorState(game, { decisions: 3 });
    assert.equal(dir.mode, mode);
    assert.ok(dir.cadenceMul >= 0.72 && dir.cadenceMul <= 1.45);
    assert.ok(dir.noiseAdd >= -0.05 && dir.noiseAdd <= 0.15);
    assert.ok(dir.coordAdd >= -0.25 && dir.coordAdd <= 0.1);
  }
  for (let chapter = -2; chapter <= 12; chapter++) {
    const ramp = chapterRamp(chapter);
    assert.ok(ramp.cadenceMul >= 1 && ramp.cadenceMul <= 1.7);
    assert.ok(ramp.noiseAdd >= 0 && ramp.noiseAdd <= 0.12);
    assert.ok(ramp.coordAdd <= 0 && ramp.coordAdd >= -0.2);
  }
  assert.equal(chapterRamp(4).cadenceMul, 1, 'ramp is gone from chapter 4');
  assert.ok(chapterRamp(1).cadenceMul > chapterRamp(2).cadenceMul && chapterRamp(2).cadenceMul > chapterRamp(3).cadenceMul);
  for (let streak = -20; streak <= 20; streak++) {
    const adjust = streakAdjustment(streak);
    assert.ok(adjust >= -MAX_EASE && adjust <= MAX_RAMP);
  }
  assert.equal(streakAdjustment(0), 0);
  assert.equal(streakAdjustment(-1), 0, 'one loss does not change anything');
  assert.equal(streakAdjustment(2), 0);
});

test('DDA: repeated losses ease the computer, easy wins ramp it, and every knob stays bounded', () => {
  let losing = createPlayerModel({ skill: 40 });
  for (let i = 0; i < 4; i++) losing = updatePlayerModel(losing, { won: false, duration: 60, captures: 0, towersLost: 2 });
  let winning = createPlayerModel({ skill: 40 });
  for (let i = 0; i < 6; i++) winning = updatePlayerModel(winning, { won: true, duration: 60, captures: 4, towersLost: 0 });
  const neutral = getDifficulty(createPlayerModel({ skill: 40 }), 'auto');
  const eased = getDifficulty(losing, 'auto');
  const ramped = getDifficulty(winning, 'auto');
  assert.ok(eased.streakAdjust < 0 && ramped.streakAdjust > 0 && neutral.streakAdjust === 0);
  // Ease: slower, noisier, less coordinated than the plain skill estimate would give.
  const plainLow = getDifficulty({ skill: losing.skill }, 'auto');
  assert.ok(eased.cadenceScale > plainLow.cadenceScale && eased.noise > plainLow.noise);
  assert.ok(eased.coordination < plainLow.coordination && eased.prediction < plainLow.prediction);
  const plainHigh = getDifficulty({ skill: winning.skill }, 'auto');
  assert.ok(ramped.cadenceScale < plainHigh.cadenceScale && ramped.coordination > plainHigh.coordination);
  // A hard-fought win cools the streak instead of ramping further.
  const cooled = updatePlayerModel(winning, { won: true, duration: 200, captures: 4, towersLost: 5 });
  assert.equal(cooled.streak, 0);
  // Fixed modes ignore form entirely; auto never leaves the bounds.
  assert.deepEqual(getDifficulty(losing, 'relaxed'), getDifficulty(winning, 'relaxed'));
  for (const streak of [-8, -3, 0, 3, 8]) for (const skill of [0, 30, 100]) {
    const d = getDifficulty({ skill, streak }, 'auto');
    assert.ok(d.skill >= 0 && d.skill <= 100);
    assert.ok(d.cadenceScale >= 0.65 && d.cadenceScale <= 1.35);
    assert.ok(d.noise >= 0.03 && d.noise <= 0.35);
    assert.ok(d.coordination >= 0 && d.coordination <= 1);
    assert.ok(d.prediction >= 0.1 && d.prediction <= 1);
  }
});

test('DDA director never changes troop counts, only tempo/noise/coordination', () => {
  assert.deepEqual(Object.keys(computeDirectorState(createGame({ id: 1, chapter: 5, aiCadence: 5, towers: [tower('p', PLAYER, 5), tower('e', ENEMY, 5)], links: [] }), null)).sort(),
    ['cadenceMul', 'coordAdd', 'mode', 'noiseAdd']);
});

// ---------------------------------------------------------------------------
// Fairness invariant: the computer never gets extra troops.
// ---------------------------------------------------------------------------
test('no extra troops: the AI only toggles streams and its production never exceeds the player\'s', () => {
  for (const id of [12, 45, 100, 130, 170, 190]) {
    const lv = LEVELS.find((l) => l.id === id);
    const game = createGame(lv);
    const ai = createAdaptiveAI({ seed: id });
    const difficulty = getDifficulty({ skill: 100 }, 'tactician');
    for (let i = 0; i < 60 * 90 && game.phase === 'playing'; i++) {
      step(game, 1 / 60);
      const garrisons = game.towers.map((t) => `${t.id}:${t.owner}:${t.troops}:${t.growth}`).join('|');
      const groups = JSON.stringify(game.groups);
      const owners = game.towers.map((t) => t.owner).join();
      stepAdaptiveAI(game, ai, 1 / 60, difficulty);
      assert.equal(game.towers.map((t) => `${t.id}:${t.owner}:${t.troops}:${t.growth}`).join('|'), garrisons, 'AI step must not edit garrisons');
      assert.equal(JSON.stringify(game.groups), groups, 'AI step must not edit marching groups');
      assert.equal(game.towers.map((t) => t.owner).join(), owners, 'AI step must not change ownership');
      for (const t of game.towers) assert.ok(t.troops <= MAX_TROOPS);
    }
  }
  // Production parity: no enemy fort out-produces an identical player fort.
  for (let chapter = 1; chapter <= 12; chapter++) {
    assert.ok(enemyRegrowthForChapter(chapter) >= REGROWTH_INTERVAL, `chapter ${chapter}: enemy interval must not beat the player's`);
  }
  const game = createGame({ id: 1, chapter: 10, aiCadence: 5, towers: [tower('p', PLAYER, 40), tower('e', ENEMY, 40)], links: [] });
  const enemyRate = regrowthPerSecond(game, towerById(game, 'e'));
  const playerRate = regrowthPerSecond(game, towerById(game, 'p'));
  assert.ok(enemyRate <= playerRate, 'tier bonuses are never enemy-only');
  assert.equal(game.rules.enemyTiers, false);
});

test('intents and events keep backward-compatible simulation payloads (stream/send/capture unchanged)', () => {
  const game = createGame(level([tower('e', ENEMY, 20), tower('n', NEUTRAL, 3)], [['e', 'n']]));
  const seen = { stream: [], send: [] };
  on(game, 'stream', (p) => seen.stream.push(p));
  on(game, 'send', (p) => seen.send.push(p));
  stepAdaptiveAI(game, createAdaptiveAI({ seed: 1 }), 4, SMART);
  step(game, 1 / 60);
  assert.deepEqual(Object.keys(seen.stream[0]).sort(), ['action', 'from', 'kind', 'owner', 'to']);
  assert.deepEqual(Object.keys(seen.send[0]).sort(), ['amount', 'from', 'kind', 'owner', 'to']); // owner added for audio cues
});

// ---------------------------------------------------------------------------
// Performance guards (cheap enough for an iPad Air 2).
// ---------------------------------------------------------------------------
test('performance: a think on a 12-fort island is sub-millisecond-class and idle frames allocate nothing', (t) => {
  const towers = [];
  const links = [];
  for (let i = 0; i < 12; i++) {
    towers.push(tower(`f${i}`, i < 4 ? PLAYER : i < 8 ? ENEMY : NEUTRAL, 12 + i));
    if (i > 0) links.push([`f${i - 1}`, `f${i}`]);
    if (i > 2) links.push([`f${i - 3}`, `f${i}`]);
  }
  const game = createGame(level(towers, links, { aiCadence: 2 }));
  const ai = createAdaptiveAI({ seed: 1 });
  let worst = 0;
  let total = 0;
  let thinks = 0;
  for (let i = 0; i < 60 * 40 && game.phase === 'playing'; i++) {
    step(game, 1 / 60);
    const before = ai.decisions;
    const t0 = performance.now();
    stepAdaptiveAI(game, ai, 1 / 60, SMART);
    const ms = performance.now() - t0;
    if (ai.decisions !== before) {
      thinks++;
      total += ms;
      worst = Math.max(worst, ms);
    }
  }
  assert.ok(thinks >= 20);
  t.diagnostic(`12-fort think: avg ${(total / thinks).toFixed(3)} ms, worst ${worst.toFixed(3)} ms over ${thinks} thinks`);
  assert.ok(total / thinks < 8, `average think ${total / thinks} ms`);
  assert.ok(worst < 40, `worst think ${worst} ms`);
  const idleA = stepAdaptiveAI(game, ai, 1e-4, SMART);
  const idleB = stepAdaptiveAI(game, ai, 1e-4, SMART);
  assert.equal(idleA, idleB, 'idle frames return the shared frozen empty array');
  assert.equal(idleA.length, 0);
});

test('AI stays deterministic through full runs for the same seed (personalities, intents included)', () => {
  const lv = LEVELS.find((l) => l.id === 130);
  const play = () => {
    const game = createGame(lv);
    const ai = createAdaptiveAI({ seed: 130 * 1009 });
    const log = [];
    on(game, 'aiIntent', (p) => log.push(`${game.time.toFixed(2)}:${p.phase}:${p.target}`));
    on(game, 'capture', (p) => log.push(`${game.time.toFixed(2)}:cap:${p.tower.id}:${p.by}`));
    const difficulty = getDifficulty({ skill: 60 }, 'auto');
    for (let i = 0; i < 60 * 60 && game.phase === 'playing'; i++) {
      step(game, 1 / 60);
      stepAdaptiveAI(game, ai, 1 / 60, difficulty);
      if (i === 60 * 5) toggleStream(game, 'p', game.links.find((l) => l.a === 'p').b, PLAYER);
    }
    return log.join(';') + `|${ai.rngState}`;
  };
  assert.equal(play(), play());
});

test('tutorial chapters stay comfortable: kid and casual bots win most of chapters 1-2', async () => {
  const { simulateLevel } = await import('../src/core/level-runner.js');
  const tally = { kid: 0, casual: 0, n: 0 };
  for (const lv of LEVELS.filter((l) => l.chapter <= 2)) {
    tally.n++;
    for (const profile of ['kid', 'casual']) {
      if (simulateLevel(lv, { profile, seed: lv.id * 1009, skill: 30, aiMode: 'auto' }).won) tally[profile]++;
    }
  }
  assert.ok(tally.kid / tally.n >= 0.9, `kid won ${tally.kid}/${tally.n}`);
  assert.ok(tally.casual / tally.n >= 0.85, `casual won ${tally.casual}/${tally.n}`);
});

test('early campaign AI is never idle: it expands within 20 s on chapter 1-2 islands even when the player waits', async () => {
  // Owner report: on the deployed build the computer did nothing on the first
  // levels. Cause: a 3-troop planning reserve and a 9-12 s siege horizon made
  // every neutral fort look unwinnable for a 4-6 troop start.
  const { LEVELS } = await import('../src/levels/index.js');
  const { getDifficulty } = await import('../src/core/player-model.js');
  for (const mode of ['auto', 'relaxed']) {
    for (const level of LEVELS.slice(0, 40)) {
      const game = createGame(level);
      const ai = createAdaptiveAI({ seed: level.id * 1009 });
      const diff = getDifficulty(undefined, mode);
      let first = null;
      for (let i = 0; i < 60 * 20 && first === null; i++) {
        step(game, 1 / 60);
        stepAdaptiveAI(game, ai, 1 / 60, diff);
        if (game.streams.some((s) => s.owner !== 'player')) first = game.time;
      }
      assert.ok(first !== null, `level ${level.id} (${mode}): AI opened no stream in 20 s`);
    }
  }
});

// ---------------------------------------------------------------------------
// Regression tests: clash forecasting, stream splitting, post-flip regrowth,
// threat hysteresis, same-think reopen blocking, and futile player attacks.
// ---------------------------------------------------------------------------
test('forecast: cancels opposing non-tunnel/non-air marching groups and mutual streams 1:1', () => {
  // Marching group 1:1 cancellation on roads
  const roadGame = createGame(level([tower('a', PLAYER, 20), tower('b', ENEMY, 10)], [['a', 'b']]));
  roadGame.groups.push({ from: 'a', to: 'b', owner: PLAYER, count: 8, progress: 0.4, kind: 'road' });
  roadGame.groups.push({ from: 'b', to: 'a', owner: ENEMY, count: 6, progress: 0.2, kind: 'road' });
  const rate = regrowthPerSecond(roadGame, towerById(roadGame, 'b'));
  const roadForecast = project(buildContext(roadGame, ENEMY), 'b', 5);
  assert.equal(roadForecast.owner, ENEMY);
  assert.ok(Math.abs(roadForecast.troops - (10 + rate * 5 - 2)) < 1e-6, `expected ~${10 + rate * 5 - 2}, got ${roadForecast.troops}`);

  // Mutual streams on a shared road cancel each other instead of double-draining
  const streamGame = createGame(level([tower('a', PLAYER, 20), tower('b', ENEMY, 20)], [['a', 'b']]));
  toggleStream(streamGame, 'a', 'b', PLAYER);
  toggleStream(streamGame, 'b', 'a', ENEMY);
  const mutual = project(buildContext(streamGame, ENEMY), 'b', 6);
  assert.equal(mutual.owner, ENEMY);
  // Only own drain minus regrowth (20 + 0.5*6 - 1.0*6 = 17); no uncancelled incoming stream
  assert.ok(Math.abs(mutual.troops - 17) < 0.5, `expected ~17, got ${mutual.troops}`);

  // Tunnel and air routes remain exempt from mid-road clash cancellation
  for (const kind of ['tunnel', 'air']) {
    const exemptGame = createGame(level(
      [tower('a', PLAYER, 20), tower('b', ENEMY, 10)],
      [['a', 'b']],
      { linkKinds: { 'a|b': kind } },
    ));
    exemptGame.groups.push({ from: 'a', to: 'b', owner: PLAYER, count: 8, progress: 0.4, kind });
    exemptGame.groups.push({ from: 'b', to: 'a', owner: ENEMY, count: 8, progress: 0.2, kind });
    const f = project(buildContext(exemptGame, ENEMY), 'b', 5);
    assert.ok(Math.abs(f.troops - (10 + rate * 5 - 8)) < 1e-6, `${kind} should not clash: got ${f.troops}`);
  }

  // rules.clash === false disables clash cancellation
  const noClashGame = createGame(level([tower('a', PLAYER, 20), tower('b', ENEMY, 10)], [['a', 'b']]), { enableClash: false });
  noClashGame.groups.push({ from: 'a', to: 'b', owner: PLAYER, count: 8, progress: 0.4, kind: 'road' });
  noClashGame.groups.push({ from: 'b', to: 'a', owner: ENEMY, count: 8, progress: 0.2, kind: 'road' });
  const noClash = project(buildContext(noClashGame, ENEMY), 'b', 5);
  assert.ok(Math.abs(noClash.troops - (10 + rate * 5 - 8)) < 1e-6, `clash disabled: got ${noClash.troops}`);
});

test('forecast: splits multi-stream source supply and guards horizon < travelSeconds', () => {
  const game = createGame(level([
    tower('src', PLAYER, 8), tower('t1', ENEMY, 20), tower('t2', ENEMY, 20),
  ], [['src', 't1'], ['src', 't2']]));
  toggleStream(game, 'src', 't1', PLAYER);
  // Before road travel time (2.5 s), stream delivers 0 troops
  const early = project(buildContext(game, ENEMY), 't1', 2);
  const rate = regrowthPerSecond(game, towerById(game, 't1'));
  assert.ok(Math.abs(early.troops - (20 + rate * 2)) < 1e-6, `stream arrived before travel time: ${early.troops}`);

  const singleStream = project(buildContext(game, ENEMY), 't1', 12).troops;
  toggleStream(game, 'src', 't2', PLAYER);
  const splitStream = project(buildContext(game, ENEMY), 't1', 12).troops;
  assert.ok(splitStream > singleStream + 2, `split stream should deliver fewer troops to t1: single=${singleStream}, split=${splitStream}`);
});

test('forecast: models post-flip Tier and Comeback Rally regrowth via regrowthPerSecond', () => {
  const game = createGame(level([
    tower('p', PLAYER, 40), tower('e1', ENEMY, 5), tower('e2', ENEMY, 10),
  ], [['p', 'e1'], ['e1', 'e2']], { chapter: 5 }));
  game.comebackActive = true;
  // 35 player troops arrive at t=0.5s, flipping e1 to PLAYER with ~30 troops (Tier 3 + Comeback)
  game.groups.push({ from: 'p', to: 'e1', owner: PLAYER, count: 35, progress: 0.8, kind: 'road' });
  const f = project(buildContext(game, ENEMY), 'e1', 10.5);
  assert.equal(f.owner, PLAYER);
  // Base PLAYER regrowth without Tier 3 (1.35x) or Comeback (1.3x) would add only 5 troops in 10s (30 -> 35).
  // With Tier 3 + Comeback (0.8775/s), 10s adds ~8.775 troops (30 -> ~38.7).
  assert.ok(f.troops > 37.5, `expected Tier 3 + Comeback regrowth (>37.5), got ${f.troops}`);
});

test('hysteresis: no same-think sever-and-reopen pairs and threatened forts wait for safe margin', () => {
  // Fort e is threatened by an incoming player stream (margin < 6) while attacking neutral n.
  // defendOwner severs e->n; planAttacks must NOT reopen e->n in the same think.
  const game = createGame(level([
    tower('p', PLAYER, 20), tower('e', ENEMY, 8), tower('n', NEUTRAL, 2),
  ], [['p', 'e'], ['e', 'n']]));
  toggleStream(game, 'p', 'e', PLAYER);
  toggleStream(game, 'e', 'n', ENEMY);
  const ai = createAdaptiveAI({ seed: 7 });
  const actions = stepAdaptiveAI(game, ai, 3, SMART);
  const severed = actions.filter((a) => a.action === 'severed' && a.from === 'e' && a.to === 'n');
  const reopened = actions.filter((a) => a.action === 'opened' && a.from === 'e' && a.to === 'n');
  assert.equal(severed.length, 1, 'defendOwner severs e->n');
  assert.equal(reopened.length, 0, 'planAttacks must not reopen e->n in the same think');

  // Hysteresis band: fort e has 6s forecast margin between 6 and 8 -> defendOwner does not
  // trigger, and planAttacks also refuses to open new attack lines until margin >= 8.
  const bandGame = createGame(level([
    tower('p', PLAYER, 20), tower('e', ENEMY, 8), tower('n', NEUTRAL, 2),
  ], [['p', 'e'], ['e', 'n']]));
  // Incoming 4 troops at t=1.25s: at t=6s, e has 8 + 0.5*6 - 4 = 7 (between 6 and 8)
  bandGame.groups.push({ from: 'p', to: 'e', owner: PLAYER, count: 4, progress: 0.5, kind: 'road' });
  const bandActions = stepAdaptiveAI(bandGame, createAdaptiveAI({ seed: 7 }), 3, SMART);
  assert.equal(bandActions.filter((a) => a.action === 'opened' && a.from === 'e').length, 0,
    'fort in hysteresis band (margin 7 < 8) should not open new attack lines');
});

test('maintenance: cancels futile attacks on player forts (Tier+Comeback, split streams, losing clash)', () => {
  // 1. Solo stream against Tier 3 + Comeback player fort (regrowth 0.8775/s -> 1.0 <= 1.0775)
  const comebackGame = createGame(level([
    tower('e', ENEMY, 20), tower('p', PLAYER, 30), tower('e2', ENEMY, 10),
  ], [['e', 'p'], ['e', 'e2']], { chapter: 5 }));
  comebackGame.comebackActive = true;
  toggleStream(comebackGame, 'e', 'p', ENEMY);
  stepAdaptiveAI(comebackGame, createAdaptiveAI({ seed: 1 }), 3, SMART);
  assert.equal(hasStream(comebackGame, 'e', 'p'), false, 'severs futile solo stream vs Tier 3 Comeback player fort');

  // 2. Losing head-on clash against a larger player fort
  const clashGame = createGame(level([
    tower('e', ENEMY, 10), tower('p', PLAYER, 25),
  ], [['e', 'p']], { chapter: 5 }));
  toggleStream(clashGame, 'e', 'p', ENEMY);
  toggleStream(clashGame, 'p', 'e', PLAYER);
  stepAdaptiveAI(clashGame, createAdaptiveAI({ seed: 1 }), 3, SMART);
  assert.equal(hasStream(clashGame, 'e', 'p'), false, 'severs losing head-on clash vs larger player fort');

  // 3. Viable solo stream against a smaller Tier 1 player fort (no counter-stream) stays open
  const viableGame = createGame(level([
    tower('e', ENEMY, 25), tower('p', PLAYER, 6),
  ], [['e', 'p']], { chapter: 5 }));
  toggleStream(viableGame, 'e', 'p', ENEMY);
  stepAdaptiveAI(viableGame, createAdaptiveAI({ seed: 1 }), 3, SMART);
  assert.equal(hasStream(viableGame, 'e', 'p'), true, 'keeps viable attack on Tier 1 player fort open');
});
