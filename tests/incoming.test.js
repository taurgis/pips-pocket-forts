import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, toggleStream } from '../src/core/simulation.js';
import { scanThreats, createBubbleTracker } from '../src/ui/features/incoming-logic.js';

const tw = (id, owner, troops) => ({ id, owner, troops, x: 0, y: 0 });
const mk = (towers, links) => createGame({ id: 1, chapter: 0, towers, links });

test('scanThreats: enemy stream onto a player fort only', () => {
  const game = mk([tw('e', 'enemy', 10), tw('p', 'player', 5), tw('n', 'neutral', 3)], [['e', 'p'], ['e', 'n']]);
  toggleStream(game, 'e', 'n', 'enemy');
  const out = new Set();
  assert.equal(scanThreats(game, out, new Map()).size, 0, 'neutral target never alerts');
  toggleStream(game, 'e', 'p', 'enemy');
  assert.deepEqual([...scanThreats(game, out, new Map())], ['p']);
  toggleStream(game, 'e', 'p', 'enemy');
  assert.equal(scanThreats(game, out, new Map()).size, 0, 'closing the stream clears it');
});

test('scanThreats: big wave without a stream, ignores player groups and captured forts', () => {
  const game = mk([tw('e', 'enemy', 10), tw('p', 'player', 5)], [['e', 'p']]);
  const push = (owner) => game.groups.push({ from: 'e', to: 'p', owner, count: 1, progress: 0, kind: 'road' });
  for (let i = 0; i < 3; i++) push('enemy');
  const out = new Set();
  assert.equal(scanThreats(game, out, new Map()).size, 0);
  push('enemy');
  assert.equal(scanThreats(game, out, new Map()).size, 1);
  game.towers[1].owner = 'enemy';
  assert.equal(scanThreats(game, out, new Map()).size, 0, 'captured fort has no bubble');
});

test('bubble tracker: cap of 3, min gap, rebound and hide', () => {
  const log = [];
  const tracker = createBubbleTracker({ onShow: (id) => log.push(`+${id}`), onHide: (id) => log.push(`-${id}`) });
  const threats = new Set(['a', 'b', 'c', 'd']);
  tracker.sync(threats, 0);
  assert.deepEqual(log, ['+a'], 'one new bubble per gap');
  tracker.sync(threats, 0.5);
  assert.equal(tracker.size, 1);
  tracker.sync(threats, 1.3);
  tracker.sync(threats, 2.6);
  tracker.sync(threats, 4);
  assert.equal(tracker.size, 3, 'capped at three');
  assert.equal(tracker.has('d'), false);
  threats.delete('a');
  tracker.sync(threats, 5);
  assert.equal(log.includes('-a'), true);
  assert.equal(tracker.has('d'), true, 'freed slot goes to the waiting fort');
  threats.add('a');
  tracker.sync(threats, 5.5);
  assert.equal(tracker.has('a'), false, 'rebound delay prevents flicker');
  tracker.clear();
  assert.equal(tracker.size, 0);
});

// ---------------------------------------------------------------------------
// Event-driven .pip-sense UI pool (incoming.js) and multi-intent Map tracking.
// ---------------------------------------------------------------------------
function makeMockElement(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = new Map();
  return {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    offsetWidth: 120,
    style: {},
    children,
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
      contains: (name) => classes.has(name),
    },
    setAttribute: (k, v) => attrs.set(k, v),
    getAttribute: (k) => attrs.get(k),
    appendChild: (child) => { children.push(child); return child; },
    remove() { this.removed = true; },
  };
}

async function createIncomingHarness(game) {
  const prevDoc = globalThis.document;
  const head = makeMockElement('head');
  const layer = makeMockElement('div');
  const byId = new Map();
  globalThis.document = {
    documentElement: { lang: 'en' },
    title: '',
    head,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => {
      const el = makeMockElement(tag);
      return el;
    },
  };
  const { createFeature } = await import('../src/ui/features/incoming.js');
  const feature = createFeature({
    getGame: () => game,
    fortScreen: (id) => ({ x: id.charCodeAt(0) * 10, y: 100, visible: true }),
    layer,
    t: (key) => key,
    calmMotion: () => false,
  });
  const senseChips = () => layer.children.filter((el) => el.className === 'pip-sense');
  const activeChips = () => senseChips().filter((el) => el.classList.contains('is-on'));
  const cleanup = () => {
    feature.dispose();
    globalThis.document = prevDoc;
  };
  return { feature, senseChips, activeChips, cleanup };
}

test('incoming UI: activates .pip-sense synchronously on aiIntent without waiting for SCAN_EVERY', async () => {
  const game = mk([tw('p1', 'player', 10), tw('e1', 'enemy', 20)], [['e1', 'p1']]);
  const { feature, senseChips, activeChips, cleanup } = await createIncomingHarness(game);
  try {
    assert.equal(senseChips().length, 3, 'pre-allocates MAX_BUBBLES (3) sense chips at creation');
    assert.equal(activeChips().length, 0);

    // Emit aiIntent gathering WITHOUT calling update() (zero 0.3s polling delay).
    feature.onEvent('aiIntent', { phase: 'gathering', owner: 'enemy', target: 'p1', sources: ['e1'], strength: 10, delay: 1.5 });
    assert.equal(activeChips().length, 1, 'chip activates synchronously on aiIntent');
    assert.equal(activeChips()[0].textContent, 'features.incoming.sense');

    // Launch clears the chip immediately.
    feature.onEvent('aiIntent', { phase: 'launch', owner: 'enemy', target: 'p1', sources: ['e1'], strength: 10, delay: 0 });
    assert.equal(activeChips().length, 0, 'chip clears synchronously on launch');
  } finally {
    cleanup();
  }
});

test('incoming UI: multiple enemies share one chip per fort, distinct forts show concurrently up to 3, and capture clears chip', async () => {
  const game = mk([
    tw('p1', 'player', 10), tw('p2', 'player', 10), tw('p3', 'player', 10), tw('p4', 'player', 10),
    tw('e1', 'enemy', 20), tw('e2', 'enemy2', 20),
  ], [['e1', 'p1'], ['e2', 'p1'], ['e1', 'p2'], ['e2', 'p3'], ['e1', 'p4']]);
  const { feature, activeChips, cleanup } = await createIncomingHarness(game);
  try {
    // Two enemies targeting the same fort p1 share a single chip.
    feature.onEvent('aiIntent', { phase: 'gathering', owner: 'enemy', target: 'p1', sources: ['e1'], strength: 10, delay: 1.5 });
    feature.onEvent('aiIntent', { phase: 'gathering', owner: 'enemy2', target: 'p1', sources: ['e2'], strength: 10, delay: 1.5 });
    assert.equal(activeChips().length, 1, 'same target fort shares one chip');

    // First enemy finishes: chip stays on because enemy2 is still gathering.
    feature.onEvent('aiIntent', { phase: 'launch', owner: 'enemy', target: 'p1', sources: ['e1'], strength: 10, delay: 0 });
    assert.equal(activeChips().length, 1, 'chip stays active while another enemy intent remains');

    // Distinct forts p2, p3, p4: capped at 3 active chips.
    feature.onEvent('aiIntent', { phase: 'gathering', owner: 'enemy', target: 'p2', sources: ['e1'], strength: 10, delay: 1.5 });
    feature.onEvent('aiIntent', { phase: 'gathering', owner: 'enemy2', target: 'p3', sources: ['e2'], strength: 10, delay: 1.5 });
    feature.onEvent('aiIntent', { phase: 'gathering', owner: 'enemy', target: 'p4', sources: ['e1'], strength: 10, delay: 1.5 });
    assert.equal(activeChips().length, 3, 'concurrent warnings capped at MAX_BUBBLES (3)');

    // Last intent on p1 finishes -> frees a slot and promotes waiting p4.
    feature.onEvent('aiIntent', { phase: 'cancel', owner: 'enemy2', target: 'p1', sources: ['e2'], strength: 10, delay: 0 });
    assert.equal(activeChips().length, 3, 'freed slot promotes waiting target p4');

    // Fort p2 changes owner via capture event -> chip clears immediately.
    game.towers[1].owner = 'enemy';
    feature.onEvent('capture', { tower: game.towers[1], by: 'enemy', prev: 'player', kind: 'road' });
    assert.equal(activeChips().length, 2, 'capture clears chip immediately');

    // Fort p3 changes owner directly -> update clears chip.
    game.towers[2].owner = 'enemy2';
    feature.update(0.016);
    assert.equal(activeChips().length, 1, 'owner change clears chip on update');

    // Remaining p4 clears on launch.
    feature.onEvent('aiIntent', { phase: 'launch', owner: 'enemy', target: 'p4', sources: ['e1'], strength: 10, delay: 0 });
    assert.equal(activeChips().length, 0);
  } finally {
    cleanup();
  }
});

test('multi-intent Map: overlapping enemy intents keyed by owner:target do not overwrite or clear each other', () => {
  const aiIntents = new Map();
  const apply = (event) => {
    const key = `${event.owner}:${event.target}`;
    if (event.phase === 'gathering') {
      aiIntents.set(key, { type: 'gathering', targetId: event.target, owner: event.owner, eta: event.delay });
    } else {
      aiIntents.delete(key);
    }
  };
  apply({ phase: 'gathering', owner: 'enemy', target: 'p1', delay: 1.5 });
  apply({ phase: 'gathering', owner: 'enemy2', target: 'p1', delay: 1.5 });
  apply({ phase: 'gathering', owner: 'enemy', target: 'p2', delay: 1.5 });
  assert.equal(aiIntents.size, 3);
  assert.equal(aiIntents.has('enemy:p1'), true);
  assert.equal(aiIntents.has('enemy2:p1'), true);
  assert.equal(aiIntents.has('enemy:p2'), true);

  apply({ phase: 'launch', owner: 'enemy', target: 'p1', delay: 0 });
  assert.equal(aiIntents.size, 2);
  assert.equal(aiIntents.has('enemy:p1'), false);
  assert.equal(aiIntents.has('enemy2:p1'), true, 'other enemy intent on same target is preserved');
  assert.equal(aiIntents.has('enemy:p2'), true, 'intent on other target is preserved');

  apply({ phase: 'cancel', owner: 'enemy2', target: 'p1', delay: 0 });
  assert.equal(aiIntents.size, 1);
  assert.equal(aiIntents.has('enemy:p2'), true);
});
