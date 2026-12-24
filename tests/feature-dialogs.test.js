import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openFeatureDialog } from '../src/ui/features/dialog-shell.js';
import { createFeature as createAlbum } from '../src/ui/features/album.js';
import { createFeature as createDaily } from '../src/ui/features/daily.js';
import { UI, RESTART_HOLD_MS } from '../src/ui/ui.js';
import { t } from '../src/ui/i18n.js';

/** Minimal DOM harness supporting classList, attributes, querySelector(All), click/keydown, and focus tracking. */
function createMiniDom() {
  const docListeners = new Map();
  const doc = {
    activeElement: null,
    body: null,
    head: null,
    createElement(tag) { return makeEl(tag); },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    dispatchKey(key, extra = {}) {
      let prevented = false;
      let stopped = false;
      const event = {
        key,
        shiftKey: false,
        ...extra,
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        get defaultPrevented() { return prevented; },
        get propagationStopped() { return stopped; },
      };
      for (const fn of [...(docListeners.get('keydown') || [])]) fn(event);
      return event;
    },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    getElementById(id) { return doc.body.querySelector(`#${id}`); },
  };

  function parseHtmlInto(parent, html) {
    parent.children.length = 0;
    const stack = [parent];
    const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
    let match;
    while ((match = tokenRe.exec(html))) {
      const [, closing, tag, attrStr, selfClose, text] = match;
      if (text !== undefined) {
        if (text.trim()) stack[stack.length - 1]._text += text;
        continue;
      }
      if (closing) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = makeEl(tag.toLowerCase());
      const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
      let am;
      while ((am = attrRe.exec(attrStr || ''))) {
        const name = am[1];
        const value = am[2] ?? am[3] ?? '';
        el.setAttribute(name, value);
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClose && !['input', 'br', 'hr', 'img'].includes(el.tagName)) stack.push(el);
    }
  }

  function matchesSingle(el, sel) {
    let s = sel.trim();
    if (!s) return false;
    let notDisabled = false;
    if (s.includes(':not(:disabled)')) { notDisabled = true; s = s.replace(':not(:disabled)', ''); }
    let notNegTab = false;
    if (s.includes(':not([tabindex="-1"])')) { notNegTab = true; s = s.replace(':not([tabindex="-1"])', ''); }
    if (notDisabled && el.disabled) return false;
    if (notNegTab && el.getAttribute('tabindex') === '-1') return false;

    const attrMatches = [...s.matchAll(/\[([a-zA-Z0-9-]+)(?:=["']?([^\]"']+)["']?)?\]/g)];
    s = s.replace(/\[[^\]]+\]/g, '');
    for (const [, name, val] of attrMatches) {
      if (!el.hasAttribute(name)) return false;
      if (val !== undefined && el.getAttribute(name) !== val) return false;
    }
    const idMatch = s.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      if (el.id !== idMatch[1]) return false;
      s = s.replace(idMatch[0], '');
    }
    const classes = [...s.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
    s = s.replace(/\.[a-zA-Z0-9_-]+/g, '');
    for (const cls of classes) if (!el.classList.contains(cls)) return false;
    const tag = s.trim().toLowerCase();
    if (tag && el.tagName !== tag) return false;
    return true;
  }

  function matchesChain(el, selector) {
    const parts = selector.trim().split(/\s+/);
    if (!matchesSingle(el, parts[parts.length - 1])) return false;
    let cur = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (cur && !matchesSingle(cur, parts[i])) cur = cur.parentNode;
      if (!cur) return false;
      cur = cur.parentNode;
    }
    return true;
  }

  function matches(el, selectorList) {
    return selectorList.split(',').some((part) => matchesChain(el, part));
  }

  function makeEl(tagName) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const styles = new Map();
    const el = {
      tagName: tagName.toLowerCase(),
      children: [],
      parentNode: null,
      _text: '',
      disabled: false,
      hidden: false,
      isConnected: false,
      id: '',
      dataset: {},
      style: {
        setProperty(k, v) { styles.set(k, String(v)); },
        getPropertyValue(k) { return styles.get(k) || ''; },
        removeProperty(k) { styles.delete(k); },
      },
      classList: {
        add(...names) { for (const n of names) if (n) classes.add(n); },
        remove(...names) { for (const n of names) classes.delete(n); },
        contains(n) { return classes.has(n); },
        toggle(n, force) {
          const on = force === undefined ? !classes.has(n) : Boolean(force);
          if (on) classes.add(n); else classes.delete(n);
          return on;
        },
      },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        for (const n of String(v || '').split(/\s+/)) if (n) classes.add(n);
      },
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ''); },
      get innerHTML() { return this._html || ''; },
      set innerHTML(html) {
        this._html = String(html || '');
        parseHtmlInto(this, this._html);
      },
      setAttribute(name, value) {
        const val = String(value ?? '');
        attrs.set(name, val);
        if (name === 'class') this.className = val;
        else if (name === 'id') this.id = val;
        else if (name === 'hidden') this.hidden = true;
        else if (name === 'disabled') this.disabled = true;
        else if (name.startsWith('data-')) {
          const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[key] = val;
        }
      },
      getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
      hasAttribute(name) { return attrs.has(name); },
      appendChild(child) {
        child.parentNode = this;
        const setConn = (node, on) => {
          node.isConnected = on;
          for (const c of node.children) setConn(c, on);
        };
        this.children.push(child);
        if (this.isConnected) setConn(child, true);
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = this;
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx >= 0) this.children.splice(idx, 0, child);
        else this.children.push(child);
        if (this.isConnected) child.isConnected = true;
        return child;
      },
      remove() {
        if (!this.parentNode) return;
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
        this.parentNode = null;
        const clearConn = (node) => {
          node.isConnected = false;
          for (const c of node.children) clearConn(c);
        };
        clearConn(this);
      },
      contains(target) {
        if (target === this) return true;
        for (const c of this.children) if (c.contains(target)) return true;
        return false;
      },
      closest(selector) {
        let cur = this;
        while (cur) {
          if (matches(cur, selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (node) => {
          for (const c of node.children) {
            if (matches(c, selector)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(event) {
        const ev = { target: this, preventDefault() {}, stopPropagation() {}, ...event };
        let cur = this;
        while (cur) {
          for (const fn of [...(cur._listeners.get(ev.type) || [])]) fn(ev);
          cur = cur.parentNode;
        }
      },
      click() { this.dispatchEvent({ type: 'click' }); },
      focus() { doc.activeElement = this; },
      _listeners: listeners,
    };
    return el;
  }

  doc.body = makeEl('body');
  doc.body.isConnected = true;
  doc.head = makeEl('head');
  doc.head.isConnected = true;
  return doc;
}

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

