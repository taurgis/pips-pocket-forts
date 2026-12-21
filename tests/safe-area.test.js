// Safe-area CSS regression guards and standalone PWA touch hygiene:
// Parses src/styles.css, src/ui/features/album.css, and src/ui/features/daily.css to verify
// shared :root safe-area tokens, consolidated mobile modal layout, landscape safe-area clearance,
// and self-contained feature overlays — and ensures no responsive rule strips safe-area insets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const stylesCss = read('../src/styles.css');
const albumCss = read('../src/ui/features/album.css');
const dailyCss = read('../src/ui/features/daily.css');
const indexHtml = read('../index.html');

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Balanced-brace CSS rule parser that handles both single-line and multi-line rules
// as well as nested @media blocks (ignoring @keyframes and other non-@media at-rules).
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
      } else if (/^@/.test(header)) {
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
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim();
    if (prop && value) decls.push({ prop, value });
  }
  return decls;
}

// Split a CSS shorthand value by top-level whitespace (ignoring spaces inside parentheses).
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
  if (t.length === 4) return { top: t[0], right: t[1], bottom: t[2], left: t[3] };
  return {};
}

function matchesSelector(rule, selector) {
  return rule.selector.split(',').map((s) => s.trim()).includes(selector);
}

function rulesFor(rules, selector) {
  return rules.filter((r) => matchesSelector(r, selector));
}

function usesSafeToken(value, edge) {
  return value.includes(`var(--safe-${edge}`) || value.includes(`env(safe-area-inset-${edge}`);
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

test('index.html retains viewport-fit=cover for full-bleed safe-area rendering', () => {
  assert.match(indexHtml, /<meta\s+name="viewport"[^>]*viewport-fit=cover/);
});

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

test('no rule in src/styles.css overwrites protected safe-area padding or offsets with raw pixel values', () => {
  // Map of selector -> { paddingEdges, offsetEdges } that must always honor safe-area tokens when declared.
  const protectedSelectors = {
    '.modal': { paddingEdges: ['top', 'right', 'bottom', 'left'], offsetEdges: [] },
    '.menu-topbar': { paddingEdges: ['top', 'right', 'left'], offsetEdges: [] },
    '.menu-dock': { paddingEdges: [], offsetEdges: ['right', 'bottom', 'left'] },
    '.panel-shell': { paddingEdges: ['top', 'right', 'bottom', 'left'], offsetEdges: [] },
    '.game-hud': { paddingEdges: ['top', 'right', 'left'], offsetEdges: [] },
    '.game-bottom': { paddingEdges: ['right', 'bottom', 'left'], offsetEdges: [] },
    '.forts-left': { paddingEdges: [], offsetEdges: ['right', 'bottom'] },
    'body.layout-left .forts-left': { paddingEdges: [], offsetEdges: ['left', 'bottom'] },
    '#camera-controls': { paddingEdges: [], offsetEdges: ['right'] },
    'body.layout-left #camera-controls': { paddingEdges: [], offsetEdges: ['left'] },
    '.menu-copy': { paddingEdges: [], offsetEdges: ['right', 'left'] },
    '#install-button': { paddingEdges: [], offsetEdges: ['top', 'right'] },
  };

  for (const [selector, spec] of Object.entries(protectedSelectors)) {
    const matched = rulesFor(stylesRules, selector);
    assert.ok(matched.length > 0, `expected at least one rule for ${selector}`);

    for (const rule of matched) {
      const ctx = rule.media.length ? `${selector} inside ${rule.media.join(' / ')}` : `${selector} (base)`;
      for (const { prop, value } of parseDeclarations(rule.body)) {
        if (prop === 'padding') {
          const sides = expandFourEdges(value);
          for (const edge of spec.paddingEdges) {
            assert.ok(
              usesSafeToken(sides[edge] || '', edge),
              `${ctx} padding-${edge} ("${sides[edge]}") must use --safe-${edge} instead of a raw value`,
            );
          }
        }
        for (const edge of spec.paddingEdges) {
          if (prop === `padding-${edge}`) {
            assert.ok(
              usesSafeToken(value, edge),
              `${ctx} padding-${edge} ("${value}") must use --safe-${edge} instead of a raw value`,
            );
          }
        }
        for (const edge of spec.offsetEdges) {
          if (prop === edge && value !== 'auto') {
            assert.ok(
              usesSafeToken(value, edge),
              `${ctx} ${edge} ("${value}") must use --safe-${edge} instead of a raw value`,
            );
          }
        }
      }
    }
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

test('base and mobile edge containers cover their required safe-area edges', () => {
  const checkBasePadding = (selector, edges) => {
    const pad = effectivePadding(stylesRules, selector, isBase);
    for (const edge of edges) {
      assert.ok(usesSafeToken(pad[edge] || '', edge), `base ${selector} must include --safe-${edge}, got ${pad[edge]}`);
    }
  };

  checkBasePadding('.modal', ['top', 'right', 'bottom', 'left']);
  checkBasePadding('.menu-topbar', ['top', 'right', 'left']);
  checkBasePadding('.panel-shell', ['top', 'right', 'bottom', 'left']);
  checkBasePadding('.game-hud', ['top', 'right', 'left']);
  checkBasePadding('.game-bottom', ['right', 'bottom', 'left']);

  const mobilePanelShell = effectivePadding(stylesRules, '.panel-shell', isMobile700);
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    assert.ok(
      mobilePanelShell[edge]?.includes(`var(--safe-${edge})`),
      `mobile .panel-shell padding-${edge} uses var(--safe-${edge}), got ${mobilePanelShell[edge]}`,
    );
  }

  // Verify the mobile #install-button rule applies both top and right safe-area insets.
  const installMobile = rulesFor(stylesRules, '#install-button').find((r) => r.media.some((m) => m.includes('max-width: 420px')));
  assert.ok(installMobile, '#install-button rule in @media (max-width: 420px) exists');
  const installDecls = new Map(parseDeclarations(installMobile.body).map((d) => [d.prop, d.value]));
  assert.ok(usesSafeToken(installDecls.get('top') || '', 'top'), '#install-button top uses --safe-top');
  assert.ok(usesSafeToken(installDecls.get('right') || '', 'right'), '#install-button right uses --safe-right');
});

test('album.css and daily.css apply self-contained four-edge safe-area padding with env() fallbacks and subtract vertical insets from max-height', () => {
  for (const [label, rules, overlaySel, sheetSel] of [
    ['album.css', albumRules, '.pa-overlay', '.pa-book'],
    ['daily.css', dailyRules, '.pd-overlay', '.pd-sheet'],
  ]) {
    const pad = effectivePadding(rules, overlaySel, () => true);
    for (const edge of ['top', 'right', 'bottom', 'left']) {
      assert.ok(
        pad[edge]?.includes(`var(--safe-${edge}, env(safe-area-inset-${edge}, 0px))`),
        `${label} ${overlaySel} padding-${edge} must use var(--safe-${edge}, env(safe-area-inset-${edge}, 0px)), got ${pad[edge]}`,
      );
    }

    const sheet = rulesFor(rules, sheetSel).find((r) => r.media.length === 0);
    assert.ok(sheet, `${label}: base ${sheetSel} rule exists`);
    const maxHeights = parseDeclarations(sheet.body).filter((d) => d.prop === 'max-height');
    assert.ok(maxHeights.length >= 2, `${label}: ${sheetSel} keeps both vh fallback and dvh max-height`);
    for (const mh of maxHeights) {
      assert.ok(mh.value.includes('var(--safe-top, 0px)'), `${label}: ${sheetSel} max-height must subtract --safe-top`);
      assert.ok(mh.value.includes('var(--safe-bottom, 0px)'), `${label}: ${sheetSel} max-height must subtract --safe-bottom`);
    }
  }
});

test('non-button HUD and menu chrome disable iOS text selection and callouts while keeping save/licence/form fields selectable', () => {
  for (const selector of ['.menu', '.game-hud', '.game-bottom', '.panel-header']) {
    const matched = rulesFor(stylesRules, selector);
    const decls = new Map(matched.flatMap((r) => parseDeclarations(r.body)).map((d) => [d.prop, d.value]));
    assert.equal(decls.get('-webkit-user-select'), 'none', `${selector} sets -webkit-user-select: none`);
    assert.equal(decls.get('user-select'), 'none', `${selector} sets user-select: none`);
    assert.equal(decls.get('-webkit-touch-callout'), 'none', `${selector} sets -webkit-touch-callout: none`);
  }

  for (const selector of ['.save-text', '.licence-text', 'input', 'textarea']) {
    const matched = rulesFor(stylesRules, selector);
    const decls = new Map(matched.flatMap((r) => parseDeclarations(r.body)).map((d) => [d.prop, d.value]));
    assert.equal(decls.get('-webkit-user-select'), 'text', `${selector} keeps -webkit-user-select: text`);
    assert.equal(decls.get('user-select'), 'text', `${selector} keeps user-select: text`);
  }
});
