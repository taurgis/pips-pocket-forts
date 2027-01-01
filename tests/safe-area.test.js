// Static regression guards for safe-area CSS tokens and standalone PWA touch hygiene.
// Parses src/styles.css, src/ui/map/map.css, src/ui/features/album.css, and src/ui/features/daily.css so
// responsive breakpoints cannot silently overwrite safe-area padding or offsets with raw pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const stylesCss = `${read('../src/styles.css')}\n${read('../src/ui/map/map.css')}`;
const albumCss = read('../src/ui/features/album.css');
const dailyCss = read('../src/ui/features/daily.css');
const indexHtml = read('../index.html');

// Brace-aware CSS parser supporting both single-line and multi-line rules as well
// as @media blocks, ignoring comments and @keyframes.
function parseCssRules(source) {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const mediaStack = [];
  let i = 0;

  while (i < stripped.length) {
    while (i < stripped.length && /\s/.test(stripped[i])) i++;
    if (i >= stripped.length) break;

    if (stripped[i] === '}') {
      mediaStack.pop();
      i++;
      continue;
    }

    const open = stripped.indexOf('{', i);
    if (open === -1) break;
    const header = stripped.slice(i, open).trim();

    if (/^@media\b/.test(header)) {
      mediaStack.push(header);
      i = open + 1;
      continue;
    }

    if (/^@/.test(header)) {
      // Skip @keyframes or other non-@media at-rules by balancing braces.
      let depth = 1;
      i = open + 1;
      while (i < stripped.length && depth > 0) {
        if (stripped[i] === '{') depth++;
        else if (stripped[i] === '}') depth--;
        i++;
      }
      continue;
    }

    const close = stripped.indexOf('}', open + 1);
    if (close === -1) break;
    const body = stripped.slice(open + 1, close).trim();
    rules.push({ media: [...mediaStack], selector: header, body });
    i = close + 1;
  }

  return rules;
}

function parseDeclarations(body) {
  const decls = [];
  for (const part of body.split(';')) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim();
    if (prop) decls.push({ prop, value });
  }
  return decls;
}

// Split a CSS shorthand value by top-level whitespace (ignoring spaces inside parentheses).
function splitCssTokens(value) {
  const tokens = [];
  let depth = 0;
  let current = '';
  for (const ch of value.trim()) {
    if (ch === '(') depth++;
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

function expandPadding(value) {
  const t = splitCssTokens(value);
  if (t.length === 1) return { top: t[0], right: t[0], bottom: t[0], left: t[0] };
  if (t.length === 2) return { top: t[0], right: t[1], bottom: t[0], left: t[1] };
  if (t.length === 3) return { top: t[0], right: t[1], bottom: t[2], left: t[1] };
  if (t.length === 4) return { top: t[0], right: t[1], bottom: t[2], left: t[3] };
  return {};
}

function rulesFor(rules, selector) {
  return rules.filter((r) => r.selector.split(',').map((s) => s.trim()).includes(selector));
}

function usesSafeToken(value, edge) {
  return value.includes(`var(--safe-${edge}`) || value.includes(`env(safe-area-inset-${edge}`);
}

const stylesRules = parseCssRules(stylesCss);
const albumRules = parseCssRules(albumCss);
const dailyRules = parseCssRules(dailyCss);

test('index.html retains viewport-fit=cover for full-bleed safe-area rendering', () => {
  assert.match(indexHtml, /<meta\s+name="viewport"[^>]*viewport-fit=cover/);
});

test(':root defines --safe-top, --safe-right, --safe-bottom, and --safe-left backed by env(safe-area-inset-*, 0px)', () => {
  const rootRule = stylesRules.find((r) => r.selector === ':root' && r.media.length === 0);
  assert.ok(rootRule, ':root rule exists in src/styles.css');
  const decls = new Map(parseDeclarations(rootRule.body).map((d) => [d.prop, d.value]));
  // In full screen an iPad lays its close button over the top left corner: the top keeps clear of that too.
  const backed = (edge) => (edge === 'top'
    ? 'max(env(safe-area-inset-top, 0px), env(fullscreen-inset-top, 0px))'
    : `env(safe-area-inset-${edge}, 0px)`);
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    assert.equal(decls.get(`--safe-${edge}`), backed(edge), `:root must define --safe-${edge}: ${backed(edge)}`);
  }
});

test('no rule in src/styles.css or map.css overwrites protected safe-area padding or offsets with raw pixel values', () => {
  // Map of selector -> { paddingEdges, offsetEdges } that must always honor safe-area tokens when declared.
  const protectedSelectors = {
    '.modal': { paddingEdges: ['top', 'right', 'bottom', 'left'], offsetEdges: [] },
    '.menu-topbar': { paddingEdges: ['top', 'right', 'left'], offsetEdges: [] },
    '.menu-dock': { paddingEdges: [], offsetEdges: ['right', 'bottom', 'left'] },
    '.panel-header': { paddingEdges: ['top', 'right', 'left'], offsetEdges: [] },
    '.map-part': { paddingEdges: ['right', 'bottom', 'left'], offsetEdges: [] },
    '.game-hud': { paddingEdges: ['top', 'right', 'left'], offsetEdges: [] },
    '.game-bottom': { paddingEdges: ['right', 'bottom', 'left'], offsetEdges: [] },
    '.forts-left': { paddingEdges: [], offsetEdges: ['right', 'bottom'] },
    'body.layout-left .forts-left': { paddingEdges: [], offsetEdges: ['left'] },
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
          const sides = expandPadding(value);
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

test('base and mobile edge containers cover their required safe-area edges', () => {
  const checkBasePadding = (selector, edges) => {
    const baseRules = rulesFor(stylesRules, selector).filter((r) => r.media.length === 0);
    assert.ok(baseRules.length > 0, `base rule for ${selector} exists`);
    const pad = baseRules.flatMap((r) => parseDeclarations(r.body)).findLast((d) => d.prop === 'padding');
    assert.ok(pad, `base rule for ${selector} declares padding`);
    const sides = expandPadding(pad.value);
    for (const edge of edges) {
      assert.ok(usesSafeToken(sides[edge] || '', edge), `base ${selector} must include --safe-${edge}`);
    }
  };

  checkBasePadding('.modal', ['top', 'right', 'bottom', 'left']);
  checkBasePadding('.menu-topbar', ['top', 'right', 'left']);
  checkBasePadding('.panel-header', ['top', 'right', 'left']);
  checkBasePadding('.map-part', ['right', 'bottom', 'left']);
  checkBasePadding('.game-hud', ['top', 'right', 'left']);
  checkBasePadding('.game-bottom', ['right', 'bottom', 'left']);

  // Verify the mobile #install-button rule applies both top and right safe-area insets.
  const installMobile = rulesFor(stylesRules, '#install-button').find((r) => r.media.some((m) => m.includes('max-width: 420px')));
  assert.ok(installMobile, '#install-button rule in @media (max-width: 420px) exists');
  const installDecls = new Map(parseDeclarations(installMobile.body).map((d) => [d.prop, d.value]));
  assert.ok(usesSafeToken(installDecls.get('top') || '', 'top'), '#install-button top uses --safe-top');
  assert.ok(usesSafeToken(installDecls.get('right') || '', 'right'), '#install-button right uses --safe-right');
});

test('shared .modal-card and album.css/daily.css preserve safe-area padding and vh/dvh max-height', () => {
  const modalCard = rulesFor(stylesRules, '.modal-card').find((r) => r.media.length === 0);
  assert.ok(modalCard, 'src/styles.css: base .modal-card rule exists');
  const modalMaxHeights = parseDeclarations(modalCard.body).filter((d) => d.prop === 'max-height');
  assert.ok(modalMaxHeights.length >= 2, 'src/styles.css: .modal-card keeps both vh fallback and dvh max-height');
  for (const mh of modalMaxHeights) {
    assert.ok(usesSafeToken(mh.value, 'top'), 'src/styles.css: .modal-card max-height must subtract --safe-top');
    assert.ok(usesSafeToken(mh.value, 'bottom'), 'src/styles.css: .modal-card max-height must subtract --safe-bottom');
  }

  for (const [label, rules, overlaySel, sheetSels] of [
    ['album.css', albumRules, '.pa-overlay', ['.pa-book', '.modal-card.pa-book']],
    ['daily.css', dailyRules, '.pd-overlay', ['.pd-sheet', '.modal-card.pd-sheet']],
  ]) {
    for (const overlay of rulesFor(rules, overlaySel)) {
      const pad = parseDeclarations(overlay.body).find((d) => d.prop === 'padding');
      if (!pad) continue;
      const sides = expandPadding(pad.value);
      for (const edge of ['top', 'right', 'bottom', 'left']) {
        assert.ok(
          usesSafeToken(sides[edge] || '', edge),
          `${label}: ${overlaySel} padding-${edge} must use --safe-${edge}, got "${sides[edge]}"`,
        );
      }
    }

    for (const sheetSel of sheetSels) {
      for (const sheet of rulesFor(rules, sheetSel)) {
        const maxHeights = parseDeclarations(sheet.body).filter((d) => d.prop === 'max-height');
        for (const mh of maxHeights) {
          assert.ok(usesSafeToken(mh.value, 'top'), `${label}: ${sheetSel} max-height must subtract --safe-top`);
          assert.ok(usesSafeToken(mh.value, 'bottom'), `${label}: ${sheetSel} max-height must subtract --safe-bottom`);
        }
      }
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
