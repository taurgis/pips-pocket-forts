// "How it is going" in the grown-ups corner: the days that are kept, what the page says of a save,
// and that nothing is there before a grown-up can see it. The page itself is looked at in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addPlayTime, registerIsland } from '../src/platform/play-limits.js';

const map = new Map();
globalThis.localStorage = {
  getItem: (key) => (map.has(key) ? map.get(key) : null),
  setItem: (key, value) => map.set(key, String(value)),
  removeItem: (key) => map.delete(key),
};
const { loadStore, saveStore, resetProgress, exportSave, importSave } = await import('../src/platform/store.js');
const { progressModel, progressTiles, progressDetail } = await import('../src/ui/progress.js');
const i18n = await import('../src/ui/i18n.js');

// The language helper writes the language on the page.
globalThis.document ??= { documentElement: { lang: '', dir: '' }, title: '' };

const icon = (name) => `<i data-icon="${name}"></i>`;
const monday = new Date(2026, 11, 28, 17, 0);
const tuesday = new Date(2026, 11, 29, 17, 0);
const play = (store, seconds, now) => { for (let i = 0; i < seconds; i += 1) addPlayTime(store, 1, now); };

test('a save from before the days opens with everything in it', () => {
  map.clear();
  map.set('pip-pocket-forts.v2', JSON.stringify({ beaten: [1, 2], medals: { 2: true } }));
  const store = loadStore();
  assert.deepEqual(store.beaten, [1, 2]);
  assert.deepEqual(store.medals, { 2: true });
  assert.deepEqual(store.playLog, {});
});

test('a day that is over goes into the log, also when it turns over while playing', () => {
  map.clear();
  const store = loadStore();
  play(store, 120, monday);
  registerIsland(store, monday);
  assert.deepEqual(store.playLog, {}, 'today is not in the log');
  play(store, 60, tuesday);
  assert.deepEqual(store.playLog, { '2026-12-28': [120, 1] });
  assert.equal(store.playToday.seconds, 60);
  assert.equal(saveStore(store), true);
  assert.deepEqual(loadStore().playLog, { '2026-12-28': [120, 1] });
  const week = progressModel(store, tuesday).days.slice(-2);
  assert.deepEqual(week, [{ day: '2026-12-28', minutes: 2, finished: 1 }, { day: '2026-12-29', minutes: 1, finished: 0 }]);
});

test('the copy that a grown-up makes holds the days, and starting again empties them', () => {
  map.clear();
  const store = loadStore();
  play(store, 90, monday);
  play(store, 30, tuesday);
  const copy = exportSave(store);
  map.clear();
  assert.equal(importSave(copy), true);
  const back = loadStore();
  assert.deepEqual(back.playLog, { '2026-12-28': [90, 0] });
  resetProgress(back);
  assert.deepEqual(back.playLog, {});
  assert.equal(back.playToday.seconds, 30, 'today’s time stays, or starting again would be a way round the limit');
});

test('the page says how far on the islands, and leaves out stickers when there are none', async () => {
  map.clear();
  await i18n.ensureLocale('en');
  i18n.setLocale('en');
  const store = loadStore();
  const empty = progressTiles(progressModel(store, tuesday), icon);
  assert.match(empty, /Not played/);
  assert.match(empty, /of 200 islands/);
  assert.doesNotMatch(empty, /data-progress="stickers"/);

  Object.assign(store, { beaten: [1, 2, 3], unlocked: 4, medals: { 2: true }, stickers: { bridge: 3, first: 1 } });
  play(store, 300, tuesday);
  const model = progressModel(store, tuesday);
  assert.equal(model.done, 3);
  assert.deepEqual(model.places[0], { chapter: 1, done: 3, of: 20, here: true });
  assert.deepEqual(model.stickers, [{ id: 'first', times: 1 }, { id: 'bridge', times: 3 }]);
  const tiles = progressTiles(model, icon);
  assert.match(tiles, /data-progress="stickers"/);
  assert.doesNotMatch(tiles, /Not played/);
  assert.doesNotMatch(tiles.replace(/<[^>]*>/g, ' '), /%/, 'no score on the page');
  const road = progressDetail(model, 'road', icon);
  assert.match(road.html, /Sunny Steps/);
  assert.match(road.html, /3 \/ 20/);
  assert.match(road.html, /Here now/);
  assert.match(progressDetail(model, 'stickers', icon).html, /Take a fort over a bridge\.[\s\S]*×3/);
  assert.equal(progressDetail(model, 'week', icon).title, 'Played');
  assert.match(progressDetail(model, 'ask', icon).html, /Which fort do you take first/);
});

test('every language fills the page without a key on it', async () => {
  map.clear();
  const store = loadStore();
  Object.assign(store, { beaten: [1], unlocked: 2, medals: { 1: true }, stickers: { bridge: 2 } });
  play(store, 120, tuesday);
  const model = progressModel(store, tuesday);
  const { LOCALE_IDS } = await import('pips-engine/i18n/locale-list.js');
  for (const id of LOCALE_IDS) {
    await i18n.ensureLocale(id);
    i18n.setLocale(id);
    const all = [progressTiles(model, icon), ...['week', 'road', 'stickers', 'ask'].flatMap((key) => Object.values(progressDetail(model, key, icon)))];
    assert.doesNotMatch(all.join(' '), /progress\.[a-z]|features\.|chapters\.|\{[a-z]+\}/, id);
  }
});
