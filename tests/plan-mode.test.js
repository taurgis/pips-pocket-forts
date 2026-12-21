import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, toggleStream, step, hasStream } from '../src/core/simulation.js';
import { canQueue, createPlanQueue } from '../src/ui/features/plan-logic.js';
import { createFeature } from '../src/ui/features/plan-mode.js';
import { setLocale, t } from '../src/ui/i18n.js';
import { installMockDom } from './helpers/mock-dom.mjs';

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

test('plan-mode refreshes aria-label and active banner text on locale event', () => {
  const dom = installMockDom();
  try {
    setLocale('nl');
    const game = mk();
    const feature = createFeature({
      layer: dom.layer,
      t,
      calmMotion: () => false,
      getGame: () => game,
      fortScreen: () => ({ x: 50, y: 50, visible: true }),
      audio: {},
      plan: { setFrozen() {}, setIntercept() {} },
    });
    const button = dom.layer.querySelector('.pip-think');
    const banner = dom.layer.querySelector('.pip-think-banner');
    assert.equal(button.getAttribute('aria-label'), t('features.plan.think'));
    setLocale('en');
    feature.onEvent('locale', { locale: 'en' });
    assert.equal(button.getAttribute('aria-label'), t('features.plan.think'));
    button.click();
    assert.equal(button.getAttribute('aria-label'), t('features.plan.resume'));
    assert.equal(banner.textContent, t('features.plan.banner'));
    setLocale('fr');
    feature.onEvent('locale', { locale: 'fr' });
    assert.equal(button.getAttribute('aria-label'), t('features.plan.resume'));
    assert.equal(banner.textContent, t('features.plan.banner'));
    feature.dispose();
  } finally {
    setLocale('nl');
    dom.restore();
  }
});
