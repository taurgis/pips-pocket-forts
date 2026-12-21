// SPDX-License-Identifier: MIT
/*
 * Browser-side probe for tools/postfx-ab.mjs. Injected with agent-browser eval;
 * this file is intentionally not imported by the application or the dist build.
 *
 * The scene is frozen, but Engine keeps rendering. That distinction matters:
 * screenshotting a stopped WebGLRenderer can capture a cleared drawing buffer.
 */
(() => {
  const board = window.__PIP__?.getBoard();
  const engine = board?.engine;
  if (!board || !engine) throw new Error('PostFX probe requires window.__PIP__.getBoard().engine');

  const gl = engine.renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const pixels = new Map();
  let pendingCapture = null;
  let latest = null;
  let activeMode = 'baseline';

  // Freeze simulation/scene animation, not presentation. Quality sampling is
  // frozen too, so an auto-tier change cannot invalidate an A/B mid-capture.
  engine.onFrame = () => {};

  function setMode(mode) {
    const post = engine.postFX;
    const bloom = post?.bloom;
    if (['baseline', 'retuned', 'documented'].includes(mode) && !bloom) {
      throw new Error(`Mode ${mode} requires the legacy UnrealBloomPass`);
    }
    if (post) {
      post.enabled = mode !== 'direct';
      if (bloom) {
        bloom.enabled = !['bypass', 'after', 'direct'].includes(mode);
        if (mode === 'baseline' || mode === 'bypass') {
          Object.assign(bloom, { threshold: 1.05, strength: 0.045, radius: 0.18 });
        } else if (mode === 'retuned') {
          Object.assign(bloom, { threshold: 0.9, strength: 0.18, radius: 0.3 });
        } else if (mode === 'documented') {
          Object.assign(bloom, { threshold: 0.85, strength: 0.25, radius: 0.4 });
        }
      }
    }
    activeMode = mode;
    board.update(0, 8, window.__PIP__.getGame() || window.__PIP__.getDemo(), {});
    return mode;
  }

  function particleStats() {
    const effects = board.effects;
    const weather = board.weatherMesh?.count || 0;
    const base = effects?.getStats?.() || {
      active: effects?.mesh?.count || 0,
      limit: effects?.limit ?? null,
      capacity: effects?.maxParticles ?? null,
    };
    return {
      ...base,
      weather,
      combinedActive: weather + (base.active || 0),
      combinedLimit: weather + (base.limit || 0),
    };
  }

  function snapshot() {
    const post = engine.postFX;
    const bloom = post?.bloom;
    const renderInfo = engine.getRenderInfo?.() || {
      render: { ...engine.renderer.info.render },
      memory: { ...engine.renderer.info.memory },
      postFX: Boolean(post?.enabled),
    };
    return {
      mode: activeMode,
      render: { ...renderInfo.render },
      memory: { ...renderInfo.memory },
      postFX: Boolean(post?.enabled),
      bloomEnabled: Boolean(post?.enabled && bloom?.enabled),
      bloom: bloom ? {
        threshold: bloom.threshold,
        strength: bloom.strength,
        radius: bloom.radius,
      } : null,
      passes: post?.composer?.passes?.map((pass, index) => ({
        index,
        enabled: pass.enabled,
        bloom: pass === bloom,
      })) || [],
      camera: {
        position: engine.camera.position.toArray(),
        frustum: [engine.camera.left, engine.camera.right, engine.camera.top, engine.camera.bottom],
        chromeRefitScheduled: Boolean(board.chromeRefitScheduled),
      },
      particles: particleStats(),
      pixelRatio: engine.renderer.getPixelRatio(),
      drawingBuffer: { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight },
    };
  }

  function pixelDiff(a, b) {
    if (!a || !b || a.length !== b.length) return null;
    const sums = [0, 0, 0];
    let changed = 0;
    let strong = 0;
    const count = a.length / 4;
    for (let i = 0; i < a.length; i += 4) {
      const dr = Math.abs(a[i] - b[i]);
      const dg = Math.abs(a[i + 1] - b[i + 1]);
      const db = Math.abs(a[i + 2] - b[i + 2]);
      sums[0] += dr;
      sums[1] += dg;
      sums[2] += db;
      const delta = Math.max(dr, dg, db);
      if (delta > 2) changed++;
      if (delta > 12) strong++;
    }
    return {
      pixels: count,
      meanAbsoluteRgb: sums.map((sum) => sum / count),
      changedOver2Fraction: changed / count,
      changedOver12Fraction: strong / count,
    };
  }

  async function sha256(data) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function presentationFrame() {
    // agent-browser installs this callback after Engine's already-scheduled
    // rAF. Engine schedules its next callback first, preserving this order.
    latest = snapshot();
    if (pendingCapture) {
      const { mode, resolve, reject } = pendingCapture;
      pendingCapture = null;
      try {
        const width = gl.drawingBufferWidth;
        const height = gl.drawingBufferHeight;
        const data = new Uint8Array(width * height * 4);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
        pixels.set(mode, data);
        const baseline = pixels.get('baseline');
        sha256(data).then((pixelSha256) => resolve({
          ...snapshot(),
          pixelSha256,
          pixelDiffFromBaseline: mode === 'baseline' ? null : pixelDiff(baseline, data),
        }), reject);
      } catch (error) {
        reject(error);
      }
    }
    requestAnimationFrame(presentationFrame);
  }
  requestAnimationFrame(presentationFrame);

  function nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(resolve));
  }

  function intervalStats(deltas) {
    const sorted = [...deltas].sort((a, b) => a - b);
    const sum = deltas.reduce((total, value) => total + value, 0);
    const pick = (fraction) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * fraction))];
    return {
      label: 'requestAnimationFrame timestamp intervals; includes presentation scheduling and vsync, not pure GPU render time',
      samples: deltas.length,
      meanMs: sum / deltas.length,
      medianMs: pick(0.5),
      p95Ms: pick(0.95),
      minMs: sorted[0],
      maxMs: sorted[sorted.length - 1],
      durationMs: sum,
    };
  }

  window.__POSTFX_AB__ = {
    setMode,
    snapshot,
    async capture(mode) {
      setMode(mode);
      return new Promise((resolve, reject) => {
        pendingCapture = { mode, resolve, reject };
      });
    },
    async sample(mode, frames = 90, warmup = 10) {
      setMode(mode);
      for (let i = 0; i < warmup; i++) await nextFrame();
      const deltas = [];
      let previous = null;
      for (let i = 0; i <= frames; i++) {
        const time = await nextFrame();
        if (previous !== null) deltas.push(time - previous);
        previous = time;
      }
      return { ...intervalStats(deltas), warmupFrames: warmup, renderer: snapshot() };
    },
    metadata() {
      const canvas = engine.canvas;
      const rect = canvas.getBoundingClientRect();
      return {
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        hardwareConcurrency: navigator.hardwareConcurrency,
        deviceMemory: navigator.deviceMemory ?? null,
        viewport: {
          width: innerWidth,
          height: innerHeight,
          devicePixelRatio,
          canvasCssWidth: rect.width,
          canvasCssHeight: rect.height,
          colorDepth: screen.colorDepth,
        },
        webgl: {
          version: gl.getParameter(gl.VERSION),
          shadingLanguage: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
          vendor: gl.getParameter(gl.VENDOR),
          renderer: gl.getParameter(gl.RENDERER),
          unmaskedVendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : null,
          unmaskedRenderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
        },
        quality: window.__PIP__.getQuality(),
        level: window.__PIP__.getGame()?.level?.id || window.__PIP__.getGame()?.id || null,
        biome: board.biome?.id,
        weatherKind: board.weatherState?.descriptor?.kind,
      };
    },
  };

  setMode(engine.postFX?.bloom ? 'baseline' : 'after');
  engine.start();
})();
