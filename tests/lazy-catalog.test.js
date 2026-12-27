import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  LEVELS, EXTRA_LEVELS, MASTER_LEVELS,
} from '../src/levels/index.js';
import {
  LEVEL_COUNT, CHAPTER_SIZE, CHAPTER_COUNT, ORIGINAL_LEVELS,
  getLevel, levelsOfChapter,
} from '../src/levels/catalog.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Run a fresh Node subprocess with an ESM load hook that counts invocations of
 * `generateExtraLevels` and `generateMasterLevels` without touching production code.
 */
function runWithGeneratorSpy(script) {
  const loaderSource = `
    export async function load(url, context, nextLoad) {
      const result = await nextLoad(url, context);
      if (result.format === 'module' && result.source) {
        const text = typeof result.source === 'string'
          ? result.source
          : Buffer.from(result.source).toString('utf8');
        if (url.endsWith('/src/levels/extra-generator.js')) {
          result.source = text.replace(
            'export function generateExtraLevels(seed = DEFAULT_SEED, { startPlaces = true } = {}) {',
            'export function generateExtraLevels(seed = DEFAULT_SEED, { startPlaces = true } = {}) { globalThis.__genCounts.extra++;',
          );
        } else if (url.endsWith('/src/levels/master-generator.js')) {
          result.source = text.replace(
            'export function generateMasterLevels(seed = MASTER_DEFAULT_SEED) {',
            'export function generateMasterLevels(seed = MASTER_DEFAULT_SEED) { globalThis.__genCounts.master++;',
          );
        }
      }
      return result;
    }
  `;
  const bootstrap = `
    import { register } from 'node:module';
    globalThis.__genCounts = { extra: 0, master: 0 };
    register('data:text/javascript,' + encodeURIComponent(${JSON.stringify(loaderSource)}));
    ${script}
  `;
  const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', bootstrap], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return JSON.parse(stdout.trim());
}

test('importing catalog.js and i18n.js executes zero procedural level generations', () => {
  const counts = runWithGeneratorSpy(`
    globalThis.document = { documentElement: { lang: '', dir: '' }, title: '' };
    const catalog = await import('./src/levels/catalog.js');
    const i18n = await import('./src/ui/i18n.js');
    await import('./src/platform/store.js');
    await import('./src/levels/daily.js');
    const afterImport = { ...globalThis.__genCounts };

    // Reading metadata, authored levels 1..40, chapters 1..2, and all 200 names stays lazy.
    if (catalog.ORIGINAL_LEVELS.length !== 40) throw new Error('expected 40 original levels');
    if (catalog.LEVEL_COUNT !== 200) throw new Error('expected LEVEL_COUNT 200');
    for (let id = 1; id <= 40; id++) {
      if (catalog.getLevel(id)?.id !== id) throw new Error('bad original level ' + id);
    }
    if (catalog.levelsOfChapter(1).length !== 20) throw new Error('bad chapter 1');
    if (catalog.levelsOfChapter(2).length !== 20) throw new Error('bad chapter 2');
    for (let id = 1; id <= 200; id++) {
      const name = i18n.levelName(id);
      if (!name || name === 'levels.' + id) throw new Error('missing name ' + id);
    }
    // Invalid ids / chapters do not trigger generation either.
    if (catalog.getLevel(0) !== undefined || catalog.getLevel(201) !== undefined) throw new Error('bad bounds');
    if (catalog.levelsOfChapter(0).length !== 0 || catalog.levelsOfChapter(11).length !== 0) throw new Error('bad chapter bounds');
    const afterEarlyAccess = { ...globalThis.__genCounts };

    console.log(JSON.stringify({ afterImport, afterEarlyAccess }));
  `);

  assert.deepEqual(counts.afterImport, { extra: 0, master: 0 });
  assert.deepEqual(counts.afterEarlyAccess, { extra: 0, master: 0 });
});

test('extra (chapters 3..6) and master (chapters 7..10) tiers generate lazily and cache independently', () => {
  const counts = runWithGeneratorSpy(`
    const catalog = await import('./src/levels/catalog.js');
    const initial = { ...globalThis.__genCounts };

    // Requesting chapter 3 / id 41 generates only the extra tier once.
    const l41 = catalog.getLevel(41);
    const ch6 = catalog.levelsOfChapter(6);
    const l120 = catalog.getLevel(120);
    if (l41.id !== 41 || ch6.length !== 20 || l120.id !== 120) throw new Error('bad extra levels');
    const afterExtra = { ...globalThis.__genCounts };

    // Requesting chapter 7 / id 121 generates the master tier once and caches it.
    const l121 = catalog.getLevel(121);
    const ch10 = catalog.levelsOfChapter(10);
    const l200 = catalog.getLevel(200);
    if (l121.id !== 121 || ch10.length !== 20 || l200.id !== 200) throw new Error('bad master levels');
    const afterMaster = { ...globalThis.__genCounts };

    // Repeat accesses across all tiers never re-run generation.
    catalog.getLevel(55);
    catalog.levelsOfChapter(4);
    catalog.getLevel(175);
    catalog.levelsOfChapter(9);
    const afterRepeat = { ...globalThis.__genCounts };

    console.log(JSON.stringify({ initial, afterExtra, afterMaster, afterRepeat }));
  `);

  assert.deepEqual(counts.initial, { extra: 0, master: 0 });
  assert.deepEqual(counts.afterExtra, { extra: 1, master: 0 });
  // generateMasterLevels(MASTER_DEFAULT_SEED) internally invokes generateExtraLevels once.
  assert.deepEqual(counts.afterMaster, { extra: 2, master: 1 });
  assert.deepEqual(counts.afterRepeat, counts.afterMaster);
});

test('lazy catalog matches full LEVELS, EXTRA_LEVELS, and MASTER_LEVELS verbatim', () => {
  assert.equal(LEVEL_COUNT, 200);
  assert.equal(CHAPTER_COUNT, 10);
  assert.equal(CHAPTER_SIZE, 20);
  assert.equal(ORIGINAL_LEVELS.length, 40);
  assert.equal(LEVELS.length, 200);
  assert.equal(EXTRA_LEVELS.length, 80);
  assert.equal(MASTER_LEVELS.length, 80);

  for (let id = 1; id <= LEVEL_COUNT; id++) {
    assert.deepEqual(getLevel(id), LEVELS[id - 1], `getLevel(${id}) mismatch`);
  }
  for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter++) {
    const expected = LEVELS.slice((chapter - 1) * CHAPTER_SIZE, chapter * CHAPTER_SIZE);
    assert.deepEqual(levelsOfChapter(chapter), expected, `levelsOfChapter(${chapter}) mismatch`);
  }
});
