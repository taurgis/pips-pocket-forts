// Guards for the island map: a journey with an island for every ten levels, a bridge
// as far as the child has come, and the ten islands behind each stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CHAPTER_COUNT, CHAPTER_SIZE, chapterOf, LEVELS } from '../src/levels/index.js';
import { biomeForLevel } from '../src/render/biomes/biome-variants.js';
import { islandSketch } from '../src/ui/map/island-sketch.js';
import { ISLANDS, LANDS } from '../src/ui/map/lands.js';

function createFakeElement(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    innerHTML: '',
    disabled: false,
    isConnected: true,
    parentElement: null,
    style: {},
    dataset: {},
    attributes: {},
    children: [],
    listeners: {},
    scrolledWith: [],
    focused: false,
    classList: {
      toggle(name, force) {
        const set = new Set(el.className.split(/\s+/).filter(Boolean));
        const next = force === undefined ? !set.has(name) : Boolean(force);
        if (next) set.add(name);
        else set.delete(name);
        el.className = [...set].join(' ');
        return next;
      },
      contains(name) {
        return el.className.split(/\s+/).includes(name);
      },
    },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] ?? null; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); },
    append(...nodes) {
      for (const node of nodes) {
        if (node && typeof node === 'object') node.parentElement = this;
        this.children.push(node);
      }
    },
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    },
    insertAdjacentHTML(_pos, html) { this.innerHTML += html; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      if (!this.listeners[type]) return;
      this.listeners[type] = this.listeners[type].filter((f) => f !== fn);
    },
    click() {
      const event = { target: this };
      let cur = this;
      while (cur) {
        for (const fn of cur.listeners.click || []) fn(event);
        cur = cur.parentElement;
      }
    },
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches && cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    scrollIntoView(opts) { this.scrolledWith.push(opts); },
    focus() { this.focused = true; },
    matches(selector) {
      const attrMatch = selector.match(/^\[([^=\]]+)="([^"]*)"\]$/);
      if (attrMatch) return this.getAttribute(attrMatch[1]) === attrMatch[2];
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

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/ui/map/map.css');

test('every ten levels have an island of their own, in the land of their chapter, with a picture', () => {
  assert.equal(LANDS.length, CHAPTER_COUNT);
  assert.equal(new Set(LANDS).size, CHAPTER_COUNT, 'no two chapters look alike');
  assert.equal(ISLANDS.length, LEVELS.length / 10);
  const places = read('../src/ui/map/places/places.css');
  ISLANDS.forEach((id, i) => {
    assert.ok(id > i * 10 && id <= (i + 1) * 10, `island ${id} is one of ${i * 10 + 1}-${(i + 1) * 10}`);
    assert.equal(biomeForLevel(LEVELS[id - 1]).id, LANDS[chapterOf(id) - 1], `island ${id} fits its land`);
    assert.ok(places.includes(`.walk-is--island-${id} {`));
    assert.ok(existsSync(new URL(`../src/ui/map/places/island-${id}.webp`, import.meta.url)));
  });
  for (const land of LANDS) assert.ok(places.includes(`.walk-at--${land}::before`));
});

test('the pictures are kept offline', () => {
  assert.match(read('../vite.config.js'), /globPatterns: \['[^']*\bwebp\b/);
});

test('the drawing on a tile holds every fort, and all are Pip’s once the island is won', () => {
  for (const level of LEVELS) {
    const drawing = islandSketch(level, { done: true });
    assert.equal(drawing.split('<circle').length - 1, level.towers.length, `level ${level.id}`);
    assert.equal(drawing.split('fill="#19b8d0"/>').length - 1, level.towers.length, `level ${level.id}`);
    assert.doesNotMatch(drawing, /NaN|undefined/, `level ${level.id}`);
  }
  assert.match(islandSketch(LEVELS[0]), /#ff6f61/, 'a rival fort before that');
});

test('tiles are large enough for a small finger, and calm motion stops the scrolling', () => {
  assert.match(css.slice(css.indexOf('@media (max-width: 700px)')), /\.level-button \{[^}]*min-height:\s*116px;/);
  assert.match(read('../src/styles.css'), /body\.calm-motion \*[^{]*\{[^}]*scroll-behavior:\s*auto\s*!important;/);
});

/** The map on a fake page. */
async function mapOf(store, onLevel = () => {}) {
  const { ensureLocale, setLocale } = await import('../src/ui/i18n.js');
  await ensureLocale('en');
  setLocale('en');
  const { createIslandMap } = await import('../src/ui/map/island-map.js');
  const [field, title] = [createFakeElement('div'), createFakeElement('h2')];
  const closers = [];
  const map = createIslandMap({
    field, title, store, onLevel,
    onPart: (close) => { closers.push(close); return () => closers.pop(); },
  });
  map.show();
  return { map, field, title, closers };
}

const words = (node) => [node.textContent, ...node.children.map(words)].join('');

test('the journey: stops as far as the child is, a bridge up to there, and nothing that says what is missing', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' }, title: '', createElement: createFakeElement };
  try {
    const beaten = Array.from({ length: 24 }, (_, i) => i + 1);
    const played = [];
    const { map, field, title, closers } = await mapOf(
      { unlocked: 25, beaten, stars: Object.fromEntries(beaten.map((id) => [id, 2])) }, (index) => played.push(index),
    );
    assert.equal(field.querySelectorAll('.map-chapter').length, CHAPTER_COUNT);
    const stops = field.querySelectorAll('.map-stop');
    assert.deepEqual(stops.map((node) => node.querySelector('.map-range').textContent), ['1–10', '11–20', '21–30']);
    assert.deepEqual(stops.map((node) => node.className), ['map-stop is-done', 'map-stop is-done', 'map-stop is-here']);
    assert.equal(field.querySelectorAll('.map-ahead').length, ISLANDS.length - 3);
    assert.equal(field.querySelectorAll('.map-name').length, 2, 'only the lands where the child has been have a name');
    const bridges = field.querySelectorAll('.map-bridge');
    assert.equal(bridges.length, ISLANDS.length);
    assert.equal(bridges.filter((node) => node.innerHTML.includes('map-planks')).length, 3);
    assert.equal(field.querySelectorAll('.map-pip').length, 1);
    // The name starts with what is on screen (WCAG 2.5.3) and says the rest in words.
    assert.equal(stops[0].getAttribute('aria-label'), null);
    assert.equal(words(stops[0]), '1–10 — Sunny Steps — 20 stars — Completed');
    assert.equal(stops[2].scrolledWith.length, 1, 'it opens where the child is');

    stops[2].click();
    assert.equal(title.textContent, 'Brave Trails');
    const tiles = field.querySelectorAll('.level-button');
    assert.equal(tiles.length, 10);
    assert.deepEqual(tiles.map((tile) => tile.disabled), [21, 22, 23, 24, 25, 26, 27, 28, 29, 30].map((id) => id > 25));
    assert.match(tiles[4].className, /current/);
    assert.equal(tiles[0].querySelector('.level-index').textContent, '21');
    assert.match(tiles[0].querySelector('.sr-only').textContent, /Completed — 2 stars/);
    assert.match(tiles[9].querySelector('.sr-only').textContent, /29/);
    assert.ok(tiles.every((tile) => tile.getAttribute('aria-label') === null));
    tiles[4].click();
    assert.deepEqual(played, [24]);

    // The way back is one step: from the ten islands to the journey, then off the map.
    assert.equal(map.back(), true);
    assert.equal(closers.length, 0);
    assert.equal(title.textContent, 'Choose an island');
    assert.ok(field.querySelectorAll('.map-stop')[2].focused);
    assert.equal(map.back(), false);

    // The device's own back button does the same.
    field.querySelectorAll('.map-stop')[0].click();
    closers[0]();
    assert.equal(field.querySelectorAll('.map-stop').length, 3);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('from the first island to the last, the journey stands', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = { documentElement: { lang: 'en', dir: 'ltr' }, title: '', createElement: createFakeElement };
  try {
    const first = await mapOf({ unlocked: 1, beaten: [], stars: {} });
    assert.equal(first.field.querySelectorAll('.map-stop').length, 1);
    const all = LEVELS.map(({ id }) => id);
    const last = await mapOf({ unlocked: LEVELS.length, beaten: all, stars: {} });
    assert.equal(last.field.querySelectorAll('.map-stop').length, ISLANDS.length);
    assert.equal(last.field.querySelectorAll('.map-ahead').length, 0);
    assert.equal(CHAPTER_SIZE % 10, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});
