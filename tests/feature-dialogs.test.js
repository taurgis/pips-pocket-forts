import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openFeatureDialog } from '../src/ui/features/dialog-shell.js';
import { createFeature as createAlbum } from '../src/ui/features/album.js';
import { createFeature as createDaily } from '../src/ui/features/daily.js';
import { UI, RESTART_HOLD_MS } from '../src/ui/ui.js';
import { t } from '../src/ui/i18n.js';
import { createMiniDom } from './mini-dom.js';

test('openFeatureDialog renders shared modal-card chrome, traps Tab/Shift+Tab, and restores opener focus on Escape', () => {
  const doc = createMiniDom();
  const trigger = doc.createElement('button');
  doc.body.appendChild(trigger);
  trigger.focus();

  let closedCount = 0;
  const extraKeys = [];
  const dialog = openFeatureDialog({
    doc,
    label: 'Test Dialog',
    closeLabel: 'Close',
    overlayClass: 'test-overlay',
    cardClass: 'test-card',
    calm: true,
    contentHtml: '<button type="button" class="first-action">One</button><button type="button" class="second-action">Two</button>',
    onKeyDown: (e) => extraKeys.push(e.key),
    onClose: () => { closedCount += 1; },
  });
  dialog.focusInitial();

  assert.ok(dialog.overlay.classList.contains('modal'));
  assert.ok(dialog.overlay.classList.contains('feature-dialog'));
  assert.ok(dialog.overlay.classList.contains('is-calm'));
  assert.equal(dialog.card.getAttribute('role'), 'dialog');
  assert.equal(dialog.card.getAttribute('aria-modal'), 'true');
  assert.ok(dialog.closeButton.classList.contains('icon-button'));
  assert.ok(dialog.closeButton.classList.contains('modal-close'));
  assert.equal(doc.activeElement, dialog.closeButton);

  const second = dialog.card.querySelector('.second-action');

  // Shift+Tab from first focusable wraps to last.
  const backWrap = doc.dispatchKey('Tab', { shiftKey: true });
  assert.equal(backWrap.defaultPrevented, true);
  assert.equal(doc.activeElement, second);

  // Tab from last focusable wraps back to first (.modal-close).
  const fwdWrap = doc.dispatchKey('Tab', { shiftKey: false });
  assert.equal(fwdWrap.defaultPrevented, true);
  assert.equal(doc.activeElement, dialog.closeButton);

  // Non-Tab/Escape keys are forwarded to onKeyDown.
  doc.dispatchKey('ArrowRight');
  assert.deepEqual(extraKeys, ['ArrowRight']);

  // Escape closes the dialog and restores focus to opener.
  const esc = doc.dispatchKey('Escape');
  assert.equal(esc.defaultPrevented, true);
  assert.equal(esc.propagationStopped, true);
  assert.equal(closedCount, 1);
  assert.equal(dialog.overlay.isConnected, false);
  assert.equal(doc.activeElement, trigger);
});

test('Album dialog mounts in shared modal shell, traps Tab focus, and keeps arrow-key paging', () => {
  const prevDoc = globalThis.document;
  const doc = createMiniDom();
  const menu = doc.createElement('section');
  menu.setAttribute('id', 'menu');
  const bar = doc.createElement('div');
  bar.className = 'topbar-actions';
  menu.appendChild(bar);
  doc.body.appendChild(menu);
  globalThis.document = doc;

  try {
    const feature = createAlbum({
      store: { stickers: { first: 1 } },
      save() {},
      t,
      calmMotion: () => false,
    });
    const menuBtn = doc.querySelector('#menu-album');
    assert.ok(menuBtn, 'album menu button created');
    menuBtn.focus();
    menuBtn.click();

    const card = doc.querySelector('.modal-card.pa-book');
    assert.ok(card, 'album mounted inside .modal-card.pa-book');
    const closeBtn = card.querySelector('.icon-button.modal-close');
    assert.ok(closeBtn, 'album uses shared .icon-button.modal-close');
    assert.equal(doc.activeElement, closeBtn);

    // ArrowRight advances page from 1 to 2.
    const pageBefore = card.querySelector('.pa-page-no').textContent;
    doc.dispatchKey('ArrowRight');
    const pageAfter = card.querySelector('.pa-page-no').textContent;
    assert.notEqual(pageAfter, pageBefore, 'ArrowRight changes album page');

    // Shift+Tab from first control traps focus at the last focusable button inside the album.
    const focusables = card.querySelectorAll('button:not(:disabled)');
    assert.ok(focusables.length >= 2);
    const wrap = doc.dispatchKey('Tab', { shiftKey: true });
    assert.equal(wrap.defaultPrevented, true);
    assert.equal(doc.activeElement, focusables[focusables.length - 1]);

    // Escape closes and restores focus to the menu button.
    doc.dispatchKey('Escape');
    assert.equal(doc.querySelector('.modal-card.pa-book'), null);
    assert.equal(doc.activeElement, menuBtn);
    feature.dispose();
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Daily dialog mounts in shared modal shell, traps Tab focus, and preserves day selection', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const doc = createMiniDom();
  const menu = doc.createElement('section');
  menu.setAttribute('id', 'menu');
  const bar = doc.createElement('div');
  bar.className = 'topbar-actions';
  menu.appendChild(bar);
  doc.body.appendChild(menu);
  globalThis.document = doc;
  globalThis.window = { addEventListener() {}, removeEventListener() {} };

  try {
    const started = [];
    const feature = createDaily({
      store: { unlocked: 10 },
      save() {},
      t,
      calmMotion: () => true,
      startCustomLevel: (level) => started.push(level),
    });
    const menuBtn = doc.querySelector('#menu-daily');
    assert.ok(menuBtn, 'daily menu button created');
    menuBtn.focus();
    menuBtn.click();

    const card = doc.querySelector('.modal-card.pd-sheet');
    assert.ok(card, 'daily mounted inside .modal-card.pd-sheet');
    const closeBtn = card.querySelector('.icon-button.modal-close');
    const days = card.querySelectorAll('.pd-day');
    assert.ok(closeBtn, 'daily uses shared .icon-button.modal-close');
    assert.equal(days.length, 7);
    assert.equal(doc.activeElement, days[0], 'initial focus lands on today button');

    // Tab from the last day wraps to the shared close button.
    days[days.length - 1].focus();
    const wrap = doc.dispatchKey('Tab', { shiftKey: false });
    assert.equal(wrap.defaultPrevented, true);
    assert.equal(doc.activeElement, closeBtn);

    // Clicking a day starts that custom daily level and closes the dialog.
    days[0].click();
    assert.equal(started.length, 1);
    assert.ok(started[0].daily, 'daily level passed to startCustomLevel');
    assert.equal(doc.querySelector('.modal-card.pd-sheet'), null);

    // Re-open and verify Escape closes and restores focus to opener.
    menuBtn.focus();
    menuBtn.click();
    doc.dispatchKey('Escape');
    assert.equal(doc.querySelector('.modal-card.pd-sheet'), null);
    assert.equal(doc.activeElement, menuBtn);
    feature.dispose();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('restart hold indicator drives --hold-progress across RESTART_HOLD_MS without relying on CSS animation', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /#restart-button\.holding::before\s*\{[^}]*scaleY\(var\(--hold-progress,\s*0\)\)/);
  assert.doesNotMatch(css, /#restart-button\.holding::before\s*\{[^}]*animation:/);
  // Calm-motion and prefers-reduced-motion still suppress decorative CSS animations.
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*animation-duration:\s*\.01ms\s*!important/);
  assert.match(css, /body\.calm-motion \*[\s\S]*animation-duration:\s*\.01ms\s*!important/);

  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevNow = performance.now;
  let now = 1000;
  let rafCb = null;
  let nextId = 1;
  performance.now = () => now;
  globalThis.requestAnimationFrame = (cb) => { rafCb = cb; return nextId++; };
  globalThis.cancelAnimationFrame = () => { rafCb = null; };

  try {
    const doc = createMiniDom();
    const button = doc.createElement('button');
    let restarted = 0;
    const fakeUi = { callbacks: { onRestart: () => { restarted++; } }, showToast() {} };
    UI.prototype.bindRestartHold.call(fakeUi, button);

    button.dispatchEvent({ type: 'pointerdown', button: 0, pointerType: 'mouse' });
    assert.equal(button.classList.contains('holding'), true);
    assert.equal(button.style.getPropertyValue('--hold-progress'), '0');

    // Halfway through the 800ms hold window, progress is 0.5 (not snapped to 1 at 0.01ms).
    now += RESTART_HOLD_MS / 2;
    rafCb?.();
    assert.equal(Number(button.style.getPropertyValue('--hold-progress')), 0.5);
    assert.equal(restarted, 0);

    // Cancelling early clears holding state and resets --hold-progress.
    button.dispatchEvent({ type: 'pointerup' });
    assert.equal(button.classList.contains('holding'), false);
    assert.equal(button.style.getPropertyValue('--hold-progress'), '');
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    performance.now = prevNow;
  }
});

/** The restart button with a timer and frames that the test runs by hand. */
function heldRestart(run) {
  const saved = [globalThis.setTimeout, globalThis.clearTimeout, globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame];
  let timer = null;
  const frames = new Map();
  let id = 0;
  globalThis.setTimeout = (fn) => { timer = fn; return 1; };
  globalThis.clearTimeout = () => { timer = null; };
  globalThis.requestAnimationFrame = (fn) => { frames.set(++id, fn); return id; };
  globalThis.cancelAnimationFrame = (frame) => { frames.delete(frame); };
  try {
    const button = createMiniDom().createElement('button');
    const state = { restarted: 0 };
    UI.prototype.bindRestartHold.call({ callbacks: { onRestart: () => { state.restarted++; } }, showToast() {} }, button);
    run({
      state,
      send: (type, timeStamp) => button.dispatchEvent({ type, timeStamp, button: 0, pointerType: 'touch' }),
      timeUp: () => { const fn = timer; timer = null; fn?.(); },
      frame: () => { const due = [...frames.values()]; frames.clear(); for (const fn of due) fn(); },
    });
  } finally {
    [globalThis.setTimeout, globalThis.clearTimeout, globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = saved;
  }
}

test('a tap on restart is a tap, also when a busy page hears the timer first', () => {
  heldRestart(({ state, send, timeUp, frame }) => {
    send('pointerdown', 100);
    timeUp();
    send('pointerup', 300);
    frame();
    assert.equal(state.restarted, 0);
  });
});

test('a long press on restart counts, also when the release is heard before the timer', () => {
  heldRestart(({ state, send, timeUp, frame }) => {
    send('pointerdown', 100);
    send('pointerup', 100 + RESTART_HOLD_MS);
    timeUp();
    frame();
    assert.equal(state.restarted, 1);
    send('pointerdown', 2000);
    timeUp();
    frame();
    assert.equal(state.restarted, 2, 'held on: it restarts without a release');
    send('pointerup', 2000 + RESTART_HOLD_MS + 50);
    assert.equal(state.restarted, 2, 'only once');
  });
});

