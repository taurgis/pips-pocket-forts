// Regression guards for left-handed HUD mirroring, shared top-center banner
// stacking, and short-landscape control separation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAN_CSS } from '../src/ui/features/plan-mode-css.js';
import { HINT_PAW_CSS } from '../src/ui/features/hint-paw-css.js';
import { GOALS_CSS } from '../src/ui/features/goals-css.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const styles = read('../src/styles.css');
const main = read('../src/main.js');

function parseRules(source) {
  const rules = [];
  const mediaStack = [];
  for (const rawLine of source.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^@media[^{]*\{$/.test(line)) { mediaStack.push(line.replace(/\{$/, '').trim()); continue; }
    if (line === '}') { mediaStack.pop(); continue; }
    const match = line.match(/^([^{}@]+)\{([^{}]*)\}\s*$/);
    if (match) rules.push({ media: [...mediaStack], selector: match[1].trim(), body: match[2] });
  }
  return rules;
}

function pxValues(body, prop) {
  const re = new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([0-9.]+)px`, 'g');
  return [...body.matchAll(re)].map((m) => parseFloat(m[1]));
}

function makeFakeElement(tag) {
  const classes = new Set();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    type: '',
    hidden: false,
    tabIndex: 0,
    textContent: '',
    innerHTML: '',
    dataset: {},
    style: {},
    children,
    parentNode: null,
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      toggle: (name, on) => (on === undefined ? (classes.has(name) ? classes.delete(name) : classes.add(name)) : (on ? classes.add(name) : classes.delete(name))),
      contains: (name) => classes.has(name),
    },
    set className(value) { classes.clear(); for (const c of String(value).split(/\s+/).filter(Boolean)) classes.add(c); },
    get className() { return [...classes].join(' '); },
    setAttribute(name, value) { if (name === 'class') this.className = value; },
    addEventListener() {},
    querySelector(sel) {
      if (sel === '.pip-think-count') return makeFakeElement('span');
      return null;
    },
    append(...nodes) {
      for (const node of nodes) {
        node.parentNode = this;
        children.push(node);
      }
    },
    appendChild(node) { this.append(node); return node; },
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    },
  };
  return el;
}

function withFakeDom(fn) {
  const prevDoc = globalThis.document;
  const stylesInjected = new Map();
  globalThis.document = {
    documentElement: { lang: '' },
    title: '',
    head: { appendChild: (node) => { if (node.id) stylesInjected.set(node.id, node); return node; } },
    getElementById: (id) => stylesInjected.get(id) || null,
    createElement: (tag) => makeFakeElement(tag),
    createElementNS: (_ns, tag) => makeFakeElement(tag),
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

test('left-handed layout mirrors .pip-think and .pip-goal-badge symmetrically', () => {
  assert.match(PLAN_CSS, /body\.layout-left \.pip-think\s*\{[^}]*left:\s*auto;[^}]*right:\s*max\(14px,\s*(?:env\(safe-area-inset-right\)|var\(--safe-right\))\)/);
  assert.match(GOALS_CSS, /body\.layout-left \.pip-goal-badge\s*\{[^}]*left:\s*auto;[^}]*right:\s*max\(10px,\s*(?:env\(safe-area-inset-right\)|var\(--safe-right\))\)/);
  assert.match(styles, /body\.layout-left \.pip-paw\s*\{[^}]*right:\s*auto;[^}]*left:\s*max\(14px,\s*(?:env\(safe-area-inset-left\)|var\(--safe-left\))\)/);
});

test('shared #hud-banner-stack wraps #toast and stacks all top-center banners cleanly', () => {
  assert.match(html, /<div id="hud-banner-stack" class="hud-banner-stack">\s*<div id="toast" class="toast is-hidden"/);
  assert.match(main, /bannerStack:\s*document\.getElementById\('hud-banner-stack'\)/);

  const rules = parseRules(styles);
  const stackBase = rules.find((r) => r.selector === '.hud-banner-stack' && r.media.length === 0);
  assert.ok(stackBase, '.hud-banner-stack base rule exists');
  assert.match(stackBase.body, /position:\s*fixed/);
  assert.match(stackBase.body, /display:\s*flex/);
  assert.match(stackBase.body, /flex-direction:\s*column/);
  assert.match(stackBase.body, /align-items:\s*center/);
  assert.match(stackBase.body, /gap:\s*8px/);
  assert.match(stackBase.body, /pointer-events:\s*none/);

  // Feature banners hidden outside gameplay, while #toast remains visible on menu/settings.
  const hideNonGame = rules.find((r) => r.selector === "body:not([data-screen='game']) .hud-banner-stack > :not(#toast)");
  assert.ok(hideNonGame, 'non-toast banners are hidden outside gameplay');
  assert.match(hideNonGame.body, /display:\s*none/);

  // #toast is a flex item (no longer position: fixed).
  const toastBase = rules.find((r) => r.selector === '.toast' && r.media.length === 0);
  assert.ok(toastBase, '.toast base rule exists');
  assert.ok(!/position:\s*fixed/.test(toastBase.body), '.toast is no longer position: fixed');

  // All three feature banners collapse with display: none when inactive and use flex layout.
  for (const [name, css, selector, activeDisplay] of [
    ['hint-paw', HINT_PAW_CSS, '.pip-paw-line', 'block'],
    ['plan-mode', PLAN_CSS, '.pip-think-banner', 'block'],
    ['goals', GOALS_CSS, '.pip-goal-card', 'flex'],
  ]) {
    const fRules = parseRules(css);
    const base = fRules.find((r) => r.selector === selector && r.media.length === 0);
    const active = fRules.find((r) => r.selector === `${selector}.is-on` && r.media.length === 0);
    assert.ok(base, `${name} ${selector} base rule exists`);
    assert.match(base.body, /display:\s*none/, `${name} ${selector} collapses when inactive`);
    assert.ok(!/position:\s*(fixed|absolute)/.test(base.body), `${name} ${selector} is not fixed/absolute`);
    assert.ok(active, `${name} ${selector}.is-on rule exists`);
    assert.match(active.body, new RegExp(`display:\\s*${activeDisplay}`), `${name} ${selector}.is-on displays as ${activeDisplay}`);
  }

  // .pip-goal-card.is-on remains clickable.
  const goalActive = parseRules(GOALS_CSS).find((r) => r.selector === '.pip-goal-card.is-on');
  assert.match(goalActive.body, /pointer-events:\s*auto/);
});

test('feature banners mount into ctx.bannerStack when provided and fall back to ctx.layer', async () => {
  const { createFeature: createHintPaw } = await import('../src/ui/features/hint-paw.js');
  const { createFeature: createPlanMode } = await import('../src/ui/features/plan-mode.js');
  const { createFeature: createGoals } = await import('../src/ui/features/goals.js');

  const baseCtx = () => ({
    getGame: () => null,
    getLevel: () => null,
    fortScreen: () => ({ x: 0, y: 0, visible: false }),
    layer: makeFakeElement('div'),
    bannerStack: makeFakeElement('div'),
    store: {},
    save: () => {},
    t: (k) => k,
    calmMotion: () => false,
    audio: {},
    plan: { setFrozen: () => {}, setIntercept: () => {} },
  });

  withFakeDom(() => {
    for (const [factory, bannerClass] of [
      [createHintPaw, 'pip-paw-line'],
      [createPlanMode, 'pip-think-banner'],
      [createGoals, 'pip-goal-card'],
    ]) {
      const ctx = baseCtx();
      const feat = factory(ctx);
      assert.ok(ctx.bannerStack.children.some((c) => c.classList.contains(bannerClass)), `${bannerClass} mounts in bannerStack`);
      assert.ok(!ctx.layer.children.some((c) => c.classList.contains(bannerClass)), `${bannerClass} not in layer when bannerStack exists`);
      feat.dispose();
      assert.equal(ctx.bannerStack.children.length, 0, `${bannerClass} cleaned up on dispose`);

      const fallbackCtx = baseCtx();
      fallbackCtx.bannerStack = null;
      const fallbackFeat = factory(fallbackCtx);
      assert.ok(fallbackCtx.layer.children.some((c) => c.classList.contains(bannerClass)), `${bannerClass} falls back to layer`);
      fallbackFeat.dispose();
    }
  });
});

test('short landscape viewports separate side controls and keep all targets >= 44px', () => {
  const landscapeQuery = '@media (max-height: 520px) and (orientation: landscape)';

  const styleRules = parseRules(styles);
  const camLandscape = styleRules.find((r) => r.selector === '#camera-controls' && r.media.includes(landscapeQuery));
  assert.ok(camLandscape, '#camera-controls has short-landscape rule');
  assert.match(camLandscape.body, /top:\s*calc\(72px \+ (?:env\(safe-area-inset-top\)|var\(--safe-top\))\)/);
  assert.match(camLandscape.body, /transform:\s*none/);

  const stackLandscape = styleRules.find((r) => r.selector === '.hud-banner-stack' && r.media.includes(landscapeQuery));
  assert.ok(stackLandscape, '.hud-banner-stack has short-landscape rule');
  assert.match(stackLandscape.body, /top:\s*calc\(104px \+ (?:env\(safe-area-inset-top\)|var\(--safe-top\))\)/);

  const pawLandscape = parseRules(HINT_PAW_CSS).find((r) => r.selector === '.pip-paw' && r.media.includes(landscapeQuery));
  assert.ok(pawLandscape, '.pip-paw has short-landscape rule');
  assert.match(pawLandscape.body, /bottom:\s*calc\(74px \+ (?:env\(safe-area-inset-bottom\)|var\(--safe-bottom\))\)/);

  const thinkLandscape = parseRules(PLAN_CSS).find((r) => r.selector === '.pip-think' && r.media.includes(landscapeQuery));
  assert.ok(thinkLandscape, '.pip-think has short-landscape rule');
  assert.match(thinkLandscape.body, /bottom:\s*calc\(74px \+ (?:env\(safe-area-inset-bottom\)|var\(--safe-bottom\))\)/);

  const goalLandscape = parseRules(GOALS_CSS).find((r) => r.selector === '.pip-goal-badge' && r.media.includes(landscapeQuery));
  assert.ok(goalLandscape, '.pip-goal-badge has short-landscape rule');
  assert.match(goalLandscape.body, /top:\s*calc\(64px \+ (?:env\(safe-area-inset-top\)|var\(--safe-top\))\)/);

  // Check every size declaration on feature buttons stays >= 44px across all media queries.
  for (const [css, selector] of [
    [HINT_PAW_CSS, '.pip-paw'],
    [PLAN_CSS, '.pip-think'],
    [GOALS_CSS, '.pip-goal-badge'],
  ]) {
    const sizedRules = parseRules(css).filter((r) => r.selector === selector);
    const sizes = sizedRules.flatMap((r) => ['width', 'height', 'min-width', 'min-height'].flatMap((prop) => pxValues(r.body, prop).map((px) => ({ px, prop, media: r.media }))));
    assert.ok(sizes.length > 0, `${selector} has sized rules`);
    for (const { px, prop, media } of sizes) {
      assert.ok(px >= 44, `${selector} ${prop} is ${px}px (>= 44 required)${media.length ? ` in ${media.join(' / ')}` : ''}`);
    }
  }
});

test('the challenge clock stands under the island card on the narrowest phones', () => {
  // At 320 wide the two team chips stack and the card ends about 125px down.
  const rule = parseRules(GOALS_CSS).find((r) => r.selector === '.pip-goal-badge' && r.media.some((m) => m.includes('max-width: 340px')));
  assert.ok(rule, '.pip-goal-badge has a narrow-phone rule');
  assert.ok(Number(rule.body.match(/top:\s*calc\((\d+)px/)[1]) >= 128);
});
