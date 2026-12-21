import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { focusScreen, bindTablist } from '../src/ui/focus-manager.js';

function createMockElement(tagName, attrs = {}) {
  const attributes = new Map(Object.entries(attrs).map(([k, v]) => [k, String(v)]));
  const classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
  const listeners = new Map();
  const children = [];
  let focusCalls = [];

  const el = {
    tagName: tagName.toUpperCase(),
    isConnected: true,
    disabled: false,
    dataset: {},
    parentElement: null,
    children,
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const next = force === undefined ? !classes.has(name) : Boolean(force);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
    },
    getAttribute: (name) => (attributes.has(name) ? attributes.get(name) : null),
    setAttribute: (name, value) => attributes.set(name, String(value)),
    hasAttribute: (name) => attributes.has(name),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent: (event) => {
      const set = listeners.get(event.type);
      if (!set) return;
      for (const fn of [...set]) fn(event);
    },
    focus: (opts) => {
      focusCalls.push(opts);
      if (globalThis.document) globalThis.document.activeElement = el;
    },
    get focusCalls() { return focusCalls; },
    append: (...nodes) => {
      for (const node of nodes) {
        node.parentElement = el;
        children.push(node);
      }
    },
    contains: (node) => {
      let cur = node;
      while (cur) {
        if (cur === el) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    closest: (selector) => {
      let cur = el;
      while (cur) {
        if (selector === '[role="tab"]' && cur.getAttribute('role') === 'tab') return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll: (selector) => {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (selector === '[role="tab"]' && child.getAttribute('role') === 'tab') out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
  };
  return el;
}

test('focusScreen sets tabindex="-1" on headings and focuses them', () => {
  const heading = createMockElement('h2');
  assert.equal(focusScreen(heading), true);
  assert.equal(heading.getAttribute('tabindex'), '-1');
  assert.equal(heading.focusCalls.length, 1);
  assert.deepEqual(heading.focusCalls[0], { preventScroll: false });
});

test('focusScreen preserves existing tabindex and natively focusable controls', () => {
  const button = createMockElement('button');
  assert.equal(focusScreen(button, { preventScroll: true }), true);
  assert.equal(button.hasAttribute('tabindex'), false);
  assert.deepEqual(button.focusCalls[0], { preventScroll: true });

  const canvas = createMockElement('canvas', { tabindex: '0' });
  assert.equal(focusScreen(canvas), true);
  assert.equal(canvas.getAttribute('tabindex'), '0');
});

test('focusScreen ignores null or disconnected elements', () => {
  assert.equal(focusScreen(null), false);
  assert.equal(focusScreen(undefined), false);
  const detached = createMockElement('button');
  detached.isConnected = false;
  assert.equal(focusScreen(detached), false);
  assert.equal(detached.focusCalls.length, 0);
});

test('bindTablist manages roving tabindex, aria-selected, arrow keys, Home/End, and click delegation', () => {
  const container = createMockElement('div');
  const tabs = ['time', 'game', 'saves'].map((id, idx) => {
    const btn = createMockElement('button', {
      role: 'tab',
      'aria-selected': idx === 0 ? 'true' : 'false',
      class: idx === 0 ? 'active' : '',
    });
    btn.dataset.id = id;
    return btn;
  });
  container.append(...tabs);

  const selected = [];
  const controller = bindTablist(container, {
    onSelect: (tab, index) => selected.push(`${tab.dataset.id}:${index}`),
  });

  assert.equal(container.getAttribute('role'), 'tablist');
  assert.deepEqual(tabs.map((t) => t.getAttribute('aria-selected')), ['true', 'false', 'false']);
  assert.deepEqual(tabs.map((t) => t.getAttribute('tabindex')), ['0', '-1', '-1']);

  const fireKey = (target, key) => {
    let prevented = false;
    container.dispatchEvent({
      type: 'keydown',
      key,
      target,
      preventDefault: () => { prevented = true; },
    });
    return prevented;
  };

  // ArrowRight moves 0 -> 1
  assert.equal(fireKey(tabs[0], 'ArrowRight'), true);
  assert.deepEqual(tabs.map((t) => t.getAttribute('aria-selected')), ['false', 'true', 'false']);
  assert.deepEqual(tabs.map((t) => t.getAttribute('tabindex')), ['-1', '0', '-1']);
  assert.equal(tabs[1].focusCalls.length, 1);
  assert.deepEqual(selected, ['game:1']);

  // ArrowDown moves 1 -> 2
  assert.equal(fireKey(tabs[1], 'ArrowDown'), true);
  assert.deepEqual(tabs.map((t) => t.getAttribute('aria-selected')), ['false', 'false', 'true']);
  assert.deepEqual(selected, ['game:1', 'saves:2']);

  // ArrowRight wraps 2 -> 0
  assert.equal(fireKey(tabs[2], 'ArrowRight'), true);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.equal(tabs[0].getAttribute('tabindex'), '0');

  // ArrowLeft wraps 0 -> 2
  assert.equal(fireKey(tabs[0], 'ArrowLeft'), true);
  assert.equal(tabs[2].getAttribute('aria-selected'), 'true');

  // Home moves to 0, End moves to 2
  assert.equal(fireKey(tabs[2], 'Home'), true);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.equal(fireKey(tabs[0], 'End'), true);
  assert.equal(tabs[2].getAttribute('aria-selected'), 'true');

  // Click delegation activates clicked tab without re-creating it
  container.dispatchEvent({ type: 'click', target: tabs[1] });
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  assert.equal(tabs[1].getAttribute('tabindex'), '0');
  assert.equal(tabs[1].classList.contains('active'), true);

  // sync updates state without notifying onSelect
  const countBeforeSync = selected.length;
  controller.sync(0);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
  assert.equal(selected.length, countBeforeSync);

  // destroy detaches listeners
  controller.destroy();
  assert.equal(fireKey(tabs[0], 'ArrowRight'), false);
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true');
});

test('in-place update guards: chapter tabs, grown-ups corner, and sticker album slots', () => {
  const ui = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  const album = readFileSync(new URL('../src/ui/features/album.js', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

  // Island Map keeps tablist mounted and updates panel in place
  assert.match(ui, /renderChapterPanel\(\)/);
  assert.match(ui, /id = 'chapter-panel'/);
  assert.match(ui, /tabs\.setAttribute\('role', 'tablist'\)/);
  assert.match(ui, /button\.setAttribute\('role', 'tab'\)/);

  // Screen focus handoff in ui.js and main.js
  assert.match(ui, /focusScreen\(target\)/);
  assert.match(ui, /focusScreen\(this\.elements\['level-select'\]\.querySelector\('h2'\)/);
  assert.match(main, /focusScreen\(canvas/);

  // Sticker Album uses aria-pressed and in-place selectSlot without rewriting .pa-grid.innerHTML
  assert.match(album, /aria-pressed="\$\{id === selected\}"/);
  assert.match(album, /function selectSlot\(id\)/);
  assert.match(album, /else if \(target\.dataset\.id\) \{ selectSlot\(target\.dataset\.id\); \}/);
});
