import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as palette from '../src/render/palette.js';
import {
  parseWorkboxManifest,
  findDuplicateWorkboxEntries,
  uniqueWorkboxEntries,
} from './helpers/pwa-offline-smoke.mjs';

const EXPECTED_OWNERS = {
  player: { label: 'Pip’s crew', color: '#19b8d0', dark: '#087f95', light: '#b3f3f9', symbol: '●' },
  enemy: { label: 'Coral crew', color: '#fd6d5c', dark: '#c94545', light: '#d9ac99', symbol: '▲' },
  enemy2: { label: 'Berry crew', color: '#8766e0', dark: '#6550a5', light: '#bcaffb', symbol: '■' },
  enemy3: { label: 'Sunny crew', color: '#ffd031', dark: '#b57a22', light: '#fcec96', symbol: '★' },
  neutral: { label: 'Sleepy fort', color: '#829792', dark: '#52676f', light: '#f5ffe8', symbol: '◆' },
};

const LEGACY_FILES = [
  'src/game/render.js', 'src/game/ai.js', 'src/game/audio.js',
  'src/game/input.js', 'src/game/board.js', 'src/game/motion.js',
];
const ACTIVE_FILES = [
  'src/render/animals/animal-motion.js', 'src/input/GameInput.js', 'src/render/board/BoardScene.js',
  'src/audio/AudioManager.js', 'src/core/adaptive-ai.js', 'src/render/palette.js',
];

test('palette hygiene preserves the complete owner contract and removes only unused biome exports', () => {
  assert.deepEqual(Object.keys(palette).sort(), ['OWNER_INFO', 'ownerInfo']);
  assert.deepEqual(palette.OWNER_INFO, EXPECTED_OWNERS);
  for (const owner of Object.keys(EXPECTED_OWNERS)) {
    assert.strictEqual(palette.ownerInfo(owner), palette.OWNER_INFO[owner]);
  }
  assert.strictEqual(palette.ownerInfo('unknown-owner'), palette.OWNER_INFO.neutral);
  assert.strictEqual(palette.ownerInfo(undefined), palette.OWNER_INFO.neutral);
});

test('root sw.js delegates to the generated dev worker and carries no legacy precache', () => {
  const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(source, /importScripts\('\.\/dev-sw\.js\?dev-sw'\);/);
  assert.doesNotMatch(source, /const SHELL|pocket-forts-v13|src\/game\/(?:render|ai|audio|input|board|motion)\.js/);
  const pwa = readFileSync(new URL('../src/platform/pwa.js', import.meta.url), 'utf8');
  assert.match(pwa, /virtual:pwa-register/);
  const vite = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.match(vite, /VitePWA\(/);
  assert.match(vite, /workbox:\s*\{/);
});

test('verified legacy files are absent and active replacements remain', () => {
  for (const file of LEGACY_FILES) {
    assert.equal(existsSync(new URL(`../${file}`, import.meta.url)), false, `${file} must stay deleted`);
  }
  for (const file of ACTIVE_FILES) {
    assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), `${file} must remain active`);
  }
});

test('PWA precache config excludes install-only icons and notices without overlapping asset injection', () => {
  const vite = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.doesNotMatch(vite, /^\s*includeAssets\s*:/m);
  assert.match(vite, /includeManifestIcons\s*:\s*false/);
  const globPatternsMatch = vite.match(/globPatterns\s*:\s*\[([^\]]*)\]/);
  assert.ok(globPatternsMatch, 'vite.config.js must define workbox.globPatterns');
  assert.match(globPatternsMatch[1], /svg/);
  assert.doesNotMatch(globPatternsMatch[1], /\bpng\b/);
  assert.doesNotMatch(globPatternsMatch[1], /\btxt\b/);
  const globIgnoresMatch = vite.match(/globIgnores\s*:\s*\[([^\]]*)\]/);
  assert.ok(globIgnoresMatch, 'vite.config.js must define workbox.globIgnores');
  assert.match(globIgnoresMatch[1], /\*\*\/icons\/\*\*/);
});

test('built Workbox precache excludes install-only icons and notices while keeping runtime shell', (t) => {
  const swUrl = new URL('../dist/sw.js', import.meta.url);
  if (!existsSync(swUrl)) {
    t.skip('dist/sw.js not present; run npm run build to validate built precache manifest');
    return;
  }
  const source = readFileSync(swUrl, 'utf8');
  const entries = parseWorkboxManifest(source, 'https://example.test/');
  assert.ok(entries.length > 0, 'dist/sw.js must contain Workbox precache entries');
  assert.deepEqual(findDuplicateWorkboxEntries(entries), [], 'dist/sw.js must not contain duplicate precache entries');

  const paths = new Set(entries.map((entry) => entry.path));
  for (const excluded of [
    'THIRD_PARTY_NOTICES.txt',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-192.png',
    'icons/icon-maskable-512.png',
    'icons/apple-touch-icon.png',
  ]) {
    assert.equal(paths.has(excluded), false, `${excluded} must not be precached`);
  }
  assert.equal(
    entries.some((entry) => /^icons\/.*\.png$/.test(entry.path)),
    false,
    'no icons/*.png files should be precached',
  );
  for (const required of ['index.html', 'favicon.svg', 'manifest.webmanifest', 'unsupported.js']) {
    assert.ok(paths.has(required), `${required} must remain precached`);
  }
});

test('Workbox smoke parsing rejects raw URL+revision duplicates before deduplication', () => {
  const source = `
    {url:"favicon.svg",revision:"abc"},
    {url:"favicon.svg",revision:"abc"},
    {url:"icons/icon-192.png",revision:null},
    {url:"icons/icon-192.png",revision:"def"}
  `;
  const entries = parseWorkboxManifest(source, 'https://example.test/app/');
  assert.equal(entries.length, 4);
  assert.deepEqual(findDuplicateWorkboxEntries(entries), [{
    path: 'favicon.svg',
    url: 'https://example.test/app/favicon.svg',
    revision: 'abc',
    count: 2,
    indices: [0, 1],
  }]);

  // The same URL with another revision is distinct, not a false positive.
  assert.equal(uniqueWorkboxEntries(entries).length, 3);
  assert.equal(entries[2].cacheUrl, 'https://example.test/app/icons/icon-192.png');
  assert.equal(entries[3].cacheUrl, 'https://example.test/app/icons/icon-192.png?__WB_REVISION__=def');
});
