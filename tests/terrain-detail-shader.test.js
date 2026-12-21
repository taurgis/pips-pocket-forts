import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  TERRAIN_DETAIL_PROGRAM_TAG,
  terrainDetailStyleFor,
  injectTerrainDetailVertexShader,
  injectTerrainDetailFragmentShader,
  patchTerrainDetailMaterial,
  buildIslandShell,
} from '../src/render/biomes/island-mesh.js';
import { generateIsland, styleFor } from '../src/render/biomes/island-shape.js';
import { BIOME_IDS, BIOME_VARIANTS } from '../src/render/biomes/biome-variants.js';
import { createTerrain, vertexMaterial } from '../src/render/biomes/biome-geometry.js';
import * as textures from '../src/render/textures.js';

function makeStubContext() {
  return new Proxy({}, {
    get(target, prop) {
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
        return () => ({ addColorStop() {} });
      }
      if (!(prop in target)) target[prop] = () => undefined;
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
}

test('injectTerrainDetailVertexShader patches Three.js standard vertex shader and throws on drift', () => {
  const out = injectTerrainDetailVertexShader(THREE.ShaderLib.standard.vertexShader);
  assert.ok(out.includes('varying vec3 vWorldPos;'));
  assert.ok(out.includes('varying vec3 vWorldNormal;'));
  assert.ok(out.includes('vWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;'));
  assert.ok(out.includes('vWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );'));
  assert.throws(
    () => injectTerrainDetailVertexShader('void main() {}'),
    /required vertex shader chunks not found/,
  );
});

test('injectTerrainDetailFragmentShader patches Three.js standard fragment shader and throws on drift', () => {
  const out = injectTerrainDetailFragmentShader(THREE.ShaderLib.standard.fragmentShader);
  assert.ok(out.includes('uniform float uDetailStyle;'));
  assert.ok(out.includes('uniform float uDetailQuality;'));
  assert.ok(out.includes('uniform float uDetailStrength;'));
  assert.ok(out.includes('abs( tdNormal.y )'));
  assert.ok(out.includes('tdCliffDetail'));
  assert.ok(out.includes('tdTopDetail'));
  assert.throws(
    () => injectTerrainDetailFragmentShader('void main() {}'),
    /required fragment shader chunks not found/,
  );
});

test('terrainDetailStyleFor maps all 12 biomes to expected procedural style families', () => {
  assert.equal(BIOME_IDS.length, 12);
  const expected = {
    meadow: 0,
    sunrise: 0,
    forest: 0,
    rain: 0,
    desert: 1,
    coast: 1,
    winter: 2,
    crystal: 2,
    candy: 3,
    boss: 4,
    neon: 5,
    night: 6,
  };
  for (const id of BIOME_IDS) {
    assert.equal(terrainDetailStyleFor(BIOME_VARIANTS[id]), expected[id], `biome ${id}`);
  }
  assert.equal(terrainDetailStyleFor(null), 0, 'null biome falls back to organic mottling');
  assert.equal(terrainDetailStyleFor({ id: 'unknown' }), 0, 'unknown biome falls back to organic mottling');
});

test('patchTerrainDetailMaterial shares one program cache key, gates quality tiers, and degrades gracefully on drift', () => {
  const keys = new Set();
  for (const id of BIOME_IDS) {
    for (const tier of ['low', 'medium', 'high']) {
      const mat = patchTerrainDetailMaterial(vertexMaterial(), BIOME_VARIANTS[id], tier);
      assert.equal(typeof mat.onBeforeCompile, 'function');
      keys.add(mat.customProgramCacheKey());
      const shader = {
        uniforms: {},
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      };
      mat.onBeforeCompile(shader);
      assert.equal(shader.uniforms.uDetailStyle.value, terrainDetailStyleFor(BIOME_VARIANTS[id]));
      assert.equal(shader.uniforms.uDetailQuality.value, tier === 'low' ? 0 : 1);
      assert.ok(shader.uniforms.uDetailStrength.value > 0);
      assert.ok(shader.vertexShader.includes('vWorldNormal'));
      assert.ok(shader.fragmentShader.includes('uDetailStyle'));
      mat.dispose();
    }
  }
  assert.equal(keys.size, 1, 'all 12 biomes and 3 tiers share one compiled shader program');
  assert.ok(keys.has(TERRAIN_DETAIL_PROGRAM_TAG));

  // Drift: missing chunks -> caught, logged once, both vertex and fragment shaders left unpatched
  const mat = patchTerrainDetailMaterial(vertexMaterial(), BIOME_VARIANTS.meadow, 'high');
  const errors = [];
  const origError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const bad = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: 'void main() {}',
    };
    const origVert = bad.vertexShader;
    mat.onBeforeCompile(bad);
    mat.onBeforeCompile(bad);
    assert.equal(bad.vertexShader, origVert, 'vertex shader left untouched when fragment chunk fails');
    assert.equal(bad.fragmentShader, 'void main() {}', 'fragment shader left untouched on drift');
    assert.equal(errors.length, 1, 'logs shader injection error exactly once');
  } finally {
    console.error = origError;
  }
  mat.dispose();
});

test('buildIslandShell assigns matte patched MeshStandardMaterial and keeps drawCalls <= 2', () => {
  for (const tier of ['low', 'medium', 'high']) {
    const biome = BIOME_VARIANTS.desert;
    const island = generateIsland({
      levelId: 7,
      forts: [{ x: -3, z: 0 }, { x: 3, z: 0 }],
      roads: [[{ x: -3, z: 0 }, { x: 3, z: 0 }]],
      worldWidth: 12,
      worldDepth: 8,
      style: styleFor(biome),
      tier,
    });
    const shell = buildIslandShell(island, biome);
    assert.ok(shell.drawCalls <= 2, `${tier}: shell + foam <= 2 draw calls`);
    const mesh = shell.group.children[0];
    assert.ok(mesh.material.isMeshStandardMaterial);
    assert.equal(mesh.material.vertexColors, true);
    assert.equal(mesh.material.roughness, 1, 'matte roughness preserved');
    assert.equal(mesh.material.metalness, 0, 'matte metalness preserved');
    assert.equal(mesh.material.map, null, 'no 2D CanvasTexture map attached');
    assert.equal(mesh.material.customProgramCacheKey(), TERRAIN_DETAIL_PROGRAM_TAG);
    assert.equal(mesh.material.userData.terrainDetailUniforms.uDetailStyle.value, 1);
    assert.equal(mesh.material.userData.terrainDetailUniforms.uDetailQuality.value, tier === 'low' ? 0 : 1);
    shell.group.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
});

test('unused terrain, cliff, and road texture factories are removed and createTerrain allocates 0 CanvasTextures', () => {
  assert.equal('createTerrainSurfaceTexture' in textures, false);
  assert.equal('createIslandSideTexture' in textures, false);
  assert.equal('createRoadTexture' in textures, false);
  assert.equal(typeof textures.createFortBaseTexture, 'function');
  assert.equal(typeof textures.createTreeFoliageTexture, 'function');

  const prevDoc = globalThis.document;
  let canvasCount = 0;
  globalThis.document = {
    createElement: (tag) => {
      if (tag === 'canvas') canvasCount += 1;
      return { width: 0, height: 0, style: {}, getContext: () => makeStubContext() };
    },
  };
  try {
    for (const id of BIOME_IDS) {
      const biome = BIOME_VARIANTS[id];
      const style = biome.terrain?.style;
      if (!style || style === 'island') continue;
      // Fallback path (!island)
      const fallback = createTerrain(style, {
        biome,
        worldWidth: 14,
        worldDepth: 10,
        random: () => 0.5,
        island: null,
      });
      fallback.traverse((o) => {
        if (o.material) assert.equal(o.material.map ?? null, null);
        o.geometry?.dispose();
        o.material?.dispose();
      });
      // Live path (with island)
      const island = generateIsland({
        levelId: 11,
        forts: [{ x: -3, z: 0 }, { x: 3, z: 0 }],
        roads: [[{ x: -3, z: 0 }, { x: 3, z: 0 }]],
        worldWidth: 14,
        worldDepth: 10,
        style: styleFor(biome),
        tier: 'high',
      });
      const live = createTerrain(style, {
        biome,
        worldWidth: 14,
        worldDepth: 10,
        random: () => 0.5,
        island,
      });
      live.traverse((o) => {
        if (o.material) assert.equal(o.material.map ?? null, null);
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    assert.equal(canvasCount, 0, 'createTerrain must allocate 0 CanvasTexture canvases');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
