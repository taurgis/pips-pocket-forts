/** @file A small document for tests of the interface: classes, attributes, `innerHTML`, queries and focus. */

/** Minimal DOM harness supporting classList, attributes, querySelector(All), click/keydown, and focus tracking. */
export function createMiniDom() {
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
      append(...nodes) { for (const node of nodes) this.appendChild(node); },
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
