// Guards for Grown-ups Corner short-viewport whole-card scroll, 16px save inputs,
// and visualViewport resize handling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UI } from '../src/ui/ui.js';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

test('short viewport media query switches Grown-ups Corner to whole-card scroll and compacts header', () => {
  const idx = css.indexOf('@media (max-height: 520px) {');
  assert.ok(idx !== -1, 'has @media (max-height: 520px) block');
  const end = css.indexOf('\n}', idx);
  const block = css.slice(idx, end);
  assert.match(block, /\.modal-card\.corner-card \{[^}]*height: auto;[^}]*max-height: calc\(var\(--vvh, 100dvh\) - max\(10px, var\(--safe-top\)\) - max\(10px, var\(--safe-bottom\)\)\);[^}]*overflow-y: auto;/);
  assert.match(block, /\.modal-card\.corner-card \.modal-hero, \.modal-card\.corner-card \.modal-kicker \{ display: none; \}/);
  assert.match(block, /\.modal-card\.corner-card > \.corner-shell \{[^}]*flex: 0 0 auto;[^}]*min-height: auto;/);
  assert.match(block, /\.modal-card\.corner-card \.corner-panes \{[^}]*min-height: auto;[^}]*overflow-y: visible;/);
  assert.match(block, /\.modal-card\.corner-card \.corner-tab \{[^}]*min-height: 44px;/);
});

test('save-text uses 16px font-size on touch and narrow viewports to prevent iOS Safari auto-zoom', () => {
  assert.match(css, /@media \(pointer: coarse\), \(max-width: 900px\), \(max-height: 520px\) \{\s*\.save-text \{[^}]*font-size: 16px;/);
});

test('visualViewport listener updates --vvh, scrolls focused textarea into view, and cleans up on detach', () => {
  const listeners = new Map();
  const vv = {
    height: 844,
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
  };
  const props = new Map();
  const classes = new Set();
  let scrolled = false;
  const textarea = {
    tagName: 'TEXTAREA',
    scrollIntoView(opts) { scrolled = opts; },
  };
  const card = {
    contains(el) { return el === textarea; },
  };
  const modal = {
    style: {
      setProperty(k, v) { props.set(k, v); },
      removeProperty(k) { props.delete(k); },
    },
    classList: {
      toggle(cls, force) { if (force) classes.add(cls); else classes.delete(cls); },
      remove(cls) { classes.delete(cls); },
    },
  };

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  try {
    globalThis.window = { visualViewport: vv };
    globalThis.document = { activeElement: textarea };

    const ui = Object.create(UI.prototype);
    ui.onViewportResize = null;
    ui.elements = { modal, 'modal-card': card };

    ui.attachViewportListener();
    assert.equal(props.get('--vvh'), '844px');
    assert.equal(classes.has('vv-short'), false);
    assert.ok(typeof listeners.get('resize') === 'function', 'resize listener attached');

    // Simulate virtual keyboard shrinking visualViewport to 420px
    scrolled = false;
    vv.height = 420;
    listeners.get('resize')();
    assert.equal(props.get('--vvh'), '420px');
    assert.equal(classes.has('vv-short'), true);
    assert.deepEqual(scrolled, { block: 'nearest', inline: 'nearest' });

    // Detach on hideModal cleans up listener, --vvh, and vv-short
    ui.detachViewportListener();
    assert.equal(listeners.has('resize'), false, 'resize listener removed');
    assert.equal(props.has('--vvh'), false, '--vvh cleared');
    assert.equal(classes.has('vv-short'), false, 'vv-short cleared');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
  }
});
