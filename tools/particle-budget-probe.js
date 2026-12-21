// SPDX-License-Identifier: MIT
/* Browser-side probe injected by tools/particle-budget-ab.mjs; not app code. */
(() => {
  const board = window.__PIP__?.getBoard();
  const engine = board?.engine;
  if (!board || !engine) throw new Error('Particle probe requires window.__PIP__.getBoard().engine');

  // Keep presentation alive for reliable screenshots, but pin simulation time.
  engine.onFrame = () => {};

  function snapshot() {
    // Engine.frame resets renderer.info before every presented frame. Render
    // synchronously here so a just-mutated particle count can never be paired
    // with the previous frame's GL stats. This is a render-work sample, not a
    // frame-time measurement.
    engine.renderer.info.reset();
    engine.render(0);
    const diagnostic = window.__PIP__.getRenderInfo();
    const effects = board.effects.getStats();
    const budget = board.particleBudget.getStats();
    const weather = board.weatherMesh.count;
    const total = board.preset.particles;
    const quality = window.__PIP__.getQuality();
    return {
      tier: board.preset.tier,
      mode: quality.mode,
      reducedMotion: board.reducedMotion,
      preset: {
        particles: total,
        weatherParticles: board.preset.weatherParticles,
        minEffectParticles: board.preset.minEffectParticles,
      },
      weatherRequested: board.weatherState.descriptor?.count ?? board.weatherState.count,
      weatherStateCount: board.weatherState.count,
      weather,
      weatherCapacity: board.weatherMesh.instanceMatrix.count,
      budget,
      effects,
      combinedActive: weather + board.effects.mesh.count,
      combinedLimit: weather + board.effects.limit,
      withinPreset: weather + board.effects.mesh.count <= total
        && weather + board.effects.limit <= total,
      sharedBudget: board.effects.sharedBudget === board.particleBudget,
      explicitWeatherMesh: board.effects.weatherMesh === board.weatherMesh
        && board.effects.explicitWeatherMesh === true,
      render: {
        calls: diagnostic.render.calls,
        triangles: diagnostic.render.triangles,
      },
      pixelRatio: quality.pixelRatio,
      drawingBuffer: { ...diagnostic.drawingBuffer },
    };
  }

  function update() {
    board.update(0, 8, window.__PIP__.getGame(), {});
    return snapshot();
  }

  function captureCelebrate() {
    const before = snapshot();
    const towerId = board.level.towers[0].id;
    board.capture(towerId, 'player', true);
    board.celebrate();
    const after = update();
    return { before, after };
  }

  function setReducedMotion(enabled) {
    board.setReducedMotion(Boolean(enabled));
    return snapshot();
  }

  function setQualityMode(mode) {
    document.querySelector('#settings-button')?.click();
    const button = document.querySelector(`[data-quality-mode="${mode}"]`);
    if (!button) throw new Error(`Quality mode button not found: ${mode}`);
    button.click();
    document.querySelector('[data-modal-close]')?.click();
    return snapshot();
  }

  function metadata() {
    const gl = engine.renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const rect = engine.canvas.getBoundingClientRect();
    const quality = window.__PIP__.getQuality();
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
      quality: { tier: quality.tier, mode: quality.mode, pixelRatio: quality.pixelRatio },
      level: board.level.id,
      biome: board.biome.id,
      weatherKind: board.weatherState.descriptor.kind,
    };
  }

  window.__PARTICLE_AB__ = {
    snapshot,
    update,
    captureCelebrate,
    setReducedMotion,
    setQualityMode,
    metadata,
  };
  engine.start();
})();
