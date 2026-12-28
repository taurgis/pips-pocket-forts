// Narrow phones (320px, and 375px in the longer languages): long words must wrap
// inside their card instead of being cut off. Checked in a browser at 320x568,
// 375x667 and 667x375 in all 16 languages; these guards keep the rules in place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOCALE_IDS } from 'pips-engine/i18n/locale-list.js';

globalThis.document = { documentElement: { lang: '', dir: '' }, title: '' };
const { ensureLocale, levelName, levelShortName, setLocale } = await import('../src/ui/i18n.js');

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const rule = (selector) => css.split('\n').filter((line) => line.startsWith(`${selector} {`)).join('\n');

test('result chips share the card width and let a long label push its number down', () => {
  assert.match(rule('.result-card .result-stats'), /repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(rule('.result-card .result-stat'), /flex-wrap: wrap/);
});

test('the island name on the menu wraps instead of ending in dots', () => {
  assert.match(rule('.map-card strong'), /-webkit-line-clamp: 2/);
  assert.doesNotMatch(rule('.map-card strong'), /nowrap/);
});

test('settings cards cannot grow wider than their sheet', () => {
  assert.match(rule('.settings-cards'), /grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(rule('.tile-row--3'), /repeat\(3, minmax\(0, 1fr\)\)/);
});

test('Korean breaks between words', () => {
  assert.match(rule(':root:lang(ko) body'), /word-break: keep-all/);
});

test('a Japanese word on a button does not break', () => {
  assert.match(rule(':root:lang(ja) .tile-label, :root:lang(ja) .grownups-entry small, :root:lang(ja) .corner-card button.secondary-button'), /word-break: keep-all/);
});

test('the menu card drops the number an island name ends in, in every language', async () => {
  for (const locale of LOCALE_IDS) {
    await ensureLocale(locale);
    setLocale(locale);
    for (const id of [1, 181, 200]) {
      const short = levelShortName(id);
      assert.ok(short.length > 0, `${locale} ${id}`);
      assert.ok(!short.endsWith(String(id)), `${locale} ${id}: ${short}`);
      assert.ok(levelName(id).startsWith(short), `${locale} ${id}`);
    }
  }
  setLocale('en');
});

test('the teaching caption gets the screen width, not half of it', () => {
  const caption = readFileSync(new URL('../src/ui/features/ghost-hand.css', import.meta.url), 'utf8');
  assert.match(caption.slice(caption.indexOf('.gh-caption {')).split('}')[0], /width: max-content; max-width: calc\(100vw - 24px\)/);
});
