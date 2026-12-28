// UI target-size guards (audit H5/R7, child-ux.md §1): interactive targets must
// meet the tiered 44/64/88px guidelines. Parses src/styles.css directly so a
// regression below the WCAG 2.5.5 44px floor — in ANY media query, including
// the small-phone and landscape concessions — fails the suite. Rendered sizes
// are additionally verified in a real browser at 1280px and 390px.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { GOALS_CSS } from '../src/ui/features/goals-css.js';
import { HINT_PAW_CSS } from '../src/ui/features/hint-paw-css.js';
import { PLAN_CSS } from '../src/ui/features/plan-mode-css.js';
import { EMOTES_CSS } from '../src/ui/features/emotes-css.js';
import { INCOMING_CSS } from '../src/ui/features/incoming-css.js';
import { READ_LINE_CSS } from '../src/ui/features/read-line.js';

const css = ['../src/styles.css', '../src/ui/map/map.css'].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');

// Minimal line-based parser: this stylesheet writes one rule per line and
// wraps media queries in blocks closed by a lone `}` line.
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

const rules = parseRules(css);

function rulesFor(selector) {
  return rules.filter((rule) => rule.selector.split(',').map((s) => s.trim()).includes(selector));
}

function pxValues(body, prop) {
  const re = new RegExp(`${prop}\\s*:\\s*([0-9.]+)px`, 'g');
  return [...body.matchAll(re)].map((m) => parseFloat(m[1]));
}

// Every size declaration for a selector across every media query.
function allSizes(selector, props = ['width', 'height', 'min-width', 'min-height']) {
  return rulesFor(selector).flatMap((rule) => props.flatMap((prop) => pxValues(rule.body, prop).map((px) => ({ px, prop, media: rule.media }))));
}

const INTERACTIVE = [
  '.lang-entry--bar', '.lang-entry--card', '.lang-tile', '.icon-button', '.hud-button', '.camera-button',
  '.primary-button', '.secondary-button', '.segmented button', '.modal-close',
  '.map-card', '.level-button', '#play-button', '.topbar-actions .icon-button',
  '.coach-card .icon-button', '.gate-key', '.camera-toggle', '.switch',
];

test('no interactive target drops below the 44px WCAG 2.5.5 floor in any media query', () => {
  for (const selector of INTERACTIVE) {
    const sizes = allSizes(selector);
    assert.ok(sizes.length > 0, `${selector} has at least one sized rule`);
    for (const { px, prop, media } of sizes) {
      assert.ok(px >= 44, `${selector} ${prop} is ${px}px (>= 44 required)${media.length ? ` in ${media.join(' / ')}` : ''}`);
    }
  }
});

test('an island on the map is at least 88px on every screen, and its sign can be read', () => {
  const isles = allSizes('.map-way', ['--isle']);
  assert.ok(isles.length >= 3, 'phone, small phone and tablet');
  for (const { px, media } of isles) assert.ok(px * 0.76 >= 88, `--isle ${px}px${media.length ? ` in ${media.join(' / ')}` : ''}`);
  assert.match(rulesFor('.map-stop')[0].body, /width: var\(--isle\); height: calc\(var\(--isle\) \* \.76\)/);
  for (const selector of ['.map-sign', '.map-name', '.map-part-range']) {
    for (const { px } of allSizes(selector, ['font-size'])) assert.ok(px >= 16, `${selector} ${px}px`);
  }
});

test('language picker: entry buttons and endonym tiles meet the 44/64px tiers on desktop and mobile', () => {
  const bar = rulesFor('.lang-entry--bar').find((rule) => rule.media.length === 0);
  assert.ok(bar && pxValues(bar.body, 'height').every((px) => px >= 44), 'top-bar entry height >= 44');
  const card = rulesFor('.lang-entry--card').find((rule) => rule.media.length === 0);
  assert.ok(card && pxValues(card.body, 'min-height').every((px) => px >= 44), 'settings entry min-height >= 44');
  const tiles = allSizes('.lang-tile', ['min-height']);
  assert.ok(tiles.length >= 2, 'tile sizes on desktop and mobile');
  for (const { px, media } of tiles) assert.ok(px >= 64, `language tile min-height ${px}px >= 64 (child tier)${media.length ? ` in ${media.join(' / ')}` : ''}`);
});

test('the primary play action meets the 88px guideline on desktop and mobile portrait', () => {
  const base = rulesFor('#play-button').find((rule) => rule.media.length === 0);
  assert.ok(base, 'base #play-button rule exists');
  assert.ok(pxValues(base.body, 'min-height').every((px) => px >= 88), 'desktop #play-button min-height >= 88');
  const mobile = rulesFor('#play-button').find((rule) => rule.media.some((m) => m.includes('max-width: 700px')));
  assert.ok(mobile, 'mobile #play-button rule exists');
  assert.ok(pxValues(mobile.body, 'min-height').every((px) => px >= 88), 'mobile portrait #play-button min-height >= 88');
});

test('menu top-bar icon buttons (including background pause) stay >= 44px across breakpoints', () => {
  const topbarSizes = allSizes('.topbar-actions .icon-button');
  assert.ok(topbarSizes.length >= 2, '.topbar-actions .icon-button has explicit responsive sizing');
  for (const { px, prop, media } of topbarSizes) {
    assert.ok(px >= 44, `.topbar-actions .icon-button ${prop} is ${px}px (>= 44 required)${media.length ? ` in ${media.join(' / ')}` : ''}`);
  }
});

test('standard buttons meet the 64px tier on desktop', () => {
  for (const selector of ['.primary-button', '.secondary-button']) {
    const base = rulesFor(selector).find((rule) => rule.media.length === 0);
    assert.ok(base, `base ${selector} rule exists`);
    assert.ok(pxValues(base.body, 'min-height').every((px) => px >= 64), `${selector} desktop min-height >= 64`);
  }
  // The standalone `.hud-button` rule (not the shared `.icon-button, .hud-button`
  // rule) wins the cascade for HUD buttons, so assert that exact rule.
  const hud = rules.find((rule) => rule.selector === '.hud-button' && rule.media.length === 0);
  assert.ok(hud, 'base .hud-button rule exists');
  assert.ok(pxValues(hud.body, 'width').every((px) => px >= 64), 'desktop .hud-button width >= 64');
});

test('all :hover rules are guarded by @media (hover: hover) and (pointer: fine)', () => {
  const hoverRules = rules.filter((rule) => rule.selector.includes(':hover'));
  assert.ok(hoverRules.length >= 7, `expected at least 7 :hover rules, found ${hoverRules.length}`);
  for (const rule of hoverRules) {
    assert.ok(
      rule.media.some((m) => m.includes('hover: hover') && m.includes('pointer: fine')),
      `${rule.selector} must be inside @media (hover: hover) and (pointer: fine)`,
    );
  }
});

test('buttons and non-button HUD/menu chrome guard selection and iOS callouts while grown-up text stays selectable', () => {
  const hasProps = (selector, props) => rulesFor(selector).some((rule) => props.every((prop) => rule.body.includes(prop)));
  const touchGuards = ['-webkit-user-select: none', 'user-select: none', '-webkit-touch-callout: none'];
  for (const selector of ['button', '.menu', '.game-hud', '.game-bottom', '#camera-controls']) {
    assert.ok(hasProps(selector, touchGuards), `${selector} must disable user-select and -webkit-touch-callout`);
  }
  for (const selector of ['.save-text', '.licence-text']) {
    const matched = rulesFor(selector);
    assert.ok(matched.length > 0, `${selector} rule exists`);
    assert.ok(matched.every((rule) => !rule.body.includes('user-select: none')), `${selector} must remain selectable`);
  }
});

test('read-line feature CSS keeps .line-read and .line-read-btn at least 44px', () => {
  const featureRules = parseRules(READ_LINE_CSS);
  const props = ['width', 'height', 'min-width', 'min-height'];
  for (const selector of ['.line-read', '.line-read-btn']) {
    const matched = featureRules.filter((rule) => rule.selector.split(',').map((s) => s.trim()).includes(selector));
    const sizes = matched.flatMap((rule) => props.flatMap((prop) => pxValues(rule.body, prop).map((px) => ({ px, prop }))));
    assert.ok(sizes.length > 0, `${selector} has at least one sized rule in read-line.js`);
    for (const { px, prop } of sizes) {
      assert.ok(px >= 44, `${selector} ${prop} is ${px}px (>= 44 required)`);
    }
  }
});

test('mobile control groups keep gap values of at least 8px', () => {
  for (const selector of ['.topbar-actions', '.hud-group', '#camera-controls']) {
    const gaps = rulesFor(selector).flatMap((rule) => pxValues(rule.body, 'gap').map((px) => ({ px, media: rule.media })));
    assert.ok(gaps.length > 0, `${selector} declares at least one gap rule`);
    for (const { px, media } of gaps) {
      assert.ok(px >= 8, `${selector} gap is ${px}px (>= 8 required)${media.length ? ` in ${media.join(' / ')}` : ''}`);
    }
  }
});

// General CSS block parser supporting both single-line and multi-line rules
// (with nested @media blocks) for feature stylesheets and JS-embedded CSS.
function parseAnyCssRules(source) {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const mediaStack = [];
  let i = 0;
  while (i < clean.length) {
    while (i < clean.length && /\s/.test(clean[i])) i++;
    if (i >= clean.length) break;
    if (clean[i] === '}') { mediaStack.pop(); i++; continue; }
    const open = clean.indexOf('{', i);
    if (open === -1) break;
    const header = clean.slice(i, open).trim();
    if (/^@media\b/i.test(header)) {
      mediaStack.push(header);
      i = open + 1;
      continue;
    }
    if (/^@keyframes\b/i.test(header)) {
      let depth = 1;
      i = open + 1;
      while (i < clean.length && depth > 0) {
        if (clean[i] === '{') depth++;
        else if (clean[i] === '}') depth--;
        i++;
      }
      continue;
    }
    const close = clean.indexOf('}', open + 1);
    if (close === -1) break;
    out.push({ media: [...mediaStack], selector: header, body: clean.slice(open + 1, close) });
    i = close + 1;
  }
  return out;
}

function loadFeatureCssSources() {
  const featureDir = new URL('../src/ui/features/', import.meta.url);
  const sources = [];
  for (const name of readdirSync(featureDir).sort()) {
    if (name.endsWith('.css')) {
      sources.push({ name: `src/ui/features/${name}`, css: readFileSync(new URL(name, featureDir), 'utf8') });
    }
  }
  sources.push(
    { name: 'src/ui/features/goals-css.js', css: GOALS_CSS },
    { name: 'src/ui/features/hint-paw-css.js', css: HINT_PAW_CSS },
    { name: 'src/ui/features/plan-mode-css.js', css: PLAN_CSS },
    { name: 'src/ui/features/emotes-css.js', css: EMOTES_CSS },
    { name: 'src/ui/features/incoming-css.js', css: INCOMING_CSS },
    { name: 'src/ui/features/read-line.js', css: READ_LINE_CSS },
  );
  return sources;
}

const FEATURE_INTERACTIVE = [
  '.pa-nav', '.pa-slot', '.pa-result',
  '.pd-pill', '.pd-day',
  '.pip-goal-badge', '.pip-goal-card',
  '.pip-paw', '.pip-think',
  '.line-read', '.line-read-btn',
];

test('feature CSS files and JS-embedded CSS strings meet the 44px interactive target floor', () => {
  const sources = loadFeatureCssSources();
  const featureRules = sources.flatMap(({ name, css: src }) => parseAnyCssRules(src).map((r) => ({ ...r, file: name })));
  const props = ['width', 'height', 'min-width', 'min-height'];

  for (const selector of FEATURE_INTERACTIVE) {
    const matching = featureRules.filter((r) => r.selector.split(',').map((s) => s.trim()).includes(selector));
    const sizes = matching.flatMap((r) => props.flatMap((prop) => pxValues(r.body, prop).map((px) => ({ px, prop, media: r.media, file: r.file }))));
    assert.ok(sizes.length > 0, `${selector} has at least one sized rule in feature styles`);
    for (const { px, prop, media, file } of sizes) {
      assert.ok(px >= 44, `${file} ${selector} ${prop} is ${px}px (>= 44 required)${media.length ? ` in ${media.join(' / ')}` : ''}`);
    }
  }

  // Catch any future interactive rule (cursor: pointer or -btn selector) that declares < 44px.
  for (const rule of featureRules) {
    const targetsButton = rule.selector.split(',').some((s) => {
      const leaf = s.trim().split(/[\s>+~]+/).pop() || '';
      return /[\w-]*-btn\b/.test(leaf);
    });
    const isInteractive = /cursor\s*:\s*pointer/.test(rule.body) || targetsButton;
    if (!isInteractive) continue;
    for (const prop of props) {
      for (const px of pxValues(rule.body, prop)) {
        assert.ok(px >= 44, `${rule.file} interactive rule "${rule.selector}" ${prop} is ${px}px (>= 44 required)`);
      }
    }
  }
});

test('feature CSS files and JS-embedded CSS strings use :root tokens with no system-ui or raw theme hex overrides', () => {
  const RAW_THEME_HEX = /#(?:173f45|527078|f7f2e8|fffaf0|19b8d0|087f95|1f2937|14532d|92400e|1e3a8a|6b7280|fff7d6|fff4cf)\b/i;
  for (const { name, css: src } of loadFeatureCssSources()) {
    const clean = src.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(clean, /\bsystem-ui\b/, `${name} must use var(--display) or var(--body), not system-ui`);
    assert.doesNotMatch(clean, RAW_THEME_HEX, `${name} must use :root tokens instead of raw theme hex colors`);
  }
});

test('the touch area of the small floating buttons is larger than their look', () => {
  for (const [sheet, selector] of [[css, '.hud-button::after'], [css, '.camera-button::after'], [css, '.coach-card .icon-button::after'], [css, '.modal-close::after'], [GOALS_CSS, '.pip-goal-badge::after'], [PLAN_CSS, '.pip-think::after'], [PLAN_CSS, '.pip-paw::after'], [READ_LINE_CSS, '.line-read-btn::after'], [css, '.topbar-actions .icon-button::after']]) {
    const line = sheet.split('\n').find((l) => l.includes(selector) && l.includes('{'));
    assert.ok(line, selector);
    assert.match(line, /position: absolute; inset: -\d+px/, selector);
  }
});

test('Pip’s sentence and the start screen’s small words are large enough to read', () => {
  for (const [selector, floor] of [['.coach-card p', 14], ['.brand span', 12], ['.eyebrow', 12], ['.feature-row', 12]]) {
    const sizes = rulesFor(selector).flatMap((rule) => pxValues(rule.body, 'font-size'));
    assert.ok(sizes.length > 0, selector);
    assert.ok(Math.min(...sizes) >= floor, `${selector} goes down to ${Math.min(...sizes)}px`);
  }
});
