// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ANIMAL_VARIANTS, CADET_SCALE as VARIANT_CADET_SCALE, INK, CREAM } from './animal-variants.js';
import { buildSpeciesModel } from './animal-models.js';
import { RIG_SPECS, CADET_SCALE, VARIANT_TO_SPECIES } from './animal-rig-data.js';

/**
 * Articulated rig geometry for the animal cadets (Pip's Pocket Forts).
 *
 * Builds, per species, ONE merged vertex-colored body geometry + ONE merged
 * white-painted accent geometry (owner color rides via instanceColor, exactly
 * like animal-variants.js createCadetGeometries) — but every vertex carries an
 * `aPart` attribute naming its articulated part (torso, head, ears, tail,
 * wings, thigh/shin per leg). Per-frame part transforms (pivot + quaternion +
 * scale, flattened from the rig hierarchy on the CPU by animal-motion.js) are
 * uploaded to a float DataTexture and applied in the vertex shader around each
 * part's pivot, so the whole rig renders in the SAME 2 draw calls per variant
 * as the legacy merged cadets (body + accent), within mobile budgets.
 *
 * Animal v2: geometry comes from animal-models.js (procedural soft-toy models built
 * with the animal-geo.js kit) at a quality tier (low ~ legacy triangle budget,
 * medium ~2x, high ~4x); part hierarchy/pivots are unchanged (animal-rig-data.js)
 * and only tessellation differs per tier. Overall extents stay near the legacy
 * cadets in animal-variants.js. tests/animal-rig.test.js guards silhouette drift
 * (bounding boxes vs createCadetGeometries) and CADET_SCALE consistency.
 *
 * Read-only imports: animal-variants.js and animal-rig-data.js are NOT
 * modified by this module.
 */

// ---------------------------------------------------------------------------
// Merge helpers
// ---------------------------------------------------------------------------

/** Normalize a primitive for merging and tag every vertex with its part index. */
function tagged(geometry, partIndex) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  const count = g.attributes.position.count;
  const parts = new Float32Array(count).fill(partIndex);
  g.setAttribute('aPart', new THREE.BufferAttribute(parts, 1));
  return g;
}

function mergeTagged(list) {
  const merged = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  if (!merged) throw new Error('animal-rig: geometry merge failed (attribute mismatch)');
  return merged;
}

// ---------------------------------------------------------------------------
// Public: build one species rig
// ---------------------------------------------------------------------------

/**
 * Build merged, part-tagged body + accent geometries for a species.
 * @param {string} species one of SPECIES_IDS
 * @param {object} colors variant colors (from ANIMAL_VARIANTS)
 * @param {'low'|'medium'|'high'} [tier] tessellation level (silhouette is identical across tiers)
 * @returns {{ body: THREE.BufferGeometry, accent: THREE.BufferGeometry,
 *   partCount: number, partIndexByName: Map<string,number>,
 *   restPivotsWorld: Float32Array, parents: Int32Array, roles: string[],
 *   triangles: { body: number, accent: number, total: number } }}
 */
export function buildSpeciesRig(species, colors, tier = 'high') {
  const spec = RIG_SPECS[species];
  if (!spec) throw new Error(`animal-rig: unknown species "${species}"`);
  const idx = new Map();
  spec.parts.forEach((p, i) => idx.set(p.name, i));
  const built = buildSpeciesModel(species, spec, idx, colors, tier);

  const assemble = (entries) => {
    const taggedList = [];
    for (const entry of entries) {
      for (const g of entry.geos) taggedList.push(tagged(g, entry.partIndex));
    }
    return mergeTagged(taggedList);
  };

  const body = assemble(built.body);
  const accent = assemble(built.accent);
  for (const g of [body, accent]) {
    g.scale(CADET_SCALE, CADET_SCALE, CADET_SCALE);
    g.computeBoundingSphere();
    g.computeBoundingBox();
  }

  const P = spec.parts.length;
  const restPivotsWorld = new Float32Array(P * 3);
  const parents = new Int32Array(P);
  const roles = new Array(P);
  spec.parts.forEach((p, i) => {
    restPivotsWorld[i * 3] = p.pivot[0] * CADET_SCALE;
    restPivotsWorld[i * 3 + 1] = p.pivot[1] * CADET_SCALE;
    restPivotsWorld[i * 3 + 2] = p.pivot[2] * CADET_SCALE;
    parents[i] = p.parent ? idx.get(p.parent) : -1;
    roles[i] = p.role;
  });

  const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const bodyTris = tris(body);
  const accentTris = tris(accent);
  return {
    body, accent, partCount: P, partIndexByName: idx,
    restPivotsWorld, parents, roles,
    triangles: { body: bodyTris, accent: accentTris, total: bodyTris + accentTris },
  };
}

/** Build rigs for all five species, keyed by species id. */
export function buildAllRigs() {
  const out = {};
  for (const variant of ANIMAL_VARIANTS) {
    const species = VARIANT_TO_SPECIES[variant.id];
    out[species] = buildSpeciesRig(species, variant.colors);
  }
  return out;
}

/** Species id for a variant id (guarded against animal-variants.js by tests). */
export function speciesForVariant(variantId) {
  const species = VARIANT_TO_SPECIES[variantId];
  if (!species) throw new Error(`animal-rig: unknown variant id "${variantId}"`);
  return species;
}

/** Sanity guard: rig-data CADET_SCALE must match animal-variants.js. */
export function assertScaleConsistency() {
  if (CADET_SCALE !== VARIANT_CADET_SCALE) {
    throw new Error(`animal-rig: CADET_SCALE mismatch (rig-data ${CADET_SCALE} vs animal-variants ${VARIANT_CADET_SCALE})`);
  }
}

// ---------------------------------------------------------------------------
// Per-instance part-transform texture (bone-texture style)
// ---------------------------------------------------------------------------

/**
 * Float RGBA texture holding per-instance, per-part transforms.
 * Layout: row = instance slot (0..maxCadets-1), column triple per part:
 *   texel (part*3,   row) = (pivot.x, pivot.y, pivot.z, quat.x)
 *   texel (part*3+1, row) = (quat.y, quat.z, quat.w, scaleY)
 *   texel (part*3+2, row) = (scaleXZ, 0, 0, 0)
 * Sampled in the vertex shader with texelFetch (WebGL2 / GLSL3, guaranteed
 * vertex texture units >= 16; measured 32 in the lab). Quaternions (not
 * eulers) so CPU-side hierarchy composition is exact.
 *
 * WARNING: upload this texture with a FULL `texture.needsUpdate = true` every
 * frame. Do not add multi-row `texture.updateRanges` — three r187 collapses
 * such a range to a single texSubImage2D row wider than the texture, GL
 * rejects it silently (INVALID_OPERATION, no console error), and the all-zero
 * texture collapses every vertex to its pivot (scale 0) in the shader.
 * See ArticulatedCadetBatch.sync and tools/animation-lab.html?mode=diag.
 */
export function createPartTexture(maxCadets, partCount) {
  const width = partCount * 3;
  const height = maxCadets;
  const data = new Float32Array(width * height * 4);
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, data, width, height, partCount, maxCadets };
}

// ---------------------------------------------------------------------------
// Vertex-shader injection: rotate each vertex around its part's pivot using
// the per-instance part transform fetched from the texture.
// ---------------------------------------------------------------------------

const GLSL_COMMON = /* glsl */`
uniform highp sampler2D uPartTex;
attribute float aPart;
attribute float aInstanceRow;
vec3 gPartPivot;
vec4 gPartQuat;
vec3 gPartScale;
float gDoorScale;
float gDoorZ;
vec3 artRotQuat(vec3 p, vec4 q) {
  return p + 2.0 * cross(q.xyz, cross(q.xyz, p) + q.w * p);
}
void artFetchPart() {
  int part = int(aPart + 0.5);
  int row = int(aInstanceRow + 0.5);
  vec4 tA = texelFetch(uPartTex, ivec2(part * 3, row), 0);
  vec4 tB = texelFetch(uPartTex, ivec2(part * 3 + 1, row), 0);
  vec4 tC = texelFetch(uPartTex, ivec2(part * 3 + 2, row), 0);
  gPartPivot = tA.xyz;
  gPartQuat = vec4(tA.w, tB.x, tB.y, tB.z);
  gPartScale = vec3(tC.x, tB.w, tC.x);
  gDoorScale = tC.y > 0.0 ? tC.y : 1.0;
  gDoorZ = tC.z;
}
`;

const GLSL_NORMAL = /* glsl */`
artFetchPart();
objectNormal = artRotQuat(objectNormal, gPartQuat);
`;

const GLSL_BEGIN = /* glsl */`
vec3 artLocal = (transformed - gPartPivot) * gPartScale;
transformed = (artRotQuat(artLocal, gPartQuat) + gPartPivot) * gDoorScale + vec3(0.0, 0.0, gDoorZ);
`;

/**
 * Inject the articulated part transform into a three.js vertex shader.
 * Throws if the expected chunks are missing (three.js version drift) — the
 * material patch wrapper catches this and degrades to the static rest pose.
 */
export function injectArticulatedVertexShader(vertexShader, { normals = true } = {}) {
  if (!vertexShader.includes('#include <common>') || !vertexShader.includes('#include <begin_vertex>')) {
    throw new Error('animal-rig: expected three.js shader chunks not found (version drift?)');
  }
  let out = vertexShader.replace('#include <common>', `#include <common>\n${GLSL_COMMON}`);
  if (normals) {
    if (!out.includes('#include <beginnormal_vertex>')) {
      throw new Error('animal-rig: beginnormal_vertex chunk missing (version drift?)');
    }
    out = out.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${GLSL_NORMAL}`);
  } else if (!out.includes('artFetchPart();')) {
    // depth-style shaders have no normal chunk: fetch inside begin_vertex
    out = out.replace('#include <begin_vertex>', `#include <begin_vertex>\nartFetchPart();\n${GLSL_BEGIN}`);
    return out;
  }
  out = out.replace('#include <begin_vertex>', `#include <begin_vertex>\n${GLSL_BEGIN}`);
  return out;
}

/**
 * Patch a MeshStandardMaterial to apply per-instance part transforms.
 * On injection failure (three.js drift) the material degrades to the static
 * rest pose and logs once, instead of breaking the render loop.
 *
 * @param {THREE.Material} material - Three.js material to patch in place.
 * @param {{ texture: THREE.DataTexture }} partTexture - GPU part-transform texture wrapper.
 * @param {{ normals?: boolean, programTag?: string }} [options] - Shader patching options.
 * @returns {THREE.Material} The same patched material instance.
 */
export function patchArticulatedMaterial(
  material,
  partTexture,
  { normals = true, programTag = 'articulated-cadet-v1' } = {},
) {
  let warned = false;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPartTex = { value: partTexture.texture };
    try {
      shader.vertexShader = injectArticulatedVertexShader(shader.vertexShader, { normals });
    } catch (err) {
      if (!warned) { warned = true; console.error('[animal-rig] shader injection failed, using rest pose:', err.message); }
    }
  };
  material.customProgramCacheKey = () => programTag;
  return material;
}

/** Shared matte materials (same look as createCadetMaterials) + articulation. */
export function createArticulatedMaterials(partTexture) {
  const body = patchArticulatedMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.9, metalness: 0,
  }), partTexture);
  const accent = patchArticulatedMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.85, metalness: 0,
  }), partTexture);
  return { body, accent };
}

/**
 * Optional depth-material patch for future shadow casting (cadets do not cast
 * shadows today — CadetBatch never sets castShadow). Use as customDepthMaterial
 * if shadows are ever enabled, otherwise shadow poses will not match.
 *
 * @param {{ texture: THREE.DataTexture }} partTexture - GPU part-transform texture wrapper.
 * @returns {THREE.MeshDepthMaterial} Patched depth material matching articulated vertex poses.
 */
export function createArticulatedDepthMaterial(partTexture) {
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  return patchArticulatedMaterial(depth, partTexture, {
    normals: false,
    programTag: 'articulated-cadet-depth-v1',
  });
}

/** Static per-instance row indices (0..maxCadets-1) as an instanced attribute. */
export function createInstanceRowAttribute(maxCadets) {
  const arr = new Float32Array(maxCadets);
  for (let i = 0; i < maxCadets; i++) arr[i] = i;
  return new THREE.InstancedBufferAttribute(arr, 1);
}

/** CREAM re-exported for builders/tests that need the shared palette ink. */
export { INK, CREAM };
