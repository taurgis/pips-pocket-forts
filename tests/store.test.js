import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';

const MAIN = 'pip-pocket-forts.v2';
const BACKUP = 'pip-pocket-forts.v2.backup';
const LEGACY = 'towertactics.v1';

/** Install a tiny in-memory localStorage; `failWrites` makes setItem throw. */
function installStorage() {
  const map = new Map();
  const ls = {
    failWrites: false,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      if (ls.failWrites) throw new Error('QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: (k) => map.delete(k),
  };
  globalThis.localStorage = ls;
  return ls;
}

const { loadStore, saveStore, getLastLoadInfo, getStorageHealth, storageWorks, exportSave, importSave, importSaveDetailed, syncStore, watchStore } = await import('../src/platform/store.js');
const { localDay } = await import('../src/platform/play-limits.js');

test('round trip save and load via main slot', () => {
  installStorage();
  const s = loadStore();
  s.beaten = [1, 2];
  s.stars = { 1: 3, 2: 2 };
  assert.equal(saveStore(s), true);
  const back = loadStore();
  assert.deepEqual(back.beaten, [1, 2]);
  assert.equal(back.stars['1'], 3);
  assert.deepEqual(getLastLoadInfo(), { source: 'main', recovered: false });
});

test('corrupt main falls back to backup', () => {
  const ls = installStorage();
  const s = loadStore();
  s.beaten = [1];
  saveStore(s);
  s.beaten = [1, 2];
  saveStore(s); // backup now holds [1]
  ls.setItem(MAIN, '{"truncated');
  const back = loadStore();
  assert.deepEqual(back.beaten, [1]);
  assert.deepEqual(getLastLoadInfo(), { source: 'backup', recovered: true });
});

test('tampered checksum is rejected', () => {
  const ls = installStorage();
  saveStore({ ...loadStore(), beaten: [1] });
  const env = JSON.parse(ls.getItem(MAIN));
  env.data.beaten = [1, 2, 3];
  ls.setItem(MAIN, JSON.stringify(env));
  assert.equal(loadStore().beaten.length, 0);
  assert.equal(getLastLoadInfo().source, 'defaults');
});

test('corrupt main and backup fall back to legacy', () => {
  const ls = installStorage();
  ls.setItem(MAIN, 'nope');
  ls.setItem(BACKUP, '[1,2');
  ls.setItem(LEGACY, JSON.stringify({ beaten: [1, 2, 3] }));
  const s = loadStore();
  assert.deepEqual(s.beaten, [1, 2, 3]);
  assert.deepEqual(getLastLoadInfo(), { source: 'legacy', recovered: true });
});

test('legacy migration without a main save is not flagged as recovery', () => {
  const ls = installStorage();
  ls.setItem(LEGACY, JSON.stringify({ beaten: [1] }));
  loadStore();
  assert.deepEqual(getLastLoadInfo(), { source: 'legacy', recovered: false });
});

test('everything corrupt gives defaults and never throws', () => {
  const ls = installStorage();
  ls.setItem(MAIN, '}{');
  ls.setItem(BACKUP, 'null');
  ls.setItem(LEGACY, '42');
  const s = loadStore();
  assert.equal(s.unlocked, 1);
  assert.deepEqual(s.beaten, []);
  assert.deepEqual(getLastLoadInfo(), { source: 'defaults', recovered: false });
});

test('old plain-object v2 saves still load', () => {
  const ls = installStorage();
  ls.setItem(MAIN, JSON.stringify({ unlocked: 5, beaten: [1, 2, 3, 4], stars: { 1: 3 }, locale: 'en', muted: true }));
  const s = loadStore();
  assert.equal(s.unlocked, 5);
  // Old saves never marked the language as chosen: follow the browser instead.
  assert.equal(s.locale, null);
  assert.equal(s.localeChosen, false);
  assert.equal(s.muted, true);
  assert.deepEqual(getLastLoadInfo(), { source: 'main', recovered: false });
});

test('quota errors on write do not throw', () => {
  const ls = installStorage();
  ls.failWrites = true;
  assert.equal(saveStore(loadStore()), false);
});

test('garbage fields are sanitised', () => {
  const ls = installStorage();
  ls.setItem(MAIN, JSON.stringify({
    unlocked: 'abc',
    beaten: [1, 1, 2.5, -3, 0, LEVELS.length + 1, '4', 2, null],
    stars: { 1: 3, 2: 9, 3: 'x', 4: 2.5, 9999: 2, foo: 1, 5: 1 },
    muted: 'yes',
    reducedMotion: 0,
    locale: 'xx',
    aiMode: 7,
    qualityMode: {},
    playerModel: 'garbage',
  }));
  const s = loadStore();
  assert.deepEqual(s.beaten, [1, 2]);
  assert.deepEqual(s.stars, { 1: 3, 5: 1 });
  assert.equal(s.muted, true);
  assert.equal(s.reducedMotion, false);
  assert.equal(s.locale, null);
  assert.equal(s.aiMode, 'auto');
  assert.equal(s.qualityMode, 'auto');
  assert.equal(typeof s.playerModel, 'object');
});

test('unlocked respects beaten levels and is capped', () => {
  const ls = installStorage();
  ls.setItem(MAIN, JSON.stringify({ unlocked: 1, beaten: [1, 2, 3] }));
  assert.equal(loadStore().unlocked, 4);
  ls.setItem(MAIN, JSON.stringify({ unlocked: 99999, beaten: [LEVELS.length] }));
  assert.equal(loadStore().unlocked, LEVELS.length);
});

test('export and import round trip, bad text is rejected', () => {
  installStorage();
  saveStore({ ...loadStore(), beaten: [1, 2] });
  const text = exportSave();
  installStorage();
  assert.equal(importSave('not json'), false);
  assert.equal(importSave(text), true);
  assert.deepEqual(loadStore().beaten, [1, 2]);
});

test('a language the player picked is remembered across saves', () => {
  installStorage();
  const s = loadStore();
  assert.equal(s.locale, null, 'fresh install follows the browser language');
  s.locale = 'fr';
  s.localeChosen = true;
  saveStore(s);
  const again = loadStore();
  assert.equal(again.locale, 'fr');
  assert.equal(again.localeChosen, true);
});

test('an invalid chosen language falls back to following the browser', () => {
  const ls = installStorage();
  ls.setItem(MAIN, JSON.stringify({ locale: 'xx', localeChosen: true }));
  const s = loadStore();
  assert.equal(s.locale, null);
  assert.equal(s.localeChosen, false);
});

test('sound is off by default and only a player-chosen setting is remembered', () => {
  installStorage();
  assert.equal(loadStore().muted, true, 'fresh player starts muted');

  const ls = installStorage();
  ls.setItem(MAIN, JSON.stringify({ unlocked: 2, muted: false }));
  assert.equal(loadStore().muted, true, 'old default muted:false without soundChosen is ignored');

  installStorage();
  const s = loadStore();
  s.muted = false;
  s.soundChosen = true;
  saveStore(s);
  const again = loadStore();
  assert.equal(again.muted, false, 'player turned sound on: remembered');
  assert.equal(again.soundChosen, true);
});

test('grown-ups settings are sanitised and survive a round trip', () => {
  installStorage();
  const s = loadStore();
  assert.deepEqual(s.parental, { limitMin: 0, breakEvery: 0 });
  assert.equal(s.readAloud, true);
  assert.equal(s.soundInvited, false);
  s.parental = { limitMin: 30, breakEvery: 5 };
  s.soundInvited = true;
  s.playToday = { day: '2026-12-21', seconds: 61, bonus: 15, islands: 2, sinceBreak: 1 };
  assert.ok(saveStore(s));
  const back = loadStore();
  assert.deepEqual(back.parental, { limitMin: 30, breakEvery: 5 });
  assert.equal(back.soundInvited, true);
  assert.deepEqual(back.playToday, { day: '2026-12-21', seconds: 61, bonus: 15, islands: 2, sinceBreak: 1 });
});

test('garbage parental / play-time fields fall back to safe defaults', () => {
  installStorage();
  globalThis.localStorage.setItem(MAIN, JSON.stringify({
    parental: { limitMin: 9999, breakEvery: 'x' },
    playToday: { day: 'yesterday', seconds: -5, bonus: Infinity, islands: 1.9, sinceBreak: 'a' },
    readAloud: 'no',
  }));
  const s = loadStore();
  assert.deepEqual(s.parental, { limitMin: 0, breakEvery: 0 });
  assert.deepEqual(s.playToday, { day: '', seconds: 0, bonus: 0, islands: 1, sinceBreak: 0 });
  assert.equal(s.readAloud, true);
});

test('old saves without the new fields load with defaults', () => {
  installStorage();
  globalThis.localStorage.setItem(MAIN, JSON.stringify({ unlocked: 3, beaten: [1, 2] }));
  const s = loadStore();
  assert.equal(s.unlocked, 3);
  assert.deepEqual(s.parental, { limitMin: 0, breakEvery: 0 });
});

test('left-handed layout: defaults off, old saves migrate, only literal true is kept, round trips', () => {
  installStorage();
  globalThis.localStorage.setItem(MAIN, JSON.stringify({ unlocked: 2 }));
  assert.equal(loadStore().leftHanded, false, 'old save without the field');
  for (const junk of ['yes', 1, null, {}, []]) {
    globalThis.localStorage.setItem(MAIN, JSON.stringify({ leftHanded: junk }));
    assert.equal(loadStore().leftHanded, false, `garbage ${JSON.stringify(junk)}`);
  }
  const s = loadStore();
  s.leftHanded = true;
  assert.ok(saveStore(s));
  assert.equal(loadStore().leftHanded, true);
});

test('resetProgress keeps the left-handed layout choice', async () => {
  installStorage();
  const { resetProgress } = await import('../src/platform/store.js');
  const s = loadStore();
  s.leftHanded = true; s.unlocked = 4;
  resetProgress(s);
  assert.equal(s.leftHanded, true);
  assert.equal(s.unlocked, 1);
});

test('resetProgress wipes islands but keeps grown-ups settings', async () => {
  installStorage();
  const { resetProgress } = await import('../src/platform/store.js');
  const s = loadStore();
  s.unlocked = 9; s.beaten = [1, 2, 3]; s.stars = { 1: 3 }; s.parental.limitMin = 45; s.locale = 'fr';
  resetProgress(s);
  assert.equal(s.unlocked, 1);
  assert.deepEqual(s.beaten, []);
  assert.deepEqual(s.stars, {});
  assert.equal(s.parental.limitMin, 45);
  assert.equal(s.locale, 'fr');
});

test('challenge medals: default empty, sanitised, kept, reset with progress (migration from older saves)', async () => {
  const ls = installStorage();
  assert.deepEqual(loadStore().medals, {}, 'old/new profile without medals loads as {}');

  const envelope = (medals) => {
    const s = loadStore();
    s.medals = medals;
    saveStore(s);
    return loadStore();
  };
  const back = envelope({ 25: true, 30: true, 0: true, 999: true, abc: true, '07': true, 40: 'yes', 41: false });
  assert.deepEqual(back.medals, { 25: true, 30: true }, 'only valid level ids with true survive');
  assert.deepEqual(envelope('nonsense').medals, {}, 'garbage becomes {}');
  assert.equal(ls.getItem(MAIN) !== null, true);

  const kept = envelope({ 22: true });
  assert.equal(kept.medals['22'], true);
  const { resetProgress } = await import('../src/platform/store.js');
  assert.deepEqual(resetProgress(kept).medals, {});
});

test('album stickers: old saves start empty (beaten islands are NOT converted), sanitised, exported, reset with progress', async () => {
  const ls = installStorage();
  // An old save that beat many islands but has no stickers field.
  ls.setItem(MAIN, JSON.stringify({ beaten: [1, 2, 3, 4, 5], unlocked: 6, stars: { 1: 3 } }));
  const old = loadStore();
  assert.deepEqual(old.beaten, [1, 2, 3, 4, 5]);
  assert.deepEqual(old.stickers, {}, 'migrated as empty');

  const roundTrip = (stickers) => {
    const s = loadStore();
    s.stickers = stickers;
    saveStore(s);
    return loadStore();
  };
  const back = roundTrip({ first: 3, bridge: 1, nope: 4, rescue: 0, tunnel: -2, chain: 2.5, hold: '4', twin: 99999 });
  assert.deepEqual(back.stickers, { first: 3, bridge: 1, twin: 9999 }, 'only known feats with whole counts >= 1 survive');
  assert.deepEqual(roundTrip('garbage').stickers, {});
  assert.deepEqual(roundTrip([1, 2]).stickers, {});

  // Export / import keep the collection.
  roundTrip({ first: 2, rescue: 1 });
  const text = exportSave();
  assert.deepEqual(JSON.parse(text).data.stickers, { first: 2, rescue: 1 });
  installStorage();
  assert.equal(importSave(text), true);
  assert.deepEqual(loadStore().stickers, { first: 2, rescue: 1 });

  const { resetProgress } = await import('../src/platform/store.js');
  assert.deepEqual(resetProgress(loadStore()).stickers, {});
});

test('storage health tracks ok, recovered, sessionOnly, and recovers on later write', () => {
  const ls = installStorage();
  const s = loadStore();
  assert.equal(getStorageHealth(), 'ok');

  s.beaten = [1];
  assert.equal(saveStore(s), true);
  s.beaten = [1, 2];
  assert.equal(saveStore(s), true);

  // Corrupt main so loadStore recovers from backup.
  ls.setItem(MAIN, '{"broken');
  loadStore();
  assert.equal(getLastLoadInfo().recovered, true);
  assert.equal(getStorageHealth(), 'recovered');

  // Blocked write transitions to sessionOnly.
  ls.failWrites = true;
  assert.equal(saveStore(s), false);
  assert.equal(getStorageHealth(), 'sessionOnly');

  // Later successful write transitions back to ok.
  ls.failWrites = false;
  assert.equal(saveStore(s), true);
  assert.equal(getStorageHealth(), 'ok');
});

test('read-back verification mismatch marks storage health as sessionOnly', () => {
  const ls = installStorage();
  const origSetItem = ls.setItem.bind(ls);
  ls.setItem = (k, v) => {
    if (k === MAIN) origSetItem(k, 'truncated-write');
    else origSetItem(k, v);
  };
  assert.equal(saveStore(loadStore()), false);
  assert.equal(getStorageHealth(), 'sessionOnly');
});

test('exportSave(liveStore) serializes live in-memory state even when storage is blocked', () => {
  const ls = installStorage();
  ls.failWrites = true;
  const live = loadStore();
  live.unlocked = 7;
  live.beaten = [1, 2, 3, 4, 5, 6];
  live.stars = { 1: 3, 2: 2 };
  assert.equal(saveStore(live), false);

  // Without argument, exportSave() still reads storage (empty defaults).
  const fromStorage = JSON.parse(exportSave());
  assert.deepEqual(fromStorage.data.beaten, []);

  // With live store, exportSave(live) serializes the live in-memory progress.
  const fromLive = JSON.parse(exportSave(live));
  assert.deepEqual(fromLive.data.beaten, [1, 2, 3, 4, 5, 6]);
  assert.equal(fromLive.data.unlocked, 7);
  assert.equal(fromLive.data.stars['1'], 3);
});

test('importSaveDetailed separates ok, invalid, and storage_failed outcomes', () => {
  const ls = installStorage();
  const s = loadStore();
  s.beaten = [1, 2, 3];
  s.stars = { 1: 3, 2: 3, 3: 2 };
  const validBackup = exportSave(s);

  // Invalid text returns status: invalid without touching storage.
  assert.deepEqual(importSaveDetailed('not-valid-backup'), { ok: false, status: 'invalid' });
  assert.equal(importSave('not-valid-backup'), false);

  // Valid text with blocked storage returns status: storage_failed.
  ls.failWrites = true;
  assert.deepEqual(importSaveDetailed(validBackup), { ok: false, status: 'storage_failed' });
  assert.equal(getStorageHealth(), 'sessionOnly');
  assert.equal(importSave(validBackup), false);

  // Valid text with working storage returns status: ok and persists data.
  ls.failWrites = false;
  assert.deepEqual(importSaveDetailed(validBackup), { ok: true, status: 'ok' });
  assert.equal(getStorageHealth(), 'ok');
  assert.deepEqual(loadStore().beaten, [1, 2, 3]);
});

test('a backup never switches crash reports on, but can switch them off', () => {
  installStorage();
  const s = loadStore();
  s.crashReports = true;
  const withReports = exportSave(s);
  s.crashReports = false;
  saveStore(s);
  assert.equal(importSave(withReports), true);
  assert.equal(loadStore().crashReports, false);
  const withoutReports = exportSave(loadStore());
  s.crashReports = true;
  saveStore(s);
  assert.equal(importSave(withoutReports), true);
  assert.equal(loadStore().crashReports, false);
});

test('watchStore hands over what another tab wrote, and only real changes', () => {
  installStorage();
  const listeners = [];
  const target = { addEventListener: (type, fn) => type === 'storage' && listeners.push(fn) };
  const mine = loadStore();
  const seen = [];
  watchStore(() => mine, () => seen.push(structuredClone(mine)), target);
  // As in a browser: the other tab's write is in storage when its event arrives.
  const fire = (key, newValue) => {
    if (key === MAIN && newValue !== null) localStorage.setItem(key, newValue);
    listeners.forEach((fn) => fn({ key, newValue }));
  };

  fire(MAIN, exportSave(mine)); // same data, newer timestamp
  fire('pip-wind-ups.v1', exportSave({ ...mine, beaten: [1] }));
  fire(MAIN, 'half a write');
  fire(MAIN, null);
  assert.equal(seen.length, 0);

  fire(MAIN, exportSave({ ...mine, beaten: [1, 2], unlocked: 3 }));
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].beaten, [1, 2]);
});

/** The storage events a second tab never heard: each `loadStore()` here is one tab's own save. */
test('a tab that missed what another tab saved does not write over it', () => {
  installStorage();
  saveStore({ ...loadStore(), beaten: [1, 2], unlocked: 3, stars: { 1: 2, 2: 1 }, stickers: { first: 2 } });
  const stale = loadStore();
  const other = loadStore();
  other.beaten.push(3);
  other.unlocked = 4;
  other.stars = { ...other.stars, 2: 3, 3: 2 };
  other.medals = { 3: true };
  other.stickers = { first: 3, clash: 1 };
  other.parental = { ...other.parental, limitMin: 30 };
  saveStore(other);

  stale.leftHanded = true;
  stale.stars = { ...stale.stars, 2: 2 };
  stale.stickers = { first: 3 };
  stale.parental = { ...stale.parental, breakEvery: 5 };
  saveStore(stale);

  const kept = loadStore();
  assert.deepEqual(kept.beaten, [1, 2, 3]);
  assert.equal(kept.unlocked, 4);
  assert.deepEqual(kept.stars, { 1: 2, 2: 3, 3: 2 }, 'the higher rating stays');
  assert.deepEqual(kept.medals, { 3: true });
  assert.deepEqual(kept.stickers, { first: 4, clash: 1 }, 'one earned in each tab counts twice');
  assert.deepEqual(kept.parental, { limitMin: 30, breakEvery: 5 });
  assert.equal(kept.leftHanded, true);
  assert.deepEqual(stale.beaten, [1, 2, 3], 'the tab goes on with what it took over');
});

test('play time of two tabs adds up', () => {
  installStorage();
  const today = { day: '2026-12-30', seconds: 100, bonus: 0, islands: 1, sinceBreak: 1 };
  saveStore({ ...loadStore(), playToday: today });
  const stale = loadStore();
  const other = loadStore();
  other.playToday = { ...today, seconds: 160, islands: 2, sinceBreak: 2 };
  saveStore(other);
  stale.playToday = { ...today, seconds: 130 };
  saveStore(stale);
  assert.equal(loadStore().playToday.seconds, 190);
  assert.equal(loadStore().playToday.islands, 2);
});

test('progress erased in one tab stays erased, also when an older tab saves', async () => {
  const { resetProgress } = await import('../src/platform/store.js');
  installStorage();
  saveStore({ ...loadStore(), beaten: [1, 2], stars: { 1: 3, 2: 3 }, stickers: { first: 1 } });
  const stale = loadStore();
  const other = loadStore();
  saveStore(resetProgress(other));
  stale.leftHanded = true;
  saveStore(stale);
  assert.deepEqual(loadStore().beaten, []);
  assert.deepEqual(loadStore().stars, {});
  assert.deepEqual(loadStore().stickers, {});

  // The other way round: erasing in a tab that is behind erases what it had not seen too.
  const behind = loadStore();
  const player = loadStore();
  player.beaten = [1];
  saveStore(player);
  saveStore(resetProgress(behind));
  assert.deepEqual(loadStore().beaten, []);
});

test('a backup that is put back replaces the save, it is not laid together with it', () => {
  installStorage();
  saveStore({ ...loadStore(), beaten: [1] });
  const backup = exportSave(loadStore());
  saveStore({ ...loadStore(), beaten: [1, 2, 3] });
  assert.equal(importSave(backup), true);
  assert.deepEqual(loadStore().beaten, [1]);
});

test('a page that comes back from the page cache takes over what was saved meanwhile', () => {
  installStorage();
  const listeners = {};
  const target = { addEventListener: (type, fn) => { listeners[type] = fn; } };
  const mine = loadStore();
  let takenOver = 0;
  watchStore(() => mine, () => { takenOver += 1; }, target);
  const other = loadStore();
  other.beaten = [1, 2];
  saveStore(other);
  listeners.pageshow({ persisted: true });
  assert.equal(takenOver, 1);
  assert.deepEqual(mine.beaten, [1, 2]);
});

test('what is changed in place after another tab was taken in still counts as changed here', () => {
  installStorage();
  const today = { day: '2026-12-30', seconds: 100, bonus: 0, islands: 1, sinceBreak: 1 };
  saveStore({ ...loadStore(), playToday: today });
  const mine = loadStore();
  const other = loadStore();
  other.playToday.seconds = 160;
  saveStore(other);
  // Heard of it, but nothing to write yet, as after a `storage` event.
  syncStore(mine);
  // The game counts and awards in place, as `addPlayTime` and `recordFeat` do.
  mine.playToday.seconds += 30;
  other.playToday.seconds += 40;
  saveStore(other);
  saveStore(mine);
  assert.equal(loadStore().playToday.seconds, 230);
});

test('a restored copy leaves the time that was played today', () => {
  installStorage();
  const old = loadStore();
  const copy = exportSave(old);
  const now = loadStore();
  const day = localDay();
  now.playToday = { day, seconds: 900, bonus: 0, islands: 2, sinceBreak: 2 };
  saveStore(now);
  assert.equal(importSave(copy), true);
  assert.deepEqual(loadStore().playToday, { day, seconds: 900, bonus: 0, islands: 2, sinceBreak: 2 });
});

test('a restored copy takes its own count when this device played nothing today', () => {
  installStorage();
  const theirs = loadStore();
  theirs.playToday = { day: localDay(), seconds: 60, bonus: 0, islands: 1, sinceBreak: 1 };
  const copy = exportSave(theirs);
  installStorage();
  assert.equal(importSave(copy), true);
  assert.equal(loadStore().playToday.seconds, 60);
});

test('storageWorks says whether a write is kept, and leaves the save as it is', () => {
  const ls = installStorage();
  const s = loadStore();
  assert.equal(storageWorks(), true);
  assert.equal(ls.getItem(MAIN), null, 'the check stores no save of its own');
  s.beaten = [1];
  saveStore(s);
  const kept = ls.getItem(MAIN);
  assert.equal(storageWorks(), true);
  assert.equal(ls.getItem(MAIN), kept);
  ls.failWrites = true;
  assert.equal(storageWorks(), false, 'also before anything was saved in this visit');
  ls.failWrites = false;
  assert.equal(storageWorks(), true);
});
