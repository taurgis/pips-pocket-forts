import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// --- Minimal DOM stub -------------------------------------------------------
// BoardScene -> FortBatch/procedural.js build canvas textures at construction
// and label updates. Node has no document, so stub just enough 2D canvas
// surface for them (all drawing calls become no-ops).
function installDomStub() {
  const makeContext = () => new Proxy({}, {
    get(target, prop) {
      if (prop === 'measureText') return () => ({ width: 8 });
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (!(prop in target)) target[prop] = () => undefined;
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => makeContext() }),
  };
}

installDomStub();

const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { QUALITY_PRESETS, ParticleBudget } = await import('../src/render/QualityManager.js');
const { BIOME_IDS, BIOME_VARIANTS, WEATHER_BUDGETS, biomeForLevel } = await import('../src/render/biomes/biome-variants.js');
const { LEVELS } = await import('../src/levels/index.js');
const { createGame, toggleStream, step } = await import('../src/core/simulation.js');
const { variantIndexFor, ANIMAL_VARIANTS } = await import('../src/render/animals/animal-variants.js');

function mockEngine() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#b9e3d7');
  scene.fog = new THREE.Fog('#b9e3d7', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  return {
    scene,
    camera,
    setEnvironment(color) {
      scene.background.set(color);
      scene.fog.color.set(color);
    },
  };
}

function makeLevel(id, biome) {
  return {
    id,
    name: `Test ${id}`,
    aiCadence: 8,
    ...(biome ? { biome } : {}),
    towers: [
      { id: 'p1', x: 0.2, y: 0.5, owner: 'player', troops: 40 },
      { id: 'n1', x: 0.5, y: 0.5, owner: 'neutral', troops: 3 },
      { id: 'e1', x: 0.8, y: 0.5, owner: 'enemy', troops: 8 },
    ],
    links: [['p1', 'n1'], ['n1', 'e1']],
  };
}

function makeBoard(preset = QUALITY_PRESETS.high, budget = null) {
  const engine = mockEngine();
  const board = new BoardScene(engine, preset, budget);
  return { board, engine };
}

/** Color equality that is robust to three's sRGB<->linear conversion rounding. */
function colorIs(color, hex) {
  return color.equals(new THREE.Color(hex));
}

test('loadLevel resolves the biome (explicit pins included) and applies biome.light', () => {
  const { board, engine } = makeBoard();
  board.loadLevel(makeLevel(4), QUALITY_PRESETS.high); // (4 - 1) % 8 -> winter
  assert.equal(board.biome.id, 'winter');
  const light = BIOME_VARIANTS.winter.light;
  assert.equal(board.hemi.intensity, light.hemiIntensity);
  assert.ok(colorIs(board.hemi.color, light.hemiSky));
  assert.ok(colorIs(board.hemi.groundColor, light.hemiGround));
  assert.equal(board.sun.intensity, light.keyIntensity);
  assert.ok(colorIs(board.sun.color, light.keyColor));
  assert.deepEqual(board.sun.position.toArray(), [...light.keyPosition]);
  assert.equal(board.fill.intensity, light.fillIntensity);
  assert.ok(colorIs(board.fill.color, light.fillColor));
  assert.deepEqual(board.fill.position.toArray(), [...light.fillPosition]);
  assert.equal(board.accent.intensity, 0, 'winter has no emissive accent');
  assert.ok(colorIs(engine.scene.background, BIOME_VARIANTS.winter.sky));
  assert.ok(colorIs(engine.scene.fog.color, BIOME_VARIANTS.winter.fog));

  // An explicit level.biome pin wins over the numeric mapping.
  board.loadLevel(makeLevel(1, 'boss'), QUALITY_PRESETS.high);
  assert.equal(board.biome.id, 'boss');
  assert.equal(board.sun.intensity, BIOME_VARIANTS.boss.light.keyIntensity);
  assert.ok(board.accent.intensity > 0, 'boss emissive accent is lit');
  assert.ok(colorIs(board.accent.color, BIOME_VARIANTS.boss.light.emissive));

  // Neon: colored key light + emissive accent.
  board.loadLevel(makeLevel(6), QUALITY_PRESETS.high);
  assert.equal(board.biome.id, 'neon');
  assert.ok(colorIs(board.sun.color, BIOME_VARIANTS.neon.light.keyColor));
  assert.ok(board.accent.intensity > 0);

  // Meadow keeps the legacy light rig values exactly.
  board.loadLevel(makeLevel(1), QUALITY_PRESETS.high);
  assert.equal(board.biome.id, 'meadow');
  assert.equal(board.hemi.intensity, 1.55);
  assert.equal(board.sun.intensity, 2.35);
  assert.deepEqual(board.sun.position.toArray(), [-7, 14, 9]);
  assert.equal(board.fill.intensity, 0.45);
  assert.deepEqual(board.fill.position.toArray(), [8, 6, -10]);
  assert.equal(board.accent.intensity, 0);
  board.dispose();
});

test('one instanced weather mesh per level honors tier budgets and reduced motion', () => {
  const { board } = makeBoard();
  board.loadLevel(makeLevel(3), QUALITY_PRESETS.high); // rain
  assert.ok(board.weatherMesh?.isInstancedMesh, 'weather renders through one InstancedMesh');
  assert.equal(board.weatherState.descriptor.kind, 'rain');
  assert.equal(board.weatherMesh.count, WEATHER_BUDGETS.high.rain);
  assert.equal(board.weatherMesh.count, board.weatherState.count);

  board.setQuality(QUALITY_PRESETS.medium);
  assert.equal(board.weatherMesh.count, WEATHER_BUDGETS.medium.rain);
  assert.equal(board.weatherState.descriptor.tier, 'medium');
  board.setQuality(QUALITY_PRESETS.low);
  assert.equal(board.weatherState.descriptor.count, WEATHER_BUDGETS.low.rain, 'rain request remains 32');
  assert.equal(board.weatherMesh.count, 24, 'low rain is capped at 24');
  assert.equal(board.weatherMesh.count, QUALITY_PRESETS.low.weatherParticles);
  assert.equal(board.weatherMesh.count, board.weatherState.count);
  assert.equal(board.particleBudget.weatherDropped, 8, 'the eight-particle weather cap is visible');
  assert.equal(board.effects.limit, 12);

  // Reduced motion removes precipitation entirely, then restores it.
  board.setQuality(QUALITY_PRESETS.high);
  board.setReducedMotion(true);
  assert.equal(board.weatherMesh.count, 0);
  assert.equal(board.weatherState.descriptor.animated, false);
  board.setReducedMotion(false);
  assert.equal(board.weatherMesh.count, WEATHER_BUDGETS.high.rain);

  // Ambient kinds (night fireflies) keep their count but freeze under reduced motion.
  board.loadLevel(makeLevel(5), QUALITY_PRESETS.high); // night -> sparkles (fireflies)
  assert.equal(board.weatherState.descriptor.kind, 'sparkles');
  const starCount = board.weatherMesh.count;
  assert.ok(starCount > 0);
  board.setReducedMotion(true);
  assert.equal(board.weatherMesh.count, starCount, 'fireflies remain as a static field');
  assert.equal(board.weatherState.descriptor.animated, false);
  board.setReducedMotion(false);

  // Meadow motes mirror the legacy 32/14/0 tier budgets.
  board.loadLevel(makeLevel(1), QUALITY_PRESETS.high);
  assert.equal(board.weatherState.descriptor.kind, 'motes');
  assert.equal(board.weatherMesh.count, 32);
  board.setQuality(QUALITY_PRESETS.medium);
  assert.equal(board.weatherMesh.count, 14);
  board.setQuality(QUALITY_PRESETS.low);
  assert.equal(board.weatherMesh.count, 0);
  board.dispose();
});

test('weather update reuses pre-allocated buffers and update() runs a full frame', () => {
  const { board } = makeBoard();
  const level = makeLevel(3);
  board.loadLevel(level, QUALITY_PRESETS.high);
  const game = createGame(level);
  const positionsRef = board.weatherState.positions;
  const seedsRef = board.weatherState.seeds;
  const matrixRef = board.weatherMesh.instanceMatrix;
  for (let frame = 0; frame < 30; frame++) {
    board.update(1 / 60, frame / 60, game, {});
  }
  assert.equal(board.weatherState.positions, positionsRef, 'position buffer is never reallocated');
  assert.equal(board.weatherState.seeds, seedsRef, 'seed buffer is never reallocated');
  assert.equal(board.weatherMesh.instanceMatrix, matrixRef, 'instance matrix buffer is never reallocated');
  assert.equal(board.weatherMesh.count, board.weatherState.count);
  assert.ok(board.weatherMesh.instanceMatrix.array.some((value) => value !== 0), 'matrices were written');
  board.dispose();
});

test('biome decorations map to distinct trees, ground cover, silhouettes, props and clouds', () => {
  const { board } = makeBoard();
  const load = (id, biome) => board.loadLevel(makeLevel(id, biome), QUALITY_PRESETS.high);

  load(1); // meadow — legacy look preserved
  assert.equal(board.biome.decorations.tree, 'lollipop');
  assert.equal(board.treeCrowns.geometry.type, 'ConeGeometry');
  assert.equal(board.groundCoverMesh.geometry.type, 'SphereGeometry');
  assert.equal(board.groundCoverMesh.geometry.parameters.radius, 0.065, 'legacy flower size');
  assert.equal(board.groundCoverFactor, 2, 'legacy flowers-per-decoration factor');
  assert.equal(board.silhouetteMesh, null, 'round silhouette keeps the open horizon');
  assert.ok(board.balloon, 'meadow ambient.balloon builds the balloon');
  assert.equal(board.propGroup, null, "prop 'balloon' is the balloon itself");
  assert.ok(board.cloudMesh);
  assert.equal(board.cloudMesh.material.vertexColors, true, 'clouds with a lit top and a shaded foot');
  assert.equal(board.cloudMesh.material.transparent, false, 'solid, so no grey ovals over the world below');
  const meadowCrownGeometry = board.treeCrowns.geometry;

  load(2); // sunrise — windmill prop with spinning blades
  assert.ok(board.propGroup, 'sunrise windmill prop');
  assert.ok(board.propSpinners, 'windmill blades are animated');
  assert.equal(board.balloon, null, 'sunrise has ambient.balloon = false');

  load(3); // rain — puddles + umbrella
  assert.equal(board.groundCoverMesh.geometry.type, 'CircleGeometry', 'rain puddles');
  assert.ok(board.propGroup, 'rain umbrella prop');

  load(4); // winter — pine trees, snow mounds, peaks backdrop, lantern
  assert.equal(board.biome.decorations.tree, 'pine');
  assert.notEqual(board.treeCrowns.geometry, meadowCrownGeometry);
  assert.equal(board.treeCrowns.geometry.type, 'BufferGeometry', 'pine crown merges stacked tiers');
  assert.equal(board.groundCoverMesh.geometry.parameters.radius, 0.22, 'snow mounds');
  assert.ok(board.silhouetteMesh, 'winter peaks backdrop');
  assert.equal(board.balloon, null);
  assert.ok(board.propGroup, 'winter lantern prop');

  load(5); // night — no ground cover, lantern prop
  assert.equal(board.groundCoverMesh, null, 'night groundCover = none');
  assert.ok(board.propGroup, 'night lantern prop');

  load(6); // neon — antenna trees, grid, circuit-stack features, no clouds
  assert.equal(board.biome.decorations.tree, 'antenna');
  assert.equal(board.groundCoverMesh.geometry.type, 'BoxGeometry', 'neon grid strips');
  assert.equal(board.silhouetteMesh, null, 'neon skyline comes from the skyline-towers feature');
  assert.ok(board.featureSystems.some((system) => system.id === 'skyline-towers'), 'neon skyline feature');
  assert.ok(board.propGroup, 'neon terminal prop');
  assert.equal(board.cloudMesh, null, 'neon has no clouds');

  load(7); // boss — bare trees, lava cracks, basalt columns, vent, smoke
  assert.equal(board.biome.decorations.tree, 'bare');
  assert.equal(board.groundCoverMesh.geometry.type, 'BoxGeometry', 'lava-crack strips');
  assert.equal(board.silhouetteMesh, null, 'boss ridge comes from terrain + basalt-columns feature');
  assert.ok(board.featureSystems.some((system) => system.id === 'basalt-columns'), 'boss basalt columns');
  assert.ok(board.propGroup, 'boss vent prop');
  assert.ok(board.cloudMesh, 'boss smoke clouds');
  assert.equal(board.cloudSmoke, true);
  assert.ok(colorIs(board.cloudMesh.material.color, BIOME_VARIANTS.boss.decorations.clouds.color));

  load(8); // candy — swirl trees, gumdrops, candy-cane prop AND the balloon
  assert.equal(board.biome.decorations.tree, 'swirl');
  assert.equal(board.groundCoverMesh.geometry.parameters.radius, 0.11, 'gumdrops');
  assert.ok(board.propGroup, 'candy-cane prop');
  assert.ok(board.balloon, 'candy keeps ambient.balloon');
  assert.ok(board.silhouetteMesh, 'candy swirl backdrop');
  board.dispose();
});

test('neon and boss are unmistakably different in scenery, props and lighting', () => {
  const { board } = makeBoard();
  const terrainName = () => {
    let name = null;
    board.environment.traverse((object) => { if (object.name && object.name.startsWith('Terrain:')) name = object.name; });
    return name;
  };
  board.loadLevel(makeLevel(6), QUALITY_PRESETS.high);
  const neon = {
    crownType: board.treeCrowns.geometry.type,
    trunkGeometry: board.treeTrunks.geometry,
    groundMaterialType: board.groundCoverMesh.material.type,
    terrain: terrainName(),
    features: board.featureSystems.map((system) => system.id),
    keyColor: board.sun.color.getHex(),
    accentColor: board.accent.color.getHex(),
    clouds: board.cloudMesh,
    weather: board.weatherState.descriptor.kind,
    propName: board.propGroup.name,
  };
  board.loadLevel(makeLevel(7), QUALITY_PRESETS.high);
  assert.equal(neon.crownType, 'OctahedronGeometry', 'neon antenna tips');
  assert.equal(board.treeCrowns.geometry.type, 'BufferGeometry', 'boss bare branches are merged cylinders');
  assert.notEqual(board.treeTrunks.geometry, neon.trunkGeometry, 'antenna pole vs bare trunk');
  assert.equal(neon.groundMaterialType, 'MeshBasicMaterial', 'neon grid strips are unlit');
  assert.equal(board.groundCoverMesh.material.type, 'MeshStandardMaterial', 'boss lava cracks use emissive standard material');
  assert.ok(board.groundCoverMesh.material.emissiveIntensity > 0);
  assert.equal(neon.terrain, 'Terrain: tech', 'neon modular deck');
  assert.equal(terrainName(), 'Terrain: volcano', 'boss volcanic kettle');
  assert.ok(neon.features.includes('circuit-stack') && neon.features.includes('skyline-towers'), 'neon modular stack + skyline');
  const bossFeatures = board.featureSystems.map((system) => system.id);
  assert.ok(bossFeatures.includes('basalt-columns') && bossFeatures.includes('lava-channel'), 'boss basalt columns + lava channel');
  assert.notEqual(board.sun.color.getHex(), neon.keyColor, 'turquoise key vs warm key');
  assert.notEqual(board.weatherState.descriptor.kind, neon.weather, 'rising data motes vs embers');
  assert.equal(neon.clouds, null, 'neon has no clouds while boss has smoke');
  assert.ok(board.cloudMesh);
  assert.notEqual(board.accent.color.getHex(), neon.accentColor, 'turquoise vs warm accent');
  assert.notEqual(board.propGroup.name, neon.propName, 'terminal vs vent prop');
  board.dispose();
});

test('balloon hides only for narrow menus and the low tier', () => {
  const { board } = makeBoard();
  board.loadLevel(makeLevel(1), QUALITY_PRESETS.high);
  board.setMode('menu');
  board.resize(500, 800);
  assert.equal(board.balloon.visible, false, 'narrow menu hides the balloon (overlap fix)');
  board.setMode('game');
  assert.equal(board.balloon.visible, true, 'gameplay keeps the balloon on mobile widths');
  board.setMode('menu');
  board.resize(1200, 800);
  assert.equal(board.balloon.visible, true, 'wide desktop menu keeps the balloon');
  board.setQuality(QUALITY_PRESETS.low);
  assert.equal(board.balloon.visible, false, 'low tier hides the balloon');
  board.setQuality(QUALITY_PRESETS.high);
  assert.equal(board.balloon.visible, true);
  board.dispose();
});

test('reloading levels detaches the old environment and rebuilds weather per biome', () => {
  const { board } = makeBoard();
  board.loadLevel(makeLevel(3), QUALITY_PRESETS.high);
  const firstWeather = board.weatherMesh;
  const firstLevelRoot = board.levelRoot;
  board.loadLevel(makeLevel(4), QUALITY_PRESETS.high);
  assert.notEqual(board.weatherMesh, firstWeather);
  assert.equal(firstLevelRoot.parent, null, 'old level root detached from the scene graph');
  assert.equal(board.weatherState.descriptor.kind, 'snow');
  assert.equal(board.weatherMesh.count, WEATHER_BUDGETS.high.snow);
  board.dispose();
  assert.equal(board.levelRoot, null);
  assert.equal(board.weatherMesh, null);
});

test('camera rig methods still work after the biome integration', () => {
  const { board, engine } = makeBoard();
  board.loadLevel(makeLevel(1), QUALITY_PRESETS.high);
  board.resize(1280, 800);
  assert.ok(board.rig && board.baseView, 'rig initialized by loadLevel/resetCamera');
  const yaw = board.rig.yaw;
  board.rotateBy(0.3, 0.1);
  assert.notEqual(board.rig.yaw, yaw);
  board.zoomBy(1.2);
  assert.ok(board.rig.zoom > 1);
  board.panWorld(1, 0.5);
  assert.ok(board.rig.panX !== 0 || board.rig.panZ !== 0);
  board.panByScreen(10, -5);
  board.resetCamera();
  assert.equal(board.rig.zoom, 1);
  assert.equal(board.rig.panX, 0);
  assert.equal(board.rig.panZ, 0);
  assert.ok(Number.isFinite(engine.camera.position.x), 'camera matrices refreshed for raycasting');
  board.dispose();
});

test('all twelve biomes build finite scenery/weather matrices within capacity', () => {
  const { board } = makeBoard();
  for (let id = 1; id <= 12; id++) {
    const level = makeLevel(id);
    const game = createGame(level);
    board.loadLevel(level, QUALITY_PRESETS.high);
    const biome = BIOME_VARIANTS[board.biome.id];
    assert.equal(board.biome.id, biome.id);
    for (let frame = 0; frame < 5; frame++) board.update(1 / 60, frame / 60, game, {});
    const meshes = [board.treeTrunks, board.treeCrowns, board.rockMesh, board.groundCoverMesh, board.cloudMesh, board.silhouetteMesh, board.weatherMesh];
    for (const mesh of meshes) {
      if (!mesh) continue;
      assert.ok(mesh.count <= mesh.instanceMatrix.count, `${biome.id}: mesh count within capacity`);
      const array = mesh.instanceMatrix.array;
      const used = mesh.count * 16;
      for (let i = 0; i < used; i++) {
        assert.ok(Number.isFinite(array[i]), `${biome.id}: finite instance matrix element at ${i}`);
      }
    }
    // Weather particles stay inside the descriptor area (+ sway tolerance).
    const state = board.weatherState;
    const { area, sway } = state.descriptor;
    for (let i = 0; i < state.count; i++) {
      const x = state.positions[i * 4];
      const y = state.positions[i * 4 + 1];
      const z = state.positions[i * 4 + 2];
      assert.ok(Math.abs(x) <= area.width / 2 + sway + 1e-3, `${biome.id}: weather x in bounds`);
      assert.ok(Math.abs(z) <= area.depth / 2 + sway + 1e-3, `${biome.id}: weather z in bounds`);
      assert.ok(y >= -1e-3 && y <= area.height + 1e-3, `${biome.id}: weather y in bounds`);
    }
  }
  board.dispose();
});

test('fort habitats and marching cadets share per-level animal variants (setLevelContext)', () => {
  const { board } = makeBoard();
  const level = makeLevel(7);
  board.loadLevel(level, QUALITY_PRESETS.high);

  // ArticulatedCadetBatch is the live cadet batch; its derivation context lives on
  // the wrapped legacy batch, so read through an accessor that works for both.
  assert.equal(board.cadetBatch.constructor.name, 'ArticulatedCadetBatch', 'articulated batch is live');
  const cadetCtx = () => board.cadetBatch.legacy || board.cadetBatch;
  const cadetVariantFor = (id) => cadetCtx().variantIndexForTower(id);
  const cadetGroupVariant = (from) => cadetCtx().variantIndexForGroup({ from });
  const variantCount = (variant) => (typeof variant.count === 'number' ? variant.count : variant.body.count);

  // Both batches received the SAME level id and the SAME explicit tower→variant map.
  assert.equal(board.fortBatch.levelId, 7);
  assert.equal(cadetCtx().levelId, 7);
  assert.ok(board.fortBatch.towerVariants instanceof Map);
  assert.equal(board.fortBatch.towerVariants, cadetCtx().towerVariants, 'identical map instance on both batches');

  // Every tower: fort habitat variant == cadet variant == animal-variants' own derivation.
  for (const tower of level.towers) {
    const expected = variantIndexFor(String(tower.id), 7);
    const fortState = board.fortBatch.states.find((state) => state.id === tower.id);
    assert.equal(fortState.variantIndex, expected, `fort ${tower.id} variant`);
    assert.equal(board.fortBatch.variantIndexForTower(tower.id), expected);
    assert.equal(cadetVariantFor(tower.id), expected, `cadet ${tower.id} matches fort`);
    assert.equal(cadetGroupVariant(tower.id), expected, `marching group from ${tower.id} matches`);
    assert.equal(board.fortBatch.towerVariants.get(tower.id), expected, 'explicit map carries the derivation');
  }

  // A marching group actually renders with the SAME variant as its source fort.
  const game = createGame(level);
  toggleStream(game, 'p1', 'n1', 'player');
  step(game, 1 / 60);
  board.update(1 / 60, 1 / 60, game, {});
  assert.ok(game.groups.length > 0, 'a cadet group is marching');
  const from = game.groups[0].from;
  const idx = cadetVariantFor(from);
  const fortState = board.fortBatch.states.find((state) => state.id === from);
  assert.equal(idx, fortState.variantIndex, 'marched variant == fort habitat variant');
  assert.ok(variantCount(board.cadetBatch.variants[idx]) > 0, 'that variant has visible marchers');
  assert.ok(ANIMAL_VARIANTS[idx], 'variant index resolves to a real animal');

  // The salt varies across levels: same tower ids, different level → different animals.
  const atLevel7 = level.towers.map((tower) => variantIndexFor(String(tower.id), 7));
  board.loadLevel(makeLevel(8), QUALITY_PRESETS.high);
  const atLevel8 = level.towers.map((tower) => board.fortBatch.variantIndexForTower(tower.id));
  assert.notDeepEqual(atLevel8, atLevel7, 'variants vary across levels for the same tower ids');
  for (const tower of level.towers) {
    assert.equal(cadetVariantFor(tower.id), board.fortBatch.variantIndexForTower(tower.id), 'still matched on level 8');
  }
  const spread = new Set();
  for (let id = 1; id <= 12; id++) spread.add(variantIndexFor('p1', id));
  assert.ok(spread.size > 1, 'per-level salt produces variety for a recurring tower id');
  board.dispose();
});

test('articulated cadet batch can fall back to the legacy CadetBatch', () => {
  const { board } = makeBoard();
  board.loadLevel(makeLevel(2), QUALITY_PRESETS.high);
  assert.equal(board.cadetBatch.constructor.name, 'ArticulatedCadetBatch');
  BoardScene.articulatedCadets = false;
  try {
    board.loadLevel(makeLevel(2), QUALITY_PRESETS.high);
    assert.equal(board.cadetBatch.constructor.name, 'CadetBatch', 'fallback constructs the legacy batch');
    const game = createGame(makeLevel(2));
    assert.doesNotThrow(() => board.update(1 / 60, 1 / 60, game, {}));
  } finally {
    BoardScene.articulatedCadets = true;
  }
  board.loadLevel(makeLevel(2), QUALITY_PRESETS.high);
  assert.equal(board.cadetBatch.constructor.name, 'ArticulatedCadetBatch', 'restored default');
  board.dispose();
});

test('every tier keeps the articulated animals, so units never change look mid-game', () => {
  const { board } = makeBoard();
  const level = makeLevel(4);
  for (const tier of ['low', 'medium', 'high']) {
    board.loadLevel(level, QUALITY_PRESETS[tier]);
    assert.equal(board.cadetBatch.constructor.name, 'ArticulatedCadetBatch', `${tier} tier uses ArticulatedCadetBatch`);
  }
  const batch = board.cadetBatch;
  board.setQuality(QUALITY_PRESETS.low);
  assert.equal(board.cadetBatch, batch, 'switching to low keeps the same batch instance');
  board.dispose();
});

test('forest and desert are full worlds with signature terrain, features and weather', () => {
  const { board } = makeBoard();
  const load = (id) => board.loadLevel(makeLevel(id), QUALITY_PRESETS.high);
  const featureIds = () => board.featureSystems.map((system) => system.id);
  const terrainNames = () => {
    const names = [];
    board.environment.traverse((object) => { if (object.name && object.name.startsWith('Terrain:')) names.push(object.name); });
    return names;
  };
  const expectedCount = (biomeId) => {
    const weather = BIOME_VARIANTS[biomeId].weather;
    return Math.min(weather.count, WEATHER_BUDGETS.high[weather.kind]);
  };

  load(9); // forest — Rootstack Reach
  assert.equal(board.biome.id, 'forest');
  assert.deepEqual(terrainNames(), ['Terrain: forest']);
  for (const id of ['rootstack', 'root-bridges', 'logs', 'ferns', 'fireflies']) {
    assert.ok(featureIds().includes(id), `forest missing feature ${id}`);
  }
  assert.equal(board.weatherState.descriptor.kind, 'spores');
  assert.equal(board.weatherMesh.count, expectedCount('forest'));
  assert.equal(board.biome.decorations.tree, 'emergent');
  assert.equal(board.treeCrowns.geometry.type, 'BufferGeometry', 'emergent crown merges canopy blobs');
  assert.equal(board.biome.decorations.groundCover, 'mushrooms');
  assert.ok(board.groundCoverMesh);
  assert.equal(board.biome.decorations.prop, 'stump');
  assert.ok(board.propGroup);
  assert.equal(board.silhouetteMesh, null, 'the rootstack itself is the silhouette; no legacy backdrop');
  assert.ok(board.featureUpdaters.length > 0, 'forest has animated feature systems');

  load(10); // desert — Dune Step Mesa
  assert.equal(board.biome.id, 'desert');
  assert.deepEqual(terrainNames(), ['Terrain: desert']);
  for (const id of ['mesa-landmark', 'mirage', 'tumbleweed']) {
    assert.ok(featureIds().includes(id), `desert missing feature ${id}`);
  }
  assert.equal(board.weatherState.descriptor.kind, 'dust');
  assert.equal(board.weatherMesh.count, expectedCount('desert'));
  assert.equal(board.biome.decorations.tree, 'cactus');
  assert.equal(board.biome.decorations.groundCover, 'tufts');
  assert.equal(board.biome.decorations.prop, 'arch');
  assert.ok(board.propGroup);
  assert.equal(board.silhouetteMesh, null, 'mesa landmark replaces the legacy horizon backdrop');
  assert.equal(board.cloudMesh, null, 'desert has a clear sky');

  // Reduced motion: dust storm (precipitation) is removed; feature updaters stay calm.
  board.setReducedMotion(true);
  assert.equal(board.weatherMesh.count, 0, 'dust storm removed under reduced motion');
  assert.doesNotThrow(() => board.update(1 / 60, 2, createGame(makeLevel(10)), {}));
  board.setReducedMotion(false);
  assert.equal(board.weatherMesh.count, expectedCount('desert'));

  // Quality tiers: medium-gated features hide on low, signature features stay visible.
  board.setQuality(QUALITY_PRESETS.low);
  const byId = Object.fromEntries(board.featureSystems.map((system) => [system.id, system]));
  assert.equal(byId.tumbleweed.group.visible, false, 'tumbleweed is medium-gated');
  assert.equal(byId.mirage.group.visible, false, 'mirage is medium-gated');
  assert.equal(byId['mesa-landmark'].group.visible, true, 'mesa landmark stays on low');
  board.setQuality(QUALITY_PRESETS.high);
  assert.equal(byId.tumbleweed.group.visible, true);
  assert.equal(byId.mirage.group.visible, true);
  board.dispose();
});

test('coast and crystal are full worlds with signature terrain, features and weather', () => {
  const { board } = makeBoard();
  const terrainNames = () => {
    const names = [];
    board.environment.traverse((object) => { if (object.name && object.name.startsWith('Terrain:')) names.push(object.name); });
    return names;
  };
  const expectedCount = (biomeId) => {
    const weather = BIOME_VARIANTS[biomeId].weather;
    return Math.min(weather.count, WEATHER_BUDGETS.high[weather.kind]);
  };

  board.loadLevel(makeLevel(11), QUALITY_PRESETS.high); // coast — Crescent Tide
  assert.equal(board.biome.id, 'coast');
  assert.deepEqual(terrainNames(), ['Terrain: coast']);
  const coastIds = board.featureSystems.map((system) => system.id);
  for (const id of ['lighthouse', 'tide-pools', 'wave-ribbons', 'dock']) {
    assert.ok(coastIds.includes(id), `coast missing feature ${id}`);
  }
  assert.equal(board.weatherState.descriptor.kind, 'spray');
  assert.equal(board.weatherMesh.count, expectedCount('coast'));
  assert.equal(board.biome.decorations.tree, 'palm');
  assert.equal(board.biome.decorations.prop, 'buoy');
  assert.ok(board.propGroup);

  board.loadLevel(makeLevel(12), QUALITY_PRESETS.high); // crystal — Echo Geode
  assert.equal(board.biome.id, 'crystal');
  assert.deepEqual(terrainNames(), ['Terrain: geode']);
  const crystalIds = board.featureSystems.map((system) => system.id);
  for (const id of ['crystal-clusters', 'echo-arch', 'tunnels', 'glow-mushrooms']) {
    assert.ok(crystalIds.includes(id), `crystal missing feature ${id}`);
  }
  assert.equal(board.weatherState.descriptor.kind, 'shimmer');
  assert.equal(board.weatherMesh.count, expectedCount('crystal'));
  assert.equal(board.biome.decorations.tree, 'crystal');
  assert.equal(board.biome.decorations.prop, 'geode');
  assert.ok(board.propGroup);

  // Shimmer is ambient: reduced motion freezes it but keeps the field.
  const shimmerCount = board.weatherMesh.count;
  board.setReducedMotion(true);
  assert.equal(board.weatherMesh.count, shimmerCount, 'shimmer persists as a static field');
  assert.equal(board.weatherState.descriptor.animated, false);
  assert.doesNotThrow(() => board.update(1 / 60, 2, createGame(makeLevel(12)), {}));
  board.setReducedMotion(false);
  board.dispose();
});

test('high-tech world has modular stack, conduits, hologram and geometric skyline', () => {
  const { board } = makeBoard();
  board.loadLevel(makeLevel(6), QUALITY_PRESETS.high); // neon — Circuit Stack
  assert.equal(board.biome.id, 'neon');
  const terrainNames = [];
  board.environment.traverse((object) => { if (object.name && object.name.startsWith('Terrain:')) terrainNames.push(object.name); });
  assert.deepEqual(terrainNames, ['Terrain: tech'], 'modular deck replaces the natural island');
  const ids = board.featureSystems.map((system) => system.id);
  for (const id of ['circuit-stack', 'conduits', 'hologram-card', 'skyline-towers']) {
    assert.ok(ids.includes(id), `neon missing feature ${id}`);
  }
  assert.equal(board.weatherState.descriptor.kind, 'data');
  const dataWeather = BIOME_VARIANTS.neon.weather;
  assert.equal(board.weatherMesh.count, Math.min(dataWeather.count, WEATHER_BUDGETS.high.data));
  assert.equal(board.biome.decorations.prop, 'terminal');
  assert.ok(board.propGroup);
  assert.equal(board.silhouetteMesh, null, 'skyline-towers feature replaces the legacy backdrop');

  // Draw-call lever: medium-gated systems hide on low, signature systems stay.
  board.setQuality(QUALITY_PRESETS.low);
  const byId = Object.fromEntries(board.featureSystems.map((system) => [system.id, system]));
  assert.equal(byId['skyline-towers'].group.visible, false, 'skyline is medium-gated');
  assert.equal(byId['circuit-stack'].group.visible, true, 'circuit-stack landmark stays visible on low');
  assert.equal(byId.conduits.group.visible, false, 'conduits are medium-gated');
  assert.equal(byId['hologram-card'].group.visible, false, 'hologram-card is medium-gated');
  board.setQuality(QUALITY_PRESETS.medium);
  assert.equal(byId['skyline-towers'].group.visible, true);
  assert.equal(byId.conduits.group.visible, true);
  assert.equal(byId['hologram-card'].group.visible, true);
  board.setQuality(QUALITY_PRESETS.high);
  assert.equal(byId['skyline-towers'].group.visible, true);
  assert.equal(byId.conduits.group.visible, true);
  assert.equal(byId['hologram-card'].group.visible, true);

  // Updaters are allocation-free and reduced-motion aware across all systems.
  const game = createGame(makeLevel(6));
  assert.doesNotThrow(() => {
    for (let frame = 0; frame < 10; frame++) board.update(1 / 60, frame / 60, game, {});
    board.setReducedMotion(true);
    for (let frame = 0; frame < 10; frame++) board.update(1 / 60, frame / 60, game, {});
  });
  board.dispose();
});

test('caller-owned ParticleBudget bounds weather+effects across level loads, tier switches, capture/celebrate and reduced motion', () => {
  const own = new ParticleBudget(QUALITY_PRESETS.high);
  const { board } = makeBoard(QUALITY_PRESETS.high, own);
  assert.equal(board.particleBudget, own, 'constructor keeps the caller-owned budget');

  const combined = () => board.weatherMesh.count + board.effects.mesh.count;
  const assertBudget = (preset, budget) => {
    assert.equal(budget.tier, preset.tier, 'budget tier matches preset');
    assert.equal(board.particleBudget, budget, 'board holds the active budget');
    assert.equal(board.effects.sharedBudget, budget, 'effects holds the same budget instance');
    assert.equal(board.effects.weatherMesh, board.weatherMesh, 'explicit weather mesh (no legacy detection needed)');
    assert.equal(board.effects.explicitWeatherMesh, true, 'legacy detection flagged unnecessary');
    assert.ok(combined() <= preset.particles, `combined ${combined()} <= preset.particles ${preset.particles}`);
    assert.ok(board.weatherMesh.count <= board.weatherMesh.instanceMatrix.count, 'weather within pre-allocated capacity');
    assert.equal(board.weatherMesh.count, budget.weather, 'weather mesh count equals budget allocation');
  };

  // Level load (level 3 = rain, the worst-case weather) keeps the budget instance.
  board.loadLevel(makeLevel(3), QUALITY_PRESETS.high);
  assertBudget(QUALITY_PRESETS.high, own);
  board.loadLevel(makeLevel(1), QUALITY_PRESETS.high);
  assert.equal(board.particleBudget, own, 'budget preserved across level loads (same tier)');
  board.loadLevel(makeLevel(3), QUALITY_PRESETS.high);
  assertBudget(QUALITY_PRESETS.high, own);

  // Capture + celebrate worst case: confetti request far above the effects share.
  const towerId = board.level.towers[0].id;
  board.capture(towerId, 'player', true);
  board.celebrate();
  board.update(1 / 60, 1 / 60, createGame(board.level), {});
  assertBudget(QUALITY_PRESETS.high, own);
  assert.ok(board.effects.mesh.count <= own.effects, 'effects clamped to the budget effects share');

  // Every tier switch: a fresh budget, no stale reference, combined within preset.
  let previous = own;
  for (const tier of ['medium', 'low', 'high']) {
    const preset = QUALITY_PRESETS[tier];
    board.setQuality(preset);
    const active = board.particleBudget;
    assert.notEqual(active, previous, `${tier}: old budget replaced on tier change`);
    assertBudget(preset, active);
    board.capture(towerId, 'player', true);
    board.celebrate();
    board.update(1 / 60, 2 / 60, createGame(board.level), {});
    assertBudget(preset, active);
    previous = active;
  }

  // Explicit caller budget via setQuality(preset, budget) and setParticleBudget().
  const provided = new ParticleBudget(QUALITY_PRESETS.high);
  board.setQuality(QUALITY_PRESETS.high, provided);
  assertBudget(QUALITY_PRESETS.high, provided);
  const swapped = new ParticleBudget(QUALITY_PRESETS.high);
  board.setParticleBudget(swapped);
  assertBudget(QUALITY_PRESETS.high, swapped);
  assert.throws(() => board.setParticleBudget(new ParticleBudget(QUALITY_PRESETS.low)), /tier/);
  assert.throws(() => board.setQuality(QUALITY_PRESETS.high, new ParticleBudget(QUALITY_PRESETS.low)), /tier/);
  assert.throws(() => board.setParticleBudget(null), /ParticleBudget/);

  // Reduced motion: precipitation weather drops to 0, effects keep the total.
  board.setReducedMotion(true);
  assert.equal(board.weatherMesh.count, 0, 'rain removed under reduced motion');
  assert.equal(board.particleBudget.weather, 0, 'budget weather allocation is 0');
  assertBudget(QUALITY_PRESETS.high, swapped);
  board.capture(towerId, 'player', true);
  board.update(1 / 60, 3 / 60, createGame(board.level), {});
  assert.ok(combined() <= QUALITY_PRESETS.high.particles, 'combined within preset under reduced motion');
  board.setReducedMotion(false);
  assertBudget(QUALITY_PRESETS.high, swapped);
  assert.ok(board.weatherMesh.count > 0, 'rain restored after reduced motion');
  board.dispose();
});

test('low rain keeps 24 weather and 12 active effects through capture, celebrate and reduced motion', () => {
  const own = new ParticleBudget(QUALITY_PRESETS.low);
  const { board } = makeBoard(QUALITY_PRESETS.low, own);
  board.loadLevel(makeLevel(3), QUALITY_PRESETS.low);
  const towerId = board.level.towers[0].id;
  const before = board.effects.getStats();
  board.capture(towerId, 'player', true);
  board.celebrate();
  board.update(0, 8, createGame(board.level), {});
  const after = board.effects.getStats();

  assert.equal(own.total, 36, 'low total must not increase');
  assert.equal(board.weatherState.descriptor.count, 32, 'descriptor keeps the original rain request');
  assert.equal(board.weatherMesh.count, 24);
  assert.equal(own.weather, 24);
  assert.equal(own.weatherDropped, 8);
  assert.equal(own.effects, 12);
  assert.equal(board.effects.limit, 12);
  assert.equal(board.effects.mesh.count, 12);
  assert.equal(board.effects.sharedBudget, own);
  assert.equal(after.requested - before.requested, 364);
  assert.equal(after.spawned - before.spawned, 36);
  assert.equal(after.dropped - before.dropped, 328);
  assert.equal(board.weatherMesh.count + board.effects.mesh.count, 36);

  board.setReducedMotion(true);
  assert.equal(board.weatherMesh.count, 0);
  assert.equal(own.weather, 0);
  assert.equal(own.effects, 36);
  assert.equal(board.effects.limit, 36);
  const reducedBefore = board.effects.getStats();
  board.capture(towerId, 'player', true);
  board.celebrate();
  board.update(0, 8, createGame(board.level), {});
  const reducedAfter = board.effects.getStats();
  assert.equal(reducedAfter.requested - reducedBefore.requested, 44);
  assert.equal(reducedAfter.spawned - reducedBefore.spawned, 36);
  assert.equal(reducedAfter.dropped - reducedBefore.dropped, 8);
  assert.equal(board.effects.mesh.count, 36);
  assert.equal(board.weatherMesh.count + board.effects.mesh.count, 36);

  board.setReducedMotion(false);
  board.update(0, 8, createGame(board.level), {});
  assert.equal(board.weatherMesh.count, 24);
  assert.equal(own.weather, 24);
  assert.equal(own.weatherDropped, 8);
  assert.equal(own.effects, 12);
  assert.equal(board.effects.limit, 12);
  assert.equal(board.effects.mesh.count, 12);
  assert.equal(board.weatherMesh.count + board.effects.mesh.count, 36);
  board.dispose();
});

test('BoardScene constructor creates its own budget when the caller passes none', () => {
  const { board, engine } = makeBoard(QUALITY_PRESETS.medium);
  assert.ok(board.particleBudget instanceof ParticleBudget, 'self-created budget');
  assert.equal(board.particleBudget.tier, 'medium');
  board.loadLevel(makeLevel(3), QUALITY_PRESETS.medium);
  assert.equal(board.effects.sharedBudget, board.particleBudget, 'effects share the self-created budget');
  assert.ok(board.weatherMesh.count + board.effects.mesh.count <= QUALITY_PRESETS.medium.particles);
  assert.equal(board.effects.weatherMesh, board.weatherMesh, 'explicit weather mesh on the live route');
  assert.throws(
    () => new BoardScene(mockEngine(), QUALITY_PRESETS.high, new ParticleBudget(QUALITY_PRESETS.low)),
    /tier/,
    'constructor rejects a mismatched caller budget',
  );
  board.dispose();
});

function countVisibleDrawCalls(root) {
  let draws = 0;
  const walk = (obj) => {
    if (!obj.visible) return;
    if (obj.isMesh || obj.isLine || obj.isPoints || obj.isSprite) {
      if (obj.isInstancedMesh) {
        if (obj.count > 0) draws += 1;
      } else {
        draws += 1;
      }
    }
    for (const child of obj.children) walk(child);
  };
  walk(root);
  return draws;
}

test('low tier stays within 40 visible draw calls across all 12 late-campaign biomes and restores scenery on medium/high', () => {
  const { board, engine } = makeBoard(QUALITY_PRESETS.low);
  const movedFeatures = new Set(['conduits', 'hologram-card', 'lava-channel', 'fireflies']);
  const lateByBiome = new Map();
  for (const level of LEVELS) lateByBiome.set(biomeForLevel(level).id, level);
  const samples = BIOME_IDS.map((biomeId) => lateByBiome.get(biomeId)).filter(Boolean);
  assert.equal(samples.length, 12, 'covers all 12 biomes');
  const level175 = LEVELS.find((l) => l.id === 175);
  if (level175 && !samples.some((l) => l.id === 175)) samples.push(level175);

  for (const level of samples) {
    const biomeId = biomeForLevel(level).id;
    board.loadLevel(level, QUALITY_PRESETS.low);
    const game = createGame(level);
    for (const [a, b] of level.links) {
      const ta = game.towers.find((t) => t.id === a);
      const tb = game.towers.find((t) => t.id === b);
      if (ta && ta.owner === 'player') toggleStream(game, a, b);
      else if (tb && tb.owner === 'player') toggleStream(game, b, a);
    }
    for (let i = 0; i < 90; i++) step(game, 1 / 60);
    board.capture(level.towers[0].id, 'player', true);
    board.celebrate();
    board.update(1 / 60, 1.5, game, {});

    const draws = countVisibleDrawCalls(engine.scene);
    assert.ok(draws <= 40, `level ${level.id} (${biomeId}) low tier drew ${draws} calls (> 40)`);

    assert.equal(board.below.mesh, null, `${biomeId}: no world below on low`);
    assert.notEqual(board.haloMesh?.visible, true, `${biomeId}: haloMesh hidden (or never built) on low`);
    assert.equal(board.accentMesh?.visible, false, `${biomeId}: accentMesh hidden on low`);
    if (board.propGroup) assert.equal(board.propGroup.visible, false, `${biomeId}: propGroup hidden on low`);
    if (board.groundCoverMesh) assert.equal(board.groundCoverMesh.visible, false, `${biomeId}: groundCoverMesh hidden on low`);
    for (const system of board.featureSystems) {
      if (movedFeatures.has(system.id)) {
        assert.equal(system.group.visible, false, `${biomeId}: ${system.id} hidden on low`);
      }
    }

    for (const tier of ['medium', 'high']) {
      board.setQuality(QUALITY_PRESETS[tier]);
      board.below.flush();
      assert.equal(board.below.mesh?.name, 'World below', `${biomeId}: world below back on ${tier}`);
      assert.equal(board.haloMesh?.visible, true, `${biomeId}: haloMesh restored on ${tier}`);
      assert.equal(board.accentMesh?.visible, true, `${biomeId}: accentMesh restored on ${tier}`);
      if (board.propGroup) assert.equal(board.propGroup.visible, true, `${biomeId}: propGroup restored on ${tier}`);
      if (board.groundCoverMesh) assert.equal(board.groundCoverMesh.visible, true, `${biomeId}: groundCoverMesh restored on ${tier}`);
      for (const system of board.featureSystems) {
        if (movedFeatures.has(system.id)) {
          assert.equal(system.group.visible, true, `${biomeId}: ${system.id} restored on ${tier}`);
        }
      }
    }
  }
  board.dispose();
});

test('FEATURE_MIN_TIERS matches the minTier each feature builder returns (no eager build on low)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/render/biomes/biome-features.js', import.meta.url), 'utf8');
  const lowBuilders = new Set();
  let fn = null;
  for (const line of src.split('\n')) {
    const m = line.match(/^(?:export )?function (build\w+)\(/);
    if (m) fn = m[1];
    if (fn && /minTier: 'low'/.test(line)) lowBuilders.add(fn);
  }
  const table = src.match(/const FEATURE_MIN_TIERS = Object\.freeze\(\{([\s\S]*?)\}\);/)[1];
  const builders = Object.fromEntries([...src.matchAll(/^\s*'?([a-z-]+)'?: (build\w+),$/gm)].map((m) => [m[1], m[2]]));
  const tableLow = [...table.matchAll(/'?([a-z-]+)'?: 'low'/g)].map((m) => m[1]).sort();
  const builderLow = Object.keys(builders).filter((id) => lowBuilders.has(builders[id])).sort();
  assert.deepEqual(tableLow, builderLow);
});
