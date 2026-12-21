// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ANIMAL_VARIANTS, CADET_SCALE as VARIANT_SCALE, createCadetGeometries } from '../src/render/animals/animal-variants.js';
import { CADET_GROUND_Y } from '../src/render/animals/cadet-spatial.js';
import { RIG_SPECS, SPECIES_IDS, CADET_SCALE, GROUND_Y, VARIANT_TO_SPECIES } from '../src/render/animals/animal-rig-data.js';
import {
  buildSpeciesRig,
  buildAllRigs,
  speciesForVariant,
  assertScaleConsistency,
  createPartTexture,
  createInstanceRowAttribute,
  injectArticulatedVertexShader,
  patchArticulatedMaterial,
  createArticulatedMaterials,
} from '../src/render/animals/animal-rig.js';

const colorsOf = (species) => {
  const variant = ANIMAL_VARIANTS.find((v) => VARIANT_TO_SPECIES[v.id] === species);
  return variant.colors;
};

test('constants match the host modules (CADET_SCALE, GROUND_Y)', () => {
  assert.equal(CADET_SCALE, VARIANT_SCALE);
  assert.equal(GROUND_Y, CADET_GROUND_Y);
  assert.doesNotThrow(() => assertScaleConsistency());
});

test('every variant id maps to a species and back', () => {
  for (const v of ANIMAL_VARIANTS) {
    assert.equal(speciesForVariant(v.id), v.animal);
    assert.ok(SPECIES_IDS.includes(v.animal));
  }
});

test('rigs build for all species with part-tagged body + accent geometry', () => {
  const rigs = buildAllRigs();
  assert.equal(Object.keys(rigs).length, 5);
  for (const species of SPECIES_IDS) {
    const rig = rigs[species];
    const P = RIG_SPECS[species].parts.length;
    assert.equal(rig.partCount, P);
    for (const geo of [rig.body, rig.accent]) {
      assert.ok(geo.attributes.aPart, `${species}: aPart attribute missing`);
      assert.ok(geo.attributes.color, `${species}: color attribute missing`);
      assert.ok(geo.attributes.position.count > 0);
      const aPart = geo.attributes.aPart.array;
      for (let i = 0; i < aPart.length; i++) {
        assert.ok(aPart[i] >= 0 && aPart[i] < P, `${species}: aPart ${aPart[i]} out of range`);
        assert.ok(Number.isInteger(aPart[i]));
      }
    }
    // every part has geometry in the body mesh
    const bodyParts = new Set(Array.from(rig.body.attributes.aPart.array));
    for (let p = 0; p < P; p++) {
      assert.ok(bodyParts.has(p), `${species}: part ${p} (${RIG_SPECS[species].parts[p].name}) has no geometry`);
    }
    // accent only references valid parts
    for (const p of rig.accent.attributes.aPart.array) assert.ok(p >= 0 && p < P);
  }
});

test('triangle budget per cadet (body + accent) per quality tier', () => {
  // low ~ legacy budget (A8 / iOS 15 target), medium ~2x, high ~4x.
  const limits = { low: [450, 760], medium: [1000, 1500], high: [2000, 3000] };
  const report = {};
  for (const tier of Object.keys(limits)) {
    for (const species of SPECIES_IDS) {
      const rig = buildSpeciesRig(species, colorsOf(species), tier);
      const t = rig.triangles;
      (report[tier] ||= {})[species] = t.total;
      assert.ok(t.total >= limits[tier][0], `${species}/${tier}: suspiciously low (${t.total})`);
      assert.ok(t.total <= limits[tier][1], `${species}/${tier}: over budget (${t.total} tris)`);
      rig.body.dispose(); rig.accent.dispose();
    }
  }
  console.log('    triangles per cadet by tier:', JSON.stringify(report));
});

test('tiers only change tessellation: same parts, same silhouette extents', () => {
  for (const species of SPECIES_IDS) {
    const hi = buildSpeciesRig(species, colorsOf(species), 'high');
    for (const tier of ['low', 'medium']) {
      const lo = buildSpeciesRig(species, colorsOf(species), tier);
      assert.ok(lo.triangles.total < hi.triangles.total, `${species}/${tier} lighter than high`);
      assert.equal(lo.partCount, hi.partCount);
      for (const axis of ['x', 'y', 'z']) {
        for (const end of ['min', 'max']) {
          const d = lo.body.boundingBox[end][axis] - hi.body.boundingBox[end][axis];
          // coarser tiers may only shrink (polygonal ellipsoids cut corners), so the
          // high-tier swept envelope stays conservative for every tier.
          assert.ok(end === 'max' ? d <= 0.02 : d >= -0.02, `${species}/${tier} ${end}.${axis} sticks out of the high silhouette`);
          assert.ok(Math.abs(d) < 0.15, `${species}/${tier} ${end}.${axis} drifts from high`);
        }
      }
      const usedParts = new Set(Array.from(lo.body.attributes.aPart.array));
      for (let p = 0; p < lo.partCount; p++) assert.ok(usedParts.has(p), `${species}/${tier}: part ${p} has geometry`);
      lo.body.dispose(); lo.accent.dispose();
    }
    hi.body.dispose(); hi.accent.dispose();
  }
});

test('rig geometry has smooth normals and vertex colours, no NaNs', () => {
  for (const species of SPECIES_IDS) {
    const rig = buildSpeciesRig(species, colorsOf(species), 'medium');
    for (const geo of [rig.body, rig.accent]) {
      assert.ok(geo.attributes.normal, `${species}: normals`);
      for (const name of ['position', 'normal', 'color']) {
        for (const x of geo.attributes[name].array) assert.ok(Number.isFinite(x), `${species}: non-finite ${name}`);
      }
    }
    rig.body.dispose(); rig.accent.dispose();
  }
});

test('silhouette drift guard: rig bounding boxes stay close to legacy cadets', () => {
  for (const variant of ANIMAL_VARIANTS) {
    const species = VARIANT_TO_SPECIES[variant.id];
    const rig = buildSpeciesRig(species, variant.colors);
    const legacy = createCadetGeometries(variant.id);
    const a = rig.body.boundingBox;
    const b = legacy.body.boundingBox;
    const tol = 0.4; // world units; legs/tail/head-split may extend the box somewhat
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(a.min[axis] - b.min[axis]) < tol,
        `${variant.id} min.${axis}: rig ${a.min[axis].toFixed(3)} vs legacy ${b.min[axis].toFixed(3)}`);
      assert.ok(Math.abs(a.max[axis] - b.max[axis]) < tol,
        `${variant.id} max.${axis}: rig ${a.max[axis].toFixed(3)} vs legacy ${b.max[axis].toFixed(3)}`);
    }
    legacy.body.dispose();
    legacy.accent.dispose();
    rig.body.dispose();
    rig.accent.dispose();
  }
});

test('accent geometry is painted white (owner color rides via instanceColor)', () => {
  for (const species of SPECIES_IDS) {
    const rig = buildSpeciesRig(species, colorsOf(species));
    const col = rig.accent.attributes.color.array;
    for (let i = 0; i < col.length; i++) assert.ok(col[i] > 0.99, `${species}: accent not white at ${i}`);
    rig.body.dispose();
    rig.accent.dispose();
  }
});

test('rig build is deterministic (identical position arrays across builds)', () => {
  const a = buildSpeciesRig('fox', colorsOf('fox'));
  const b = buildSpeciesRig('fox', colorsOf('fox'));
  assert.deepEqual(Array.from(a.body.attributes.position.array), Array.from(b.body.attributes.position.array));
  assert.deepEqual(Array.from(a.body.attributes.aPart.array), Array.from(b.body.attributes.aPart.array));
  a.body.dispose(); a.accent.dispose(); b.body.dispose(); b.accent.dispose();
});

test('rest pivots are world-scaled and inside the geometry bounding box', () => {
  for (const species of SPECIES_IDS) {
    const rig = buildSpeciesRig(species, colorsOf(species));
    const box = rig.body.boundingBox;
    const P = rig.partCount;
    for (let p = 0; p < P; p++) {
      const x = rig.restPivotsWorld[p * 3];
      const y = rig.restPivotsWorld[p * 3 + 1];
      const z = rig.restPivotsWorld[p * 3 + 2];
      assert.ok(x >= box.min.x - 0.3 && x <= box.max.x + 0.3, `${species} part ${p} pivot x`);
      assert.ok(y >= box.min.y - 0.3 && y <= box.max.y + 0.3, `${species} part ${p} pivot y`);
      assert.ok(z >= box.min.z - 0.3 && z <= box.max.z + 0.3, `${species} part ${p} pivot z`);
    }
    // parents array consistent with RIG_SPECS
    RIG_SPECS[species].parts.forEach((part, i) => {
      const expected = part.parent ? RIG_SPECS[species].parts.findIndex((q) => q.name === part.parent) : -1;
      assert.equal(rig.parents[i], expected);
    });
    rig.body.dispose();
    rig.accent.dispose();
  }
});

test('part texture layout: width = 3 texels per part, float RGBA, nearest', () => {
  const tex = createPartTexture(160, 12);
  assert.equal(tex.width, 36);
  assert.equal(tex.height, 160);
  assert.equal(tex.data.length, 36 * 160 * 4);
  assert.equal(tex.texture.minFilter, THREE.NearestFilter);
  assert.equal(tex.texture.magFilter, THREE.NearestFilter);
  assert.equal(tex.texture.type, THREE.FloatType);
  assert.equal(tex.texture.format, THREE.RGBAFormat);
  tex.texture.dispose();
});

test('instance row attribute is a static 0..N-1 instanced attribute', () => {
  const attr = createInstanceRowAttribute(8);
  assert.ok(attr.isInstancedBufferAttribute);
  assert.deepEqual(Array.from(attr.array), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('shader injection replaces the three chunks and adds texelFetch part transform', () => {
  const fake = [
    '#include <common>',
    'void main() {',
    '#include <beginnormal_vertex>',
    '#include <begin_vertex>',
    '#include <project_vertex>',
    '}',
  ].join('\n');
  const out = injectArticulatedVertexShader(fake);
  assert.notEqual(out, fake);
  assert.ok(out.includes('texelFetch'));
  assert.ok(out.includes('attribute float aPart'));
  assert.ok(out.includes('attribute float aInstanceRow'));
  assert.ok(out.includes('artRotQuat'));
  assert.ok(out.includes('uPartTex'));
  assert.ok(out.includes('#include <beginnormal_vertex>'));
  assert.ok(out.includes('#include <begin_vertex>'));
  // depth-style (no normals) path fetches inside begin_vertex
  const depthLike = '#include <common>\n#include <begin_vertex>\n#include <project_vertex>';
  const outDepth = injectArticulatedVertexShader(depthLike, { normals: false });
  assert.ok(outDepth.includes('artFetchPart();'));
  assert.throws(() => injectArticulatedVertexShader('void main() {}'), /chunks not found/);
});

test('patchArticulatedMaterial wires uniforms + cache key, degrades gracefully on drift', () => {
  const tex = createPartTexture(4, 2);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true });
  patchArticulatedMaterial(mat, tex);
  assert.equal(typeof mat.onBeforeCompile, 'function');
  assert.equal(mat.customProgramCacheKey(), 'articulated-cadet-v1');
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>',
  };
  mat.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uPartTex.value, tex.texture);
  assert.ok(shader.vertexShader.includes('texelFetch'));
  // drift: missing chunks -> caught, logged once, shader left unpatched
  const errors = [];
  const origError = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const bad = { uniforms: {}, vertexShader: 'void main() {}' };
    mat.onBeforeCompile(bad);
    mat.onBeforeCompile(bad);
    assert.equal(bad.vertexShader, 'void main() {}');
    assert.equal(errors.length, 1, 'warns exactly once');
  } finally {
    console.error = origError;
  }
  mat.dispose();
  tex.texture.dispose();
});

test('createArticulatedMaterials returns patched body + accent materials', () => {
  const tex = createPartTexture(4, 2);
  const mats = createArticulatedMaterials(tex);
  assert.ok(mats.body.isMeshStandardMaterial);
  assert.ok(mats.accent.isMeshStandardMaterial);
  assert.equal(mats.body.vertexColors, true);
  assert.equal(typeof mats.body.onBeforeCompile, 'function');
  assert.equal(typeof mats.accent.onBeforeCompile, 'function');
  mats.body.dispose();
  mats.accent.dispose();
  tex.texture.dispose();
});
