import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { nl } from '../src/ui/locales/nl.js';
import { fr } from '../src/ui/locales/fr.js';
import { de } from '../src/ui/locales/de.js';
import { en } from '../src/ui/locales/en.js';

const ROOT = new URL('../', import.meta.url);
const readRepoFile = (relPath) => readFileSync(new URL(relPath, ROOT), 'utf8');

/** Parse a CSS `unicode-range` string into `[start, end]` code point pairs. */
function parseUnicodeRange(rangeSpec) {
  return rangeSpec
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?$/.exec(part);
      assert.ok(match, `Invalid unicode-range token: ${part}`);
      const start = Number.parseInt(match[1], 16);
      const end = match[2] ? Number.parseInt(match[2], 16) : start;
      return [start, end];
    });
}

function inRanges(codePoint, ranges) {
  return ranges.some(([start, end]) => codePoint >= start && codePoint <= end);
}

/**
 * Recursively yield `{ path, value }` for every string in a locale dictionary.
 *
 * @yields {{ path: string, value: string }}
 */
function* walkStrings(node, path = '') {
  if (typeof node === 'string') {
    yield { path, value: node };
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      yield* walkStrings(node[i], `${path}[${i}]`);
    }
    return;
  }
  if (node && typeof node === 'object') {
    for (const [key, val] of Object.entries(node)) {
      yield* walkStrings(val, path ? `${path}.${key}` : key);
    }
  }
}

// Non-Latin Fontsource subset ranges from @fontsource-variable/{bricolage-grotesque,manrope}/index.css.
const EXCLUDED_SUBSETS = {
  'latin-ext': parseUnicodeRange(
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF',
  ),
  vietnamese: parseUnicodeRange(
    'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB',
  ),
  greek: parseUnicodeRange(
    'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF',
  ),
  cyrillic: parseUnicodeRange(
    'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
  ),
  'cyrillic-ext': parseUnicodeRange(
    'U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F',
  ),
};

test('src/main.js imports ./fonts.css instead of default Fontsource entrypoints', () => {
  const mainSource = readRepoFile('src/main.js');
  const fontsImportIndex = mainSource.indexOf("import './fonts.css';");
  const stylesImportIndex = mainSource.indexOf("import './styles.css';");

  assert.ok(fontsImportIndex >= 0, 'src/main.js must import ./fonts.css');
  assert.ok(stylesImportIndex >= 0, 'src/main.js must import ./styles.css');
  assert.ok(fontsImportIndex < stylesImportIndex, './fonts.css must be imported before ./styles.css');

  assert.doesNotMatch(
    mainSource,
    /import\s+['"]@fontsource-variable\/bricolage-grotesque['"]/,
    'src/main.js must not import default @fontsource-variable/bricolage-grotesque entrypoint',
  );
  assert.doesNotMatch(
    mainSource,
    /import\s+['"]@fontsource-variable\/manrope['"]/,
    'src/main.js must not import default @fontsource-variable/manrope entrypoint',
  );
});

test('src/fonts.css declares only the two Latin variable font-faces with weight 200 800', () => {
  const css = readRepoFile('src/fonts.css');
  const blocks = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);

  assert.equal(blocks.length, 2, 'src/fonts.css must define exactly 2 @font-face rules');

  const urls = [...css.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)].map((m) => m[1]);
  assert.deepEqual(urls, [
    '@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2',
    '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  ]);

  assert.doesNotMatch(css, /latin-ext|cyrillic|greek|vietnamese/i, 'src/fonts.css must not reference non-Latin subsets');

  for (const block of blocks) {
    assert.match(block, /font-style:\s*normal;/);
    assert.match(block, /font-display:\s*swap;/);
    assert.match(block, /font-weight:\s*200 800;/);
    assert.match(block, /format\('woff2-variations'\)/);
    assert.match(block, /unicode-range:\s*U\+0000-00FF/);
  }
});

test('bundled locales (nl, fr, de, en) use no characters from excluded non-Latin font subsets', () => {
  const css = readRepoFile('src/fonts.css');
  const rangeMatches = [...css.matchAll(/unicode-range:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.equal(rangeMatches.length, 2);
  assert.equal(rangeMatches[0], rangeMatches[1], 'Both Latin font faces should share the same Latin unicode-range');

  const latinRanges = parseUnicodeRange(rangeMatches[0]);
  const locales = { nl, fr, de, en };
  const violations = [];

  for (const [localeId, dict] of Object.entries(locales)) {
    for (const { path, value } of walkStrings(dict)) {
      for (const ch of value) {
        const cp = ch.codePointAt(0);
        if (inRanges(cp, latinRanges)) continue;
        for (const [subsetName, subsetRanges] of Object.entries(EXCLUDED_SUBSETS)) {
          if (inRanges(cp, subsetRanges)) {
            const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
            violations.push(`${localeId}.${path}: "${ch}" (${hex}) belongs to ${subsetName}`);
          }
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found locale characters belonging to excluded non-Latin font subsets:\n${violations.join('\n')}`,
  );
});

test('dist build emits and precaches only the 2 Latin woff2 files with no base64-inlined woff2 in CSS', (t) => {
  const distDir = new URL('dist/', ROOT);
  if (!existsSync(distDir)) {
    t.skip('dist/ does not exist yet (run npm run build first)');
    return;
  }

  const assetsDir = new URL('dist/assets/', ROOT);
  const assetFiles = readdirSync(assetsDir);
  const woff2Files = assetFiles.filter((f) => f.endsWith('.woff2')).sort();

  assert.equal(
    woff2Files.length,
    2,
    `Expected exactly 2 .woff2 files in dist/assets/, found ${woff2Files.length}: ${woff2Files.join(', ')}`,
  );
  assert.ok(
    woff2Files.some((f) => /^bricolage-grotesque-latin-wght-normal-[^.]+\.woff2$/.test(f)),
    `Missing bricolage-grotesque Latin woff2 in dist/assets/: ${woff2Files.join(', ')}`,
  );
  assert.ok(
    woff2Files.some((f) => /^manrope-latin-wght-normal-[^.]+\.woff2$/.test(f)),
    `Missing manrope Latin woff2 in dist/assets/: ${woff2Files.join(', ')}`,
  );

  const swSource = readRepoFile('dist/sw.js');
  const precachedWoff2 = [...new Set([...swSource.matchAll(/assets\/[^"']+\.woff2/g)].map((m) => m[0]))].sort();
  const expectedPrecached = woff2Files.map((f) => `assets/${f}`).sort();

  assert.deepEqual(
    precachedWoff2,
    expectedPrecached,
    'dist/sw.js must precache only the 2 Latin .woff2 files',
  );

  const cssFiles = assetFiles.filter((f) => f.endsWith('.css'));
  assert.ok(cssFiles.length > 0, 'Expected at least one CSS file in dist/assets/');
  for (const cssFile of cssFiles) {
    const cssContent = readFileSync(new URL(cssFile, assetsDir), 'utf8');
    assert.equal(
      cssContent.includes('data:font/woff2'),
      false,
      `dist/assets/${cssFile} must not contain base64-inlined data:font/woff2`,
    );
  }
});
