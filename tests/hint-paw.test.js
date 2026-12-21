import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, toggleStream } from '../src/core/simulation.js';
import { suggestMove, createOfferTracker } from '../src/ui/features/hint-paw-logic.js';
import { createFeature } from '../src/ui/features/hint-paw.js';
import { setLocale, t } from '../src/ui/i18n.js';
import { installMockDom } from './helpers/mock-dom.mjs';

const level = (towers, links, extra = {}) => ({
  id: 1, chapter: 0, towers, links, ...extra,
});
const tw = (id, owner, troops) => ({ id, owner, troops, x: 0, y: 0 });

test('suggestMove captures a cheap neutral fort from a strong player fort', () => {
  const game = createGame(level([tw('a', 'player', 20), tw('b', 'neutral', 5), tw('c', 'neutral', 15)], [['a', 'b'], ['a', 'c']]));
  const move = suggestMove(game);
  assert.deepEqual([move.from, move.to, move.kind], ['a', 'b', 'capture']);
});

test('suggestMove never mutates the game and returns a legal toggle', () => {
  const game = createGame(level([tw('a', 'player', 20), tw('b', 'enemy', 6)], [['a', 'b']]));
  const before = JSON.stringify([game.towers, game.streams, game.groups, game.time]);
  const move = suggestMove(game);
  assert.equal(JSON.stringify([game.towers, game.streams, game.groups, game.time]), before);
  assert.equal(move.kind, 'attack');
  assert.equal(toggleStream(game, move.from, move.to, 'player'), 'opened');
});

test('suggestMove returns null when nothing is winnable or the player is too weak', () => {
  const weak = createGame(level([tw('a', 'player', 3), tw('b', 'neutral', 2)], [['a', 'b']]));
  assert.equal(suggestMove(weak), null);
  const hard = createGame(level([tw('a', 'player', 8), tw('b', 'enemy', 30)], [['a', 'b']]));
  assert.equal(suggestMove(hard), null);
  hard.phase = 'won';
  assert.equal(suggestMove(hard), null);
});

test('suggestMove skips streams that are already open and defends threatened forts', () => {
  const game = createGame(level([tw('a', 'player', 20), tw('b', 'neutral', 4), tw('c', 'player', 5), tw('d', 'enemy', 3)],
    [['a', 'b'], ['a', 'c'], ['c', 'd']]));
  toggleStream(game, 'a', 'b', 'player');
  assert.notEqual(suggestMove(game)?.to, 'b');
  for (let i = 0; i < 6; i++) game.groups.push({ from: 'd', to: 'c', owner: 'enemy', count: 1, progress: 0.1, kind: 'road' });
  const move = suggestMove(game);
  assert.deepEqual([move.from, move.to, move.kind], ['a', 'c', 'defend']);
});

test('offer tracker: idle 20 s, or 2 losses on the same island', () => {
  const tracker = createOfferTracker();
  tracker.startLevel(7);
  assert.equal(tracker.shouldOffer(10), false);
  assert.equal(tracker.shouldOffer(20), true);
  tracker.markUsed(20);
  assert.equal(tracker.shouldOffer(25), false);
  assert.equal(tracker.shouldOffer(40), true);
  tracker.endLevel(7, false);
  tracker.startLevel(7);
  assert.equal(tracker.shouldOffer(5), false, 'one loss is not enough');
  tracker.endLevel(7, false);
  tracker.startLevel(7);
  assert.equal(tracker.shouldOffer(1), false);
  assert.equal(tracker.shouldOffer(4), true);
  tracker.startLevel(8);
  assert.equal(tracker.shouldOffer(4), false, 'losses are per island');
  tracker.endLevel(7, true);
  assert.equal(tracker.lossCount(7), 0);
});

test('hint-paw refreshes aria-label and active hint line on locale event', () => {
  const dom = installMockDom();
  try {
    setLocale('nl');
    const game = createGame(level([tw('a', 'player', 20), tw('b', 'neutral', 5)], [['a', 'b']]));
    const feature = createFeature({
      layer: dom.layer,
      t,
      calmMotion: () => false,
      getGame: () => game,
      getLevel: () => ({ id: 1 }),
      fortScreen: () => ({ x: 0, y: 0, visible: true }),
    });
    const button = dom.layer.querySelector('.pip-paw');
    const line = dom.layer.querySelector('.pip-paw-line');
    assert.equal(button.getAttribute('aria-label'), t('features.hintPaw.label'));
    button.click();
    assert.equal(line.textContent, t('features.hintPaw.move'));
    setLocale('fr');
    feature.onEvent('locale', { locale: 'fr' });
    assert.equal(button.getAttribute('aria-label'), t('features.hintPaw.label'));
    assert.equal(line.textContent, t('features.hintPaw.move'));
    feature.dispose();
  } finally {
    setLocale('nl');
    dom.restore();
  }
});
