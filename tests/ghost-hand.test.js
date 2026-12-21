import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import {
  findMechanicIntros, tutorialKind, pickSuggestion, createGhostMachine,
} from '../src/ui/features/ghost-hand-logic.js';
import { LEVELS } from '../src/levels/index.js';
import { createGame, linkKind } from '../src/core/simulation.js';

register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, context, next) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default "";', shortCircuit: true };
  return next(url, context);
}`));

const { createFeature: createGhostHand } = await import('../src/ui/features/ghost-hand.js');
const { createFeature: createReadLine } = await import('../src/ui/features/read-line.js');

test('mechanic intros come from level data and are the first of their kind', () => {
  const intros = findMechanicIntros(LEVELS);
  for (const name of ['bridge', 'tunnel', 'balloon']) assert.ok(Number.isInteger(intros[name]), name);
  assert.equal(tutorialKind(LEVELS[0], intros), 'basic');
  assert.equal(tutorialKind(LEVELS.find((l) => l.id === intros.tunnel), intros), 'tunnel');
  assert.equal(tutorialKind(LEVELS.find((l) => l.id === 10), intros), null);
  assert.equal(tutorialKind(null, intros), null);
  const earlier = LEVELS.filter((l) => l.id < intros.bridge && l.linkKinds && Object.values(l.linkKinds).includes('bridge'));
  assert.equal(earlier.length, 0);
});

test('suggestion is a legal, read-only, mechanic-accurate first move on levels 1-3 and every intro', () => {
  const intros = findMechanicIntros(LEVELS);
  const ids = new Set([1, 2, 3, intros.bridge, intros.tunnel, intros.balloon]);
  for (const level of LEVELS.filter((l) => ids.has(l.id))) {
    const game = createGame(level);
    const before = JSON.stringify(game.towers.map((t) => [t.id, t.owner, t.troops]));
    const kind = tutorialKind(level, intros);
    const move = pickSuggestion(game, kind);
    assert.ok(move, `level ${level.id} has a suggestion`);
    assert.equal(game.streams.length, 0);
    assert.equal(JSON.stringify(game.towers.map((t) => [t.id, t.owner, t.troops])), before);
    const from = game.towers.find((t) => t.id === move.from);
    const to = game.towers.find((t) => t.id === move.to);
    assert.equal(from.owner, 'player');
    assert.notEqual(to.owner, 'player');
    const adjacent = game.links.some((l) => (l.a === move.from && l.b === move.to) || (l.b === move.from && l.a === move.to));
    assert.ok(adjacent || from.special === 'balloon', `level ${level.id} move is reachable`);
    if (kind === 'bridge' || kind === 'tunnel') {
      assert.equal(linkKind(game, move.from, move.to), kind, `level ${level.id} intro demonstrates ${kind}`);
    } else if (kind === 'balloon') {
      assert.equal(from.special, 'balloon', `level ${level.id} intro launches from player balloon fort`);
      assert.equal(adjacent, false, `level ${level.id} intro sky-drops to a non-linked fort`);
      assert.equal(linkKind(game, move.from, move.to), 'air', `level ${level.id} intro uses air route`);
    }
  }
});

test('bridge/tunnel intros prefer a link of that kind when one is available (neutral and enemy fallback)', () => {
  const neutralGame = {
    towers: [
      { id: 'p', owner: 'player', troops: 30 },
      { id: 'a', owner: 'neutral', troops: 4 },
      { id: 'b', owner: 'neutral', troops: 9 },
    ],
    links: [{ a: 'p', b: 'a', kind: 'road' }, { a: 'p', b: 'b', kind: 'bridge' }],
    streams: [],
  };
  assert.deepEqual(pickSuggestion(neutralGame, 'basic'), { from: 'p', to: 'a' });
  assert.deepEqual(pickSuggestion(neutralGame, 'bridge'), { from: 'p', to: 'b' });

  const enemyGame = {
    towers: [
      { id: 'p', owner: 'player', troops: 24 },
      { id: 'q', owner: 'player', troops: 12 },
      { id: 'e1', owner: 'enemy', troops: 10 },
      { id: 'e2', owner: 'enemy2', troops: 14 },
    ],
    links: [
      { a: 'p', b: 'e1', kind: 'road' },
      { a: 'q', b: 'e1', kind: 'tunnel' },
      { a: 'p', b: 'e2', kind: 'bridge' },
    ],
    streams: [],
  };
  assert.deepEqual(pickSuggestion(enemyGame, 'basic'), { from: 'p', to: 'e1' });
  assert.deepEqual(pickSuggestion(enemyGame, 'tunnel'), { from: 'q', to: 'e1' });
  assert.deepEqual(pickSuggestion(enemyGame, 'bridge'), { from: 'p', to: 'e2' });

  assert.equal(pickSuggestion(null), null);
  assert.equal(pickSuggestion({ towers: [{ id: 'x', owner: 'neutral', troops: 1 }], links: [] }), null);
});

test('state machine: delay, hide on stream, return after idle, retire after two successes', () => {
  const m = createGhostMachine();
  m.start('basic'); m.begin();
  m.tick(1.9); assert.equal(m.visible, false);
  m.tick(0.2); assert.equal(m.visible, true);
  m.streamOpened(); assert.equal(m.visible, false);
  m.idle(7); assert.equal(m.visible, false);
  m.idle(8); assert.equal(m.visible, true);
  m.streamOpened();
  m.captured(); assert.equal(m.armed, true);
  m.idle(8); assert.equal(m.visible, true);
  m.captured(); assert.equal(m.armed, false); assert.equal(m.visible, false);
  m.idle(30); assert.equal(m.visible, false);
  m.start('basic'); assert.equal(m.armed, false, 'stays retired in the session');
  m.start('tunnel'); assert.equal(m.armed, true, 'other tutorial keys are independent');
  m.start(null); assert.equal(m.armed, false);
});

test('paused machine does not show', () => {
  const m = createGhostMachine();
  m.start('basic'); m.begin(); m.paused = true;
  m.tick(10); assert.equal(m.visible, false);
  m.paused = false; m.tick(2.1); assert.equal(m.visible, true);
});

function createMockDom() {
  const byId = new Map();
  const doc = {
    activeElement: null,
    head: null,
    body: null,
    createElement(tag) { return makeNode(tag); },
    getElementById(id) { return byId.get(id) || null; },
  };

  function makeClassList(node) {
    const set = new Set();
    return {
      add(...names) { for (const n of names) if (n) set.add(n); },
      remove(...names) { for (const n of names) set.delete(n); },
      toggle(name, force) {
        const on = force === undefined ? !set.has(name) : Boolean(force);
        if (on) set.add(name); else set.delete(name);
        return on;
      },
      contains(name) { return set.has(name); },
      _reset(str) {
        set.clear();
        for (const n of String(str || '').split(/\s+/)) if (n) set.add(n);
      },
      toString() { return [...set].join(' '); },
    };
  }

  function matchesSelector(node, selector) {
    if (selector.startsWith('.')) return node.classList.contains(selector.slice(1));
    return node.tagName === selector.toUpperCase();
  }

  function makeNode(tag) {
    const attrs = new Map();
    const listeners = new Map();
    let _innerHTML = '';
    const node = {
      tagName: tag.toUpperCase(),
      parentNode: null,
      children: [],
      hidden: false,
      textContent: '',
      style: { setProperty(k, v) { this[k] = v; } },
      classList: null,
      get className() { return this.classList.toString(); },
      set className(val) { this.classList._reset(val); },
      get innerHTML() { return _innerHTML; },
      set innerHTML(val) {
        _innerHTML = val;
        this.children = [];
        if (val.includes('<span></span>')) {
          this.appendChild(makeNode('span'));
        }
      },
      setAttribute(name, value) {
        attrs.set(name, String(value));
        if (name === 'id') byId.set(String(value), this);
      },
      getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      append(...nodes) { for (const n of nodes) this.appendChild(n); },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      },
      contains(target) {
        if (target === this) return true;
        return this.children.some((c) => c.contains(target));
      },
      querySelector(selector) {
        for (const child of this.children) {
          if (matchesSelector(child, selector)) return child;
          const nested = child.querySelector(selector);
          if (nested) return nested;
        }
        return null;
      },
      addEventListener(type, fn) { listeners.set(type, fn); },
      click() { listeners.get('click')?.(); },
      focus() { doc.activeElement = this; },
    };
    node.classList = makeClassList(node);
    return node;
  }

  doc.head = makeNode('head');
  doc.body = makeNode('body');
  const canvas = makeNode('canvas');
  canvas.setAttribute('id', 'game-canvas');
  doc.body.appendChild(canvas);
  const layer = makeNode('div');
  doc.body.appendChild(layer);
  return { doc, canvas, layer };
}

function hasAriaHiddenAncestor(node) {
  for (let cur = node; cur; cur = cur.parentNode) {
    if (cur.getAttribute('aria-hidden') === 'true') return true;
  }
  return false;
}

function isFocusableInTutorial(button, root) {
  if (!button || button.hidden) return false;
  if (!root.classList.contains('gh-on') || root.classList.contains('gh-off')) return false;
  for (let cur = button; cur; cur = cur.parentNode) {
    if (cur.hidden) return false;
  }
  return true;
}

test('tutorial caption and read-line button stay outside aria-hidden and unfocusable when hidden or off-screen', () => {
  const prevDoc = globalThis.document;
  const { doc, canvas, layer } = createMockDom();
  globalThis.document = doc;
  try {
    let fortsVisible = true;
    const spoken = [];
    const game = createGame(LEVELS[0]);
    const store = { readAloud: true };
    const ctx = {
      layer,
      levels: LEVELS,
      store,
      getGame: () => game,
      fortScreen: (id) => ({ x: id === game.towers[0].id ? 100 : 240, y: 180, visible: fortsVisible }),
      calmMotion: () => false,
      t: (key) => key,
      read: (text) => spoken.push(text),
    };

    const ghost = createGhostHand(ctx);
    const readLine = createReadLine(ctx);
    ghost.onEvent('levelStart', { level: LEVELS[0] });
    readLine.onEvent('levelStart');

    const root = layer.querySelector('.gh-root');
    const caption = layer.querySelector('.gh-caption');
    const button = layer.querySelector('.line-read-btn');
    assert.ok(root && caption && button, 'tutorial DOM nodes exist');

    // Decorative children are aria-hidden, but .gh-root, .gh-caption, and .line-read-btn are not.
    assert.equal(root.getAttribute('aria-hidden'), null);
    for (const sel of ['.gh-arrow', '.gh-ring-from', '.gh-ring-to', '.gh-hand-pos']) {
      assert.equal(root.querySelector(sel).getAttribute('aria-hidden'), 'true', `${sel} is decorative`);
    }
    assert.equal(hasAriaHiddenAncestor(caption), false, '.gh-caption has no aria-hidden="true" ancestor');
    assert.equal(hasAriaHiddenAncestor(button), false, '.line-read-btn has no aria-hidden="true" ancestor');

    // Before the tutorial appears (.gh-root inactive), caption is hidden and button is unfocusable.
    assert.equal(root.classList.contains('gh-on'), false);
    assert.equal(caption.hidden, true);
    assert.equal(isFocusableInTutorial(button, root), false);

    // Once visible, caption and read-aloud button become exposed and focusable.
    ghost.update(2.1);
    assert.equal(root.classList.contains('gh-on'), true);
    assert.equal(root.classList.contains('gh-off'), false);
    assert.equal(doc.body.classList.contains('gh-active'), true);
    assert.equal(caption.hidden, false);
    assert.equal(button.hidden, false);
    assert.equal(isFocusableInTutorial(button, root), true);

    // Focusing the button and scrolling a fort off-screen (.gh-off) hides caption and restores focus to #game-canvas.
    button.focus();
    assert.equal(doc.activeElement, button);
    fortsVisible = false;
    ghost.update(0.1);
    assert.equal(root.classList.contains('gh-off'), true);
    assert.equal(doc.body.classList.contains('gh-active'), false);
    assert.equal(caption.hidden, true);
    assert.equal(isFocusableInTutorial(button, root), false);
    assert.equal(doc.activeElement, canvas);

    // Scrolling forts back on-screen restores the caption and button.
    fortsVisible = true;
    ghost.update(0.1);
    assert.equal(root.classList.contains('gh-off'), false);
    assert.equal(caption.hidden, false);
    assert.equal(isFocusableInTutorial(button, root), true);

    // Hiding the tutorial (e.g. player opens a stream) hides caption and moves focus back to #game-canvas.
    button.focus();
    ghost.onEvent('stream', { owner: 'player', action: 'opened' });
    assert.equal(root.classList.contains('gh-on'), false);
    assert.equal(caption.hidden, true);
    assert.equal(isFocusableInTutorial(button, root), false);
    assert.equal(doc.activeElement, canvas);

    // Returning after idle with store.readAloud === false keeps the button hidden.
    store.readAloud = false;
    ghost.onEvent('idle', { seconds: 8 });
    readLine.onEvent('idle');
    ghost.update(0.1);
    assert.equal(caption.hidden, false);
    assert.equal(button.hidden, true);
    assert.equal(isFocusableInTutorial(button, root), false);

    ghost.dispose();
  } finally {
    globalThis.document = prevDoc;
  }
});

test('tutorial and coach-card CSS use visibility: hidden and shared yellow focus ring', () => {
  const ghostCss = readFileSync(new URL('../src/ui/features/ghost-hand.css', import.meta.url), 'utf8');
  const readLineSrc = readFileSync(new URL('../src/ui/features/read-line.js', import.meta.url), 'utf8');
  assert.match(ghostCss, /\.gh-root \{[^}]*visibility:\s*hidden;/);
  assert.match(ghostCss, /\.gh-root\.gh-on:not\(\.gh-off\) \{[^}]*visibility:\s*visible;/);
  assert.match(ghostCss, /\.gh-caption\[hidden\] \{ display: none; \}/);
  assert.match(ghostCss, /body\.gh-active \.coach-card \{[^}]*visibility:\s*hidden;/);
  assert.match(readLineSrc, /\.line-read-btn:focus-visible \{ outline: 4px solid var\(--yellow\); outline-offset: 3px; \}/);
});
