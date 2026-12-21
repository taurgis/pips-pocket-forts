// Static regression guards for unified dual-color focus ring tokens (WCAG 2.2 SC 1.4.11 & 2.4.7).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const styles = read('../src/styles.css');

test('src/styles.css defines shared dual-color focus ring tokens on :root', () => {
  const rootMatch = styles.match(/:root\s*\{([^}]*)\}/);
  assert.ok(rootMatch, ':root block exists');
  const root = rootMatch[1];
  assert.match(root, /--focus-ring\s*:\s*var\(--ink\)\s*;/);
  assert.match(root, /--focus-halo\s*:\s*var\(--yellow\)\s*;/);
  assert.match(root, /--focus-width\s*:\s*4px\s*;/);
  assert.match(root, /--focus-offset\s*:\s*2px\s*;/);
});

test('src/styles.css applies a unified :where(...):focus-visible ring with forced-colors fallback and canvas inset', () => {
  assert.match(
    styles,
    /:where\(button,\s*a,\s*input,\s*select,\s*textarea,\s*canvas,\s*\[tabindex\]\):focus-visible\s*\{[^}]*outline:\s*var\(--focus-width\)\s+solid\s+var\(--focus-ring\);[^}]*outline-offset:\s*var\(--focus-offset\);[^}]*box-shadow:\s*0\s+0\s+0\s+7px\s+var\(--focus-halo\)/,
  );
  assert.match(styles, /#game-canvas\s*\{[^}]*outline-offset:\s*-5px;/);
  assert.match(
    styles,
    /@media\s*\(forced-colors:\s*active\)\s*\{[^}]*:where\(button,\s*a,\s*input,\s*select,\s*textarea,\s*canvas,\s*\[tabindex\]\):focus-visible\s*\{[^}]*outline:\s*3px\s+solid\s+Highlight;/,
  );
  assert.doesNotMatch(styles, /\.modal-card\s+button:focus-visible/);
  assert.doesNotMatch(styles, /\.lang-tile:focus-visible/);
});

test('feature stylesheets define zero focus-visible color overrides', () => {
  const featureFiles = [
    '../src/ui/features/album.css',
    '../src/ui/features/daily.css',
    '../src/ui/features/goals-css.js',
    '../src/ui/features/hint-paw-css.js',
    '../src/ui/features/plan-mode-css.js',
  ];
  for (const file of featureFiles) {
    assert.doesNotMatch(read(file), /:focus-visible\b/, `${file} must inherit the global focus ring`);
  }
});
