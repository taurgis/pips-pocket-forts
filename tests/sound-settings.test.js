import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const map = new Map();
globalThis.localStorage = {
  getItem: (k) => (map.has(k) ? map.get(k) : null),
  setItem: (k, v) => map.set(k, String(v)),
  removeItem: (k) => map.delete(k),
};

const { volumeGain, DEFAULT_VOLUMES, musicGainFor, MUSIC_LEVELS, MASTER_GAIN } = await import('../src/audio/AudioManager.js');
const { loadStore, saveStore } = await import('../src/platform/store.js');

const db = (g) => 20 * Math.log10(g);

test('volume curve is cubic: 10 = 0 dB, 0 = silent, every step is quieter', () => {
  assert.equal(volumeGain(10), 1);
  assert.equal(volumeGain(0), 0);
  assert.ok(Math.abs(db(volumeGain(5)) + 18.06) < 0.1, '50 % is about -18 dB');
  for (let s = 1; s <= 10; s++) assert.ok(volumeGain(s) > volumeGain(s - 1));
  assert.equal(volumeGain(-3), 0);
  assert.equal(volumeGain(99), 1);
  assert.equal(volumeGain('nope'), 0);
});

test('default mix keeps the measured music bed and puts effects about 6 dB lower', () => {
  assert.deepEqual({ ...DEFAULT_VOLUMES }, { master: 10, music: 10, sfx: 8 });
  const sfxDb = db(volumeGain(DEFAULT_VOLUMES.sfx));
  assert.ok(sfxDb < -5 && sfxDb > -7, `effects default ${sfxDb.toFixed(1)} dB`);
  assert.equal(musicGainFor({ mood: 'battle' }).musicGain, MUSIC_LEVELS.battle);
});

test('music and master sliders scale the music bus and master; mute still wins', () => {
  const half = musicGainFor({ mood: 'menu', volumes: { master: 5, music: 5, sfx: 8 } });
  assert.ok(Math.abs(half.musicGain - MUSIC_LEVELS.menu * 0.125) < 1e-9);
  assert.ok(Math.abs(half.masterGain - MASTER_GAIN * 0.125) < 1e-9);
  assert.equal(musicGainFor({ muted: true, volumes: { master: 10, music: 10, sfx: 10 } }).masterGain, 0);
  const ducked = musicGainFor({ mood: 'menu', ducked: true, volumes: { master: 10, music: 0, sfx: 8 } });
  assert.equal(ducked.musicGain, 0, 'music at 0 stays silent while ducked');
});

test('store keeps valid volumes and repairs bad ones', () => {
  const s = loadStore();
  assert.deepEqual(s.volumes, { master: 10, music: 10, sfx: 8 });
  s.volumes = { master: 7, music: 3, sfx: 0 };
  saveStore(s);
  assert.deepEqual(loadStore().volumes, { master: 7, music: 3, sfx: 0 });
  const raw = JSON.parse(map.get('pip-pocket-forts.v2'));
  raw.volumes = { master: 11, music: 2.5, sfx: '4' };
  map.set('pip-pocket-forts.v2', JSON.stringify(raw));
  const fixed = loadStore().volumes; // tampered main is rejected or repaired, never used as-is
  for (const key of ['master', 'music', 'sfx']) assert.ok(Number.isInteger(fixed[key]) && fixed[key] >= 0 && fixed[key] <= 10, key);
});

test('every locale has the volume screen strings', async () => {
  const { readdirSync } = await import('node:fs');
  for (const file of readdirSync(new URL('../src/ui/locales/', import.meta.url))) {
    const src = readFileSync(new URL(`../src/ui/locales/${file}`, import.meta.url), 'utf8');
    for (const key of ['volume', 'volumeTitle', 'vol_master', 'vol_music', 'vol_sfx', 'volMuted', 'volTurnOn']) {
      assert.match(src, new RegExp(`\\b${key}: '`), `${file} ${key}`);
    }
  }
});
