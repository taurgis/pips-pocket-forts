import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOCALE_IDS } from 'pips-engine/i18n/locale-list.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = read('public/privacy.html');

test('the privacy page has one section and one menu link for every game language', () => {
  for (const id of LOCALE_IDS) {
    assert.equal(page.split(`<section id="t-${id}" lang="${id}"`).length, 2, `section ${id}`);
    assert.equal(page.split(`data-lang="${id}"`).length, 2, `link ${id}`);
  }
  assert.equal((page.match(/<section /g) || []).length, LOCALE_IDS.length);
});

test('every language names the receiver, the country, the complaint body and the date', () => {
  for (const section of page.match(/<section [\s\S]*?<\/section>/g)) {
    assert.match(section, /Sentry \(Functional Software, Inc\.\)|Sentry（Functional Software, Inc\.）|Sentry\(Functional Software, Inc\.\)/);
    assert.match(section, /dataprotectionauthority\.be/);
    assert.match(section, /<li>[^<]*90[^<]*<\/li>/, 'how long reports are kept');
    assert.match(section, /\d{4}-\d{2}-\d{2}/);
    assert.match(section, /<a class="back" href="\.\/">/);
  }
});

test('the page loads nothing from elsewhere and works without its script', () => {
  assert.doesNotMatch(page, /<(script|img|iframe)[^>]+src=|<link[^>]+href="https?:|@import|url\(/);
  assert.match(page, /\.one section \{ display: none; \}/, 'sections are only hidden once the script has run');
});

test('the game links to the page from the About part and next to the crash-report switch', () => {
  const ui = read('src/ui/ui.js');
  assert.match(ui, /href="\.\/privacy\.html#\$\{getLocale\(\)\}"/);
  assert.equal(ui.split('${privacyLink()}').length, 3);
});
