import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

function createFakeEnv() {
  let now = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const listeners = new Map();
  const resizeObservers = [];

  const doc = {
    hidden: false,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchVisibility(hidden) {
      doc.hidden = hidden;
      for (const fn of listeners.get('visibilitychange') || []) fn();
    },
  };

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe() {}
    disconnect() { this.disconnected = true; }
  }

  const prev = {
    document: globalThis.document,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    performance: globalThis.performance,
  };

  globalThis.document = doc;
  globalThis.ResizeObserver = FakeResizeObserver;
  globalThis.requestAnimationFrame = (cb) => {
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };
  globalThis.performance = { now: () => now };

  return {
    doc,
    rafQueue,
    resizeObservers,
    getNow: () => now,
    advance(ms) { now += ms; },
    flushOneFrame() {
      const first = rafQueue.entries().next();
      if (first.done) return false;
      const [id, cb] = first.value;
      rafQueue.delete(id);
      cb(now);
      return true;
    },
    restore() {
      globalThis.document = prev.document;
      globalThis.ResizeObserver = prev.ResizeObserver;
      globalThis.requestAnimationFrame = prev.requestAnimationFrame;
      globalThis.cancelAnimationFrame = prev.cancelAnimationFrame;
      globalThis.performance = prev.performance;
    },
  };
}

function createFakeRenderer() {
  let pixelRatio = 1;
  let width = 800;
  let height = 600;
  return {
    renderCalls: 0,
    resetCalls: 0,
    outputColorSpace: null,
    toneMapping: null,
    toneMappingExposure: 1,
    shadowMap: { enabled: false, type: null },
    info: {
      autoReset: true,
      render: { calls: 0, triangles: 0 },
      memory: { geometries: 0, textures: 0 },
      reset() { this.render.calls = 0; },
    },
    setPixelRatio(r) { pixelRatio = r; },
    getPixelRatio() { return pixelRatio; },
    setSize(w, h) { width = w; height = h; },
    render() { this.renderCalls += 1; this.info.render.calls += 1; },
    getContext() { return { drawingBufferWidth: width, drawingBufferHeight: height }; },
    dispose() {},
  };
}

function createFakeCanvas(width = 800, height = 600) {
  const listeners = new Map();
  return {
    parentElement: { clientWidth: width, clientHeight: height },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
  };
}

test('Engine setTargetFps(30) skips onFrame and render calls faster than 33.3 ms (~50% reduction at 60 Hz)', async () => {
  const env = createFakeEnv();
  try {
    const { Engine } = await import('../src/render/Engine.js');
    const renderer = createFakeRenderer();
    const frameDts = [];
    const engine = new Engine(createFakeCanvas(), {
      renderer,
      onFrame: (dt) => frameDts.push(dt),
    });

    engine.setTargetFps(30);
    engine.start();

    // Simulate 60 display ticks at 16.67 ms (1 second total).
    for (let i = 0; i < 60; i++) {
      env.advance(16.67);
      assert.equal(env.flushOneFrame(), true);
    }

    assert.equal(frameDts.length, 30, '30 fps pacing should execute half of 60 Hz ticks');
    assert.equal(renderer.renderCalls, 30);
    for (const dt of frameDts) {
      assert.ok(dt >= 0.0333, `expected dt >= 33.3 ms, got ${dt * 1000} ms`);
    }

    // Switching back to 60 fps renders every tick.
    frameDts.length = 0;
    renderer.renderCalls = 0;
    engine.setTargetFps(60);
    for (let i = 0; i < 60; i++) {
      env.advance(16.67);
      assert.equal(env.flushOneFrame(), true);
    }
    assert.equal(frameDts.length, 60);
    assert.equal(renderer.renderCalls, 60);

    engine.dispose();
  } finally {
    env.restore();
  }
});

test('Engine visibilitychange cancels rAF when hidden and resumes only if no app suspend lock is held', async () => {
  const env = createFakeEnv();
  try {
    const { Engine } = await import('../src/render/Engine.js');
    const renderer = createFakeRenderer();
    const suspendEvents = [];
    const frameDts = [];
    const engine = new Engine(createFakeCanvas(), {
      renderer,
      onFrame: (dt) => frameDts.push(dt),
      onSuspendChange: (suspended) => suspendEvents.push(suspended),
    });

    engine.start();
    assert.equal(env.rafQueue.size, 1);

    // Hide tab -> cancels rAF.
    env.doc.dispatchVisibility(true);
    assert.equal(env.rafQueue.size, 0);
    assert.equal(engine.running, false);
    assert.equal(engine.isSuspended, true);
    assert.deepEqual(suspendEvents, [true]);

    // Stay hidden for 5 seconds, then return -> resumes automatically with clamped first dt.
    env.advance(5000);
    env.doc.dispatchVisibility(false);
    assert.equal(env.rafQueue.size, 1);
    assert.equal(engine.running, true);
    assert.deepEqual(suspendEvents, [true, false]);

    env.advance(80); // Simulate a slow first tick after tab switch.
    env.flushOneFrame();
    assert.equal(frameDts.length, 1);
    assert.ok(frameDts[0] <= 1 / 60 + 1e-6, `first dt after resume should be clamped, got ${frameDts[0]}`);

    // Now hold an app suspend lock (e.g. pause modal), hide tab, then return to tab.
    engine.suspend('modal');
    assert.equal(env.rafQueue.size, 0);
    env.doc.dispatchVisibility(true);
    env.doc.dispatchVisibility(false);
    assert.equal(env.rafQueue.size, 0, 'must stay suspended while modal lock is still held');
    assert.equal(engine.running, false);

    // Releasing modal lock resumes rendering.
    engine.resume('modal');
    assert.equal(env.rafQueue.size, 1);
    assert.equal(engine.running, true);

    engine.dispose();
  } finally {
    env.restore();
  }
});

test('Engine suspend stops frames until resume or renderOnce, and resize while suspended renders once without restarting loop', async () => {
  const env = createFakeEnv();
  try {
    const { Engine } = await import('../src/render/Engine.js');
    const renderer = createFakeRenderer();
    const canvas = createFakeCanvas(800, 600);
    let frames = 0;
    let lastDt = -1;
    const engine = new Engine(canvas, {
      renderer,
      onFrame: (dt) => { frames += 1; lastDt = dt; },
    });

    engine.start();
    env.advance(16.67);
    env.flushOneFrame();
    assert.equal(frames, 1);
    assert.equal(renderer.renderCalls, 1);

    engine.suspend('modal');
    assert.equal(env.rafQueue.size, 0);
    assert.equal(engine.running, false);

    // Explicit renderOnce renders one frame with dt=0 without scheduling rAF.
    engine.renderOnce();
    assert.equal(frames, 2);
    assert.equal(lastDt, 0);
    assert.equal(renderer.renderCalls, 2);
    assert.equal(env.rafQueue.size, 0);
    assert.equal(engine.running, false);

    // Resize while suspended renders one updated frame without restarting rAF.
    canvas.parentElement.clientWidth = 1024;
    canvas.parentElement.clientHeight = 768;
    engine.resize();
    assert.equal(frames, 3);
    assert.equal(lastDt, 0);
    assert.equal(renderer.renderCalls, 3);
    assert.equal(env.rafQueue.size, 0);
    assert.equal(engine.running, false);

    // Resume restarts the loop.
    engine.resume('modal');
    assert.equal(env.rafQueue.size, 1);
    assert.equal(engine.running, true);

    // Calling suspend() inside onFrame (e.g. showResult after resultDelay) stops next rAF.
    engine.onFrame = () => { engine.suspend('modal'); };
    env.advance(16.67);
    env.flushOneFrame();
    assert.equal(env.rafQueue.size, 0);
    assert.equal(engine.running, false);

    engine.dispose();
  } finally {
    env.restore();
  }
});

test('BoardScene.updateClouds keeps instanceMatrix.needsUpdate false across repeated frames when reducedMotion is enabled', async () => {
  const { BoardScene } = await import('../src/render/board/BoardScene.js');
  const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');

  const scene = Object.create(BoardScene.prototype);
  scene.reducedMotion = true;
  scene.cloudSmoke = false;
  scene.cloudsDirty = true;
  scene.levelRoot = new THREE.Group();
  scene.engine = { setSkyGradient() {} };
  scene.refreshWeather = () => {};
  scene.updateBalloonVisibility = () => {};
  scene.cloudData = [
    { x: 0, y: -2, z: 0, sx: 1, sy: 0.5, sz: 0.8, phase: 0.4 },
    { x: 1, y: -2, z: 1, sx: 1, sy: 0.5, sz: 0.8, phase: 1.2 },
  ];
  scene.cloudMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 6, 4),
    new THREE.MeshBasicMaterial(),
    scene.cloudData.length,
  );
  scene.cloudMesh.count = scene.cloudData.length;

  // Three.js BufferAttribute.needsUpdate is write-only (increments .version).
  // Spy on both .version and a readable flag to verify uploads stay false.
  let needsUpdateFlag = false;
  const attr = scene.cloudMesh.instanceMatrix;
  const protoDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Object.getPrototypeOf(attr)), 'needsUpdate');
  Object.defineProperty(attr, 'needsUpdate', {
    get() { return needsUpdateFlag; },
    set(value) {
      needsUpdateFlag = Boolean(value);
      if (protoDesc?.set) protoDesc.set.call(this, value);
    },
    configurable: true,
  });

  // Initial update populates static rest matrices once.
  const v0 = attr.version;
  scene.updateClouds(0);
  assert.equal(attr.needsUpdate, true);
  assert.equal(attr.version, v0 + 1);

  // Simulate renderer clearing needsUpdate after GPU upload.
  attr.needsUpdate = false;
  const vUploaded = attr.version;

  // Repeated frames under reducedMotion must skip matrix uploads.
  for (let t = 1; t <= 10; t++) {
    scene.updateClouds(t * 0.5);
    assert.equal(attr.needsUpdate, false, `frame ${t} should not upload cloud matrices under reducedMotion`);
    assert.equal(attr.version, vUploaded, `frame ${t} should not increment instanceMatrix.version`);
  }

  // Disabling reducedMotion resumes normal cloud updates.
  scene.setReducedMotion(false);
  attr.needsUpdate = false;
  scene.updateClouds(6);
  assert.equal(attr.needsUpdate, true);
  assert.equal(attr.version, vUploaded + 1);

  // Re-enabling reducedMotion snaps clouds once, then stays false on subsequent frames.
  scene.setReducedMotion(true);
  attr.needsUpdate = false;
  scene.updateClouds(7);
  assert.equal(attr.needsUpdate, true, 'toggling reducedMotion should snap clouds once');
  attr.needsUpdate = false;
  const vSnapped = attr.version;
  scene.updateClouds(8);
  assert.equal(attr.needsUpdate, false, 'subsequent frames after snap must keep needsUpdate false');
  assert.equal(attr.version, vSnapped);

  // Changing quality count while reducedMotion is true dirties clouds once, then stays false.
  scene.setQuality(QUALITY_PRESETS.low);
  attr.needsUpdate = false;
  scene.updateClouds(9);
  assert.equal(attr.needsUpdate, true);
  attr.needsUpdate = false;
  const vAfterQuality = attr.version;
  scene.updateClouds(10);
  assert.equal(attr.needsUpdate, false);
  assert.equal(attr.version, vAfterQuality);

  scene.cloudMesh.geometry.dispose();
  scene.cloudMesh.material.dispose();
});
