import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FOCUSABLE_SELECTOR,
  getFocusableElements,
  createDialogController,
} from '../src/ui/dialog-controller.js';

function createMockElement(tag, { id = '', attrs = {}, classes = [], disabled = false, hidden = false } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const classSet = new Set(classes);
  const el = {
    tagName: tag.toUpperCase(),
    id,
    disabled,
    hidden,
    inert: attrMap.has('inert'),
    parentElement: null,
    children: [],
    isConnected: true,
    focused: 0,
    classList: {
      contains: (name) => classSet.has(name),
      add: (name) => classSet.add(name),
      remove: (name) => classSet.delete(name),
    },
    getAttribute: (name) => (attrMap.has(name) ? attrMap.get(name) : null),
    setAttribute: (name, value) => { attrMap.set(name, String(value)); },
    removeAttribute: (name) => { attrMap.delete(name); },
    hasAttribute: (name) => attrMap.has(name),
    append(...nodes) {
      for (const node of nodes) {
        node.parentElement = el;
        el.children.push(node);
      }
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    focus() {
      el.focused += 1;
      if (el._doc) el._doc.activeElement = el;
    },
    compareDocumentPosition(other) {
      if (!el._order || !other?._order || el === other) return 0;
      return el._order < other._order ? 4 : 2;
    },
    querySelectorAll() {
      return el._queryMatches || [];
    },
  };
  return el;
}

function createMockDoc(elementsById = {}) {
  const listeners = new Map();
  const doc = {
    activeElement: null,
    getElementById: (id) => elementsById[id] || null,
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      if (!listeners.has(key)) listeners.set(key, new Set());
      listeners.get(key).add(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      listeners.get(key)?.delete(fn);
    },
    dispatchKey(key, { shiftKey = false } = {}) {
      let prevented = false;
      let stopped = false;
      const event = {
        key,
        shiftKey,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        get defaultPrevented() { return prevented; },
        get propagationStopped() { return stopped; },
      };
      for (const fn of listeners.get('keydown:true') || []) fn(event);
      return event;
    },
  };
  for (const el of Object.values(elementsById)) el._doc = doc;
  return doc;
}

test('FOCUSABLE_SELECTOR excludes SVG <use href> and targets real interactive controls', () => {
  assert.ok(FOCUSABLE_SELECTOR.includes('a[href]'));
  assert.ok(!/(^|,\s*)\[href\]/.test(FOCUSABLE_SELECTOR), 'never uses bare [href]');
  assert.ok(FOCUSABLE_SELECTOR.includes('button:not(:disabled)'));
  assert.ok(FOCUSABLE_SELECTOR.includes('input:not(:disabled)'));
  assert.ok(FOCUSABLE_SELECTOR.includes('select:not(:disabled)'));
  assert.ok(FOCUSABLE_SELECTOR.includes('textarea:not(:disabled)'));
  assert.ok(FOCUSABLE_SELECTOR.includes('[tabindex]:not([tabindex="-1"])'));
});

test('getFocusableElements filters hidden, disabled, inert, and aria-hidden nodes', () => {
  const container = createMockElement('section');
  const visibleBtn = createMockElement('button', { id: 'ok' });
  const disabledBtn = createMockElement('button', { id: 'dis', disabled: true });
  const hiddenBtn = createMockElement('button', { id: 'hid', hidden: true });
  const hiddenWrap = createMockElement('div', { classes: ['is-hidden'] });
  const insideHidden = createMockElement('button', { id: 'nested-hid' });
  hiddenWrap.append(insideHidden);
  const inertWrap = createMockElement('div', { attrs: { inert: '' } });
  const insideInert = createMockElement('button', { id: 'nested-inert' });
  inertWrap.append(insideInert);
  const negTab = createMockElement('h2', { id: 'title', attrs: { tabindex: '-1' } });
  const input = createMockElement('input', { id: 'gate-input' });

  container.append(visibleBtn, disabledBtn, hiddenBtn, hiddenWrap, inertWrap, negTab, input);
  container._queryMatches = [visibleBtn, disabledBtn, hiddenBtn, insideHidden, insideInert, negTab, input];

  const result = getFocusableElements(container);
  assert.deepEqual(result.map((el) => el.id), ['ok', 'gate-input']);
});

test('Tab and Shift+Tab trap cycles strictly inside active dialog including from heading', () => {
  const trigger = createMockElement('button', { id: 'trigger' });
  const dialog = createMockElement('section', { id: 'modal-card' });
  const heading = createMockElement('h2', { id: 'modal-title', attrs: { tabindex: '-1' } });
  const first = createMockElement('button', { id: 'first' });
  const last = createMockElement('button', { id: 'last' });
  heading._order = 1;
  first._order = 2;
  last._order = 3;
  dialog.append(heading, first, last);
  dialog._queryMatches = [first, last];

  const doc = createMockDoc({ trigger, 'modal-card': dialog });
  for (const el of [trigger, dialog, heading, first, last]) el._doc = doc;
  doc.activeElement = trigger;

  const ctrl = createDialogController(doc);
  ctrl.open({ element: dialog, onClose: () => ctrl.close(dialog) });

  // Focus on last -> Tab wraps to first
  last.focus();
  let ev = doc.dispatchKey('Tab');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, first);

  // Focus on first -> Shift+Tab wraps to last
  ev = doc.dispatchKey('Tab', { shiftKey: true });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, last);

  // Focus on heading (precedes first) -> Shift+Tab wraps to last
  heading.focus();
  ev = doc.dispatchKey('Tab', { shiftKey: true });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, last);

  // Focus outside dialog -> Tab brings focus to first
  doc.activeElement = trigger;
  ev = doc.dispatchKey('Tab');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(doc.activeElement, first);

  ctrl.close(dialog);
  assert.equal(doc.activeElement, trigger);
});

test('background containers receive inert and aria-hidden="true" on open and restore prior states on close', () => {
  const menu = createMockElement('section', { id: 'menu' });
  const scene = createMockElement('main', { id: 'scene-wrap' });
  const levelSelect = createMockElement('section', { id: 'level-select', attrs: { 'aria-hidden': 'false' } });
  const hud = createMockElement('header', { id: 'game-hud', attrs: { 'aria-hidden': 'true' } });
  const modalRoot = createMockElement('div', { id: 'modal' });
  const modalCard = createMockElement('section', { id: 'modal-card' });
  modalRoot.append(modalCard);

  const doc = createMockDoc({
    menu,
    'scene-wrap': scene,
    'level-select': levelSelect,
    'game-hud': hud,
    modal: modalRoot,
    'modal-card': modalCard,
  });

  const ctrl = createDialogController(doc);
  ctrl.open({ element: modalCard, root: modalRoot, onClose: () => ctrl.close(modalCard) });

  for (const el of [menu, scene, levelSelect, hud]) {
    assert.equal(el.hasAttribute('inert'), true, `${el.id} has inert`);
    assert.equal(el.inert, true, `${el.id}.inert is true`);
    assert.equal(el.getAttribute('aria-hidden'), 'true', `${el.id} has aria-hidden="true"`);
  }
  assert.equal(modalRoot.hasAttribute('inert'), false);

  ctrl.close(modalCard);
  assert.equal(menu.hasAttribute('inert'), false);
  assert.equal(menu.getAttribute('aria-hidden'), null);
  assert.equal(scene.hasAttribute('inert'), false);
  assert.equal(scene.getAttribute('aria-hidden'), null);
  assert.equal(levelSelect.getAttribute('aria-hidden'), 'false');
  assert.equal(hud.getAttribute('aria-hidden'), 'true');
});

test('single-dialog exclusivity and closeActiveDialog prevent stacked dialogs and restore focus cleanly', () => {
  const trigger = createMockElement('button', { id: 'open-result' });
  const resultDialog = createMockElement('section', { id: 'modal-card' });
  const stickerBtn = createMockElement('button', { id: 'result-sticker' });
  resultDialog.append(stickerBtn);
  const albumDialog = createMockElement('div', { id: 'album' });

  const doc = createMockDoc({ 'open-result': trigger, 'modal-card': resultDialog, album: albumDialog });
  for (const el of [trigger, resultDialog, stickerBtn, albumDialog]) el._doc = doc;
  doc.activeElement = trigger;

  const ctrl = createDialogController(doc);
  let resultClosed = 0;
  let albumClosed = 0;

  ctrl.open({
    element: resultDialog,
    onClose: ({ restoreFocus } = {}) => {
      resultClosed += 1;
      ctrl.close(resultDialog, { restoreFocus });
    },
  });

  // Focus is inside Result modal on the sticker button when opening Album
  stickerBtn.focus();
  ctrl.open({
    element: albumDialog,
    onClose: ({ restoreFocus } = {}) => {
      albumClosed += 1;
      ctrl.close(albumDialog, { restoreFocus });
    },
  });

  assert.equal(resultClosed, 1, 'Result modal closed before Album opened');
  assert.equal(ctrl.getActive().element, albumDialog);

  // Escape closes Album and restores focus to original trigger (not detached Result button)
  const ev = doc.dispatchKey('Escape');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(albumClosed, 1);
  assert.equal(ctrl.getActive(), null);
  assert.equal(doc.activeElement, trigger);
});

test('source guards: ui.js, album.js, and daily.js route through DialogController and gate uses form input', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const ui = read('../src/ui/ui.js');
  const album = read('../src/ui/features/album.js');
  const daily = read('../src/ui/features/daily.js');

  assert.ok(ui.includes("from './dialog-controller.js'"), 'ui.js imports dialog-controller');
  assert.ok(!ui.includes('[href]'), 'ui.js no longer queries bare [href]');
  assert.ok(!ui.includes('event.target === document.body'), 'ui.js no longer captures global Enter on body');
  assert.ok(!/\/\^\\d\$\/\.test\(event\.key\)/.test(ui), 'ui.js no longer captures bare digits globally');
  assert.match(ui, /<form id="gate-form"/, 'renderGate uses a form');
  assert.match(ui, /<input id="gate-input"[^>]*type="text"[^>]*inputmode="numeric"/, 'renderGate uses numeric text input');
  assert.match(ui, /type="submit" class="gate-key gate-key--ok"/, 'gate OK button is type="submit"');

  assert.ok(album.includes('dialogController.open('), 'album.js registers with dialogController');
  assert.ok(album.includes('dialogController.closeActiveDialog()'), 'album.js uses closeActiveDialog');
  assert.ok(!album.includes('[data-modal-close]'), 'album.js no longer clicks [data-modal-close]');

  assert.ok(daily.includes('dialogController.open('), 'daily.js registers with dialogController');
  assert.ok(daily.includes('dialogController.closeActiveDialog()'), 'daily.js uses closeActiveDialog');
  assert.ok(!daily.includes('[data-modal-close]'), 'daily.js no longer clicks [data-modal-close]');
});
