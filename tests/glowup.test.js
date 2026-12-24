import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

function makeStubContext() {
  return new Proxy({}, {
    get(target, prop) {
      if (prop === 'measureText') return () => ({ width: 8 });
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
        return () => ({ addColorStop() {} });
      }
      if (!(prop in target)) target[prop] = () => undefined;
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
}

function installDomStub() {
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => makeStubContext() }),
  };
}

test('textures return null cleanly without DOM', async () => {
  const prev = globalThis.document;
  delete globalThis.document;
  try {
    const tex = await import('../src/render/textures.js');
    tex.disposeTextureCache();
    assert.equal(tex.createTerrainSurfaceTexture({ id: 'meadow' }), null);
    assert.equal(tex.createIslandSideTexture({ id: 'meadow' }), null);
    assert.equal(tex.createRoadTexture({ id: 'meadow' }), null);
    assert.equal(tex.createFortBaseTexture(), null);
    assert.equal(tex.createTreeFoliageTexture({ id: 'meadow' }), null);
  } finally {
    if (prev !== undefined) globalThis.document = prev;
  }
});

test('textures create and cache CanvasTexture instances per biome with DOM stub', async () => {
  installDomStub();
  const tex = await import('../src/render/textures.js');
  tex.disposeTextureCache();
  const a1 = tex.createTerrainSurfaceTexture({ id: 'meadow', grassLight: '#a8e3b4' });
  const a2 = tex.createTerrainSurfaceTexture({ id: 'meadow', grassLight: '#a8e3b4' });
  const b = tex.createTerrainSurfaceTexture({ id: 'desert' });
  assert.ok(a1 instanceof THREE.CanvasTexture);
  assert.equal(a1, a2, 'same biome key returns cached texture');
  assert.notEqual(a1, b, 'different biomes get distinct textures');
  assert.equal(a1.colorSpace, THREE.SRGBColorSpace);
  assert.ok(tex.createFortBaseTexture() instanceof THREE.CanvasTexture);
  assert.ok(tex.createTreeFoliageTexture({ id: 'winter' }) instanceof THREE.CanvasTexture);
  tex.disposeTextureCache();
});

test('setTextureQuality scales anisotropy across tiers for new and cached textures and falls back safely', async () => {
  installDomStub();
  const tex = await import('../src/render/textures.js');
  try {
    tex.disposeTextureCache();

    // Low tier: newly created textures start with anisotropy = 1 and userData.shared = true.
    assert.equal(tex.setTextureQuality('low'), 1);
    const surface = tex.createTerrainSurfaceTexture({ id: 'boss' });
    const side = tex.createIslandSideTexture({ id: 'boss' });
    const road = tex.createRoadTexture({ id: 'boss' });
    const fort = tex.createFortBaseTexture();
    const foliage = tex.createTreeFoliageTexture({ id: 'boss' });
    for (const texture of [surface, side, road, fort, foliage]) {
      assert.equal(texture.anisotropy, 1, 'low tier uses anisotropy = 1');
      assert.equal(texture.userData.shared, true, 'cached texture is tagged shared');
    }

    // Medium tier: updates existing cached textures (and bumps version via needsUpdate) + new ones.
    const prevVersion = foliage.version;
    assert.equal(tex.setTextureQuality('medium'), 4);
    assert.equal(foliage.anisotropy, 4, 'cached texture updates to anisotropy = 4 (Balanced look unchanged)');
    assert.ok(foliage.version > prevVersion, 'cached texture marks needsUpdate on tier change');
    const medSurface = tex.createTerrainSurfaceTexture({ id: 'desert' });
    assert.equal(medSurface.anisotropy, 4, 'new medium-tier texture uses anisotropy = 4');

    // High tier: updates cached and new textures to anisotropy = 4.
    assert.equal(tex.setTextureQuality('high'), 4);
    assert.equal(foliage.anisotropy, 4);
    assert.equal(medSurface.anisotropy, 4);

    // Unknown or missing tier falls back safely to 4 without throwing.
    assert.equal(tex.setTextureQuality('low'), 1);
    assert.equal(tex.setTextureQuality('ultra'), 4);
    assert.equal(foliage.anisotropy, 4);
    assert.equal(tex.setTextureQuality('low'), 1);
    assert.equal(tex.setTextureQuality(undefined), 4);
    assert.equal(foliage.anisotropy, 4);
  } finally {
    tex.setTextureQuality('high');
    tex.disposeTextureCache();
  }
});

test('disposeObject skips shared cached textures while BoardScene.dispose releases textureCache', async () => {
  installDomStub();
  const tex = await import('../src/render/textures.js');
  const { disposeObject } = await import('../src/engine/Entity.js');
  const { BoardScene } = await import('../src/render/board/BoardScene.js');
  const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');

  try {
    tex.disposeTextureCache();
    tex.setTextureQuality('high');

    // 1. Unit check: disposeObject skips shared cached textures and disposes unshared ones.
    const cachedFoliage = tex.createTreeFoliageTexture({ id: 'boss' });
    const unsharedTex = new THREE.CanvasTexture(document.createElement('canvas'));
    let cachedDisposed = 0;
    let unsharedDisposed = 0;
    cachedFoliage.addEventListener('dispose', () => { cachedDisposed += 1; });
    unsharedTex.addEventListener('dispose', () => { unsharedDisposed += 1; });

    const group = new THREE.Group();
    group.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ map: cachedFoliage }),
    ));
    group.add(new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ map: unsharedTex }),
    ));
    disposeObject(group);
    assert.equal(cachedDisposed, 0, 'disposeObject must not dispose shared cached textures');
    assert.equal(unsharedDisposed, 1, 'disposeObject still disposes unshared textures');

    // 2. Integration check: BoardScene preserves cached textures across level transitions,
    //    applies tier anisotropy, and disposes the cache on BoardScene.dispose().
    tex.disposeTextureCache();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#b9e3d7');
    scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
    const engine = { scene, camera, setEnvironment(c) { scene.background.set(c); scene.fog.color.set(c); } };

    const board = new BoardScene(engine, QUALITY_PRESETS.low);
    const level = {
      id: 175,
      name: 'Volcano Test',
      biome: 'boss',
      aiCadence: 8,
      towers: [
        { id: 'p1', x: 0.25, y: 0.5, owner: 'player', troops: 20 },
        { id: 'e1', x: 0.75, y: 0.5, owner: 'enemy', troops: 10 },
      ],
      links: [['p1', 'e1']],
    };
    board.loadLevel(level, QUALITY_PRESETS.low);

    const foliage = board.treeCrowns.material.map;
    assert.ok(foliage instanceof THREE.CanvasTexture);
    assert.equal(foliage.anisotropy, 1, 'low-tier loadLevel sets anisotropy = 1');
    assert.equal(foliage.userData.shared, true);

    let boardFoliageDisposed = 0;
    foliage.addEventListener('dispose', () => { boardFoliageDisposed += 1; });

    board.clearLevel();
    assert.equal(boardFoliageDisposed, 0, 'clearLevel must not prematurely dispose cached textures');

    board.loadLevel(level, QUALITY_PRESETS.low);
    assert.equal(board.treeCrowns.material.map, foliage, 'subsequent level reuses intact cached texture');
    assert.equal(boardFoliageDisposed, 0);

    board.setQuality(QUALITY_PRESETS.medium);
    assert.equal(foliage.anisotropy, 4, 'setQuality updates cached texture anisotropy');

    board.dispose();
    assert.equal(boardFoliageDisposed, 1, 'BoardScene.dispose releases cached textures');
    assert.notEqual(
      tex.createTreeFoliageTexture({ id: 'boss' }),
      foliage,
      'textureCache is cleared after BoardScene.dispose',
    );
  } finally {
    tex.setTextureQuality('high');
    tex.disposeTextureCache();
  }

  // Repeated disposeTextureCache calls without DOM remain safe no-ops.
  const prevDoc = globalThis.document;
  delete globalThis.document;
  try {
    assert.doesNotThrow(() => {
      tex.disposeTextureCache();
      tex.disposeTextureCache();
    });
  } finally {
    if (prevDoc !== undefined) globalThis.document = prevDoc;
  }
});

test('createTerrain with island caches zero terrain textures while fallback without island keeps both', async () => {
  const tex = await import('../src/render/textures.js');
  const { createTerrain } = await import('../src/render/biomes/biome-geometry.js');
  const { BIOME_VARIANTS } = await import('../src/render/biomes/biome-variants.js');
  const { seededRandom } = await import('../src/render/canvas-textures.js');
  const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
  const { disposeObject } = await import('../src/engine/Entity.js');

  let canvasCount = 0;
  globalThis.document = {
    createElement: (tag) => {
      if (tag === 'canvas') canvasCount += 1;
      return { width: 0, height: 0, style: {}, getContext: () => makeStubContext() };
    },
  };

  try {
    tex.disposeTextureCache();
    const islandStub = {
      center: { x: 0, z: 0 },
      contains: () => true,
      heightAt: () => 0.13,
      anchor: () => ({ x: 0, z: -4 }),
      inset: () => 2,
      rimPoint: () => ({ x: 4, z: 0 }),
      mask: { clears: () => true, roadDistance: () => 10, fortDistance: () => 10 },
    };

    for (const [style, biomeId] of [
      ['volcano', 'boss'],
      ['forest', 'forest'],
      ['desert', 'desert'],
      ['tech', 'neon'],
      ['crescent', 'night'],
      ['coast', 'coast'],
      ['geode', 'crystal'],
    ]) {
      const group = createTerrain(style, {
        random: seededRandom(42),
        level: { id: 175, towers: [], links: [] },
        biome: BIOME_VARIANTS[biomeId],
        worldWidth: 13,
        worldDepth: 10.5,
        positions: new Map(),
        preset: QUALITY_PRESETS.low,
        island: islandStub,
      });
      disposeObject(group);
    }
    assert.equal(canvasCount, 0, 'createTerrain with island must allocate zero terrain textures');

    // Fallback without island still creates and attaches both terrain surface and side textures.
    const fallbackGroup = createTerrain('volcano', {
      random: seededRandom(42),
      level: { id: 175, towers: [], links: [] },
      biome: BIOME_VARIANTS.boss,
      worldWidth: 13,
      worldDepth: 10.5,
      positions: new Map(),
      preset: QUALITY_PRESETS.low,
    });
    const attachedMaps = new Set();
    fallbackGroup.traverse((obj) => {
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of mats) if (m.map) attachedMaps.add(m.map);
    });
    assert.equal(canvasCount, 2, 'fallback terrain without island allocates surface + side textures');
    assert.equal(attachedMaps.size, 2, 'fallback terrain attaches both surface and side textures');
    disposeObject(fallbackGroup);
  } finally {
    tex.disposeTextureCache();
  }
});

test('PathBatch animates uTime and preserves exact instance counts with elapsed/reducedMotion', async () => {
  installDomStub();
  const { PathBatch } = await import('../src/render/board/PathBatch.js');
  const batch = new PathBatch(new THREE.Group(), 16, '#fff0c7');
  const positions = new Map([
    ['a', new THREE.Vector3(-3, 0.2, 0)],
    ['b', new THREE.Vector3(3, 0.2, 0)],
  ]);
  const links = [{ a: 'a', b: 'b' }];
  const streams = [{ from: 'a', to: 'b', owner: 'player' }];

  batch.sync(links, streams, positions);
  assert.equal(batch.recs.length, 1, 'one merged road record per link');
  assert.equal(batch.arrows.count, 1);
  assert.equal(batch.activeMaterial.uniforms.uTime.value, 0);
  const lit = (rec) => batch.active.geometry.getAttribute('aDyn').getW(rec.fwd.start);

  batch.sync(links, streams, positions, 2.5, false);
  assert.equal(batch.activeMaterial.uniforms.uTime.value, 2.5);
  assert.equal(batch.recs.length, 1);
  assert.equal(lit(batch.recs[0]), 1, 'the stream overlay stays lit');

  batch.sync(links, streams, positions, 5.0, true);
  assert.equal(batch.activeMaterial.uniforms.uTime.value, 0, 'reducedMotion freezes stream flow');
  assert.match(batch.activeMaterial.fragmentShader, /vStrip\.y \* 1\.6 \+ across/, 'chevron tip must point forward along the road');
  assert.doesNotMatch(batch.activeMaterial.fragmentShader, /vStrip\.y \* 1\.6 - across/, 'chevron must not point backward');
  batch.dispose();
});

test('BoardScene capture triggers shockwave ring without affecting ParticleBudget or Effects stats', async () => {
  installDomStub();
  const { BoardScene } = await import('../src/render/board/BoardScene.js');
  const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
  const { createGame } = await import('../src/core/simulation.js');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  const engine = { scene, camera, setEnvironment(c) { scene.background.set(c); scene.fog.color.set(c); } };

  const board = new BoardScene(engine, QUALITY_PRESETS.high);
  const level = {
    id: 1,
    name: 'Test',
    aiCadence: 8,
    towers: [
      { id: 'p1', x: 0.25, y: 0.5, owner: 'player', troops: 20 },
      { id: 'e1', x: 0.75, y: 0.5, owner: 'enemy', troops: 10 },
    ],
    links: [['p1', 'e1']],
  };
  board.loadLevel(level, QUALITY_PRESETS.high);
  const game = createGame(level);

  const before = board.effects.getStats();
  board.capture('e1', 'player', false);
  board.update(1 / 60, 0.1, game, {});
  assert.equal(board.shockwaveMesh.count, 1, 'capture activates a shockwave ring');
  assert.ok(board.shakeTime > 0, 'capture triggers subtle damped micro-punch');

  // Magnetic drag snapping updates dragSnapId and target ring visibility.
  board.setDrag(true, 'p1', new THREE.Vector3(0, 0.3, 0), 'e1');
  assert.equal(board.dragSnapId, 'e1');
  assert.equal(board.dragTargetRing.visible, true);
  assert.equal(board.dragLineMaterial.uniforms.uSnapped.value, 1);

  board.setDrag(false);
  assert.equal(board.dragSnapId, null);
  assert.equal(board.dragTargetRing.visible, false);

  // Reduced motion suppresses shockwave activation and clears shake.
  board.setReducedMotion(true);
  board.capture('e1', 'player', false);
  assert.equal(board.shockwaves.filter((s) => s.active).length, 1, 'reduced motion adds no new shockwave');

  // Shared ParticleBudget remains clean and unaffected by shockwave ring pool.
  const after = board.effects.getStats();
  assert.equal(after.combinedLimit, before.combinedLimit);
  assert.equal(after.budget.total, before.budget.total);

  // The world below is there on Balanced and High, not on Battery saver; so is the halo.
  let hasHalo = false;
  board.environment.traverse((obj) => {
    if (obj.name === 'Floating island aura') hasHalo = true;
  });
  assert.ok(hasHalo, 'floating island halo present');
  for (const tier of ['high', 'medium']) {
    board.setQuality(QUALITY_PRESETS[tier]);
    board.below.flush();
    assert.equal(board.below.mesh?.name, 'World below', `${tier}: the world below is there`);
  }
  board.setQuality(QUALITY_PRESETS.low);
  assert.equal(board.below.mesh, null, 'Battery saver has the plain sky');

  board.dispose();
});

test('PWA module supports standalone check and iOS Safari guide fallback', async () => {
  const { isStandaloneMode, isIOSSafari, initPWA } = await import('../src/platform/pwa-core.js');
  assert.equal(isStandaloneMode({ navigator: { standalone: true } }), true);
  assert.equal(isIOSSafari({ navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1' } }), true);

  let iosGuideOpened = 0;
  let installTrigger = null;
  initPWA(
    {
      onInstall: (trigger) => { installTrigger = trigger; },
      onIOSInstall: () => { iosGuideOpened += 1; },
    },
    {
      registerSW: () => async () => {},
      win: {
        navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1' },
        addEventListener() {},
      },
      doc: { visibilityState: 'visible', addEventListener() {} },
    },
  );
  assert.equal(typeof installTrigger, 'function');
  installTrigger();
  assert.equal(iosGuideOpened, 1);

  const pwaSource = readFileSync(new URL('../src/platform/pwa.js', import.meta.url), 'utf8');
  assert.match(pwaSource, /isStandaloneMode/);
  assert.match(pwaSource, /isIOSSafari/);
  assert.match(pwaSource, /export function initPWA/);
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /#install-button\s*\{\s*display:\s*none\s*!important;/);
});

test('LabelBatch places labels tightly hugging their own hut rect', async () => {
  installDomStub();
  const { LabelBatch } = await import('../src/render/board/LabelBatch.js');
  const viewport = { width: 1280, height: 800 };
  const camera = new THREE.OrthographicCamera(-10, 10, 6.25, -6.25, 0.1, 120);
  camera.position.set(8, 18, 20);
  camera.lookAt(0, 0.35, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const batch = new LabelBatch(new THREE.Group(), { cameraProvider: () => camera, viewportProvider: () => viewport });
  const obstacle = { min: [-0.7, 0, -0.7], max: [0.7, 2.5, 0.7] };
  batch.sync([{ id: 'p1', x: 0, z: 0, anchorY: 3.1, troops: 12, owner: 'player', visible: true, obstacle }]);
  const measured = batch.measure(camera, viewport.width, viewport.height);
  const label = measured.labels[0];
  const ownScreen = batch._projectBox(obstacle, batch._projector(camera, viewport.width, viewport.height));
  const dx = Math.max(ownScreen.x - (label.rect.x + label.rect.w), label.rect.x - (ownScreen.x + ownScreen.w), 0);
  const dy = Math.max(ownScreen.y - (label.rect.y + label.rect.h), label.rect.y - (ownScreen.y + ownScreen.h), 0);
  const gap = Math.hypot(dx, dy);
  assert.ok(gap <= 12, `expected tight own-hut hug gap <= 12px, got ${gap.toFixed(2)}px`);
  assert.equal(batch.collisionStats.unresolved, 0);
  batch.dispose();
});

test('GameInput never pans from a fort that is not yours yet (friendly hint instead) and supports magnetic drop-assist', async () => {
  const { GameInput } = await import('../src/input/GameInput.js');
  const { createGame, PLAYER, NEUTRAL, ENEMY } = await import('../src/core/simulation.js');
  const target = new EventTarget();
  const canvas = {
    style: {},
    addEventListener: (t, fn, o) => target.addEventListener(t, fn, o),
    removeEventListener: (t, fn) => target.removeEventListener(t, fn),
    dispatch(t, props = {}) {
      const e = new Event(t, { cancelable: true, bubbles: true });
      Object.assign(e, props);
      target.dispatchEvent(e);
      return e;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
    focus() {},
  };
  const game = createGame({
    id: 99,
    name: 'Test',
    aiCadence: 8,
    towers: [
      { id: 'p1', x: 0.2, y: 0.5, owner: PLAYER, troops: 10 },
      { id: 'n1', x: 0.5, y: 0.5, owner: NEUTRAL, troops: 3 },
      { id: 'e1', x: 0.8, y: 0.5, owner: ENEMY, troops: 5 },
    ],
    links: [['p1', 'n1'], ['n1', 'e1']],
  });
  const positions = new Map([
    ['p1', new THREE.Vector3(-3, 0.2, 0)],
    ['n1', new THREE.Vector3(0, 0.2, 0)],
    ['e1', new THREE.Vector3(3, 0.2, 0)],
  ]);
  const hitQueue = [];
  const pans = [];
  let groundX = 0;
  const board = {
    positions,
    hitTest: () => (hitQueue.length ? hitQueue.shift() : null),
    groundPoint: (_r, out) => { out.set(groundX, 0.3, 0); return out; },
    setDrag() {},
    panByScreen: (dx, dy) => pans.push([dx, dy]),
    panWorld() {},
    rotateBy() {},
    zoomBy() {},
    resetCamera() {},
  };
  const actions = [];
  const input = new GameInput({
    canvas,
    engine: { camera: new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100) },
    board,
    getGame: () => game,
    onAction: (r, from, to) => actions.push([r, from, to]),
    onNotYours: (id) => hints.push(id),
  });
  const hints = [];
  input.enabled = true;

  // 1. Dragging from a neutral fort (players are often a moment early, while it is
  //    still being captured) never slides the map away; it shows a hint instead.
  hitQueue.push('n1');
  canvas.dispatch('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 200, clientY: 200 });
  assert.equal(input.gesture?.type, 'hold');
  for (const x of [210, 220, 230]) {
    canvas.dispatch('pointermove', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: 200 });
  }
  canvas.dispatch('pointerup', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 230, clientY: 200 });
  assert.equal(pans.length, 0, 'a press on a fort that is not yours never pans');
  assert.deepEqual(hints, ['n1'], 'the drag gets a friendly "not yours yet" hint');
  // A plain tap on it gives no hint.
  hitQueue.push('e1');
  canvas.dispatch('pointerdown', { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 600, clientY: 200 });
  canvas.dispatch('pointerup', { pointerId: 3, pointerType: 'mouse', button: 0, clientX: 601, clientY: 200 });
  assert.deepEqual(hints, ['n1']);

  // 2. Magnetic drop-assist opens stream even if finger slips slightly off n1 on release.
  hitQueue.push('p1', null);
  groundX = 0.6; // within 1.45 units of n1 at (0, 0)
  canvas.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 100, clientY: 200 });
  assert.equal(input.gesture?.type, 'stream');
  canvas.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 220, clientY: 200 });
  canvas.dispatch('pointerup', { pointerId: 2, pointerType: 'touch', button: 0, clientX: 220, clientY: 200 });
  assert.deepEqual(actions, [['opened', 'p1', 'n1']]);
});

test('BoardScene gives airy spacing on desktop & mobile and auto-orients horizontal levels vertically on portrait', async () => {
  installDomStub();
  const { BoardScene } = await import('../src/render/board/BoardScene.js');
  const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
  const { LEVELS } = await import('../src/levels/index.js');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  const engine = { scene, camera, setEnvironment(c) { scene.background.set(c); scene.fog.color.set(c); } };

  const board = new BoardScene(engine, QUALITY_PRESETS.high);
  board.level = LEVELS[0]; // Sunny Start: horizontal left-to-right

  const minPairDist = () => {
    const pts = [...board.positions.values()];
    let min = Infinity;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z));
      }
    }
    return min;
  };

  board.computePositions(390, 844);
  const p1Mob = board.positions.get('p1');
  const e1Mob = board.positions.get('e1');
  assert.ok(p1Mob.z > e1Mob.z, `portrait puts player p1 at bottom (+z=${p1Mob.z.toFixed(2)}) below enemy e1 (-z=${e1Mob.z.toFixed(2)})`);
  assert.ok(minPairDist() >= 3.5, `portrait Level 1 min fort gap should be >= 3.5, got ${minPairDist().toFixed(2)}`);

  board.computePositions(1280, 800);
  const p1Desk = board.positions.get('p1');
  const e1Desk = board.positions.get('e1');
  assert.ok(p1Desk.x < e1Desk.x, 'desktop keeps horizontal left-to-right layout');
  assert.ok(minPairDist() >= 3.2, `desktop Level 1 min fort gap should be >= 3.2, got ${minPairDist().toFixed(2)}`);

  // Dynamic hut-density scaling: denser islands grow larger automatically on desktop & mobile.
  const denseLevel = LEVELS.reduce((best, lvl) => (lvl.towers.length > best.towers.length ? lvl : best), LEVELS[0]);
  assert.ok(denseLevel.towers.length > 6, 'campaign includes dense (>6 hut) levels');
  const l1DeskW = board.worldWidth;
  board.level = denseLevel;
  board.computePositions(1280, 800);
  assert.ok(board.worldWidth > l1DeskW, `dense level (${denseLevel.towers.length} huts) scales wider on desktop`);
  assert.ok(minPairDist() >= 2.8, `dense desktop min fort gap >= 2.8, got ${minPairDist().toFixed(2)}`);
  board.computePositions(390, 844);
  assert.ok(board.worldDepth > 18.0, `dense level (${denseLevel.towers.length} huts) scales deeper on mobile`);
  assert.ok(minPairDist() >= 2.8, `dense portrait min fort gap >= 2.8, got ${minPairDist().toFixed(2)}`);
  board.dispose();
});

test('GameInput prevents right-click mousedown/auxclick defaults and supports Alt+left-drag orbit', async () => {
  const { GameInput } = await import('../src/input/GameInput.js');
  const target = new EventTarget();
  const canvas = {
    style: {},
    addEventListener: (t, fn, o) => target.addEventListener(t, fn, o),
    removeEventListener: (t, fn) => target.removeEventListener(t, fn),
    dispatch(t, props = {}) {
      const e = new Event(t, { cancelable: true, bubbles: true });
      Object.assign(e, props);
      target.dispatchEvent(e);
      return e;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
    focus() {},
  };
  const rotates = [];
  const board = {
    hitTest: () => null,
    groundPoint: (_r, out) => out,
    setDrag() {},
    panByScreen() {},
    panWorld() {},
    rotateBy: (y, p) => rotates.push([y, p]),
    zoomBy() {},
    resetCamera() {},
  };
  const input = new GameInput({
    canvas,
    engine: { camera: new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100) },
    board,
    getGame: () => ({ phase: 'playing', towers: [], links: [], streams: [], groups: [] }),
  });
  input.enabled = true;

  assert.equal(canvas.dispatch('mousedown', { button: 2 }).defaultPrevented, true, 'right mousedown prevented');
  assert.equal(canvas.dispatch('auxclick', { button: 2 }).defaultPrevented, true, 'right auxclick prevented');
  assert.equal(canvas.dispatch('mousedown', { button: 0 }).defaultPrevented, false, 'left mousedown untouched');

  canvas.dispatch('pointerdown', { pointerId: 9, pointerType: 'mouse', button: 0, altKey: true, clientX: 100, clientY: 100 });
  assert.equal(input.gesture?.type, 'rotate');
  canvas.dispatch('pointermove', { pointerId: 9, pointerType: 'mouse', button: 0, altKey: true, clientX: 112, clientY: 104 });
  assert.equal(rotates.length, 1);
  assert.ok(rotates[0][0] > 0 && rotates[0][1] > 0);
});

test('BoardScene enforces universal MIN_HUT_DISTANCE even on 4-6 hut short-link levels', async () => {
  installDomStub();
  const { BoardScene, MIN_HUT_DISTANCE, LANDSCAPE_WIDTH, PORTRAIT_WIDTH } = await import('../src/render/board/BoardScene.js');
  const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
  const { LEVELS } = await import('../src/levels/index.js');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  const engine = { scene, camera, setEnvironment(c) { scene.background.set(c); scene.fog.color.set(c); } };

  const board = new BoardScene(engine, QUALITY_PRESETS.high);
  const l11 = LEVELS.find((l) => l.id === 11);
  assert.ok(l11 && l11.towers.length <= 6, 'Level 11 is a <=6 hut short-link level');
  board.level = l11;

  const minPairDist = () => {
    const pts = [...board.positions.values()];
    let min = Infinity;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z));
      }
    }
    return min;
  };

  board.computePositions(1280, 800);
  assert.ok(MIN_HUT_DISTANCE >= 4.4, 'MIN_HUT_DISTANCE exported and generous');
  assert.ok(board.worldWidth > LANDSCAPE_WIDTH, `desktop Level 11 scales island wider (${board.worldWidth.toFixed(2)} > ${LANDSCAPE_WIDTH})`);
  assert.ok(minPairDist() >= 4.35, `desktop Level 11 minDist >= 4.35, got ${minPairDist().toFixed(2)}`);

  board.computePositions(390, 844);
  assert.ok(board.worldWidth > PORTRAIT_WIDTH || minPairDist() >= 4.35, 'portrait Level 11 respects minimum distance');
  assert.ok(minPairDist() >= 4.35, `portrait Level 11 minDist >= 4.35, got ${minPairDist().toFixed(2)}`);
  board.dispose();
});

test('AnimalMotion doorway envelope smoothly exits/enters huts and stays full-scale mid-road', async () => {
  const { AnimalMotion, speciesRuntime } = await import('../src/render/animals/animal-motion.js');
  const motion = new AnimalMotion(8);
  const rt = speciesRuntime('fox');
  const parts = new Float32Array(rt.P * 9);
  const root = { x: 0, y: 0, z: 0, yaw: 0, scale: 1, doorScale: 1, doorZ: 0 };
  const segLen = 3.0;
  const basePose = {
    x: 0, z: 0, groundY: 0.34, heading: 0, scale: 0.92,
    footOffsetY: 0.1, speed: 1.0, segmentLength: segLen,
  };

  // Start of segment (emerging from source hut doorway)
  motion.beginFrame(1 / 60);
  motion.update('d1', 'fox', { ...basePose, progress: 0, distance: 0, segmentDistance: 0 }, root, parts);
  assert.ok(Math.abs(root.doorScale - 0.24) < 1e-6, `exit start doorScale=${root.doorScale}`);
  assert.ok(Math.abs(root.doorZ + 0.34) < 1e-6, `exit start doorZ=${root.doorZ}`);
  assert.equal(root.scale, 0.92, 'outRoot.scale stays locked to pose.scale');

  // Mid-road (100% full-scale, no doorway offset)
  motion.beginFrame(1 / 60);
  motion.update('d1', 'fox', { ...basePose, progress: 0.5, distance: 1.5, segmentDistance: 1.5 }, root, parts);
  assert.equal(root.doorScale, 1, 'mid-road doorScale is 1');
  assert.equal(root.doorZ, 0, 'mid-road doorZ is 0');
  assert.equal(root.scale, 0.92, 'mid-road outRoot.scale stays pose.scale');

  // End of segment (stepping into target hut doorway)
  motion.beginFrame(1 / 60);
  motion.update('d1', 'fox', { ...basePose, progress: 1, distance: 3.0, segmentDistance: 3.0 }, root, parts);
  assert.ok(Math.abs(root.doorScale - 0.24) < 1e-6, `entry end doorScale=${root.doorScale}`);
  assert.ok(Math.abs(root.doorZ - 0.34) < 1e-6, `entry end doorZ=${root.doorZ}`);
  assert.equal(root.scale, 0.92, 'entry end outRoot.scale stays pose.scale');

  // Reduced motion disables doorway Z shift and keeps gentler scale floor
  motion.reducedMotion = true;
  motion.beginFrame(1 / 60);
  motion.update('d2', 'fox', { ...basePose, progress: 0, distance: 0, segmentDistance: 0 }, root, parts);
  assert.ok(Math.abs(root.doorScale - 0.45) < 1e-6, `reduced exit doorScale=${root.doorScale}`);
  assert.equal(root.doorZ, 0, 'reduced motion disables doorZ shift');
});

test('ArticulatedCadetBatch packs doorScale/doorZ and shader applies gDoorScale/gDoorZ', async () => {
  const { ArticulatedCadetBatch } = await import('../src/render/animals/ArticulatedCadetBatch.js');
  const { injectArticulatedVertexShader } = await import('../src/render/animals/animal-rig.js');

  const parent = new THREE.Group();
  const batch = new ArticulatedCadetBatch(parent, 8);
  const v = batch.variants[0];
  batch._root.doorScale = 0.62;
  batch._root.doorZ = -0.18;
  batch.packParts(v, 1);

  const { data, width } = v.partTex;
  const t = width * 4; // slot 1, part 0
  assert.ok(Math.abs(data[t + 9] - 0.62) < 1e-5, `tC.y packs doorScale (${data[t + 9]})`);
  assert.ok(Math.abs(data[t + 10] + 0.18) < 1e-5, `tC.z packs doorZ (${data[t + 10]})`);
  batch.dispose();

  const sampleShader = '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>';
  const patched = injectArticulatedVertexShader(sampleShader);
  assert.ok(patched.includes('gDoorScale'), 'shader injects gDoorScale');
  assert.ok(patched.includes('gDoorZ'), 'shader injects gDoorZ');
  assert.ok(patched.includes('vec3(0.0, 0.0, gDoorZ)'), 'shader applies doorway Z offset');
});

test('engine dynamic neutral/enemy regrowth, tower tiers, and mid-road animal clashes', async () => {
  const {
    createGame, step, on, toggleStream,
    PLAYER, ENEMY, NEUTRAL,
    NEUTRAL_REGROWTH_INTERVAL, NEUTRAL_SOFT_CAP,
    TOWER_TIER_2, TOWER_TIER_3,
    towerTier, enemyRegrowthForChapter,
  } = await import('../src/core/simulation.js');

  // 1. Neutral slower regrowth & soft cap
  assert.equal(NEUTRAL_REGROWTH_INTERVAL, 2.6);
  assert.equal(NEUTRAL_SOFT_CAP, 18);
  const gNeutral = createGame({
    id: 1, chapter: 1,
    towers: [
      { id: 'p1', x: 0, y: 0, owner: PLAYER, troops: 10 },
      { id: 'n1', x: 0.5, y: 0, owner: NEUTRAL, troops: 12 },
      { id: 'e1', x: 1, y: 0, owner: ENEMY, troops: 10 },
    ],
    links: [],
  });
  for (let i = 0; i < 60 * 30; i++) step(gNeutral, 1 / 60);
  const n1 = gNeutral.towers.find((t) => t.id === 'n1');
  const p1 = gNeutral.towers.find((t) => t.id === 'p1');
  const e1 = gNeutral.towers.find((t) => t.id === 'e1');
  assert.equal(n1.troops, NEUTRAL_SOFT_CAP, 'neutral stops at NEUTRAL_SOFT_CAP');
  assert.ok(p1.troops > e1.troops, 'in chapter 1 player regrows slightly faster than enemy');

  // 2. Chapter-based enemy regrowth scaling
  assert.ok(enemyRegrowthForChapter(1) > enemyRegrowthForChapter(3));
  assert.ok(enemyRegrowthForChapter(3) > enemyRegrowthForChapter(6));
  assert.equal(enemyRegrowthForChapter(undefined), 2);

  // 3. Tower Tier 2 / Tier 3 upgrades & tierUp events
  assert.equal(towerTier({ owner: NEUTRAL, troops: 50 }), 1);
  assert.equal(towerTier({ owner: PLAYER, troops: TOWER_TIER_2 - 1 }), 1);
  assert.equal(towerTier({ owner: PLAYER, troops: TOWER_TIER_2 }), 2);
  assert.equal(towerTier({ owner: PLAYER, troops: TOWER_TIER_3 }), 3);
  const gTier = createGame({
    id: 1, chapter: 1,
    towers: [
      { id: 'p1', x: 0, y: 0, owner: PLAYER, troops: TOWER_TIER_2 - 1 },
      { id: 'e1', x: 1, y: 0, owner: ENEMY, troops: 10 },
    ],
    links: [],
  });
  const tierUps = [];
  on(gTier, 'tierUp', (ev) => tierUps.push({ id: ev.tower.id, tier: ev.tier }));
  step(gTier, 2.01);
  assert.equal(gTier.towers[0].troops, TOWER_TIER_2);
  assert.equal(gTier.towers[0].tier, 2);
  assert.deepEqual(tierUps, [{ id: 'p1', tier: 2 }]);

  // 4. Mid-road animal clash cancels 1:1 and emits clash event
  const gClash = createGame({
    id: 1, chapter: 1,
    towers: [
      { id: 'p1', x: 0, y: 0, owner: PLAYER, troops: 5 },
      { id: 'e1', x: 1, y: 0, owner: ENEMY, troops: 5 },
    ],
    links: [['p1', 'e1']],
  });
  const clashes = [];
  on(gClash, 'clash', (ev) => clashes.push(ev));
  toggleStream(gClash, 'p1', 'e1', PLAYER);
  toggleStream(gClash, 'e1', 'p1', ENEMY);
  for (let i = 0; i < 120; i++) step(gClash, 1 / 60);
  assert.ok(clashes.length >= 1, 'opposing animals clash mid-road');
  assert.equal(clashes[0].ownerA, PLAYER);
  assert.equal(clashes[0].ownerB, ENEMY);
});

test('linkCurveParams is symmetric, zero at endpoints, and damped near third forts', async () => {
  const { linkCurveParams, evalLinkCurve } = await import('../src/render/animals/cadet-spatial.js');
  const ab = linkCurveParams('p1', 'e1', 0, 0, 6, 0);
  const ba = linkCurveParams('e1', 'p1', 6, 0, 0, 0);
  assert.ok(Math.abs(ab.arc) > 0.1, 'long link curves visibly');
  assert.equal(evalLinkCurve(ab.arc, ab.sWave, 0), 0, 'starts exactly at fort A');
  assert.ok(Math.abs(evalLinkCurve(ab.arc, ab.sWave, 1)) < 1e-12, 'ends exactly at fort B');

  // Verify A->B at t=0.3 equals B->A at t=0.7 in world space (perp flips sign).
  const offAB = evalLinkCurve(ab.arc, ab.sWave, 0.3);
  const offBA = evalLinkCurve(ba.arc, ba.sWave, 0.7);
  assert.ok(Math.abs(offAB + offBA) < 1e-9, `world-space curve symmetric (${offAB} vs ${offBA})`);

  // Short link stays straight.
  const short = linkCurveParams('a', 'b', 0, 0, 2.8, 0);
  assert.equal(short.arc, 0);
  assert.equal(short.sWave, 0);

  // Third fort close to the link damps the curve smoothly to zero.
  const damped = linkCurveParams('p1', 'e1', 0, 0, 6, 0, new Float32Array([3]), new Float32Array([0.8]), 1, -1, -1);
  assert.equal(damped.arc, 0);
  assert.equal(damped.sWave, 0);
});

test('PathBatch renders idle grey brick roads and lights up active streams in owner color with curve attrs', async () => {
  const { PathBatch } = await import('../src/render/board/PathBatch.js');
  const { ownerInfo } = await import('../src/render/palette.js');
  const batch = new PathBatch(new THREE.Group(), 16);
  const positions = new Map([
    ['p1', new THREE.Vector3(0, 0.2, 0)],
    ['n1', new THREE.Vector3(6, 0.2, 0)],
    ['e1', new THREE.Vector3(12, 0.2, 0)],
  ]);
  const links = [{ a: 'p1', b: 'n1' }, { a: 'n1', b: 'e1' }];
  const streams = [{ from: 'p1', to: 'n1', owner: 'player', timer: 0 }];
  batch.sync(links, streams, positions, 1.5, false);

  assert.equal(batch.recs.length, 2);
  const dyn = batch.base.geometry.getAttribute('aDyn');
  const first = batch.recByKey.get('n1|p1');
  const second = batch.recByKey.get('e1|n1');
  const cActive = new THREE.Color(dyn.getX(first.vStart), dyn.getY(first.vStart), dyn.getZ(first.vStart));
  const cIdle = new THREE.Color(dyn.getX(second.vStart), dyn.getY(second.vStart), dyn.getZ(second.vStart));
  assert.equal(cActive.getHexString(), new THREE.Color(ownerInfo('player').color).getHexString(), 'active brick road uses owner color');
  assert.equal(cIdle.getHexString(), new THREE.Color('#b4b1a6').getHexString(), 'idle brick road uses warm cobblestone grey');
  assert.equal(dyn.getW(first.vStart), 1);
  assert.equal(dyn.getW(second.vStart), 0);
  const strip = batch.active.geometry.getAttribute('aDyn');
  assert.equal(strip.getW(first.rev.start), 1, 'overlay of the active stream (p1 -> n1 runs hi -> lo) is lit');
  assert.equal(strip.getW(first.fwd.start), 0, 'the opposite direction stays dark');
  assert.equal(strip.getW(second.fwd.start), 0, 'idle overlay is switched off');
  // The 12-unit link bends: the ribbon leaves the straight chord (true curve offset, not a shader shear).
  const pos = batch.base.geometry.getAttribute('position');
  let maxZ = 0;
  for (let i = first.vStart; i < first.vStart + first.vCount; i++) maxZ = Math.max(maxZ, Math.abs(pos.getZ(i)));
  assert.ok(maxZ > 0.1, 'road mesh follows the curve polyline');
  batch.dispose();
});

test('engine comeback courage boosts cornered player and turns off on recovery', async () => {
  const { createGame, step, on, PLAYER, ENEMY, COMEBACK_REGROWTH_MUL, isPlayerUnderdog } = await import('../src/core/simulation.js');
  assert.equal(COMEBACK_REGROWTH_MUL, 1.3);
  const game = createGame({
    id: 1, chapter: 1,
    towers: [
      { id: 'p1', x: 0, y: 0, owner: PLAYER, troops: 5 },
      { id: 'e1', x: 0.5, y: 0, owner: ENEMY, troops: 5 },
      { id: 'e2', x: 1, y: 0, owner: ENEMY, troops: 5 },
    ],
    links: [],
  });
  const events = [];
  on(game, 'comeback', (e) => events.push(e));
  assert.equal(isPlayerUnderdog(game), true);
  for (let i = 0; i < 60 * 10; i++) step(game, 1 / 60);
  assert.equal(events.length, 1, 'emits comeback event once when entering underdog state');
  assert.ok(game.towers[0].troops > game.towers[1].troops, 'underdog rallies faster than enemy');

  // Recover to even towers -> comebackActive clears
  game.towers[1].owner = PLAYER;
  step(game, 1 / 60);
  assert.equal(isPlayerUnderdog(game), false);
  assert.equal(game.comebackActive, false);
});

test('adaptive AI Director wakes up against rushes, eases when player is cornered, and punishes overextension', async () => {
  const { createGame, toggleStream, PLAYER, ENEMY } = await import('../src/core/simulation.js');
  const { createAdaptiveAI, stepAdaptiveAI, computeDirectorState, INTENT_DELAY } = await import('../src/core/adaptive-ai.js');
  const { getDifficulty } = await import('../src/core/player-model.js');

  const gRush = createGame({
    id: 2, chapter: 1, aiCadence: 8,
    towers: [
      { id: 'p1', x: 0, y: 0, owner: PLAYER, troops: 20 },
      { id: 'n1', x: 0.5, y: 0, owner: 'neutral', troops: 4 },
      { id: 'e1', x: 1, y: 0, owner: ENEMY, troops: 10 },
    ],
    links: [['p1', 'n1'], ['p1', 'e1'], ['n1', 'e1']],
  });
  const ai = createAdaptiveAI({ seed: 7 });
  // Before any player move the director is even.
  assert.equal(computeDirectorState(gRush, ai).mode, 'even');
  // Any first player stream (also an early neutral grab) wakes the computer up:
  // it must answer at once rather than idle while the child expands.
  toggleStream(gRush, 'p1', 'n1', PLAYER);
  assert.equal(computeDirectorState(gRush, ai).mode, 'anti-rush');

  // Opening a stream directly at an enemy fort keeps anti-rush.
  toggleStream(gRush, 'p1', 'e1', PLAYER);
  const rushDir = computeDirectorState(gRush, ai);
  assert.equal(rushDir.mode, 'anti-rush');
  assert.equal(rushDir.cadenceMul, 0.72);

  // One strong player fort (20 troops) vs two weak enemy forts (14 troops) stays even.
  gRush.towers[1].owner = ENEMY;
  ai.decisions = 1;
  assert.equal(computeDirectorState(gRush, ai).mode, 'even');

  // Cornered player trailing in both forts and troops gets comeback breathing room.
  gRush.towers[0].troops = 5;
  const cbDir = computeDirectorState(gRush, ai);
  assert.equal(cbDir.mode, 'comeback');
  assert.equal(cbDir.cadenceMul, 1.45);

  // Synthetic non-campaign levels stay untouched (cadenceMul = 1)
  const gSynth = createGame({ id: 't', towers: [{ id: 'p1', x: 0, y: 0, owner: PLAYER, troops: 5 }, { id: 'e1', x: 1, y: 0, owner: ENEMY, troops: 5 }, { id: 'e2', x: 0.5, y: 0, owner: ENEMY, troops: 5 }], links: [] });
  assert.equal(computeDirectorState(gSynth, ai).cadenceMul, 1);

  // Overextension awareness: AI targets thin outgoing player fort over neutral/fuller fort
  const gOver = createGame({
    id: 3, chapter: 1, aiCadence: 1,
    towers: [
      { id: 'e1', x: 0.5, y: 0.5, owner: ENEMY, troops: 20 },
      { id: 'pThin', x: 0.2, y: 0.5, owner: PLAYER, troops: 5 },
      { id: 'nTarget', x: 0.8, y: 0.5, owner: 'neutral', troops: 5 },
      { id: 'pBack', x: 0.05, y: 0.5, owner: PLAYER, troops: 20 },
    ],
    links: [['e1', 'pThin'], ['e1', 'nTarget'], ['pThin', 'pBack']],
  });
  toggleStream(gOver, 'pThin', 'pBack', PLAYER);
  const aiOver = createAdaptiveAI({ seed: 11 });
  aiOver.decisions = 1;
  const diff = getDifficulty(null, 'tactician');
  const actions = [
    ...stepAdaptiveAI(gOver, aiOver, 2, diff),
    ...stepAdaptiveAI(gOver, aiOver, INTENT_DELAY, diff),
  ];
  assert.ok(actions.some((a) => a.to === 'pThin' && a.action === 'opened'), 'AI punishes thin overextended player fort');
});

test('solveRoadCurves keeps parallel roads separated, inside bounds, and pointCurvedLinkDistance tracks bends', async () => {
  const { lookupRoadCurve, pointCurvedLinkDistance, evalLinkCurve } = await import('../src/render/animals/cadet-spatial.js');
  const { solveRoadCurves } = await import('../src/render/board/road-solver.js');
  const positions = new Map([
    ['a1', { x: -4.5, z: -0.9 }],
    ['b1', { x: 4.5, z: -0.9 }],
    ['a2', { x: -4.5, z: 0.9 }],
    ['b2', { x: 4.5, z: 0.9 }],
  ]);
  const links = [['a1', 'b1'], ['a2', 'b2']];
  const solved = solveRoadCurves(links, positions, { worldWidth: 16.5, worldDepth: 13.0 });
  const c1 = lookupRoadCurve(solved, 'a1', 'b1');
  const c2 = lookupRoadCurve(solved, 'a2', 'b2');
  const c1Rev = lookupRoadCurve(solved, 'b1', 'a1');
  assert.ok(c1 && c2, 'both parallel roads solved');
  assert.equal(c1Rev.arc, -c1.arc, 'lookupRoadCurve flips arc symmetrically for reversed endpoints');
  assert.equal(c1Rev.sWave, c1.sWave, 'sWave preserved symmetrically');

  // Verify interior samples stay cleanly separated (>= 1.0 wu) and inside safe island margins.
  for (let i = 1; i <= 9; i++) {
    const t = 0.15 + (0.7 * (i - 1)) / 8;
    const off1 = evalLinkCurve(c1.arc, c1.sWave, t);
    const off2 = evalLinkCurve(c2.arc, c2.sWave, t);
    const z1 = -0.9 - off1;
    const z2 = 0.9 - off2;
    assert.ok(Math.abs(z1) <= 13.0 * 0.46 + 0.1, `road 1 stays inside island margin (z=${z1})`);
    assert.ok(Math.abs(z2) <= 13.0 * 0.46 + 0.1, `road 2 stays inside island margin (z=${z2})`);
    assert.ok(Math.abs(z2 - z1) >= 1.0, `parallel roads never overlap (gap=${Math.abs(z2 - z1)})`);
  }

  // pointCurvedLinkDistance reflects the actual curved bend rather than the straight chord.
  const arcCurve = { arc: 1.0, sWave: 0 };
  const onBend = pointCurvedLinkDistance(0, -1.0, -4, 0, 4, 0, arcCurve);
  const onChord = pointCurvedLinkDistance(0, 0, -4, 0, 4, 0, arcCurve);
  assert.ok(onBend < 0.05, `point sitting on curve bend should be near zero distance (got ${onBend})`);
  assert.ok(onChord > 0.9, `point sitting on straight chord should be ~1.0 from arc (got ${onChord})`);
});
