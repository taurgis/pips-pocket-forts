import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

// Feature modules import their own .css (bundled by Vite); stub it for node.
register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, context, next) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default "";', shortCircuit: true };
  return next(url, context);
}`));

function makeEl(tag) {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    hidden: false,
    disabled: false,
    tabIndex: 0,
    title: '',
    type: '',
    textContent: '',
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(val) {
      this._innerHTML = String(val);
      this.children = [];
      for (const match of this._innerHTML.matchAll(/<span(?:\s+class="([^"]*)")?[^>]*><\/span>/g)) {
        const span = makeEl('span');
        if (match[1]) span.className = match[1];
        span.parentElement = el;
        this.children.push(span);
      }
    },
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; },
    },
    dataset: {},
    children: [],
    parentElement: null,
    get isConnected() { return this.parentElement !== null; },
    classList: {
      add(...names) { for (const n of names) classes.add(n); },
      remove(...names) { for (const n of names) classes.delete(n); },
      contains(n) { return classes.has(n); },
      toggle(n, force) {
        if (force === undefined) {
          if (classes.has(n)) { classes.delete(n); return false; }
          classes.add(n);
          return true;
        }
        if (force) classes.add(n); else classes.delete(n);
        return Boolean(force);
      },
    },
    set className(val) {
      classes.clear();
      for (const part of String(val).split(/\s+/).filter(Boolean)) classes.add(part);
    },
    get className() { return [...classes].join(' '); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        n.parentElement = el;
        el.children.push(n);
      }
    },
    appendChild(n) { el.append(n); return n; },
    insertBefore(n) { el.append(n); return n; },
    insertAdjacentElement(_pos, n) { el.append(n); return n; },
    remove() {
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    click() {
      for (const fn of listeners.get('click') || []) fn({ target: el });
    },
    focus() {},
    querySelector(sel) {
      if (sel === 'span') return el.children.find((c) => c.tagName === 'SPAN') || null;
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        const walk = (node) => {
          for (const child of node.children || []) {
            if (child.classList?.contains(cls)) return child;
            const nested = walk(child);
            if (nested) return nested;
          }
          return null;
        };
        return walk(el);
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        const walk = (node) => {
          for (const child of node.children || []) {
            if (child.classList?.contains(cls)) out.push(child);
            walk(child);
          }
        };
        walk(el);
      }
      return out;
    },
  };
  return el;
}

const body = makeEl('body');
const head = makeEl('head');
const byId = new Map();
globalThis.document = {
  documentElement: { lang: 'nl', dir: 'ltr' },
  title: '',
  head,
  body,
  activeElement: null,
  createElement: (tag) => makeEl(tag),
  createElementNS: (_ns, tag) => makeEl(tag),
  getElementById: (id) => byId.get(id) || null,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
  removeEventListener() {},
};
globalThis.window = {
  innerWidth: 1024,
  innerHeight: 768,
  addEventListener() {},
  removeEventListener() {},
};

const { EVENTS } = await import('../src/ui/features/index.js');
const { LEVELS } = await import('../src/levels/index.js');
const { createGame } = await import('../src/core/simulation.js');
const { assignGoal } = await import('../src/core/goals.js');
const { setLocale, t } = await import('../src/ui/i18n.js');
const { createFeature: createHintPaw } = await import('../src/ui/features/hint-paw.js');
const { createFeature: createIncoming } = await import('../src/ui/features/incoming.js');
const { createFeature: createPlanMode } = await import('../src/ui/features/plan-mode.js');
const { createFeature: createGoals } = await import('../src/ui/features/goals.js');
const { createFeature: createReadLine } = await import('../src/ui/features/read-line.js');
const { createFeature: createGhostHand } = await import('../src/ui/features/ghost-hand.js');

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('feature hub defines locale event and main.js emits it from onLocale', () => {
  assert.ok(EVENTS.includes('locale'));
  const main = read('../src/main.js');
  assert.match(main, /features\.emit\('locale', \{ locale: store\.locale \}\)/);
  assert.doesNotMatch(main, /pip:locale/);
});

test('daily.js and album.js use feature hub locale event without document click/locale workarounds', () => {
  for (const file of ['../src/ui/features/daily.js', '../src/ui/features/album.js']) {
    const src = read(file);
    assert.match(src, /name === 'locale'/);
    assert.doesNotMatch(src, /pip:locale/);
    assert.doesNotMatch(src, /\[data-locale\]/);
  }
});

test('index.html binds data-i18n and data-i18n-aria to brand tagline and landmarks', () => {
  const html = read('../index.html');
  assert.match(html, /id="scene-wrap"[^>]*data-i18n-aria="board\.region"/);
  assert.match(html, /id="game-canvas"[^>]*data-i18n-aria="board\.canvas"/);
  assert.match(html, /id="menu"[^>]*data-i18n-aria="pause\.menu"/);
  assert.match(html, /<span data-i18n="app\.withPip">/);
  assert.match(html, /id="level-select"[^>]*data-i18n-aria="menu\.map"/);
});

test('src/ui/ui.js has no hardcoded PWA labels and refreshes active level and sound invite', () => {
  const ui = read('../src/ui/ui.js');
  assert.doesNotMatch(ui, />PWA</);
  assert.match(ui, /t\('installGuide\.kicker'\)/);
  assert.match(ui, /t\('grownups\.installApp'\)/);
  assert.match(ui, /this\.activeLevel = level \|\| null/);
  assert.match(ui, /this\.setLevel\(this\.activeLevel\)/);
  assert.match(ui, /t\('soundInvite\.text'\)/);
});

test('in-battle features update labels live on locale event without resetting state', () => {
  setLocale('nl');
  const layer = makeEl('div');
  const mockLevel = LEVELS[0];
  const mockGame = createGame(mockLevel);
  const playerTower = mockGame.towers.find((tower) => tower.owner === 'player');
  let frozen = false;
  const ctx = {
    layer,
    t,
    store: { readAloud: true, unlocked: 1, medals: {} },
    levels: [mockLevel],
    calmMotion: () => false,
    getGame: () => mockGame,
    getLevel: () => mockLevel,
    fortScreen: () => ({ x: 100, y: 100, visible: true }),
    audio: {},
    plan: {
      setFrozen: (on) => { frozen = on; },
      setIntercept: () => {},
    },
  };

  const paw = createHintPaw(ctx);
  const incoming = createIncoming(ctx);
  const plan = createPlanMode(ctx);
  const goals = createGoals(ctx);
  const ghost = createGhostHand(ctx);
  const readLine = createReadLine(ctx);

  // Trigger active states
  paw.onEvent('levelStart', { level: mockLevel, game: mockGame });
  const pawBtn = layer.querySelector('.pip-paw');
  assert.equal(pawBtn.getAttribute('aria-label'), t('features.hintPaw.label'));

  incoming.onEvent('levelStart', { level: mockLevel, game: mockGame });
  incoming.onEvent('aiIntent', { phase: 'gathering', owner: 'enemy', target: playerTower.id, sources: ['e1'], strength: 10, delay: 1.5 });
  incoming.update(0.4);
  const sense = layer.querySelector('.pip-sense');
  assert.equal(sense.textContent, t('features.incoming.sense'));

  plan.onEvent('levelStart', { level: mockLevel, game: mockGame });
  const thinkBtn = layer.querySelector('.pip-think');
  thinkBtn.click(); // enter plan mode
  assert.equal(frozen, true);
  const thinkBanner = layer.querySelector('.pip-think-banner');
  assert.equal(thinkBanner.textContent, t('features.plan.banner'));

  const goalLevel = LEVELS.find((l) => assignGoal(l));
  goals.onEvent('levelStart', { level: goalLevel, game: mockGame });
  const goalBadge = layer.querySelector('.pip-goal-badge');
  const nlGoalLabel = goalBadge.getAttribute('aria-label');
  assert.ok(nlGoalLabel && nlGoalLabel.startsWith(t('features.goals.title')));

  ghost.onEvent('levelStart', { level: mockLevel, game: mockGame });
  ghost.update(10);
  const ghostCaption = layer.querySelector('.gh-caption').querySelector('span');
  const nlGhostText = ghostCaption.textContent;
  assert.ok(nlGhostText.length > 0);
  readLine.onEvent('levelStart', { level: mockLevel, game: mockGame });
  const readBtn = layer.querySelector('.line-read-btn');
  assert.equal(readBtn.getAttribute('aria-label'), t('menu.read'));

  // Switch locale live to French
  setLocale('fr');
  for (const feat of [paw, incoming, plan, goals, ghost, readLine]) {
    feat.onEvent('locale', { locale: 'fr' });
  }

  assert.equal(pawBtn.getAttribute('aria-label'), t('features.hintPaw.label'));
  assert.equal(layer.querySelector('.pip-incoming').getAttribute('aria-label'), t('features.incoming.bubble'));
  assert.equal(sense.textContent, t('features.incoming.sense'));
  assert.equal(frozen, true, 'plan mode stays frozen across locale switch');
  assert.equal(thinkBtn.getAttribute('aria-label'), t('features.plan.resume'));
  assert.equal(thinkBanner.textContent, t('features.plan.banner'));
  assert.notEqual(goalBadge.getAttribute('aria-label'), nlGoalLabel);
  assert.ok(goalBadge.getAttribute('aria-label').startsWith(t('features.goals.title')));
  assert.notEqual(ghostCaption.textContent, nlGhostText);
  assert.equal(ghostCaption.textContent, t('features.ghostHand.drag'));
  assert.equal(readBtn.getAttribute('aria-label'), t('menu.read'));

  for (const feat of [paw, incoming, plan, goals, ghost]) feat.dispose?.();
  setLocale('nl');
});
