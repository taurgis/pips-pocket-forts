// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { measureFeet } from '/tools/anatomy-metrics.js';

/**
 * Runtime-only live BoardScene anatomy evidence. The host page is the immutable
 * production build opened with ?pip-proof=1 (the mutable window.__PIP__ proof
 * API — startLevel/getBoard/getGame — is opt-in only; default production
 * exposes read-only diagnostics); a temporary proof server adds this module and
 * source maps without modifying the built asset. No repository production file
 * is edited.
 *
 * The engine loop is stopped in the browser, one controlled group is advanced
 * deterministically through the REAL board.update(), and the REAL engine.render()
 * (including production postFX) draws every full-viewport frame. Contact-sheet
 * crops are post-render only. The default level-1 tower map has no fox, so the
 * controlled group uses variant='fox'; this is not species-matching evidence.
 */

const DT = 1 / 60;
const GROUP_SPEED = 0.4;
const ERRORS = [];
window.__LIVE_ANATOMY_ERRORS__ = ERRORS;
window.addEventListener('error', (event) => ERRORS.push(String(event.message)));
const originalConsoleError = console.error;
console.error = (...args) => { ERRORS.push(args.join(' ')); originalConsoleError(...args); }

async function sha256(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`SHA fetch ${url}: HTTP ${response.status}`);
  const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function environmentMetadata(renderer) {
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    measuredAt: new Date().toISOString(), userAgent: navigator.userAgent,
    gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unknown',
    vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : 'unknown',
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    window: { innerWidth, innerHeight, outerWidth, outerHeight, devicePixelRatio },
    screen: { width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight },
    visualViewport: window.visualViewport ? { width: visualViewport.width, height: visualViewport.height, scale: visualViewport.scale } : null,
    canvas: { cssWidth: renderer.domElement.clientWidth, cssHeight: renderer.domElement.clientHeight,
      drawingBufferWidth: gl.drawingBufferWidth, drawingBufferHeight: gl.drawingBufferHeight,
      renderPixelRatio: renderer.getPixelRatio() },
    webgl2: renderer.capabilities.isWebGL2,
  };
}

function cameraRecord(camera) {
  return { type: camera.type, position: camera.position.toArray(), quaternion: camera.quaternion.toArray(),
    left: camera.left, right: camera.right, top: camera.top, bottom: camera.bottom,
    near: camera.near, far: camera.far, zoom: camera.zoom };
}

function assertCameraMatches(actual, expected) {
  const differences = {};
  for (const key of ['position', 'quaternion']) {
    differences[key] = Math.max(...actual[key].map((value, i) => Math.abs(value - expected[key][i])));
  }
  for (const key of ['left', 'right', 'top', 'bottom', 'near', 'far', 'zoom']) {
    differences[key] = Math.abs(actual[key] - expected[key]);
  }
  const maxDifference = Math.max(...Object.values(differences));
  if (actual.type !== expected.type || maxDifference > 1e-8) {
    throw new Error(`Live camera differs from preset: ${JSON.stringify({ actual, expected, differences })}`);
  }
  return { maxDifference, differences };
}

function isDescendantOf(object, ancestor) {
  for (let current = object; current; current = current.parent) if (current === ancestor) return true;
  return false;
}

function collectOpaqueEnvironment(board) {
  const objects = [], excluded = { transparent: 0, alphaTest: 0, articulatedCadets: 0, legacyCadets: 0, other: 0 };
  board.engine.scene.traverseVisible((object) => {
    if (!object.isMesh) return;
    if (isDescendantOf(object, board.cadetBatch.group)) { excluded.articulatedCadets++; return; }
    if (isDescendantOf(object, board.cadetBatch.legacy.group)) { excluded.legacyCadets++; return; }
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.some((material) => material && (material.transparent || material.opacity < 1))) {
      excluded.transparent++; return;
    }
    if (materials.some((material) => material && material.alphaTest > 0)) {
      excluded.alphaTest++; return;
    }
    if (!materials.length || materials.some((material) => !material)) { excluded.other++; return; }
    const names = [];
    for (let current = object, depth = 0; current && depth < 5; current = current.parent, depth++) {
      if (current.name) names.push(current.name);
    }
    object.userData.probeLabel = names.join(' / ') || object.type;
    objects.push(object);
  });
  return { objects, excluded };
}

function removeOldOverlay() {
  document.getElementById('live-anatomy-overlay')?.remove();
}

export async function runLiveAnatomy(options = {}) {
  removeOldOverlay();
  ERRORS.length = 0;
  const species = options.species || 'fox';
  const times = options.times || (innerWidth < 600 ? [0.5, 1] : [0.5, 0.75, 1, 1.25]);
  const single = Boolean(options.single);
  const from = options.from || 'p1', to = options.to || 'n1';
  const levelIndex = options.levelIndex || 0;
  const reducedMotion = Boolean(options.reducedMotion);
  if (options.width && (innerWidth !== options.width || innerHeight !== options.height || devicePixelRatio !== options.dpr)) {
    throw new Error(`Viewport mismatch: requested ${options.width}x${options.height}@${options.dpr}, actual ${innerWidth}x${innerHeight}@${devicePixelRatio}`);
  }
  if (!window.__PIP__ || window.__PIP__.mode !== 'proof' || typeof window.__PIP__.startLevel !== 'function') {
    throw new Error('window.__PIP__ proof API is unavailable — open the host page with ?pip-proof=1 (default production exposes read-only diagnostics only)');
  }

  window.__PIP__.startLevel(levelIndex);
  const board = window.__PIP__.getBoard();
  const game = window.__PIP__.getGame();
  board.engine.stop();
  game.phase = 'paused'; // main loop is stopped; this also guards accidental restart
  game.streams = [];
  game.time = 0;
  board.setMode('game');
  board.setReducedMotion(reducedMotion);
  board.resetCamera(false);
  const renderer = board.engine.renderer;
  const gl = renderer.getContext();
  const W = innerWidth, H = innerHeight;
  const link = game.links.find((item) => item.a === from && item.b === to);
  if (!link) throw new Error(`Link ${from}->${to} not found in level ${board.level.id}`);
  if (board.engine.camera.type !== 'OrthographicCamera') throw new Error(`Expected live OrthographicCamera, got ${board.engine.camera.type}`);

  const presetName = W === 1280 && H === 800 ? 'desktop' : (W === 390 && H === 844 ? 'mobile' : null);
  if (!presetName) throw new Error(`No exact camera preset for live viewport ${W}x${H}`);
  const presetUrl = `/docs/reference/anatomy-camera-${presetName}-${W}x${H}-level1.json`;
  const presetResponse = await fetch(presetUrl);
  if (!presetResponse.ok) throw new Error(`Preset HTTP ${presetResponse.status}`);
  const preset = await presetResponse.json();
  const cameraMatch = assertCameraMatches(cameraRecord(board.engine.camera), preset.camera);

  const group = { pid: 920001, from, to, owner: 'player', count: 1, progress: 0.05, variant: species };
  game.groups = [group];
  const towerVariants = board.cadetBatch.legacy.towerVariants;
  let observation = null;
  board.cadetBatch.onPose = (pose, root, variant) => {
    if (pose.group !== group) return;
    observation = { pose, root: { ...root }, parts: Float32Array.from(variant.scratch), rig: variant.rig, variant };
  };

  const overlay = document.createElement('canvas');
  overlay.id = 'live-anatomy-overlay';
  overlay.width = W; overlay.height = H;
  Object.assign(overlay.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`,
    zIndex: '2147483647', pointerEvents: 'none', display: single ? 'none' : 'block' });
  document.body.appendChild(overlay);
  const ctx = overlay.getContext('2d');
  ctx.font = W < 600 ? '10px sans-serif' : '12px sans-serif';
  const COLS = times.length, cellW = W / COLS, cellH = H;
  const cells = [];

  for (let column = 0; column < COLS; column++) {
    const t = times[column];
    // Match the standalone probe: every cell starts from the same fresh motion
    // state and deterministic progress/elapsed sequence.
    board.cadetBatch.setLevelContext(board.level.id, towerVariants);
    group.progress = 0.05;
    game.time = 0;
    observation = null;
    let elapsed = 0, accumulator = 0;
    const frames = Math.round(t / DT);
    for (let frame = 0; frame < frames; frame++) {
      accumulator += DT;
      while (accumulator >= DT) {
        group.progress += GROUP_SPEED * DT;
        accumulator -= DT;
      }
      elapsed += DT;
      game.time = elapsed;
      board.update(DT, elapsed, game, {});
    }
    if (!observation) throw new Error(`No live articulated pose for ${species} at t=${t}`);
    renderer.info.reset();
    board.engine.render(DT); // REAL production render + postFX path
    board.engine.scene.updateMatrixWorld(true);
    board.engine.camera.updateMatrixWorld();

    const rootLocalMatrix = new THREE.Matrix4().compose(
      new THREE.Vector3(observation.root.x, observation.root.y, observation.root.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, observation.root.yaw, 0, 'XYZ')),
      new THREE.Vector3(observation.root.scale, observation.root.scale, observation.root.scale),
    );
    observation.rootMatrix = observation.variant.body.matrixWorld.clone().multiply(rootLocalMatrix);
    const environment = collectOpaqueEnvironment(board);
    const anatomy = measureFeet(observation, board.engine.camera, species, { W, H, objects: environment.objects });
    const pose = observation.pose;
    const cellX = column * cellW;
    let crop = null;
    if (!single) {
      const rootWorld = new THREE.Vector3(observation.root.x, observation.root.y + 0.45 * observation.root.scale, observation.root.z)
        .applyMatrix4(observation.variant.body.matrixWorld);
      const rootNdc = rootWorld.project(board.engine.camera);
      const points = [...anatomy.feet.map((foot) => foot.fullPx), {
        x: (rootNdc.x + 1) * 0.5 * W, y: (1 - rootNdc.y) * 0.5 * H,
      }];
      const minX = Math.min(...points.map((point) => point.x)), maxX = Math.max(...points.map((point) => point.x));
      const minY = Math.min(...points.map((point) => point.y)), maxY = Math.max(...points.map((point) => point.y));
      const margin = W < 600 ? 45 : 80;
      const side = Math.min(W, H, Math.max(W < 600 ? 140 : 220, maxX - minX + 2 * margin, maxY - minY + 2 * margin));
      const centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2;
      const sx = Math.max(0, Math.min(W - side, centerX - side / 2));
      const sy = Math.max(0, Math.min(H - side, centerY - side / 2));
      const rawScaleX = renderer.domElement.width / W, rawScaleY = renderer.domElement.height / H;
      crop = { cssRect: { x: sx, y: sy, width: side, height: side },
        rawCanvasRect: { x: sx * rawScaleX, y: sy * rawScaleY, width: side * rawScaleX, height: side * rawScaleY },
        sourceViewport: [W, H], sourceCanvas: [renderer.domElement.width, renderer.domElement.height],
        meaning: 'post-render crop only; CSS coordinates scaled to raw canvas pixels; all metrics use the full live viewport' };
      ctx.drawImage(renderer.domElement, sx * rawScaleX, sy * rawScaleY, side * rawScaleX, side * rawScaleY,
        cellX, 0, cellW, cellH);
      ctx.strokeStyle = 'rgba(23,63,69,0.25)';
      ctx.strokeRect(cellX + 1, 1, cellW - 2, cellH - 2);
      ctx.fillStyle = '#173f45';
      ctx.fillText(`LIVE game ${species} t=${t.toFixed(2)} scale=${pose.scale.toFixed(3)}`, cellX + 6, 15);
      ctx.fillText(`center=${anatomy.summary.footCenterSurfaceVisibleCount}/${anatomy.summary.expectedFootCount} anyTri=${anatomy.summary.anyFootSurfaceSampleVisibleCount}/${anatomy.summary.expectedFootCount} d2=${anatomy.summary.distinctFootCentersAt2pxCount}`, cellX + 6, 29);
    }
    cells.push({
      species, view: 'game', t, camera: cameraRecord(board.engine.camera), crop,
      pose: { pid: pose.group.pid, from: pose.group.from, to: pose.group.to, variant: pose.group.variant,
        progress: pose.progress, x: pose.x, z: pose.z, scale: pose.scale, groundY: pose.groundY,
        footOffsetY: pose.footOffsetY, segmentLength: pose.segmentLength, linkLength: pose.linkLength,
        segmentDistance: pose.segmentDistance, distance: pose.distance, speed: pose.speed },
      root: observation.root, rootMatrix: observation.rootMatrix.toArray(),
      render: { ...renderer.info.render }, glError: gl.getError(),
      postFX: { enabled: Boolean(board.engine.postFX?.enabled),
        passes: board.engine.postFX?.composer?.passes?.filter((pass) => pass.enabled).length || 0 },
      environment: { opaqueMeshCount: environment.objects.length, excluded: environment.excluded,
        limitation: 'Target cadet uses exact CPU-posed geometry. Environment uses Three CPU raycasts against visible opaque non-alphaTest meshes; transparent/alphaTest objects and custom environment vertex displacement are not exact pixel occlusion.' },
      anatomy,
    });
  }

  const assetUrl = [...document.scripts].map((script) => script.src).find((src) => src.includes('/assets/index-') && src.endsWith('.js'));
  const sourcePaths = ['/src/main.js', '/src/render/board/BoardScene.js', '/src/render/animals/CadetBatch.js',
    '/src/render/animals/ArticulatedCadetBatch.js', '/src/render/animals/animal-motion.js', '/src/render/animals/animal-rig.js',
    '/src/render/animals/animal-rig-data.js', '/src/render/animals/animal-envelope.js', '/tools/anatomy-metrics.js', '/tools/live-anatomy-runtime.js'];
  const sourceSha256 = {};
  for (const path of sourcePaths) sourceSha256[path] = await sha256(path);
  const result = {
    mode: single ? 'live-anatomy-single' : 'live-anatomy-sheet', species, levelId: board.level.id,
    link: { from, to }, controlledVariantOverride: true,
    speciesMatchingEvidence: false,
    speciesMatchingNote: 'Level 1 has no fox tower; group.variant=fox is a controlled anatomy override, not a species-matching test.',
    times, reducedMotion, presetName, presetUrl, cameraMatch,
    environment: environmentMetadata(renderer),
    build: { url: location.href, assetUrl, assetSha256: assetUrl ? await sha256(new URL(assetUrl).pathname) : null,
      sourceSha256, note: 'Production HTML/asset are symlinked byte-for-byte from the immutable dist. Only proof HTML/modules and source used for measurement are added by the temporary server.' },
    cells, errors: ERRORS,
    method: {
      live: 'Real immutable-production BoardScene and ArticulatedCadetBatch; engine loop stopped only in browser; deterministic board.update + real engine.render/postFX',
      camera: 'Actual live default OrthographicCamera asserted against the captured exact preset (max difference <= 1e-8)',
      geometry: 'Shared tools/anatomy-metrics.js: exact CPU-posed target geometry, real foot-triangle ranges, center and triangle-centroid rays',
      crop: 'Post-render only; fullPx/NDC/rays/projected bounds always use the uncropped full live viewport',
      limitation: 'Geometric samples are not exact visible-pixel counts or human readability. Environment raycasts exclude transparent/alphaTest objects and do not mirror custom environment vertex displacement. No live convoy, physical device, FPS or realtime-video claim.',
    },
  };
  window.__LIVE_ANATOMY_RESULT__ = result;
  window.__LIVE_ANATOMY_DONE__ = true;
  return result;
}

window.runLiveAnatomy = runLiveAnatomy;
window.__LIVE_ANATOMY_RUNTIME_READY__ = true;
