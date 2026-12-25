import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEVELS } from '../src/levels/index.js';
import {
  assignGoal, createGoalTracker, awardMedal, eligibleTypes, FIRST_GOAL_LEVEL, GOAL_SALT, GOAL_TYPES, USE_KINDS,
  timerSeconds, homeMinimum, homeFortId,
} from '../src/core/goals.js';
import { goalOracle } from '../tools/verify-goals.mjs';

const tower = (id, owner = 'neutral') => ({ id, owner });

test('goals: none before chapter 2, one valid goal after, deterministic', () => {
  for (const level of LEVELS) {
    const a = assignGoal(level);
    const b = assignGoal(level);
    assert.deepEqual(a, b, `level ${level.id} deterministic`);
    if (level.id < FIRST_GOAL_LEVEL) { assert.equal(a, null); continue; }
    assert.ok(GOAL_TYPES.includes(a.type), `level ${level.id} type`);
    assert.ok(eligibleTypes(level).includes(a.type));
    if (a.type === 'rescue') assert.equal(level.towers.find((t) => t.id === a.target).owner, 'neutral');
    if (a.type === 'use') assert.ok(USE_KINDS.includes(a.kind));
    if (a.type === 'home') assert.equal(a.fort, homeFortId(level));
    if (a.type === 'timer') assert.equal(a.seconds, timerSeconds(level));
  }
  assert.equal(LEVELS.filter((l) => assignGoal(l)).length, LEVELS.length - (FIRST_GOAL_LEVEL - 1));
});

test('goals: assignment gives variety across the campaign', () => {
  const kinds = new Set(LEVELS.map((l) => assignGoal(l)).filter(Boolean).map((g) => g.type));
  for (const type of GOAL_TYPES) assert.ok(kinds.has(type), `type ${type} is used`);
  for (const [id, salt] of Object.entries(GOAL_SALT)) assert.ok(Number(id) >= FIRST_GOAL_LEVEL && salt > 0);
});

test('goals: numbers stay generous and sane', () => {
  for (const level of LEVELS.filter((l) => l.id >= FIRST_GOAL_LEVEL)) {
    assert.ok(timerSeconds(level) >= 90 && timerSeconds(level) <= 240);
    assert.ok(homeMinimum(level) >= 2 && homeMinimum(level) <= 5);
  }
});

test('tracker: rescue needs the named grey fort as the FIRST capture', () => {
  const goal = { type: 'rescue', target: 'g1' };
  const good = createGoalTracker(goal);
  assert.equal(good.status(0), 'pending');
  good.onCapture({ tower: tower('g1'), by: 'player', prev: 'neutral', kind: 'road' });
  good.onCapture({ tower: tower('g2'), by: 'player', prev: 'neutral', kind: 'road' });
  assert.equal(good.status(5), 'ok');
  assert.equal(good.result(true, 50), true);
  assert.equal(good.result(false, 50), false, 'a lost battle never earns a medal');
  const wrong = createGoalTracker(goal);
  wrong.onCapture({ tower: tower('g2'), by: 'player', prev: 'neutral', kind: 'road' });
  wrong.onCapture({ tower: tower('g1'), by: 'player', prev: 'neutral', kind: 'road' });
  assert.equal(wrong.status(5), 'failed');
  assert.equal(wrong.result(true, 50), false);
});

test('tracker: noloss fails when a player fort changes hands', () => {
  const t = createGoalTracker({ type: 'noloss' });
  t.onCapture({ tower: tower('a'), by: 'player', prev: 'neutral' });
  assert.equal(t.result(true, 10), true);
  t.onCapture({ tower: tower('b', 'enemy'), by: 'enemy', prev: 'player' });
  assert.equal(t.status(11), 'failed');
  assert.equal(t.result(true, 12), false);
});

test('tracker: use counts only player captures of that kind', () => {
  const t = createGoalTracker({ type: 'use', kind: 'bridge' });
  t.onCapture({ tower: tower('a'), by: 'player', prev: 'neutral', kind: 'road' });
  t.onCapture({ tower: tower('b'), by: 'enemy', prev: 'neutral', kind: 'bridge' });
  assert.equal(t.status(1), 'pending');
  assert.equal(t.result(true, 1), false);
  t.onCapture({ tower: tower('c'), by: 'player', prev: 'enemy', kind: 'bridge' });
  assert.equal(t.status(2), 'ok');
  assert.equal(t.result(true, 2), true);
});

test('tracker: timer is judged on the finishing time', () => {
  const t = createGoalTracker({ type: 'timer', seconds: 100 });
  assert.equal(t.status(99), 'ok');
  assert.equal(t.status(101), 'failed');
  assert.equal(t.result(true, 100), true);
  assert.equal(t.result(true, 100.5), false);
});

test('tracker: home garrison is the minimum seen, including being captured', () => {
  const game = { towers: [{ id: 'h', owner: 'player', troops: 9 }] };
  const t = createGoalTracker({ type: 'home', fort: 'h', min: 4 });
  t.tick(game);
  assert.equal(t.progress(), 9);
  game.towers[0].troops = 4;
  t.tick(game);
  assert.equal(t.status(0), 'ok');
  game.towers[0].troops = 3;
  t.tick(game);
  assert.equal(t.status(0), 'failed');
  game.towers[0].troops = 20;
  t.tick(game);
  assert.equal(t.result(true, 0), false, 'refilling does not undo a dip');
  const lost = createGoalTracker({ type: 'home', fort: 'h', min: 1 });
  game.towers[0].owner = 'enemy';
  lost.tick(game);
  assert.equal(lost.result(true, 0), false);
});

test('tracker: null goal never wins', () => {
  const t = createGoalTracker(null);
  t.onCapture({ tower: tower('a'), by: 'player', prev: 'neutral' });
  assert.equal(t.result(true, 1), false);
});

test('awardMedal only adds', () => {
  const store = {};
  assert.equal(awardMedal(store, 30), true);
  assert.equal(awardMedal(store, 30), false);
  assert.deepEqual(store.medals, { 30: true });
});

test('achievability sample: assigned goals are met by at least one bot profile', () => {
  // The full 180-level sweep is `node tools/verify-goals.mjs --seeds 2`; the test samples
  // one level per type so the suite stays fast.
  const seen = new Set();
  const picks = [];
  for (const level of LEVELS) {
    const goal = assignGoal(level);
    if (!goal || seen.has(goal.type)) continue;
    seen.add(goal.type);
    picks.push([level, goal]);
  }
  assert.equal(picks.length, GOAL_TYPES.length);
  for (const [level, goal] of picks) {
    const row = goalOracle(level, goal, { seeds: 1 });
    assert.ok(row.ok, `level ${level.id} ${JSON.stringify(goal)} achievable (wins ${row.wins}/${row.runs})`);
  }
});

test('feature messages exist in nl, fr, de and en for every goal caption', async () => {
  globalThis.document ??= { documentElement: { lang: '' }, title: '' };
  await import('../src/ui/features/goals.js');
  const { setLocale, t } = await import('../src/ui/i18n.js');
  const keys = ['title', 'optional', 'rescue', 'noloss', 'use_bridge', 'use_tunnel', 'use_air', 'timer', 'home', 'done', 'again', 'medal'];
  const seenText = new Set();
  for (const code of ['nl', 'fr', 'de', 'en']) {
    setLocale(code);
    for (const key of keys) {
      const text = t(`features.goals.${key}`, { time: '2:00', n: 4 });
      assert.ok(text && !text.startsWith('features.'), `${code}.${key}`);
      assert.ok(!text.includes('{'), `${code}.${key} fills its variables`);
    }
    seenText.add(t('features.goals.title'));
  }
  setLocale('nl');
  assert.equal(seenText.size, 4, 'each locale has its own title');
});

/** Just enough DOM for the challenge card. */
function fakeElement() {
  const classes = new Set();
  const listeners = new Map();
  return {
    hidden: false, style: {}, dataset: {},
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    append() {}, appendChild() {}, remove() {}, setAttribute() {},
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    fire: (type) => listeners.get(type)?.({}),
  };
}

test('the main loop holds the clock and the enemy while a card is up', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /const waiting = planFrozen \|\| features\.holdsTime\(\);/);
  assert.match(main, /if \(!paused && !waiting && game\.phase === 'playing'\) \{\s*accumulator \+= dt;/);
});

test('the game waits while the challenge card is up, and a touch on the board takes it away', async () => {
  const before = globalThis.document;
  const canvas = fakeElement();
  globalThis.document = {
    documentElement: { lang: '' }, title: '', head: fakeElement(),
    createElement: () => fakeElement(),
    getElementById: (id) => (id === 'game-canvas' ? canvas : null),
  };
  try {
    const { createFeature } = await import('../src/ui/features/goals.js');
    const game = { time: 0, phase: 'playing', towers: [], streams: [] };
    const feature = createFeature({
      t: (key) => key, layer: fakeElement(), store: {}, save() {}, getGame: () => game,
      fortScreen: () => ({ x: 0, y: 0, visible: false }), calmMotion: () => true,
    });
    const level = LEVELS.find((l) => assignGoal(l)?.type === 'timer');
    assert.equal(feature.holdsTime(), false, 'nothing to read before a level');
    feature.onEvent('levelStart', { level, game });
    assert.equal(feature.holdsTime(), true);
    canvas.fire('pointerdown');
    assert.equal(feature.holdsTime(), false, 'the first touch on the board');
    feature.onEvent('levelStart', { level, game });
    feature.update(6);
    assert.equal(feature.holdsTime(), false, 'or by itself after five seconds');
  } finally {
    globalThis.document = before;
  }
});
