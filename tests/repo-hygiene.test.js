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

test('PWA public images have one precache source instead of overlapping asset injection', () => {
  const vite = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.doesNotMatch(vite, /^\s*includeAssets\s*:/m);
  assert.match(vite, /includeManifestIcons\s*:\s*false/);
  assert.match(vite, /globPatterns\s*:\s*\[[^\]]*png,[^\]]*svg/);
  assert.match(vite, /globIgnores\s*:\s*\[[^\]]*'\*\*\/icons\/\*\*'[^\]]*\]/);
});

test('entry point loads Latin-only variable font subsets instead of full fontsource packages', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /import\s+['"]@fontsource-variable\/[^'"]+['"]/);
  const fontsImportIndex = main.indexOf("import './fonts.css';");
  const stylesImportIndex = main.indexOf("import './styles.css';");
  assert.ok(fontsImportIndex !== -1, 'src/main.js must import ./fonts.css');
  assert.ok(stylesImportIndex !== -1, 'src/main.js must import ./styles.css');
  assert.ok(fontsImportIndex < stylesImportIndex, './fonts.css must be imported before ./styles.css');

  const fonts = readFileSync(new URL('../src/fonts.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(fonts, /@fontsource-variable\/bricolage-grotesque\/files\/bricolage-grotesque-latin-wght-normal\.woff2/);
  assert.match(fonts, /@fontsource-variable\/manrope\/files\/manrope-latin-wght-normal\.woff2/);
  assert.doesNotMatch(fonts, /-(?:cyrillic|greek|vietnamese|latin-ext)-/);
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
