// Lighting, fog, shadow cohesion, recessed riverbeds, and biome-tinted outline checks
// across all 12 biomes.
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

const { BoardScene } = await import('../src/render/board/BoardScene.js');
const { QUALITY_PRESETS } = await import('../src/render/QualityManager.js');
const { LEVELS } = await import('../src/levels/index.js');
const { BIOME_IDS, biomeForLevel, outlineInkForBiome } = await import('../src/render/biomes/biome-variants.js');
const { PLAY_Y } = await import('../src/render/biomes/island-shape.js');
const { createOutlineMaterial } = await import('../src/render/materials.js');
const { injectArticulatedVertexShader } = await import('../src/render/animals/animal-rig.js');

function makeBoard(preset = QUALITY_PRESETS.high) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffffff');
  scene.fog = new THREE.Fog('#ffffff', 32, 68);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
  camera.position.set(10, 16, 18);
  camera.lookAt(0, 0, 0);
  const board = new BoardScene({ scene, camera, setEnvironment() {} }, preset);
  board.resize(1280, 800);
  return board;
}

/** Pick one level per biome, preferring levels that generate a river (all 11 non-boss biomes). */
function pickLevelsPerBiome() {
  const board = makeBoard();
  const chosen = new Map();
  for (const level of LEVELS) {
    const id = biomeForLevel(level).id;
    if (chosen.has(id)) continue;
    board.loadLevel(level);
    if (id === 'boss' || board.river) {
      chosen.set(id, level);
    }
    if (chosen.size === BIOME_IDS.length) break;
  }
  board.dispose();
  return chosen;
}

const LEVELS_BY_BIOME = pickLevelsPerBiome();

test('all 12 biomes are represented with rivers in all 11 non-boss biomes', () => {
  assert.equal(LEVELS_BY_BIOME.size, 12, 'found a representative level for all 12 biomes');
});

test('roads and water use toon MeshStandardMaterial with fog, tone mapping, shadows, and exact draw calls', () => {
  const board = makeBoard(QUALITY_PRESETS.high);
  let roadCount = 0;
  let creekCount = 0;
  let recessedBiomes = 0;
  let recessedSamples = 0;
  const seenOutlineInks = new Set();
  let outlineHullsChecked = 0;
  let evaluatedWorldMeshes = 0;
  let cohesiveWorldMeshes = 0;

  for (const biomeId of BIOME_IDS) {
    const level = LEVELS_BY_BIOME.get(biomeId);
    board.loadLevel(level);
    board.setMode('game');

    // 1. Roads check
    const roads = board.pathBatch.base;
    assert.ok(roads, `${biomeId}: Roads mesh exists`);
    assert.equal(roads.material.isMeshStandardMaterial, true, `${biomeId}: Roads uses MeshStandardMaterial`);
    assert.equal(roads.material.fog, true, `${biomeId}: Roads enables fog`);
    assert.equal(roads.material.toneMapped, true, `${biomeId}: Roads enables toneMapped`);
    assert.equal(roads.receiveShadow, true, `${biomeId}: Roads receives shadows`);
    // Verify shader injection removes hardcoded tunnel-hill band weights and injects into diffuseColor.
    const fakeShader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    roads.material.onBeforeCompile(fakeShader);
    assert.ok(fakeShader.fragmentShader.includes('diffuseColor.rgb = col;'), `${biomeId}: Roads writes procedural color into diffuseColor`);
    assert.ok(!fakeShader.fragmentShader.includes('float band ='), `${biomeId}: Roads has no hardcoded tunnel-hill lighting band`);
    roadCount++;

    // PathBatch keeps exactly 3 draw calls
    let pathMeshes = 0;
    board.pathBatch.group.traverse((o) => { if (o.isMesh) pathMeshes++; });
    assert.equal(pathMeshes, 3, `${biomeId}: PathBatch keeps 3 draw calls`);

    // 2. Creek & recessed riverbed check (all 11 river biomes)
    if (biomeId !== 'boss') {
      assert.ok(board.river, `${biomeId}: river exists`);
      assert.ok(board.water, `${biomeId}: water system exists`);
      const creek = board.water.group.children.find((c) => c.name === 'Creek');
      assert.ok(creek, `${biomeId}: Creek mesh exists`);
      assert.equal(creek.material.isMeshStandardMaterial, true, `${biomeId}: Creek uses MeshStandardMaterial`);
      assert.equal(creek.material.transparent, true, `${biomeId}: Creek is transparent`);
      assert.equal(creek.material.fog, true, `${biomeId}: Creek enables fog`);
      assert.equal(creek.material.toneMapped, true, `${biomeId}: Creek enables toneMapped`);
      assert.equal(creek.receiveShadow, true, `${biomeId}: Creek receives shadows`);
      assert.ok(creek.geometry.getAttribute('normal'), `${biomeId}: Creek geometry has normals`);

      const waterShader = {
        uniforms: {},
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      creek.material.onBeforeCompile(waterShader);
      assert.ok(waterShader.fragmentShader.includes('diffuseColor.rgb = col;'), `${biomeId}: Creek injects procedural shading into diffuseColor`);

      // Check recessed inland riverbed samples & seated water surface below PLAY_Y
      let biomeRecessed = 0;
      const { xs, zs, count } = board.river;
      for (let i = 0; i < count; i++) {
        if (board.island.inset(xs[i], zs[i]) <= 1.1) continue;
        const bedY = board.island.heightAt(xs[i], zs[i]);
        if (bedY < PLAY_Y - 0.02) {
          biomeRecessed++;
          recessedSamples++;
        }
      }
      assert.ok(biomeRecessed > 0, `${biomeId}: has recessed inland riverbed samples below PLAY_Y`);
      recessedBiomes++;

      // Check creek & pond water vertices sit below PLAY_Y inland
      const posAttr = creek.geometry.getAttribute('position');
      const wAttr = creek.geometry.getAttribute('aWater');
      let inlandWaterVerts = 0;
      for (let i = 0; i < posAttr.count; i++) {
        const kind = wAttr.getZ(i);
        if (kind >= 1.5) continue; // skip waterfall sheet
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const z = posAttr.getZ(i);
        if (board.island.inset(x, z) > 1.2) {
          inlandWaterVerts++;
          assert.ok(y < PLAY_Y, `${biomeId}: inland water vertex y=${y.toFixed(3)} sits below PLAY_Y (${PLAY_Y})`);
        }
      }
      assert.ok(inlandWaterVerts > 0, `${biomeId}: checked inland water vertices`);

      // Forts stay strictly at PLAY_Y
      for (const p of board.positions.values()) {
        assert.equal(board.island.heightAt(p.x, p.z), PLAY_Y, `${biomeId}: fort stays at PLAY_Y`);
      }
      creekCount++;
    }

    // 3. Outlines check
    const expectedInk = new THREE.Color(outlineInkForBiome(board.biome)).getHexString();
    seenOutlineInks.add(expectedInk);
    board.levelRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mat = obj.material;
      if (mat.name === 'ink outline') {
        outlineHullsChecked++;
        assert.equal(mat.fog, true, `${biomeId}: outline ${obj.name} enables fog`);
        assert.equal(mat.toneMapped, true, `${biomeId}: outline ${obj.name} enables toneMapped`);
        assert.ok(mat.uniforms?.fogColor, `${biomeId}: outline ${obj.name} merges UniformsLib.fog`);
        assert.equal(
          mat.uniforms.uInk.value.getHexString(),
          expectedInk,
          `${biomeId}: outline ${obj.name} uses biome ink #${expectedInk}`,
        );
      }
    });

    // 4. World-mesh cohesion tally (roads, creek, island shell, scenery, forts, outlines)
    board.levelRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const name = obj.name || '';
      const mat = obj.material;
      // Exclude intentionally unlit UI/VFX/sky/active-stream overlays
      if (/Supply streams|Drag|Weather|mist|Rainbow|sky|Clouds|aura|selection|ring|contact|glow|label/i.test(name)) return;
      if (mat.isMeshBasicMaterial && !/outline/i.test(name)) return;
      evaluatedWorldMeshes++;
      const litOrOutline = mat.isMeshStandardMaterial || mat.name === 'ink outline';
      const fogged = mat.fog === true;
      const toned = mat.toneMapped === true;
      const shadowOk = (name === 'Roads' || name === 'Creek') ? obj.receiveShadow === true : true;
      if (litOrOutline && fogged && toned && shadowOk) cohesiveWorldMeshes++;
    });
  }

  board.dispose();

  assert.equal(roadCount, 12);
  assert.equal(creekCount, 11);
  assert.equal(recessedBiomes, 11);
  assert.ok(recessedSamples > 100, `recorded ${recessedSamples} recessed riverbed samples across 11 river biomes`);
  assert.equal(seenOutlineInks.size, 12, 'all 12 biomes have distinct biome-harmonized outline ink colors');
  assert.ok(outlineHullsChecked >= 120, `checked ${outlineHullsChecked} outline hulls across 12 biomes`);
  const cohesion = cohesiveWorldMeshes / evaluatedWorldMeshes;
  assert.ok(cohesion >= 0.95, `world-mesh cohesion ${(cohesion * 100).toFixed(1)}% >= 95% (${cohesiveWorldMeshes}/${evaluatedWorldMeshes})`);
});

test('createOutlineMaterial remains compatible with articulated rig shader patching and balloon batches', () => {
  const mat = createOutlineMaterial({ thickness: 0.025, color: outlineInkForBiome('night') });
  assert.equal(mat.fog, true);
  assert.equal(mat.toneMapped, true);
  assert.ok(mat.vertexShader.includes('#include <fog_pars_vertex>'));
  assert.ok(mat.vertexShader.includes('#include <fog_vertex>'));
  assert.ok(mat.fragmentShader.includes('#include <fog_pars_fragment>'));
  assert.ok(mat.fragmentShader.includes('#include <fog_fragment>'));
  assert.ok(mat.fragmentShader.includes('#include <tonemapping_fragment>'));
  const patched = injectArticulatedVertexShader(mat.vertexShader, { normals: true });
  assert.ok(patched.includes('artFetchPart();'));
  assert.ok(patched.includes('#include <fog_vertex>'));
  mat.dispose();

  // Check a balloon level exercises BalloonFortBatch + BalloonFlightBatch outline ink update
  const balloonLevel = LEVELS.find((l) => Array.isArray(l.balloonIds) && l.balloonIds.length > 0);
  assert.ok(balloonLevel, 'found a level with balloon forts');
  const board = makeBoard(QUALITY_PRESETS.high);
  board.loadLevel(balloonLevel);
  const expectedInk = new THREE.Color(outlineInkForBiome(board.biome)).getHexString();
  assert.equal(board.balloonForts.materials.outline.uniforms.uInk.value.getHexString(), expectedInk);
  assert.equal(board.balloonFlights.outlineMaterial.uniforms.uInk.value.getHexString(), expectedInk);
  board.dispose();
});
