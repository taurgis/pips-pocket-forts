import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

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

const { PathBatch } = await import('../src/render/board/PathBatch.js');
const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { BIOME_VARIANTS, biomeForLevel } = await import('../src/render/biomes/biome-variants.js');
const { buildWaterSystem } = await import('../src/render/biomes/water-mesh.js');
const { planRiver } = await import('../src/render/biomes/river.js');
const { generateIsland, styleFor } = await import('../src/render/biomes/island-shape.js');
const { computeBoardLayout } = await import('../src/render/board/board-layout.js');
const { buildRoadNetwork } = await import('../src/render/board/road-curves.js');
const { LEVELS } = await import('../src/levels/index.js');

/** Extracts the active `#ifdef LOW_TIER ... #else` section from a GLSL shader string. */
function lowTierBranch(glsl) {
  const match = glsl.match(/#ifdef\s+LOW_TIER([\s\S]*?)#else/);
  assert.ok(match, 'shader must contain an #ifdef LOW_TIER ... #else block');
  return match[1];
}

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

function directionalLightsIn(scene) {
  const lights = [];
  scene.traverse((obj) => {
    if (obj.isDirectionalLight) lights.push(obj);
  });
  return lights;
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

test('PathBatch: low tier uses LOW_TIER shader without discard or hash21, sharing uniforms', () => {
  const batch = new PathBatch(new THREE.Group(), 16);
  assert.equal(batch.base.material, batch.baseMaterial, 'defaults to full procedural material');
  assert.equal(batch.baseMaterial.uniforms, batch.lowBaseMaterial.uniforms, 'both road materials share uniforms');
  assert.ok(batch.lowBaseMaterial.defines?.LOW_TIER, 'low material defines LOW_TIER');
  assert.equal(batch.baseMaterial.defines?.LOW_TIER, undefined, 'full material does not define LOW_TIER');

  const lowGlsl = lowTierBranch(batch.lowBaseMaterial.fragmentShader);
  assert.equal(/\bdiscard\b/.test(lowGlsl), false, 'LOW_TIER road fragment branch has zero discard statements');
  assert.equal(/\bhash21\b/.test(lowGlsl), false, 'LOW_TIER road fragment branch has zero hash21 calls');
  assert.ok(/\bvDyn\b/.test(lowGlsl), 'LOW_TIER road fragment branch preserves owner tinting via vDyn');

  batch.setQuality(QUALITY_PRESETS.low);
  assert.equal(batch.base.material, batch.lowBaseMaterial, 'setQuality(low) swaps to lowBaseMaterial');
  assert.equal(batch.wobbleOn, false);

  batch.setQuality(QUALITY_PRESETS.medium);
  assert.equal(batch.base.material, batch.baseMaterial, 'setQuality(medium) swaps back to baseMaterial');
  assert.equal(batch.wobbleOn, true);

  batch.setQuality(QUALITY_PRESETS.high);
  assert.equal(batch.base.material, batch.baseMaterial, 'setQuality(high) keeps baseMaterial');
  assert.equal(batch.wobbleOn, true);

  // Active supply streams and direction arrows stay intact on low tier.
  batch.setQuality(QUALITY_PRESETS.low);
  assert.ok(batch.active && batch.active.parent === batch.group, 'supply stream chevron mesh stays attached');
  assert.ok(batch.arrows && batch.arrows.parent === batch.group, 'direction arrow mesh stays attached');

  // Disposing frees BOTH road materials even though only one is currently bound.
  const disposed = new Set();
  for (const mat of [batch.baseMaterial, batch.lowBaseMaterial]) {
    const orig = mat.dispose.bind(mat);
    mat.dispose = () => { disposed.add(mat); orig(); };
  }
  batch.dispose();
  assert.ok(disposed.has(batch.baseMaterial), 'baseMaterial disposed');
  assert.ok(disposed.has(batch.lowBaseMaterial), 'lowBaseMaterial disposed');
});

test('BoardScene: low tier detaches fill/accent lights, compensates hemi on dark biomes, and switches cleanly', () => {
  const engine = mockEngine();
  const board = new BoardScene(engine, QUALITY_PRESETS.high);
  assert.equal(directionalLightsIn(engine.scene).length, 3, 'high tier starts with 3 directional lights');

  // Use a bridge/creek level (level 131 has a creek) and then dark biomes.
  const creekLevel = LEVELS.find((l) => l.id === 131);
  board.loadLevel(creekLevel, QUALITY_PRESETS.high);
  assert.equal(directionalLightsIn(engine.scene).length, 3);
  assert.equal(board.fill.parent, engine.scene);
  assert.equal(board.accent.parent, engine.scene);
  assert.equal(board.pathBatch.base.material, board.pathBatch.baseMaterial);
  const highWaterMesh = board.water?.group.getObjectByName('Creek');
  assert.ok(highWaterMesh, 'creek level builds water mesh');
  assert.equal(highWaterMesh.material.side, THREE.DoubleSide);
  assert.equal(highWaterMesh.material.defines?.LOW_TIER, undefined);

  // Switch dynamically from high -> low.
  board.setQuality(QUALITY_PRESETS.low);
  assert.equal(board.fill.parent, null, 'fill light detached on low tier');
  assert.equal(board.accent.parent, null, 'accent light detached on low tier');
  assert.deepEqual(directionalLightsIn(engine.scene), [board.sun], 'only sun DirectionalLight remains in scene');
  assert.equal(board.pathBatch.base.material, board.pathBatch.lowBaseMaterial, 'PathBatch swapped to LOW_TIER');
  const lowWaterMesh = board.water?.group.getObjectByName('Creek');
  assert.ok(lowWaterMesh, 'water mesh rebuilt on tier switch');
  assert.equal(lowWaterMesh.material.side, THREE.FrontSide, 'low tier water uses FrontSide');
  assert.ok(lowWaterMesh.material.defines?.LOW_TIER, 'low tier water defines LOW_TIER');

  // Verify hemisphere compensation on dark biomes (night, neon, boss, crystal).
  for (const biomeId of ['night', 'neon', 'boss', 'crystal']) {
    board.loadLevel(makeLevel(10, biomeId), QUALITY_PRESETS.low);
    assert.deepEqual(directionalLightsIn(engine.scene), [board.sun], `${biomeId} low: still only sun light`);
    assert.ok(
      board.hemi.intensity > BIOME_VARIANTS[biomeId].light.hemiIntensity,
      `${biomeId} low: hemi intensity (${board.hemi.intensity}) is compensated above baseline (${BIOME_VARIANTS[biomeId].light.hemiIntensity})`,
    );
  }

  // Switch back to medium and high: lights re-attach and exact baseline hemi intensity returns.
  board.setQuality(QUALITY_PRESETS.medium);
  assert.equal(board.fill.parent, engine.scene, 'fill re-attached on medium');
  assert.equal(board.accent.parent, engine.scene, 'accent re-attached on medium');
  assert.equal(directionalLightsIn(engine.scene).length, 3);
  assert.equal(board.pathBatch.base.material, board.pathBatch.baseMaterial);
  assert.equal(board.hemi.intensity, BIOME_VARIANTS.crystal.light.hemiIntensity);

  board.setQuality(QUALITY_PRESETS.high);
  assert.equal(directionalLightsIn(engine.scene).length, 3);
  assert.equal(board.pathBatch.base.material, board.pathBatch.baseMaterial);
  assert.equal(board.hemi.intensity, BIOME_VARIANTS.crystal.light.hemiIntensity);

  board.dispose();
});

test('water-mesh: low tier uses FrontSide and LOW_TIER fragment branch with zero sin calls', () => {
  const level = LEVELS.find((l) => l.id === 131);
  const lay = computeBoardLayout(level, 1600, 900);
  const positions = new Map(lay.coords.map((c) => [c.id, { x: (c.nx - 0.5) * lay.worldWidth, y: 0.2, z: (c.ny - 0.5) * lay.worldDepth }]));
  const links = level.links.map(([a, b]) => ({ a, b }));
  const roads = buildRoadNetwork(links, positions, { worldWidth: lay.worldWidth, worldDepth: lay.worldDepth, seed: level.id, linkKinds: level.linkKinds });
  const biome = biomeForLevel(level);
  const forts = [...positions].map(([id, p]) => ({ id: String(id), x: p.x, z: p.z }));
  const island = generateIsland({
    levelId: level.id,
    forts,
    roads: [...roads.values()].map((r) => Array.from({ length: r.n + 1 }, (_, i) => ({ x: r.px[i], z: r.pz[i] }))),
    worldWidth: lay.worldWidth,
    worldDepth: lay.worldDepth,
    style: styleFor(biome),
    tier: 'low',
  });
  const river = planRiver({ level, biomeId: biome.id, island, roads, forts });
  assert.ok(river, 'level 131 has a planned river');

  const lowWater = buildWaterSystem(island, river, biome, 'low', () => 0.5);
  const lowMesh = lowWater.group.getObjectByName('Creek');
  assert.equal(lowMesh.material.side, THREE.FrontSide);
  assert.ok(lowMesh.material.defines?.LOW_TIER);
  const lowGlsl = lowTierBranch(lowMesh.material.fragmentShader);
  assert.equal(/\bsin\s*\(/.test(lowGlsl), false, 'LOW_TIER water fragment branch has zero sin() calls');
  assert.equal(/\bsmoothstep\s*\(/.test(lowGlsl), false, 'LOW_TIER water fragment branch has zero smoothstep() calls');

  const highWater = buildWaterSystem(island, river, biome, 'high', () => 0.5);
  const highMesh = highWater.group.getObjectByName('Creek');
  assert.equal(highMesh.material.side, THREE.DoubleSide);
  assert.equal(highMesh.material.defines?.LOW_TIER, undefined);
});
