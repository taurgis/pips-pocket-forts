/**
 * What a won island earns: kept with the stars at once, and on the result card
 * every time it is drawn, not only the first.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createMiniDom } from './mini-dom.js';
import { LEVELS } from '../src/levels/index.js';
import { generateDaily } from '../src/levels/daily.js';
import { assignGoal } from '../src/core/goals.js';
import { createGame, emit } from '../src/core/simulation.js';

register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, context, next) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default "";', shortCircuit: true };
  return next(url, context);
}`));
const { createFeatureHub } = await import('../src/ui/features/index.js');
const { createFeature: goals } = await import('../src/ui/features/goals.js');
const { createFeature: album } = await import('../src/ui/features/album.js');
const { createFeature: daily } = await import('../src/ui/features/daily.js');

const level = LEVELS.find((candidate) => assignGoal(candidate)?.type === 'noloss');

/** A battle of `current` with the three features, and a result card that can be drawn again. */
function battle(current) {
  const doc = createMiniDom();
  globalThis.document = doc;
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  const card = doc.createElement('div');
  card.setAttribute('id', 'modal-card');
  const layer = doc.createElement('div');
  doc.body.append(card, layer);
  const game = createGame(current);
  let saves = 0;
  const store = { medals: {}, stickers: {}, unlocked: current.id };
  const hub = createFeatureHub({
    store, layer, save: () => { saves += 1; }, t: (key) => key, calmMotion: () => true,
    getGame: () => game, getLevel: () => current, fortScreen: () => ({ x: 0, y: 0, visible: false }),
  }, [goals, album, daily]);
  hub.emit('levelStart', { level: current, game });
  const result = { won: true, time: 20, stars: 3 };
  const draw = () => {
    card.innerHTML = '<span class="modal-kicker"></span><div class="result-stars"></div><div class="result-rewards"></div><button id="result-map"></button>';
    hub.emit('resultDrawn', { result });
    return card.querySelector('.result-rewards').children.map((row) => row.className);
  };
  return { hub, game, store, result, card, draw, saves: () => saves };
}

test('the medal is in the save as soon as the island is won, not only when the card comes', () => {
  const { hub, game, store } = battle(level);
  hub.emit('won', { game });
  assert.deepEqual(store.medals, { [level.id]: true });
});

test('the island is won: main.js lets the features add their rewards before it saves', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const finish = main.slice(main.indexOf('function finishBattle('), main.indexOf('function showResult('));
  assert.ok(finish.includes("features.emit('won'"), 'finishBattle tells the features');
  assert.ok(finish.indexOf("features.emit('won'") < finish.indexOf('save();'), 'before the save');
});

test('a result card that is drawn again keeps the medal and the new stickers', () => {
  const { hub, game, result, draw } = battle(level);
  const tower = game.towers.find((candidate) => candidate.owner !== 'player');
  emit(game, 'capture', { tower, by: 'player', prev: tower.owner, kind: 'road' });
  hub.emit('won', { game });
  hub.emit('levelEnd', { result });
  const first = draw();
  assert.deepEqual(first.sort(), ['pa-results', 'pip-goal-result']);
  assert.deepEqual(draw().sort(), first);
});

test('the island of the day keeps its stamp, and no stars, on a card drawn again', () => {
  const { hub, game, result, card, draw } = battle(generateDaily(20000, 3));
  hub.emit('won', { game });
  hub.emit('levelEnd', { result });
  for (let time = 0; time < 2; time += 1) {
    assert.deepEqual(draw().filter((name) => name.startsWith('pd-')), ['pd-stamp is-calm']);
    assert.equal(card.querySelector('.result-stars'), null);
    assert.equal(card.querySelector('.modal-kicker').textContent, 'features.daily.kicker');
  }
});

test('the result card says each time that it was drawn', () => {
  const ui = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  const render = ui.slice(ui.indexOf('  renderResult(card) {'), ui.indexOf('  finishLoading() {'));
  assert.ok(render.includes('this.callbacks.onResultDrawn?.()'));
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /onResultDrawn: \(\) => features\.emit\('resultDrawn', \{ result: resultData \}\)/);
});
