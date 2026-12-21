// Safe-area CSS regression guards: parses src/styles.css, src/ui/features/album.css,
// and src/ui/features/daily.css to verify shared :root safe-area tokens, consolidated
// mobile modal layout, landscape safe-area clearance, and self-contained feature
// overlays — and ensures no later rule strips safe-area insets from protected containers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const stylesCss = read('../src/styles.css');
const albumCss = read('../src/ui/features/album.css');
const dailyCss = read('../src/ui/features/daily.css');

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Balanced-brace CSS rule parser that handles both single-line and multi-line rules
// as well as nested @media blocks (ignoring @keyframes).
function parseRules(source) {
  const css = stripComments(source);
  const rules = [];
  let i = 0;

  function parseBlock(mediaStack) {
    while (i < css.length) {
      while (i < css.length && /\s/.test(css[i])) i += 1;
      if (i >= css.length) break;
      if (css[i] === '}') {
        i += 1;
        return;
      }
      const start = i;
      while (i < css.length && css[i] !== '{' && css[i] !== '}') i += 1;
      if (i >= css.length || css[i] === '}') {
        if (css[i] === '}') i += 1;
        return;
      }
      const header = css.slice(start, i).trim().replace(/\s+/g, ' ');
      i += 1; // skip '{'

      if (/^@media\b/.test(header)) {
        parseBlock([...mediaStack, header]);
      } else if (/^@(?:keyframes|-webkit-keyframes)\b/.test(header)) {
        let depth = 1;
        while (i < css.length && depth > 0) {
          if (css[i] === '{') depth += 1;
          else if (css[i] === '}') depth -= 1;
          i += 1;
        }
      } else {
        const bodyStart = i;
        let depth = 1;
        while (i < css.length && depth > 0) {
          if (css[i] === '{') depth += 1;
          else if (css[i] === '}') depth -= 1;
          i += 1;
        }
        const body = css.slice(bodyStart, i - 1).trim();
        rules.push({ media: [...mediaStack], selector: header, body });
      }
    }
  }

  parseBlock([]);
  return rules;
}

function parseDeclarations(body) {
  const decls = [];
  for (const part of body.split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (prop && value) decls.push({ prop, value });
  }
  return decls;
}

function splitCssTokens(value) {
  const tokens = [];
  let current = '';
  let depth = 0;
  for (const ch of value.trim()) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && depth === 0) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  return tokens;
}

function expandFourEdges(value) {
  const t = splitCssTokens(value);
  if (t.length === 1) return { top: t[0], right: t[0], bottom: t[0], left: t[0] };
  if (t.length === 2) return { top: t[0], right: t[1], bottom: t[0], left: t[1] };
  if (t.length === 3) return { top: t[0], right: t[1], bottom: t[2], left: t[1] };
  return { top: t[0], right: t[1], bottom: t[2], left: t[3] };
}

function matchesSelector(rule, selector) {
  return rule.selector.split(',').map((s) => s.trim()).includes(selector);
}

// Compute effective final padding edges in cascade order for rules matching
// the given selector and media predicate.
function effectivePadding(rules, selector, mediaFilter) {
  const edges = { top: null, right: null, bottom: null, left: null };
  for (const rule of rules) {
    if (!matchesSelector(rule, selector)) continue;
    if (!mediaFilter(rule.media)) continue;
    for (const { prop, value } of parseDeclarations(rule.body)) {
      if (prop === 'padding') Object.assign(edges, expandFourEdges(value));
      else if (prop === 'padding-top') edges.top = value;
      else if (prop === 'padding-right') edges.right = value;
      else if (prop === 'padding-bottom') edges.bottom = value;
      else if (prop === 'padding-left') edges.left = value;
    }
  }
  return edges;
}

function effectiveProps(rules, selector, mediaFilter) {
  const props = {};
  for (const rule of rules) {
    if (!matchesSelector(rule, selector)) continue;
    if (!mediaFilter(rule.media)) continue;
    for (const { prop, value } of parseDeclarations(rule.body)) {
      props[prop] = value;
    }
  }
  return props;
}

const isBase = (media) => media.length === 0;
const isMobile700 = (media) => media.length === 0 || media.every((m) => m === '@media (max-width: 700px)');
const isLandscape520 = (media) => media.length === 0 || media.every((m) => m === '@media (max-height: 520px) and (orientation: landscape)');

const stylesRules = parseRules(stylesCss);
const albumRules = parseRules(albumCss);
const dailyRules = parseRules(dailyCss);

test(':root defines --safe-top, --safe-right, --safe-bottom, and --safe-left with env() fallbacks', () => {
  const rootProps = effectiveProps(stylesRules, ':root', isBase);
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    assert.equal(
      rootProps[`--safe-${edge}`],
      `env(safe-area-inset-${edge}, 0px)`,
      `:root must define --safe-${edge} backed by env(safe-area-inset-${edge}, 0px)`,
    );
  }
});

test('.modal preserves four-edge safe-area padding and bottom-sheet alignment on mobile without later overrides', () => {
  const basePadding = effectivePadding(stylesRules, '.modal', isBase);
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    assert.ok(basePadding[edge]?.includes(`var(--safe-${edge})`), `base .modal padding-${edge} uses var(--safe-${edge}), got ${basePadding[edge]}`);
  }

  const mobilePadding = effectivePadding(stylesRules, '.modal', isMobile700);
  assert.equal(mobilePadding.top, 'max(10px, var(--safe-top))');
  assert.equal(mobilePadding.right, 'max(10px, var(--safe-right))');
  assert.equal(mobilePadding.bottom, 'max(12px, var(--safe-bottom))');
  assert.equal(mobilePadding.left, 'max(10px, var(--safe-left))');

  const mobileProps = effectiveProps(stylesRules, '.modal', isMobile700);
  assert.equal(mobileProps['align-items'], 'end');

  const mobileModalRules = stylesRules.filter((r) => matchesSelector(r, '.modal') && r.media.includes('@media (max-width: 700px)'));
  assert.equal(mobileModalRules.length, 1, 'there should be exactly one authoritative @media (max-width: 700px) .modal rule');
});

test('mobile How to Play sticky modal-actions margins match .modal-card padding (0px horizontal overflow)', () => {
  const mobileModalCardRules = stylesRules.filter((r) => matchesSelector(r, '.modal-card') && r.media.includes('@media (max-width: 700px)'));
  assert.equal(mobileModalCardRules.length, 1, 'there should be exactly one authoritative @media (max-width: 700px) .modal-card rule');

  const cardPadding = effectivePadding(stylesRules, '.modal-card', isMobile700);
  const actionsProps = effectiveProps(stylesRules, '.modal-card.how-card-sheet .modal-actions', isMobile700);
  assert.equal(actionsProps.position, 'sticky');
  assert.ok(actionsProps.margin, 'sticky .modal-actions defines negative margins');

  const actionsMargin = expandFourEdges(actionsProps.margin);
  assert.equal(actionsMargin.left, `-${cardPadding.left}`, 'left negative margin must match .modal-card left padding');
  assert.equal(actionsMargin.right, `-${cardPadding.right}`, 'right negative margin must match .modal-card right padding');
  assert.equal(actionsMargin.bottom, `-${cardPadding.bottom}`, 'bottom negative margin must match .modal-card bottom padding');
  assert.equal(actionsProps.bottom, `-${cardPadding.bottom}`, 'sticky bottom offset must match .modal-card bottom padding');
});

test('landscape media queries preserve safe-area clearance on menu, HUD, and forts counter', () => {
  const menuTopbar = effectivePadding(stylesRules, '.menu-topbar', isLandscape520);
  assert.ok(menuTopbar.top?.includes('var(--safe-top)'), `.menu-topbar top: ${menuTopbar.top}`);
  assert.ok(menuTopbar.right?.includes('var(--safe-right)'), `.menu-topbar right: ${menuTopbar.right}`);
  assert.ok(menuTopbar.left?.includes('var(--safe-left)'), `.menu-topbar left: ${menuTopbar.left}`);

  const menuCopy = effectiveProps(stylesRules, '.menu-copy', isLandscape520);
  assert.ok(menuCopy.top?.includes('var(--safe-top)'), `.menu-copy top: ${menuCopy.top}`);
  assert.ok(menuCopy.left?.includes('var(--safe-left)'), `.menu-copy left: ${menuCopy.left}`);

  const menuDock = effectiveProps(stylesRules, '.menu-dock', isLandscape520);
  assert.ok(menuDock.right?.includes('var(--safe-right)'), `.menu-dock right: ${menuDock.right}`);
  assert.ok(menuDock.bottom?.includes('var(--safe-bottom)'), `.menu-dock bottom: ${menuDock.bottom}`);

  const gameHud = effectivePadding(stylesRules, '.game-hud', isLandscape520);
  assert.ok(gameHud.top?.includes('var(--safe-top)'), `.game-hud top: ${gameHud.top}`);
  assert.ok(gameHud.right?.includes('var(--safe-right)'), `.game-hud right: ${gameHud.right}`);
  assert.ok(gameHud.left?.includes('var(--safe-left)'), `.game-hud left: ${gameHud.left}`);

  const gameBottom = effectivePadding(stylesRules, '.game-bottom', isLandscape520);
  assert.ok(gameBottom.right?.includes('var(--safe-right)'), `.game-bottom right: ${gameBottom.right}`);
  assert.ok(gameBottom.bottom?.includes('var(--safe-bottom)'), `.game-bottom bottom: ${gameBottom.bottom}`);
  assert.ok(gameBottom.left?.includes('var(--safe-left)'), `.game-bottom left: ${gameBottom.left}`);

  const fortsLeft = effectiveProps(stylesRules, '.forts-left', isLandscape520);
  assert.ok(fortsLeft.right?.includes('var(--safe-right)'), `.forts-left right: ${fortsLeft.right}`);
  assert.ok(fortsLeft.bottom?.includes('var(--safe-bottom)'), `.forts-left bottom: ${fortsLeft.bottom}`);

  const layoutLeftForts = effectiveProps(stylesRules, 'body.layout-left .forts-left', isLandscape520);
  assert.ok(layoutLeftForts.left?.includes('var(--safe-left)'), `body.layout-left .forts-left left: ${layoutLeftForts.left}`);
  assert.ok(layoutLeftForts.bottom?.includes('var(--safe-bottom)'), `body.layout-left .forts-left bottom: ${layoutLeftForts.bottom}`);
});

test('.panel-shell applies four-edge safe-area padding on desktop and mobile', () => {
  for (const [label, filter] of [['base', isBase], ['mobile', isMobile700]]) {
    const pad = effectivePadding(stylesRules, '.panel-shell', filter);
    for (const edge of ['top', 'right', 'bottom', 'left']) {
      assert.ok(pad[edge]?.includes(`var(--safe-${edge})`), `${label} .panel-shell padding-${edge} uses var(--safe-${edge}), got ${pad[edge]}`);
    }
  }
});

test('.pa-overlay and .pd-overlay apply self-contained four-edge safe-area padding with env() fallbacks', () => {
  for (const [name, rules, selector] of [
    ['album.css', albumRules, '.pa-overlay'],
    ['daily.css', dailyRules, '.pd-overlay'],
  ]) {
    const pad = effectivePadding(rules, selector, () => true);
    for (const edge of ['top', 'right', 'bottom', 'left']) {
      assert.ok(
        pad[edge]?.includes(`var(--safe-${edge}, env(safe-area-inset-${edge}, 0px))`),
        `${name} ${selector} padding-${edge} must use var(--safe-${edge}, env(safe-area-inset-${edge}, 0px)), got ${pad[edge]}`,
      );
    }
  }
});
