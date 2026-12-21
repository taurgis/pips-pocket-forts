import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nl } from '../src/ui/locales/nl.js';
import { fr } from '../src/ui/locales/fr.js';
import { de } from '../src/ui/locales/de.js';
import { en } from '../src/ui/locales/en.js';
import { LEVELS, CHAPTER_COUNT, FAMILIES, DIFFICULTY_MAX } from '../src/levels/index.js';

globalThis.document = { documentElement: { lang: '', dir: '' }, title: '' };
const { leafKeys } = await import('./helpers/i18n-tree.mjs');
const { setLocale, getLocale, t, levelName, detectBrowserLocale, applyTranslations } = await import('../src/ui/i18n.js');

const DICTIONARIES = { nl, fr, de, en };
const LOCALE_IDS = ['nl', 'fr', 'de', 'en'];
const LEVEL_IDS = Array.from({ length: 200 }, (_, i) => i + 1);

const keys = (object) => leafKeys(object);

test('all four locales have exactly the same translation keys', () => {
  const expected = keys(en).sort();
  for (const dictionary of [nl, fr, de]) assert.deepEqual(keys(dictionary).sort(), expected);
});

test('Dutch is the default and invalid locales fall back safely', () => {
  setLocale('nl');
  assert.equal(getLocale(), 'nl');
  assert.equal(t('menu.play'), 'Speel nu');
  setLocale('not-a-locale');
  assert.equal(getLocale(), 'nl');
  assert.equal(document.documentElement.lang, 'nl');
});

test('all four locales name all 200 levels with unique, real translations', () => {
  for (const locale of LOCALE_IDS) {
    setLocale(locale);
    assert.equal(getLocale(), locale);
    assert.match(t('hud.island', { number: 7 }), /7/);
    // Every level id has its own key in this locale, so t() never needs the
    // English fallback and never surfaces a raw "levels.N" key.
    assert.deepEqual(Object.keys(DICTIONARIES[locale].levels).map(Number).sort((a, b) => a - b),
      LEVEL_IDS, `${locale} must define level names 1..200`);
    const names = LEVEL_IDS.map((id) => {
      const name = levelName(id);
      assert.ok(name.length > 2, `${locale} level ${id} name too short`);
      assert.notEqual(name, `levels.${id}`, `${locale} level ${id} fell back to a raw key`);
      return name;
    });
    assert.equal(new Set(names).size, 200, `${locale} level names must be unique`);
  }
});

test('French level 38 is translated instead of leaking the English title', () => {
  assert.equal(fr.levels[38], 'Triple Pagaille');
  assert.notEqual(fr.levels[38], en.levels[38]);
  setLocale('fr');
  assert.equal(levelName(38), 'Triple Pagaille');
});

test('English locale names match the level data names (data fallback consistency)', () => {
  for (const level of LEVELS) {
    assert.equal(en.levels[level.id], level.name, `en name for level ${level.id}`);
  }
});

test('chapter, family and difficulty labels exist and interpolate in every locale', () => {
  for (const locale of LOCALE_IDS) {
    setLocale(locale);
    const dictionary = DICTIONARIES[locale];
    assert.deepEqual(Object.keys(dictionary.chapters).map(Number).sort((a, b) => a - b),
      Array.from({ length: CHAPTER_COUNT }, (_, i) => i + 1), `${locale} chapters`);
    assert.deepEqual(Object.keys(dictionary.families).sort(), [...FAMILIES].sort(), `${locale} families`);
    for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter++) {
      assert.ok(t(`chapters.${chapter}`).length > 2, `${locale} chapter ${chapter} label`);
    }
    for (const family of FAMILIES) {
      assert.ok(t(`families.${family}`).length > 1, `${locale} family ${family} label`);
    }
    const range = t('select.chapterRange', { first: 1, last: 20 });
    assert.match(range, /1/);
    assert.match(range, /20/);
    const tab = t('select.chapterTab', { number: 3, name: t('chapters.3') });
    assert.match(tab, /3/);
    assert.ok(tab.includes(t('chapters.3')), `${locale} chapter tab includes the chapter name`);
    const difficulty = t('select.difficulty', { level: 7, max: DIFFICULTY_MAX });
    assert.match(difficulty, /7/);
    assert.match(difficulty, new RegExp(String(DIFFICULTY_MAX)));
  }
});

test('browser language detection picks the first supported language', () => {
  assert.equal(detectBrowserLocale({ languages: ['fr-BE', 'nl-BE'] }), 'fr');
  assert.equal(detectBrowserLocale({ languages: ['sv-SE', 'de-DE'] }), 'de');
  assert.equal(detectBrowserLocale({ languages: [], language: 'en-GB' }), 'en');
  assert.equal(detectBrowserLocale({ languages: ['ja-JP'] }), 'ja');
  assert.equal(detectBrowserLocale({ languages: ['sv-SE'] }), 'nl', 'unsupported falls back to Dutch');
  assert.equal(detectBrowserLocale({}), 'nl');
});

test('index.html wires top-level landmarks to data-i18n-aria with Dutch defaults and hides all decorative SVGs', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="scene-wrap"[^>]*data-i18n-aria="app\.board"/);
  assert.match(html, /id="game-canvas"[^>]*data-i18n-aria="app\.canvas"/);
  assert.match(html, /id="menu"[^>]*data-i18n-aria="pause\.menu"/);
  assert.match(html, /id="level-select"[^>]*data-i18n-aria="menu\.map"/);
  // Default aria-label attributes match Dutch (<html lang="nl">) before JS runs.
  assert.ok(html.includes(`aria-label="${nl.app.board}"`));
  assert.ok(html.includes(`aria-label="${nl.app.canvas}"`));
  assert.ok(html.includes(`aria-label="${nl.pause.menu}"`));
  assert.ok(html.includes(`aria-label="${nl.menu.map}"`));
  // Every inline <svg> in index.html must carry aria-hidden="true".
  const svgs = html.match(/<svg\b[^>]*>/g) || [];
  assert.ok(svgs.length >= 30, `expected at least 30 svgs, found ${svgs.length}`);
  const exposed = svgs.filter((tag) => !tag.includes('aria-hidden="true"'));
  assert.deepEqual(exposed, [], 'all decorative <svg> elements in index.html must have aria-hidden="true"');
  // applyTranslations updates [data-i18n-aria] across all bundled locales.
  const ariaEls = ['app.board', 'app.canvas', 'pause.menu', 'menu.map'].map((key) => {
    const attrs = {};
    return { dataset: { i18nAria: key }, setAttribute(k, v) { attrs[k] = v; }, attrs };
  });
  const root = {
    querySelectorAll(sel) { return sel === '[data-i18n-aria]' ? ariaEls : []; },
  };
  for (const code of LOCALE_IDS) {
    setLocale(code);
    applyTranslations(root);
    assert.equal(ariaEls[0].attrs['aria-label'], DICTIONARIES[code].app.board);
    assert.equal(ariaEls[1].attrs['aria-label'], DICTIONARIES[code].app.canvas);
    assert.equal(ariaEls[2].attrs['aria-label'], DICTIONARIES[code].pause.menu);
    assert.equal(ariaEls[3].attrs['aria-label'], DICTIONARIES[code].menu.map);
  }
  setLocale('nl');
});
