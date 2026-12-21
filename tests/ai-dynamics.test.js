import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  createGame, step, on, toggleStream, towerById, hasStream, regrowthPerSecond, enemyRegrowthForChapter,
  isPlayerUnderdog, summarizeForces, REGROWTH_INTERVAL, MAX_TROOPS, PLAYER, ENEMY, NEUTRAL,
} from '../src/core/simulation.js';
import {
  createAdaptiveAI, stepAdaptiveAI, computeDirectorState, chapterRamp, chokepointScores, INTENT_DELAY,
} from '../src/core/adaptive-ai.js';
import { buildContext, refreshContextStreams, project, arrivalSeconds } from '../src/core/ai-forecast.js';
import { forecastStream } from '../src/core/forecast.js';
import { PERSONALITIES, personalityFor, hash01 } from '../src/core/ai-personality.js';
import {
  createPlayerModel, updatePlayerModel, getDifficulty, streakAdjustment, MAX_EASE, MAX_RAMP,
} from '../src/core/player-model.js';
import { LEVELS } from '../src/levels/index.js';
import { generateDaily } from '../src/levels/daily.js';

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
  stepAdaptiveAI(game, ai, INTENT_DELAY, SMART);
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
  stepAdaptiveAI(game, ai, INTENT_DELAY, { ...SMART, coordination: 0 });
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

test('maintenance: severs friendly streams into a capped fort even when under hostile fire', () => {
  const game = createGame(level([
    tower('p', PLAYER, 40), tower('fort', ENEMY, MAX_TROOPS), tower('helper', ENEMY, 40),
  ], [['p', 'fort'], ['fort', 'helper']]));
  toggleStream(game, 'helper', 'fort', ENEMY);
  toggleStream(game, 'p', 'fort', PLAYER);
  game.groups.push({ from: 'p', to: 'fort', owner: PLAYER, count: 4, progress: 0.4, kind: 'road' });
  stepAdaptiveAI(game, createAdaptiveAI({ seed: 4 }), 3, SMART);
  assert.equal(hasStream(game, 'helper', 'fort'), false, 'capped fort must not stay locked by friendly feeds');
});

test('redistribution: blocks reverse friendly streams to prevent bidirectional troop loops', () => {
  const game = createGame(level([
    tower('p', PLAYER, 60), tower('a', ENEMY, 10), tower('b', ENEMY, 40), tower('p2', PLAYER, 60),
  ], [['p', 'a'], ['a', 'b'], ['p2', 'b']]));
  toggleStream(game, 'a', 'b', ENEMY);
  // Keep b hot (but unthreatened) so maintainOwner leaves a->b open during the think.
  game.groups.push({ from: 'p2', to: 'b', owner: PLAYER, count: 1, progress: 0.4, kind: 'road' });
  stepAdaptiveAI(game, createAdaptiveAI({ seed: 4 }), 3, SMART);
  assert.equal(hasStream(game, 'a', 'b'), true, 'original stream a->b stays open');
  assert.equal(hasStream(game, 'b', 'a'), false, 'must not open reverse friendly stream b->a while a->b is open');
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

test('defense: smaller eligible neighbors reinforce a threatened fort and never form reverse loops', () => {
  const game = createGame(level([
    tower('p', PLAYER, 30), tower('fort', ENEMY, 18), tower('helper', ENEMY, 10),
  ], [['p', 'fort'], ['fort', 'helper']]));
  game.groups.push({ from: 'p', to: 'fort', owner: PLAYER, count: 18, progress: 0.3, kind: 'road' });
  stepAdaptiveAI(game, createAdaptiveAI({ seed: 1 }), 4, { ...SMART, coordination: 0 });
  assert.ok(hasStream(game, 'helper', 'fort'), 'smaller neighbor with >= 5 troops and spare >= 2 reinforces');

  const reverse = createGame(level([
    tower('p', PLAYER, 30), tower('fort', ENEMY, 14), tower('helper', ENEMY, 30), tower('p2', PLAYER, 30),
  ], [['p', 'fort'], ['fort', 'helper'], ['p2', 'helper']]));
  toggleStream(reverse, 'fort', 'helper', ENEMY);
  // fort is threatened over 6 s because fort->helper drains it: defendOwner must not open
  // the reverse stream helper->fort while fort->helper is open, and maintainOwner then severs fort->helper.
  reverse.groups.push({ from: 'p', to: 'fort', owner: PLAYER, count: 10, progress: 0.3, kind: 'road' });
  reverse.groups.push({ from: 'p2', to: 'helper', owner: PLAYER, count: 1, progress: 0.4, kind: 'road' });
  const reverseActions = stepAdaptiveAI(reverse, createAdaptiveAI({ seed: 1 }), 1, SMART);
  const severIdx = reverseActions.findIndex((a) => a.from === 'fort' && a.to === 'helper' && a.action === 'severed');
  const openIdx = reverseActions.findIndex((a) => a.from === 'helper' && a.to === 'fort' && a.action === 'opened');
  assert.ok(severIdx !== -1, 'maintainOwner severs draining stream from threatened fort');
  assert.ok(openIdx === -1 || severIdx < openIdx,
    'defendOwner must not open reverse stream helper->fort while fort->helper is still open');
  assert.equal(hasStream(reverse, 'fort', 'helper') && hasStream(reverse, 'helper', 'fort'), false,
    'must never end with a bidirectional friendly loop');
});

test('defense: owned Balloon Treehouse sky-drops to reinforce a threatened fort when at >= 10 troops', () => {
  const makeSkyGame = (skyTroops) => {
    const game = createGame(level([
      tower('p', PLAYER, 20), tower('fort', ENEMY, 8), tower('sky', ENEMY, skyTroops, { special: 'balloon' }),
    ], [['p', 'fort']], { balloonIds: ['sky'] }));
    game.groups.push({ from: 'p', to: 'fort', owner: PLAYER, count: 8, progress: 0.3, kind: 'road' });
    return game;
  };
  const ready = makeSkyGame(20);
  stepAdaptiveAI(ready, createAdaptiveAI({ seed: 2 }), 4, SMART);
  assert.ok(hasStream(ready, 'sky', 'fort'), 'Balloon Treehouse with >= 10 troops sky-drops to defend');

  const low = makeSkyGame(9);
  stepAdaptiveAI(low, createAdaptiveAI({ seed: 2 }), 4, SMART);
  assert.equal(hasStream(low, 'sky', 'fort'), false, 'Balloon Treehouse below 10 troops keeps its garrison');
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

test('telegraph: heavy single-source push telegraphs on player fort and launches after INTENT_DELAY', () => {
  const game = createGame(level([
    tower('e', ENEMY, 24), tower('p', PLAYER, 4),
  ], [['e', 'p']], { aiPersonality: 'rusher' }));
  const events = [];
  on(game, 'aiIntent', (payload) => events.push(payload));
  const ai = createAdaptiveAI({ seed: 7 });
  stepAdaptiveAI(game, ai, 2, { ...SMART, coordination: 0 });
  assert.equal(events.length, 1);
  assert.equal(events[0].phase, 'gathering');
  assert.equal(events[0].owner, ENEMY);
  assert.equal(events[0].target, 'p');
  assert.deepEqual(events[0].sources, ['e']);
  assert.equal(game.streams.length, 0, 'heavy single-source push waits for INTENT_DELAY');
  stepAdaptiveAI(game, ai, INTENT_DELAY, { ...SMART, coordination: 0 });
  assert.equal(events.at(-1).phase, 'launch');
  assert.ok(hasStream(game, 'e', 'p'));
  assert.equal(ai.intent, null, 'ai.intent clears when ai.pending is empty');
});

test('telegraph: second enemy color converging on a targeted player fort telegraphs independently', () => {
  const game = createGame(level([
    tower('e1', ENEMY, 20), tower('e2', 'enemy2', 30), tower('p', PLAYER, 1),
  ], [['e1', 'p'], ['e2', 'p']], { aiPersonality: 'rusher' }));
  const events = [];
  on(game, 'aiIntent', (payload) => events.push(payload));
  // enemy1 already has a marching group on player fort p; enemy2 joins and must telegraph too.
  game.groups.push({ from: 'e1', to: 'p', owner: ENEMY, count: 1, progress: 0.4, kind: 'road' });
  const ai = createAdaptiveAI({ seed: 11, owner: 'enemy2' });
  stepAdaptiveAI(game, ai, 2, { ...SMART, coordination: 0 });
  assert.equal(events.length, 1);
  assert.equal(events[0].phase, 'gathering');
  assert.equal(events[0].owner, 'enemy2');
  assert.equal(events[0].target, 'p');
  assert.equal(hasStream(game, 'e2', 'p'), false, 'second enemy telegraphs before opening');
});

test('telegraph: planAttacks deducts plan.picks.length from think-cycle budget when scheduling an intent', () => {
  // coordination = 0.5 => budget = 3, sourceLimit = 2, maxPlans = 3 for rusher.
  // e1+e2 schedule a 2-source intent on p (consumes 2 of 3 budget), so at most 1 of e3->n1 / e4->n2 can open.
  const game = createGame(level([
    tower('e1', ENEMY, 18), tower('e2', ENEMY, 18), tower('p', PLAYER, 10),
    tower('e3', ENEMY, 20), tower('n1', NEUTRAL, 2),
    tower('e4', ENEMY, 20), tower('n2', NEUTRAL, 2),
  ], [
    ['e1', 'p'], ['e2', 'p'], ['e3', 'n1'], ['e4', 'n2'],
  ], { aiPersonality: 'rusher', aiCadence: 4 }));
  const events = [];
  on(game, 'aiIntent', (payload) => events.push(payload));
  const ai = createAdaptiveAI({ seed: 13 });
  const actions = stepAdaptiveAI(game, ai, 1.9, { cadenceScale: 1, noise: 0, coordination: 0.5, prediction: 1 });
  assert.equal(ai.decisions, 1, 'exactly one think cycle');
  assert.equal(events.length, 1, 'coordinated attack on p is scheduled');
  const scheduledSources = events[0].sources.length;
  const openedImmediate = actions.filter((a) => a.action === 'opened').length;
  assert.ok(scheduledSources >= 2, `expected 2-source intent, got ${scheduledSources}`);
  assert.ok(scheduledSources + openedImmediate <= 3, `budget exceeded: ${scheduledSources} scheduled + ${openedImmediate} opened > 3`);
  assert.equal(openedImmediate, 1, 'remaining budget of 1 allows exactly one neutral grab');
});

test('telegraph: launchPending skips underFire sources and emits cancel when zero safe sources remain', () => {
  // Case 1: all sources come under fire during the 1.5s gathering window -> cancel, 0 streams open.
  const game = createGame(level([
    tower('a', ENEMY, 16), tower('b', ENEMY, 16), tower('p', PLAYER, 9),
  ], [['a', 'p'], ['b', 'p']]));
  const events = [];
  on(game, 'aiIntent', (payload) => events.push(payload));
  const ai = createAdaptiveAI({ seed: 3 });
  stepAdaptiveAI(game, ai, 2, SMART);
  assert.equal(events.length, 1);
  assert.equal(events[0].phase, 'gathering');
  // Put both sources under fire (troops - incoming < 4).
  game.groups.push({ from: 'p', to: 'a', owner: PLAYER, count: 14, progress: 0.5, kind: 'road' });
  game.groups.push({ from: 'p', to: 'b', owner: PLAYER, count: 14, progress: 0.5, kind: 'road' });
  stepAdaptiveAI(game, ai, INTENT_DELAY, SMART);
  assert.equal(events.at(-1).phase, 'cancel');
  assert.equal(hasStream(game, 'a', 'p'), false);
  assert.equal(hasStream(game, 'b', 'p'), false);
  assert.equal(ai.intent, null);

  // Case 2: only one of two sources comes under fire -> only the safe source launches.
  const partial = createGame(level([
    tower('a', ENEMY, 16), tower('b', ENEMY, 16), tower('p', PLAYER, 9),
  ], [['a', 'p'], ['b', 'p']]));
  const partialEvents = [];
  on(partial, 'aiIntent', (payload) => partialEvents.push(payload));
  const partialAI = createAdaptiveAI({ seed: 3 });
  stepAdaptiveAI(partial, partialAI, 2, SMART);
  partial.groups.push({ from: 'p', to: 'a', owner: PLAYER, count: 14, progress: 0.5, kind: 'road' });
  stepAdaptiveAI(partial, partialAI, INTENT_DELAY, SMART);
  assert.equal(partialEvents.at(-1).phase, 'launch');
  assert.equal(hasStream(partial, 'a', 'p'), false, 'besieged source must not launch');
  assert.equal(hasStream(partial, 'b', 'p'), true, 'safe source still launches');
});

test('telegraph: ai.intent tracks newest active pending intent and clears when empty', () => {
  const game = createGame(level([
    tower('e1', ENEMY, 30), tower('e2', 'enemy2', 30),
    tower('p1', PLAYER, 1), tower('p2', PLAYER, 1),
  ], [['e1', 'p1'], ['e2', 'p2']], { aiPersonality: 'rusher', aiCadence: 4 }));
  const ai = createAdaptiveAI({ seed: 5 });
  // Step once so both enemy colors schedule intents on their respective targets.
  stepAdaptiveAI(game, ai, 1.9, { ...SMART, coordination: 0 });
  assert.equal(ai.pending.length, 2);
  assert.equal(ai.intent, ai.pending[1], 'ai.intent points to newest active intent');
  // Delay the second intent slightly so the first launches while the second stays pending.
  ai.pending[1].executeAt += 0.5;
  stepAdaptiveAI(game, ai, INTENT_DELAY, { ...SMART, coordination: 0 });
  assert.equal(ai.pending.length, 1);
  assert.equal(ai.intent, ai.pending[0], 'ai.intent stays synced to remaining active intent');
  stepAdaptiveAI(game, ai, 0.6, { ...SMART, coordination: 0 });
  assert.equal(ai.pending.length, 0);
  assert.equal(ai.intent, null, 'ai.intent clears to null when pending empties');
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
    stepAdaptiveAI(game, ai, INTENT_DELAY, { ...SMART, coordination: 0 });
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

test('troop-weighted balance: asymmetric campaign levels and Band 6 dailies with troop parity/lead start even', () => {
  // Levels 14, 18, 31, and 38 start with 1 strong player fort vs multiple weak enemy forts.
  for (const id of [14, 18, 31, 38]) {
    const lv = LEVELS.find((l) => l.id === id);
    const game = createGame(lv);
    const ai = createAdaptiveAI({ seed: id });
    const summary = summarizeForces(game, { playerTowers: 0, enemyTowers: 0, playerTroops: 0, enemyTroops: 0 });
    assert.ok(summary.playerTroops >= summary.enemyTroops, `level ${id} has player troop lead`);
    assert.equal(isPlayerUnderdog(game), false, `level ${id} must not trigger Heroic Comeback at t=0`);
    assert.equal(computeDirectorState(game, ai).mode, 'even', `level ${id} must start in even director mode`);
  }

  // Band 6 Daily Islands with player troop parity or lead start in even and never trigger underdog.
  const daily = generateDaily(20000, 6);
  for (const extra of [0, 5]) {
    const game = createGame(daily);
    const summary = summarizeForces(game, { playerTowers: 0, enemyTowers: 0, playerTroops: 0, enemyTroops: 0 });
    const deficit = Math.max(0, summary.enemyTroops - summary.playerTroops);
    const playerFort = game.towers.find((t) => t.owner === PLAYER);
    playerFort.troops += deficit + extra;
    assert.equal(isPlayerUnderdog(game), false, `Band 6 daily (+${extra} parity) must not be underdog`);
    assert.equal(computeDirectorState(game, createAdaptiveAI({ seed: 1 })).mode, 'even');
  }
});

test('troop-weighted balance: marching groups count toward force summary, pushback needs troop lead, and anti-rush answers any first player stream', () => {
  const mk = (towers, links = []) => createGame({ id: 99, chapter: 5, aiCadence: 5, towers, links });

  // Marching player troops prevent false comeback/underdog even when garrison is low.
  const marching = mk([tower('p1', PLAYER, 3), tower('e1', ENEMY, 6), tower('e2', ENEMY, 6)], [['p1', 'e1']]);
  marching.groups.push({ from: 'p1', to: 'e1', owner: PLAYER, count: 10, progress: 0.4, kind: 'road' });
  const sum = summarizeForces(marching, { playerTowers: 0, enemyTowers: 0, playerTroops: 0, enemyTroops: 0 });
  assert.deepEqual(sum, { playerTowers: 1, enemyTowers: 2, playerTroops: 13, enemyTroops: 12 });
  assert.equal(isPlayerUnderdog(marching), false);
  assert.equal(computeDirectorState(marching, { decisions: 1 }).mode, 'even');

  // Pushback requires both fort lead (> enemyTowers + 1) and troop advantage.
  const thinLead = mk([
    tower('p1', PLAYER, 2), tower('p2', PLAYER, 2), tower('p3', PLAYER, 2),
    tower('e1', ENEMY, 20),
  ]);
  assert.equal(computeDirectorState(thinLead, { decisions: 2 }).mode, 'even');
  thinLead.towers[0].troops = 20;
  assert.equal(computeDirectorState(thinLead, { decisions: 2 }).mode, 'pushback');

  // Anti-rush fires for ANY player stream before the AI's first decision (an
  // early neutral grab too), so the computer never idles while the child moves.
  const rush = mk([
    tower('p1', PLAYER, 15), tower('p2', PLAYER, 10),
    tower('n1', NEUTRAL, 4), tower('e2', 'enemy2', 10),
  ], [['p1', 'p2'], ['p1', 'n1'], ['p1', 'e2']]);
  const ai = createAdaptiveAI({ seed: 1 });
  assert.equal(computeDirectorState(rush, ai).mode, 'even', 'no player stream: no anti-rush');
  toggleStream(rush, 'p1', 'n1', PLAYER);
  assert.equal(computeDirectorState(rush, ai).mode, 'anti-rush', 'an early neutral grab triggers anti-rush');
  toggleStream(rush, 'p1', 'e2', PLAYER);
  assert.equal(computeDirectorState(rush, ai).mode, 'anti-rush', 'enemy2 target triggers anti-rush');
  ai.decisions = 1;
  assert.notEqual(computeDirectorState(rush, ai).mode, 'anti-rush', 'anti-rush only applies before first AI decision');

  // forecastStream stays aligned with isPlayerUnderdog (no false comeback boost on strong single fort).
  const asymmetric = mk([
    tower('p1', PLAYER, 25), tower('e1', ENEMY, 10), tower('e2', ENEMY, 10),
  ], [['p1', 'e1']]);
  const symmetric = mk([
    tower('p1', PLAYER, 25), tower('e1', ENEMY, 10),
  ], [['p1', 'e1']]);
  const outAsym = { verdict: 0, time: 0, need: 0 };
  const outSym = { verdict: 0, time: 0, need: 0 };
  assert.equal(isPlayerUnderdog(asymmetric), false);
  forecastStream(asymmetric, 'p1', 'e1', outAsym);
  forecastStream(symmetric, 'p1', 'e1', outSym);
  assert.deepEqual(outAsym, outSym, 'forecastStream does not apply comeback boost when player leads in troops');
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

test('sequential campaign chapters 1-2: kid and casual profiles never hit effective skill 100 and enter chapter 3 below raw skill 65', async () => {
  const { simulateLevel } = await import('../src/core/level-runner.js');
  const earlyLevels = LEVELS.filter((l) => l.chapter <= 2);
  for (const profile of ['kid', 'casual']) {
    let model = createPlayerModel();
    let maxEffectiveSkill = 0;
    for (const lv of earlyLevels) {
      const diff = getDifficulty(model, 'auto');
      maxEffectiveSkill = Math.max(maxEffectiveSkill, diff.skill);
      const res = simulateLevel(lv, { profile, seed: lv.id * 1009, skill: diff.skill, aiMode: 'auto' });
      model = updatePlayerModel(model, {
        won: res.won,
        duration: res.time,
        captures: res.captures ?? 0,
        towersLost: res.towersLost ?? 0,
        chapter: lv.chapter,
      });
      maxEffectiveSkill = Math.max(maxEffectiveSkill, getDifficulty(model, 'auto').skill);
    }
    assert.ok(maxEffectiveSkill < 100, `${profile} hit effective skill ${maxEffectiveSkill} in chapters 1-2`);
    assert.ok(model.skill < 65, `${profile} entered chapter 3 with raw skill ${model.skill} >= 65`);
  }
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

// ---------------------------------------------------------------------------
// Caching parity & mutation guards.
// ---------------------------------------------------------------------------
test('parity: cached topology and reused per-faction context match baseline multi-enemy battle traces', () => {
  // Baseline SHA-256 digests recorded WITHOUT topology/chokepoint caching and
  // per-faction context reuse (actions, streams, aiIntent events, rngState), on
  // the AI after the loop/cap/defence fixes (PR #17); 170/200 re-recorded after
  // PR #57 (troop-weighted director) and the any-stream anti-rush; 200
  // re-recorded after PR #56 (broadened telegraphs, deferred budget & underFire);
  // 170/190/200 re-recorded after PR #33 (clash forecasting, threat hysteresis,
  // same-think reopen blocking & futile player checks).
  // Re-record the same way (uncached code) whenever AI behaviour changes on purpose.
  const expected = {
    170: { hash: '74b425bebbff62202e6480dc494eb35393721edf2ac7ccf639685bd46af9d939', rngState: 2865236056, decisions: 29 },
    190: { hash: '0b1888d43935cdeba3274ad61aa8264df491765de59b7fb1e94d47d9a29f14df', rngState: 3937544044, decisions: 35 },
    200: { hash: '55a804c6d995c457fac3fdde2549d728540bda968c4d73761d2e9c92c4b710be', rngState: 3724939584, decisions: 33 },
  };
  for (const [idStr, baseline] of Object.entries(expected)) {
    const levelId = Number(idStr);
    const lv = LEVELS.find((l) => l.id === levelId);
    const game = createGame(lv);
    const ai = createAdaptiveAI({ seed: levelId * 1009 });
    const difficulty = getDifficulty({ skill: 85 }, 'auto');
    const intents = [];
    const actionsLog = [];
    on(game, 'aiIntent', (p) => intents.push([
      +game.time.toFixed(3), p.phase, p.owner, p.target, p.sources.join(','), p.strength, p.delay,
    ]));
    for (let i = 0; i < 60 * 60 && game.phase === 'playing'; i++) {
      if (i > 0 && i % 300 === 0) {
        for (const t of game.towers) if (t.owner === PLAYER) {
          const l = game.links.find((x) => x.a === t.id || x.b === t.id);
          if (l) toggleStream(game, t.id, l.a === t.id ? l.b : l.a, PLAYER);
        }
      }
      step(game, 1 / 60);
      const acts = stepAdaptiveAI(game, ai, 1 / 60, difficulty);
      if (acts.length) {
        actionsLog.push([i, acts.map((a) => `${a.owner}:${a.from}>${a.to}:${a.action}`).join(',')]);
      }
    }
    const streams = game.streams.map((s) => `${s.owner}:${s.from}>${s.to}`).sort().join(',');
    const payload = JSON.stringify({
      levelId, time: +game.time.toFixed(3), phase: game.phase,
      rngState: ai.rngState, decisions: ai.decisions, streams, intents, actionsLog,
    });
    const digest = crypto.createHash('sha256').update(payload).digest('hex');
    assert.equal(ai.decisions, baseline.decisions, `level ${levelId} decision count`);
    assert.equal(ai.rngState, baseline.rngState, `level ${levelId} rngState`);
    assert.equal(digest, baseline.hash, `level ${levelId} trace parity mismatch`);
  }

  // Also verify multi-enemy battle with coordinated aiIntent events stays identical across runs.
  const runIntentBattle = () => {
    const game = createGame(level([
      tower('p', PLAYER, 14),
      tower('e1a', ENEMY, 18), tower('e1b', ENEMY, 18),
      tower('e2a', 'enemy2', 16), tower('e2b', 'enemy2', 16),
      tower('n1', NEUTRAL, 4),
    ], [['e1a', 'p'], ['e1b', 'p'], ['e2a', 'p'], ['e2b', 'n1'], ['n1', 'p']]));
    const ai = createAdaptiveAI({ seed: 42 });
    const intents = [];
    const actionsLog = [];
    on(game, 'aiIntent', (p) => intents.push(`${p.phase}:${p.owner}:${p.target}:${p.sources.join(',')}`));
    for (let i = 0; i < 60 * 12 && game.phase === 'playing'; i++) {
      step(game, 1 / 60);
      const acts = stepAdaptiveAI(game, ai, 1 / 60, SMART);
      if (acts.length) actionsLog.push(`${i}:${acts.map((a) => `${a.owner}:${a.from}>${a.to}:${a.action}`).join(',')}`);
    }
    return {
      intents,
      actionsLog,
      streams: game.streams.map((s) => `${s.owner}:${s.from}>${s.to}`).sort(),
      rngState: ai.rngState,
    };
  };
  const first = runIntentBattle();
  const second = runIntentBattle();
  assert.ok(first.intents.some((e) => e.startsWith('gathering:')), 'exercises aiIntent gathering');
  assert.ok(first.intents.some((e) => e.startsWith('launch:')), 'exercises aiIntent launch');
  assert.deepEqual(first, second);
});

test('cache guards: buildContext, refreshContextStreams, and chokepointScores handle new games and mutated boards', () => {
  // Chain a - b - c: b is a cut vertex (score 25), a and c are leaves (score 0).
  const gameA = createGame(level([
    tower('a', ENEMY, 20), tower('b', NEUTRAL, 5), tower('c', PLAYER, 15),
  ], [['a', 'b'], ['b', 'c']]));
  const gameB = createGame(level([
    tower('a', ENEMY, 20), tower('b', NEUTRAL, 5), tower('c', PLAYER, 15),
  ], [['a', 'b'], ['b', 'c'], ['a', 'c']]));

  const ctxA1 = buildContext(gameA, ENEMY);
  const ctxA2 = buildContext(gameA, ENEMY);
  const ctxB = buildContext(gameB, ENEMY);
  assert.equal(ctxA1.towers, ctxA2.towers, 'same game reuses cached towers map');
  assert.equal(ctxA1.adjacency, ctxA2.adjacency, 'same game reuses cached adjacency map');
  assert.notEqual(ctxA1.adjacency, ctxB.adjacency, 'distinct game instances do not share topology');
  assert.deepEqual(ctxA1.adjacency.get('a'), ['b']);
  assert.deepEqual(ctxB.adjacency.get('a'), ['b', 'c']);

  const scoresA1 = chokepointScores(ctxA1);
  const scoresA2 = chokepointScores(ctxA2);
  const scoresB = chokepointScores(ctxB);
  assert.equal(scoresA1, scoresA2, 'same game reuses cached chokepoint scores');
  assert.notEqual(scoresA1, scoresB, 'distinct game instances do not share chokepoint scores');
  assert.equal(scoresA1.get('b'), 25, 'b splits the chain graph');
  assert.equal(scoresB.get('b'), 0, 'triangle has no cut vertex');

  // Mutate gameA.links in place: closing the triangle must invalidate both caches.
  gameA.links.push({ a: 'a', b: 'c', kind: 'road' });
  const ctxA3 = buildContext(gameA, ENEMY);
  assert.notEqual(ctxA3.adjacency, ctxA1.adjacency, 'mutating game.links invalidates topology cache');
  assert.deepEqual(ctxA3.adjacency.get('a'), ['b', 'c']);
  const scoresA3 = chokepointScores(ctxA3);
  assert.notEqual(scoresA3, scoresA1, 'mutating game.links invalidates chokepoint cache');
  assert.equal(scoresA3.get('b'), 0, 'recomputed chokepoint score reflects added link');

  // Mutate gameA.towers in place: adding a fort must invalidate both caches.
  gameA.towers.push(tower('d', NEUTRAL, 5));
  const ctxA4 = buildContext(gameA, ENEMY);
  assert.notEqual(ctxA4.towers, ctxA3.towers, 'mutating game.towers invalidates topology cache');
  assert.ok(ctxA4.towers.has('d'));
  const scoresA4 = chokepointScores(ctxA4);
  assert.notEqual(scoresA4, scoresA3, 'mutating game.towers invalidates chokepoint cache');
  assert.equal(scoresA4.get('d'), 0);

  // refreshContextStreams updates outStreams/inStreams in place without touching incoming/pressure.
  const outArr = ctxA4.outStreams.get('a');
  const inArr = ctxA4.inStreams.get('b');
  const incomingBefore = ctxA4.incoming;
  const pressureBefore = ctxA4.pressure;
  assert.equal(outArr.length, 0);
  assert.equal(inArr.length, 0);
  toggleStream(gameA, 'a', 'b', ENEMY);
  refreshContextStreams(ctxA4);
  assert.equal(ctxA4.outStreams.get('a'), outArr, 'reuses outStreams array in place');
  assert.equal(ctxA4.inStreams.get('b'), inArr, 'reuses inStreams array in place');
  assert.equal(outArr.length, 1);
  assert.equal(inArr.length, 1);
  assert.equal(outArr[0].to, 'b');
  assert.equal(ctxA4.incoming, incomingBefore, 'incoming map left untouched');
  assert.equal(ctxA4.pressure, pressureBefore, 'pressure map left untouched');
  toggleStream(gameA, 'a', 'b', ENEMY);
  refreshContextStreams(ctxA4);
  assert.equal(outArr.length, 0);
  assert.equal(inArr.length, 0);
});
