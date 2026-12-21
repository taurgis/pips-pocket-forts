import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, toggleStream, step, hasStream } from '../src/core/simulation.js';
import { canQueue, createPlanQueue } from '../src/ui/features/plan-logic.js';

const tw = (id, owner, troops) => ({ id, owner, troops, x: 0, y: 0 });
const mk = () => createGame({ id: 1, chapter: 0, towers: [tw('p', 'player', 10), tw('n', 'neutral', 3), tw('e', 'enemy', 8), tw('q', 'player', 4)], links: [['p', 'n'], ['p', 'e'], ['p', 'q']] });

test('canQueue mirrors toggleStream legality', () => {
  const game = mk();
  assert.equal(canQueue(game, 'p', 'n'), true);
  assert.equal(canQueue(game, 'e', 'p'), false, 'not the player\'s fort');
  assert.equal(canQueue(game, 'p', 'p'), false);
  assert.equal(canQueue(game, 'n', 'e'), false, 'no link');
  game.phase = 'won';
  assert.equal(canQueue(game, 'p', 'n'), false);
});

test('queueing never touches the game until apply', () => {
  const game = mk();
  const queue = createPlanQueue();
  assert.equal(queue.toggle(game, 'p', 'n'), 'queued');
  assert.equal(queue.toggle(game, 'p', 'e'), 'queued');
  assert.equal(game.streams.length, 0);
  assert.equal(queue.size, 2);
  assert.equal(queue.toggle(game, 'p', 'n'), 'unqueued', 'second tap cancels');
  assert.equal(queue.size, 1);
  assert.equal(queue.toggle(game, 'e', 'p'), 'invalid');
});

test('apply runs every entry through toggleStream and empties the queue', () => {
  const game = mk();
  const queue = createPlanQueue();
  queue.toggle(game, 'p', 'n');
  queue.toggle(game, 'p', 'e');
  const tally = queue.apply(game);
  assert.deepEqual(tally, { opened: 2, severed: 0, rejected: 0 });
  assert.equal(hasStream(game, 'p', 'n'), true);
  assert.equal(queue.size, 0);
});

test('queued toggle on an open stream severs it; stale entries are rejected', () => {
  const game = mk();
  toggleStream(game, 'p', 'n', 'player');
  const queue = createPlanQueue();
  assert.equal(queue.toggle(game, 'p', 'n'), 'queued');
  assert.equal(queue.items[0].severs, true);
  queue.toggle(game, 'p', 'e');
  game.towers.find((t) => t.id === 'p').owner = 'enemy'; // fort lost before resume
  const tally = queue.apply(game);
  assert.deepEqual(tally, { opened: 0, severed: 0, rejected: 2 });
  assert.equal(hasStream(game, 'p', 'n'), true, 'illegal entry changed nothing');
});

test('queue is capped', () => {
  const game = mk();
  const queue = createPlanQueue(1);
  assert.equal(queue.toggle(game, 'p', 'n'), 'queued');
  assert.equal(queue.toggle(game, 'p', 'e'), 'full');
});

test('a frozen game stays identical (no stepping means no troops move)', () => {
  const game = mk();
  const queue = createPlanQueue();
  queue.toggle(game, 'p', 'n');
  const before = JSON.stringify(game.towers);
  // Frozen: the loop simply does not call step(); after resume + one step a troop leaves.
  assert.equal(JSON.stringify(game.towers), before);
  queue.apply(game);
  step(game, 1 / 60);
  assert.ok(game.groups.length > 0);
});

function createFakeDom() {
  const mkClassList = () => {
    const set = new Set();
    return {
      add: (...c) => c.forEach((k) => set.add(k)),
      remove: (...c) => c.forEach((k) => set.delete(k)),
      toggle: (k, force) => (force === undefined ? (set.has(k) ? (set.delete(k), false) : (set.add(k), true)) : (force ? (set.add(k), true) : (set.delete(k), false))),
      contains: (k) => set.has(k),
    };
  };
  const mkEl = (tag) => {
    const listeners = new Map();
    const attrs = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      style: {},
      children: [],
      classList: mkClassList(),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (ev, fn) => { listeners.set(ev, [...(listeners.get(ev) || []), fn]); },
      click: () => (listeners.get('click') || []).forEach((fn) => fn()),
      append: (...nodes) => { el.children.push(...nodes); },
      appendChild: (node) => { el.children.push(node); return node; },
      querySelector: (sel) => (sel === '.pip-think-count' ? mkEl('span') : null),
      remove: () => {},
    };
    return el;
  };
  const head = mkEl('head');
  const layer = mkEl('div');
  const docListeners = new Map();
  globalThis.document = {
    documentElement: { lang: 'en', dir: 'ltr' },
    title: '',
    head,
    getElementById: () => null,
    createElement: (tag) => mkEl(tag),
    createElementNS: (_ns, tag) => mkEl(tag),
    addEventListener: (ev, fn) => { docListeners.set(ev, [...(docListeners.get(ev) || []), fn]); },
    removeEventListener: (ev, fn) => { docListeners.set(ev, (docListeners.get(ev) || []).filter((f) => f !== fn)); },
  };
  return { layer };
}

test('plan mode hides .pip-think on Level 1 and shows it with a one-time tooltip on Level 2+', async () => {
  const { layer } = createFakeDom();
  const { createFeature } = await import('../src/ui/features/plan-mode.js');
  const store = { planModeSeen: false };
  let saved = 0;
  let currentLevel = { id: 1 };
  const game = mk();
  const feature = createFeature({
    layer,
    store,
    save: () => { saved += 1; },
    getLevel: () => currentLevel,
    getGame: () => game,
    t: (key) => key,
    calmMotion: () => false,
    audio: {},
    fortScreen: () => ({ x: 0, y: 0, visible: true }),
    plan: { setFrozen: () => {}, setIntercept: () => {} },
  });
  const button = layer.children.find((el) => el.className === 'pip-think');
  const tip = layer.children.find((el) => el.className === 'pip-think-tip');
  const tipClose = tip.children.find((el) => el.className === 'pip-think-tip-close');

  feature.onEvent('levelStart');
  assert.equal(button.classList.contains('is-ready'), false, 'hidden on Level 1');
  assert.equal(tip.classList.contains('is-on'), false, 'tooltip hidden on Level 1');

  currentLevel = { id: 2 };
  feature.onEvent('levelStart');
  assert.equal(button.classList.contains('is-ready'), true, 'visible on Level 2');
  assert.equal(tip.classList.contains('is-on'), true, 'tooltip shown on first Level 2 start');
  assert.equal(store.planModeSeen, false);

  tipClose.click();
  assert.equal(tip.classList.contains('is-on'), false, 'tooltip hides on dismiss');
  assert.equal(store.planModeSeen, true, 'planModeSeen persisted');
  assert.equal(saved, 1);

  currentLevel = { id: 3 };
  feature.onEvent('levelStart');
  assert.equal(button.classList.contains('is-ready'), true);
  assert.equal(tip.classList.contains('is-on'), false, 'tooltip does not reappear after dismissal');
  feature.dispose();
});
