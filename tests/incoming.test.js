import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, toggleStream } from '../src/core/simulation.js';
import { scanThreats, createBubbleTracker } from '../src/ui/features/incoming-logic.js';
import { createFeature } from '../src/ui/features/incoming.js';
import { setLocale, t } from '../src/ui/i18n.js';
import { installMockDom } from './helpers/mock-dom.mjs';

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

test('incoming refreshes bubble aria-labels and active sense chip on locale event', () => {
  const dom = installMockDom();
  try {
    setLocale('nl');
    const game = mk([tw('e', 'enemy', 10), tw('p', 'player', 5)], [['e', 'p']]);
    game.aiIntent = { type: 'gathering', targetId: 'p', eta: 2 };
    const feature = createFeature({
      layer: dom.layer,
      t,
      calmMotion: () => false,
      getGame: () => game,
      fortScreen: () => ({ x: 100, y: 100, visible: true }),
    });
    feature.update(0.35);
    const bubbles = dom.layer.querySelectorAll('.pip-incoming');
    const sense = dom.layer.querySelector('.pip-sense');
    assert.ok(bubbles.length > 0);
    for (const el of bubbles) assert.equal(el.getAttribute('aria-label'), t('features.incoming.bubble'));
    assert.equal(sense.textContent, t('features.incoming.sense'));
    setLocale('de');
    feature.onEvent('locale', { locale: 'de' });
    for (const el of bubbles) assert.equal(el.getAttribute('aria-label'), t('features.incoming.bubble'));
    assert.equal(sense.textContent, t('features.incoming.sense'));
    feature.dispose();
  } finally {
    setLocale('nl');
    dom.restore();
  }
});
