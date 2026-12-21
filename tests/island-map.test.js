// Guards for the Island Map: themed horizontally scrollable chapter pills,
// locked-chapter preview styling, jump-to-current shortcut, and clean level tiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHAPTER_COUNT } from '../src/levels/index.js';

function createFakeElement(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    innerHTML: '',
    disabled: false,
    style: {},
    dataset: {},
    attributes: {},
    children: [],
    listeners: {},
    scrolledWith: [],
    focused: false,
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    insertAdjacentHTML(_pos, html) { this.innerHTML += html; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    click() { for (const fn of this.listeners.click || []) fn(); },
    scrollIntoView(opts) { this.scrolledWith.push(opts); },
    focus() { this.focused = true; },
    matches(selector) {
      const classes = this.className.split(/\s+/).filter(Boolean);
      const parts = selector.split('.').filter(Boolean);
      return parts.every((part) => classes.includes(part));
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (child.matches && child.matches(selector)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    },
  };
  return el;
}

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

test('CSS: chapter strip is horizontally scrollable, pills and jump button meet 44px floor, mobile tiles have breathing room', () => {
  assert.match(css, /\.chapter-tabs \{[^}]*flex-wrap:\s*nowrap;[^}]*overflow-x:\s*auto;/);
  assert.match(css, /\.chapter-tab \{[^}]*min-height:\s*(?:[5-9]\d|4[4-9])px;/);
  assert.match(css, /\.chapter-tab\.locked \{/);
  assert.match(css, /\.jump-current-button \{[^}]*min-height:\s*(?:4[4-9]|[5-9]\d)px;/);
  assert.match(css, /body\.calm-motion \*[^{]*\{[^}]*scroll-behavior:\s*auto\s*!important;/);
  const mobileBlock = css.slice(css.indexOf('@media (max-width: 700px)'));
  assert.match(mobileBlock, /\.level-button \{[^}]*min-height:\s*116px;/);
  assert.match(mobileBlock, /\.level-button \.level-name \{[^}]*font-size:\s*12px;/);
});

test('UI Island Map renders 10 themed chapter pills, muted selectable locked chapters, jump-to-current, and clean tiles', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const bodyClasses = new Set();
  globalThis.document = {
    documentElement: { lang: 'en', dir: 'ltr' },
    title: '',
    body: { classList: { contains: (c) => bodyClasses.has(c), toggle: (c, v) => (v ? bodyClasses.add(c) : bodyClasses.delete(c)) } },
    createElement: (tag) => createFakeElement(tag),
  };
  globalThis.window = { matchMedia: () => ({ matches: false }) };

  try {
    const { ensureLocale, setLocale } = await import('../src/ui/i18n.js');
    await ensureLocale('en');
    const { UI } = await import('../src/ui/ui.js');
    setLocale('en');

    const gridEl = createFakeElement('div');
    const progressEl = createFakeElement('span');
    const fakeUi = Object.create(UI.prototype);
    fakeUi.store = {
      unlocked: 2,
      beaten: [1],
      stars: { 1: 3 },
      reducedMotion: false,
    };
    fakeUi.callbacks = { onSelectLevel: () => {} };
    fakeUi.activeChapter = 1;
    fakeUi.elements = { 'level-grid': gridEl, 'map-progress': progressEl };

    fakeUi.renderLevelGrid();

    // 10 chapter pills with theme labels, progress, stars when > 0, biome accents, and locked state.
    const pills = gridEl.querySelectorAll('.chapter-tab');
    assert.equal(pills.length, CHAPTER_COUNT);
    assert.equal(pills[0].getAttribute('aria-pressed'), 'true');
    assert.ok(!pills[0].className.includes('locked'));
    assert.match(pills[0].querySelector('.chapter-tab-title').children[0].textContent, /1\. Sunny Steps/);
    assert.equal(pills[0].querySelector('.chapter-tab-meta').textContent, '1/20 · ★3');
    assert.ok(pills[0].querySelector('.chapter-tab-biome').style.background.includes('linear-gradient'));
    assert.equal(pills[0].scrolledWith.length, 1);
    assert.equal(pills[0].scrolledWith[0].behavior, 'smooth');

    // Chapters 2..10 have zero unlocked levels -> muted locked style + lock icon, still selectable.
    for (let i = 1; i < CHAPTER_COUNT; i++) {
      assert.ok(pills[i].className.includes('locked'), `chapter ${i + 1} is locked`);
      assert.equal(pills[i].disabled, false, `chapter ${i + 1} remains selectable`);
      assert.match(pills[i].querySelector('.chapter-tab-title').innerHTML, /#icon-lock/);
      // Name comes from visible text + .sr-only (WCAG 2.5.3, PR #69), not aria-label.
      assert.equal(pills[i].getAttribute('aria-label'), null);
      assert.match(pills[i].querySelector('.sr-only').textContent, /Locked/);
    }

    // On active chapter, jump-to-current button is hidden.
    assert.equal(gridEl.querySelector('.jump-current-button'), null);

    // Unlocked tiles preserve .level-button, .level-index, .level-stars and omit family/difficulty dots.
    const tiles = gridEl.querySelectorAll('.level-button');
    assert.equal(tiles.length, 20);
    const firstTile = tiles[0];
    assert.equal(firstTile.querySelector('.level-index').textContent, '01');
    assert.equal(firstTile.querySelector('.level-name').textContent, 'Sunny Start');
    assert.ok(firstTile.querySelector('.level-stars'));
    assert.ok(!firstTile.querySelector('.sr-only').textContent.includes('Difficulty'));
    // No 10-dot meter (<i> elements) or 8px family label on unlocked tiles.
    const allDescendants = [];
    const collect = (node) => {
      for (const c of node.children || []) { allDescendants.push(c); collect(c); }
    };
    collect(firstTile);
    assert.equal(allDescendants.filter((n) => n.tagName === 'I').length, 0);

    // Clicking locked chapter 7 previews it and reveals the jump-to-current button.
    pills[6].click();
    assert.equal(fakeUi.activeChapter, 7);
    const jumpBtn = gridEl.querySelector('.jump-current-button');
    assert.ok(jumpBtn, 'jump-to-current button appears on non-current chapter');
    assert.match(jumpBtn.innerHTML, /Next up #02/);

    // Reduced motion switches scrollIntoView behavior to 'auto'.
    fakeUi.store.reducedMotion = true;
    jumpBtn.click();
    assert.equal(fakeUi.activeChapter, 1);
    const currentTile = gridEl.querySelector('.level-button.current');
    assert.ok(currentTile.focused, 'Next up tile receives focus after jump');
    assert.equal(currentTile.scrolledWith[0].behavior, 'auto');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});
