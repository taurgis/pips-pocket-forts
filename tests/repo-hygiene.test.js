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

test('public/THIRD_PARTY_NOTICES.txt attributes all seven bundled third-party components', () => {
  const notices = readFileSync(new URL('../public/THIRD_PARTY_NOTICES.txt', import.meta.url), 'utf8');
  assert.doesNotMatch(notices, /\r/, 'THIRD_PARTY_NOTICES.txt should use LF line endings');

  const expectedSections = [
    { name: 'three.js', notice: 'Copyright © 2010-2026 three.js authors' },
    { name: 'Workbox', notice: 'Copyright 2018 Google LLC' },
    { name: 'vite-plugin-pwa', notice: 'Copyright (c) 2020-PRESENT Anthony Fu <https://github.com/antfu>' },
    { name: 'vite', notice: 'Copyright (c) 2019-present, VoidZero Inc. and Vite contributors' },
    { name: '@trickfilm400/rollup-plugin-off-main-thread', notice: 'Copyright 2018 Google Inc. All Rights Reserved.' },
    { name: 'Bricolage Grotesque', notice: 'Copyright 2022 The Bricolage Grotesque Project Authors' },
    { name: 'Manrope', notice: 'Copyright 2019 The Manrope Project Authors' },
  ];

  for (const { name, notice } of expectedSections) {
    assert.ok(notices.includes(name), `THIRD_PARTY_NOTICES.txt must name ${name}`);
    assert.ok(notices.includes(notice), `THIRD_PARTY_NOTICES.txt must include copyright notice for ${name}`);
  }
  assert.ok(notices.includes('Apache License') && notices.includes('Version 2.0, January 2004'),
    'THIRD_PARTY_NOTICES.txt must include the full Apache-2.0 license text');
});

test('about.licencesText aligns with bundled notices across all locales', async () => {
  const { LOCALE_IDS } = await import('pips-engine/i18n/locale-list.js');
  const bundled = new Set(['nl', 'fr', 'de', 'en']);
  const requiredCredits = ['Three.js', 'Vite', 'Workbox', 'Bricolage Grotesque', 'Manrope'];

  for (const id of LOCALE_IDS) {
    const mod = await import(`../src/ui/locales/${id}.js`);
    const dict = bundled.has(id) ? mod[id] : mod.default;
    const text = dict?.about?.licencesText;
    assert.equal(typeof text, 'string', `${id} must define about.licencesText`);
    for (const credit of requiredCredits) {
      assert.ok(text.includes(credit), `${id} about.licencesText must mention ${credit}`);
    }
  }
});
