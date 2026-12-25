// The round buttons of a match stand above Pip's sentence on a phone held upright, never over the island.
import test from 'node:test';
import assert from 'node:assert/strict';
import { watchBottomDock } from '../src/ui/bottom-dock.js';
import { PLAN_CSS } from '../src/ui/features/plan-mode-css.js';
import { HINT_PAW_CSS } from '../src/ui/features/hint-paw-css.js';

const PHONE = '@media (max-width: 700px) and (orientation: portrait) {';
const phoneBlock = (css) => css.slice(css.indexOf(PHONE), css.indexOf('\n}', css.indexOf(PHONE)));

test('on a phone held upright the sandglass and the paw hang above the sentence', () => {
  for (const [css, selector] of [[PLAN_CSS, '.pip-think'], [HINT_PAW_CSS, '.pip-paw']]) {
    assert.ok(css.includes(PHONE), selector);
    assert.match(phoneBlock(css), new RegExp(`\\${selector} \\{[^}]*bottom: calc\\(var\\(--dock, \\d+px\\) \\+ 6px\\)`), selector);
  }
});

test('--dock is the height of the screen below the top of the sentence, and follows it', () => {
  let top = 0, height = 0, notify = null;
  const vars = {};
  const card = { getBoundingClientRect: () => ({ top, height }) };
  const win = {
    innerHeight: 568,
    ResizeObserver: class { constructor(fn) { notify = fn; } observe() {} },
    addEventListener() {},
    document: { querySelector: () => card, body: { style: { setProperty: (name, value) => { vars[name] = value; } } } },
  };
  watchBottomDock(win);
  assert.equal(vars['--dock'], undefined, 'nothing while the match is hidden');
  top = 480; height = 72;
  notify();
  assert.equal(vars['--dock'], '88px');
  top = 450; height = 102;
  notify();
  assert.equal(vars['--dock'], '118px');
});
