// SPDX-License-Identifier: MIT
// Guards for the compact result card (docs/research/result-screen.md).
// The layout itself is checked in a real browser (docs/screenshots/wave2/result/).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capResultStickers, RESULT_STICKER_MAX, MESSAGES } from '../src/ui/features/album.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/styles.css');
const ui = read('../src/ui/ui.js');

const ruleBody = (selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `missing rule ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};

test('the result card is a compact card on desktop: max width and at most 80% of the viewport high', () => {
  const body = ruleBody('.modal-card.result-card');
  const width = body.match(/width:\s*min\((\d+)px,\s*100%\)/);
  assert.ok(width, 'card width is capped');
  assert.ok(Number(width[1]) >= 420 && Number(width[1]) <= 560, `width ${width[1]}px`);
  assert.match(body, /max-height:\s*min\(80vh,/, 'vh fallback for iOS 15.0-15.3');
  assert.match(body, /max-height:\s*min\(80dvh,/);
});

test('phones get a full-width bottom sheet; calm and reduced motion switch the reveal off', () => {
  const phone = css.slice(css.indexOf('/* Phones: a bottom sheet'));
  assert.match(phone, /@media \(max-width: 700px\) \{\s*\.modal-card\.result-card \{ width: 100%;/);
  assert.match(css, /body\.calm-motion \.result-card \.result-stars \.earned,[^{]*\.result-rewards > \*[^{]*\{ animation: none !important; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.result-card \.result-stars \.earned, [^{]*\{ animation: none !important; \}/);
  assert.match(css, /\.result-rewards:empty \{ display: none; \}/);
});

test('the rewards strip caps visible stickers and folds the rest into "+N"', () => {
  assert.equal(RESULT_STICKER_MAX, 3);
  assert.deepEqual(capResultStickers([]), { shown: [], more: 0 });
  assert.deepEqual(capResultStickers(['a', 'b']), { shown: ['a', 'b'], more: 0 });
  assert.deepEqual(capResultStickers(['a', 'b', 'c']), { shown: ['a', 'b', 'c'], more: 0 });
  const many = capResultStickers(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  assert.deepEqual(many.shown, ['a', 'b', 'c']);
  assert.equal(many.more, 4);
  for (const [locale, dictionary] of Object.entries(MESSAGES)) {
    assert.match(dictionary.moreStickers, /\{count\}/, locale);
  }
});

test('result markup: one primary action, secondary buttons in a row, features fill one strip', () => {
  const render = ui.slice(ui.indexOf('  renderResult(card) {'), ui.indexOf('  finishLoading() {'));
  for (const id of ['result-next', 'result-retry', 'result-easier', 'result-map', 'result-menu', 'result-more', 'result-read', 'modal-title']) {
    assert.ok(render.includes(`id="${id}"`), id);
  }
  assert.ok(render.includes('<div class="result-rewards"></div>'));
  assert.ok(render.includes('class="result-secondary"'));
  assert.ok(ui.includes("card.classList.toggle('result-card', this.modalType === 'result')"));
  for (const feature of ['album', 'goals', 'daily']) {
    assert.ok(read(`../src/ui/features/${feature}.js`).includes(".querySelector('.result-rewards')"), `${feature} uses the strip`);
  }
});
