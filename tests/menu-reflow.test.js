// Main menu reflow and text-resize guards (WCAG 2.2 SC 1.4.10 Reflow & SC 1.4.4 Resize Text).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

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

test('main menu uses a scrollable vertical Flexbox layout while gameplay scroll locking stays intact', () => {
  const menu = rules.find((r) => r.selector === '.menu' && r.media.length === 0);
  assert.ok(menu, 'base .menu rule exists');
  assert.match(menu.body, /display:\s*flex/);
  assert.match(menu.body, /flex-direction:\s*column/);
  assert.match(menu.body, /overflow-y:\s*auto/);
  assert.match(menu.body, /overflow-x:\s*hidden/);

  for (const selector of ['.menu-topbar', '.menu-copy', '.menu-dock']) {
    const base = rules.find((r) => r.selector === selector && r.media.length === 0);
    assert.ok(base, `base ${selector} rule exists`);
    assert.doesNotMatch(base.body, /position:\s*absolute/, `${selector} must not use absolute positioning`);
  }

  const htmlBody = rules.find((r) => r.selector === 'html, body' && r.media.length === 0);
  assert.ok(htmlBody && /overflow:\s*hidden/.test(htmlBody.body), 'html, body keeps overflow: hidden');
  const canvas = rules.find((r) => r.selector === '#game-canvas' && r.media.length === 0);
  assert.ok(canvas && /touch-action:\s*none/.test(canvas.body), '#game-canvas keeps touch-action: none');
});

test('menu topbar and action rows wrap cleanly with min-width: 0', () => {
  for (const selector of ['.menu-topbar', '.topbar-actions', '.menu-actions']) {
    const base = rules.find((r) => r.selector === selector && r.media.length === 0);
    assert.ok(base, `base ${selector} rule exists`);
    assert.match(base.body, /flex-wrap:\s*wrap/, `${selector} allows wrapping`);
  }
  for (const selector of ['.topbar-actions', '.menu-copy', '.menu-actions', '.menu-dock']) {
    const base = rules.find((r) => r.selector === selector && r.media.length === 0);
    assert.match(base.body, /min-width:\s*0/, `${selector} sets min-width: 0`);
  }
});

test('no responsive media query hides main menu copy or controls with display: none', () => {
  const protectedSelectors = [
    '.menu-copy > p',
    '.feature-row',
    '#menu-read',
    '.eyebrow',
    '.level-dots',
    '.lang-entry--bar',
    '.topbar-actions .lang-entry--bar',
    '#install-button',
  ];
  for (const rule of rules) {
    if (rule.media.length === 0) continue;
    if (!/display:\s*none/.test(rule.body)) continue;
    const selectors = rule.selector.split(',').map((s) => s.trim());
    for (const sel of protectedSelectors) {
      assert.ok(
        !selectors.includes(sel),
        `${sel} must not be hidden with display: none in ${rule.media.join(' / ')}`,
      );
    }
  }
});
