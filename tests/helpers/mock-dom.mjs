/** Minimal DOM stub for testing feature UI modules in Node without jsdom. */
export function installMockDom() {
  const byId = new Map();
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.attrs = new Map();
      this.children = [];
      this.listeners = new Map();
      this.style = {};
      this.textContent = '';
      this._className = '';
      this._classes = new Set();
      this.hidden = false;
      this.tabIndex = 0;
      this.offsetWidth = 0;
      this.classList = {
        add: (...names) => names.forEach((n) => this._classes.add(n)),
        remove: (...names) => names.forEach((n) => this._classes.delete(n)),
        toggle: (name, force) => {
          const on = force === undefined ? !this._classes.has(name) : Boolean(force);
          if (on) this._classes.add(name); else this._classes.delete(name);
          return on;
        },
        contains: (name) => this._classes.has(name),
      };
    }
    get id() { return this.attrs.get('id') || ''; }
    set id(value) { this.attrs.set('id', value); byId.set(value, this); }
    get className() { return [...this._classes].join(' '); }
    set className(value) {
      this._className = String(value);
      this._classes = new Set(this._className.split(/\s+/).filter(Boolean));
    }
    set innerHTML(html) {
      this._innerHTML = html;
      this.children = [];
      for (const match of html.matchAll(/<span class="([^"]+)"/g)) {
        const span = new Element('span');
        span.className = match[1];
        this.children.push(span);
      }
    }
    get innerHTML() { return this._innerHTML || ''; }
    setAttribute(name, value) {
      if (name === 'class') this.className = value;
      else this.attrs.set(name, String(value));
    }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    appendChild(child) { this.children.push(child); return child; }
    append(...nodes) { this.children.push(...nodes); }
    remove() { /* no-op */ }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    click() {
      for (const fn of this.listeners.get('click') || []) fn();
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    querySelectorAll(selector) {
      const cls = selector.startsWith('.') ? selector.slice(1) : null;
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (cls ? child._classes.has(cls) : child.tagName === selector.toUpperCase()) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
  }

  const head = new Element('head');
  const layer = new Element('div');
  const prev = globalThis.document;
  globalThis.document = {
    documentElement: { lang: 'nl', dir: 'ltr' },
    title: '',
    head,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new Element(tag),
    createElementNS: (_ns, tag) => new Element(tag),
  };
  return {
    layer,
    createElement: (tag) => new Element(tag),
    restore() { globalThis.document = prev; },
  };
}
