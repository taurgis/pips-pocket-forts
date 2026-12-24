import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Backdrop } from '../src/render/backdrop.js';
import { Engine } from '../src/render/Engine.js';
import { ensureLocale, setLocale, t } from '../src/ui/i18n.js';

function makeFakeElement(id = '') {
  const listeners = new Map();
  const classes = new Set();
  const el = {
    id,
    dataset: {},
    textContent: '',
    isConnected: true,
    focused: false,
    onclick: null,
    children: [],
    parentElement: null,
    classList: {
      add(...names) { for (const n of names) classes.add(n); },
      remove(...names) { for (const n of names) classes.delete(n); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) classes.delete(name);
          else classes.add(name);
        } else if (force) classes.add(name);
        else classes.delete(name);
      },
      contains(name) { return classes.has(name); },
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn(event);
    },
    focus() {
      this.focused = true;
      if (globalThis.document) globalThis.document.activeElement = this;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains(target) { return target === this || this.children.includes(target); },
    setAttribute() {},
    getAttribute() { return ''; },
  };
  return el;
}

function makeEngineStub({ onContextLost = () => {}, onContextRestored = () => {}, onFrame = () => {}, onResize = () => {} } = {}) {
  const canvas = makeFakeElement('game-canvas');
  canvas.parentElement = { clientWidth: 800, clientHeight: 600 };
  let disposedRenderer = false;
  let sizeCalls = 0;
  let renderCalls = 0;
  let rafCounter = 0;
  const cancelled = [];

  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;
  const prevPerf = globalThis.performance;

  const docListeners = new Map();
  globalThis.document = {
    documentElement: { lang: 'en', dir: 'ltr' },
    title: '',
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext() {
            return {
              createLinearGradient() { return { addColorStop() {} }; },
              fillRect() {},
              fillStyle: '',
            };
          },
        };
      }
      return makeFakeElement();
    },
  };
  globalThis.requestAnimationFrame = () => ++rafCounter;
  globalThis.cancelAnimationFrame = (id) => { cancelled.push(id); };
  globalThis.performance = { now: () => 100 };

  const engine = Object.create(Engine.prototype);
  engine.canvas = canvas;
  engine.onFrame = onFrame;
  engine.onResize = onResize;
  engine.onContextLost = onContextLost;
  engine.onContextRestored = onContextRestored;
  engine.renderer = {
    info: { reset() {}, render: {}, memory: {} },
    setSize() { sizeCalls++; },
    render() { renderCalls++; },
    dispose() { disposedRenderer = true; },
    getPixelRatio() { return 1; },
    getContext() { return { drawingBufferWidth: 800, drawingBufferHeight: 600 }; },
  };
  engine.postFX = null;
  engine.scene = { background: null, fog: { color: { set() {} } } };
  engine.envColor = '#b9e3d7';
  engine.backdrop = new Backdrop(engine.renderer, engine.scene);
  engine.camera = {};
  engine.running = false;
  engine.contextLost = false;
  engine.elapsed = 0;
  engine.last = 0;
  engine.raf = 0;
  engine.frame = Engine.prototype.frame.bind(engine);
  engine.resize = Engine.prototype.resize.bind(engine);
  engine.handleContextLost = Engine.prototype.handleContextLost.bind(engine);
  engine.handleContextRestored = Engine.prototype.handleContextRestored.bind(engine);
  engine.resizeObserver = { disconnect() {} };
  engine.visibilityChange = () => {};
  document.addEventListener('visibilitychange', engine.visibilityChange);
  canvas.addEventListener('webglcontextlost', engine.handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', engine.handleContextRestored, false);
  engine.applyBackground();

  const cleanup = () => {
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
    globalThis.performance = prevPerf;
  };

  return {
    engine,
    canvas,
    get sizeCalls() { return sizeCalls; },
    get renderCalls() { return renderCalls; },
    get disposedRenderer() { return disposedRenderer; },
    cancelled,
    cleanup,
  };
}

test('Engine handles webglcontextlost, stops loop, blocks frame/start/render, and removes listeners on dispose', () => {
  let lostCount = 0;
  let frameCalls = 0;
  const ctx = makeEngineStub({
    onContextLost: () => { lostCount++; },
    onFrame: () => { frameCalls++; },
  });
  try {
    const { engine, canvas } = ctx;
    assert.equal(canvas.listenerCount('webglcontextlost'), 1);
    assert.equal(canvas.listenerCount('webglcontextrestored'), 1);

    engine.start();
    assert.equal(engine.running, true);
    engine.frame(116);
    assert.equal(frameCalls, 1);
    assert.equal(ctx.renderCalls, 1);

    let prevented = false;
    canvas.dispatch('webglcontextlost', { preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.equal(engine.contextLost, true);
    assert.equal(engine.running, false);
    assert.equal(lostCount, 1);

    // Duplicate contextlost while already lost is ignored.
    canvas.dispatch('webglcontextlost', { preventDefault() {} });
    assert.equal(lostCount, 1);

    // Loop and rendering stay blocked while context is lost.
    engine.start();
    assert.equal(engine.running, false);
    engine.frame(132);
    engine.render(0.016);
    assert.equal(frameCalls, 1);
    assert.equal(ctx.renderCalls, 1);

    engine.dispose();
    assert.equal(canvas.listenerCount('webglcontextlost'), 0);
    assert.equal(canvas.listenerCount('webglcontextrestored'), 0);
    assert.equal(ctx.disposedRenderer, true);
  } finally {
    ctx.cleanup();
  }
});

test('Engine restores the sky colour, frees the old picture, recreates active PostFX, resizes, and notifies on webglcontextrestored', () => {
  let restoredCount = 0;
  let resizeCount = 0;
  const ctx = makeEngineStub({
    onContextRestored: () => { restoredCount++; },
    onResize: () => { resizeCount++; },
  });
  try {
    const { engine, canvas } = ctx;
    const oldBackground = engine.scene.background;
    assert.ok(oldBackground);
    let freed = 0;
    engine.backdrop.picture = { dispose() { freed++; } };

    let disposedPostFX = 0;
    let createdPostFX = 0;
    let postFXSetSizeCalls = 0;
    class FakePostFX {
      constructor(eng) {
        createdPostFX++;
        this.engine = eng;
        this.enabled = true;
      }
      setSize() { postFXSetSizeCalls++; }
      render() {}
      dispose() {
        disposedPostFX++;
        this.enabled = false;
      }
    }
    const initialPostFX = new FakePostFX(engine);
    engine.postFX = initialPostFX;

    canvas.dispatch('webglcontextlost', { preventDefault() {} });
    assert.equal(engine.contextLost, true);

    canvas.dispatch('webglcontextrestored', {});
    assert.equal(engine.contextLost, false);
    assert.notEqual(engine.scene.background, oldBackground, 'background rebuilt on restore');
    assert.equal(freed, 1, 'the picture of the lost canvas is freed');
    assert.equal(disposedPostFX, 1, 'old PostFX disposed');
    assert.equal(createdPostFX, 2, 'new PostFX created when active');
    assert.notEqual(engine.postFX, initialPostFX);
    assert.equal(engine.postFX.enabled, true);
    assert.equal(postFXSetSizeCalls, 1, 'restored PostFX resized');
    assert.equal(resizeCount, 1);
    assert.equal(restoredCount, 1);

    // When PostFX is disabled (e.g. medium/low tier), restore disposes stale PostFX without recreating it.
    engine.postFX.enabled = false;
    canvas.dispatch('webglcontextlost', { preventDefault() {} });
    canvas.dispatch('webglcontextrestored', {});
    assert.equal(disposedPostFX, 2);
    assert.equal(createdPostFX, 2);
    assert.equal(engine.postFX, null);
  } finally {
    ctx.cleanup();
  }
});

test('UI context recovery overlay shows, reveals reload button after timeout, and boot error hides #loading', async () => {
  const prevDoc = globalThis.document;
  const elements = {};
  for (const id of [
    'loading', 'unsupported', 'context-recovery', 'recovery-title', 'recovery-text',
    'recovery-progress', 'recovery-actions', 'recovery-reload', 'boot-error', 'boot-error-reload',
  ]) {
    elements[id] = makeFakeElement(id);
  }
  elements['unsupported'].classList.add('is-hidden');
  elements['context-recovery'].classList.add('is-hidden');
  elements['recovery-actions'].classList.add('is-hidden');
  elements['boot-error'].classList.add('is-hidden');

  const previousTrigger = makeFakeElement('game-canvas');
  globalThis.document = {
    documentElement: { lang: 'en', dir: 'ltr' },
    title: '',
    activeElement: previousTrigger,
    querySelectorAll() { return []; },
  };

  try {
    const { UI } = await import('../src/ui/ui.js');
    setLocale('en');
    const ui = Object.create(UI.prototype);
    ui.elements = elements;
    ui.recoveryTimer = null;
    ui.recoveryLastFocus = null;
    ui.modalType = null;

    let reloaded = 0;
    ui.showContextRecovery({ timeoutMs: 25, onReload: () => { reloaded++; } });
    assert.equal(elements['context-recovery'].classList.contains('is-hidden'), false);
    assert.equal(elements['recovery-actions'].classList.contains('is-hidden'), true);
    assert.equal(elements['recovery-title'].textContent, t('recovery.title'));
    assert.equal(elements['recovery-text'].textContent, t('recovery.text'));
    assert.equal(globalThis.document.activeElement, elements['context-recovery']);

    await new Promise((resolve) => setTimeout(resolve, 45));
    assert.equal(elements['recovery-actions'].classList.contains('is-hidden'), false);
    assert.equal(elements['recovery-progress'].classList.contains('is-hidden'), true);
    assert.equal(elements['recovery-text'].textContent, t('recovery.stalled'));
    assert.equal(globalThis.document.activeElement, elements['recovery-reload']);

    elements['recovery-reload'].onclick();
    assert.equal(reloaded, 1);

    ui.hideContextRecovery(true);
    assert.equal(elements['context-recovery'].classList.contains('is-hidden'), true);
    assert.equal(globalThis.document.activeElement, previousTrigger);

    // Boot error hides #loading, keeps #unsupported hidden, focuses reload button.
    let bootReloaded = 0;
    ui.showBootError(() => { bootReloaded++; });
    assert.equal(elements['loading'].classList.contains('is-hidden'), true);
    assert.equal(elements['loading'].classList.contains('done'), true);
    assert.equal(elements['unsupported'].classList.contains('is-hidden'), true);
    assert.equal(elements['boot-error'].classList.contains('is-hidden'), false);
    assert.equal(globalThis.document.activeElement, elements['boot-error-reload']);
    elements['boot-error-reload'].onclick();
    assert.equal(bootReloaded, 1);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('all four original locales define recovery and bootError copy without missing keys', async () => {
  for (const locale of ['nl', 'fr', 'de', 'en']) await ensureLocale(locale);
  const prevDoc = globalThis.document;
  globalThis.document = { documentElement: { lang: '', dir: '' }, title: '' };
  try {
    const requiredKeys = [
      'recovery.title', 'recovery.text', 'recovery.stalled', 'recovery.reload',
      'bootError.title', 'bootError.text', 'bootError.reload',
    ];
    for (const locale of ['nl', 'fr', 'de', 'en']) {
      setLocale(locale);
      for (const key of requiredKeys) {
        const value = t(key);
        assert.notEqual(value, key, `${locale} is missing ${key}`);
        assert.ok(value.trim().length > 2, `${locale} ${key} should be non-empty`);
      }
    }
  } finally {
    globalThis.document = prevDoc;
  }
});

test('after a lost canvas a tier change moves the effects the engine holds now', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const sync = main.slice(main.indexOf('function syncPostFX('), main.indexOf('const callbacks = {'));
  assert.match(sync, /const effects = engine\.postFX;/);
  assert.doesNotMatch(sync, /then\(\(effects\)/);
});

test('index.html exposes accessible alertdialog overlays and main.js guards boot() with .catch()', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="context-recovery"[^>]*role="alertdialog"[^>]*aria-modal="true"/);
  assert.match(html, /id="boot-error"[^>]*role="alertdialog"[^>]*aria-modal="true"/);
  assert.match(html, /id="recovery-reload"/);
  assert.match(html, /id="boot-error-reload"/);

  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(!window\.__PIP_UNSUPPORTED__\) boot\(\)\.catch\(handleBootFailure\);/);
  assert.match(main, /onContextLost:\s*handleContextLost/);
  assert.match(main, /onContextRestored:\s*handleContextRestored/);
});
