import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ANIMAL_VARIANTS, CADET_SCALE as VARIANT_CADET_SCALE, INK, CREAM } from './animal-variants.js';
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
 * Silhouettes mirror src/render/animals/animal-variants.js (same primitives/colors) with
 * two deliberate additions: real 2-bone legs (thigh + shin + foot) replacing
 * the merged foot spheres, and separable head/ear/tail/wing parts where the
 * species needs them. tests/animal-rig.test.js guards silhouette drift
 * (bounding boxes vs createCadetGeometries) and CADET_SCALE consistency.
 *
 * Read-only imports: animal-variants.js and animal-rig-data.js are NOT
 * modified by this module.
 */

const OWNER_WHITE = '#ffffff';

// ---------------------------------------------------------------------------
// Geometry helpers (mirror animal-variants.js conventions; not exported there)
// ---------------------------------------------------------------------------

function paint(geometry, color) {
  const c = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const array = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    array[i * 3] = c.r; array[i * 3 + 1] = c.g; array[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(array, 3));
  return geometry;
}

/** Position/rotate/scale one primitive (scale -> rx -> ry -> rz -> translate). */
function part(geometry, color, t = {}) {
  const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = t;
  if (sx !== 1 || sy !== 1 || sz !== 1) geometry.scale(sx, sy, sz);
  if (rx) geometry.rotateX(rx);
  if (ry) geometry.rotateY(ry);
  if (rz) geometry.rotateZ(rz);
  if (x || y || z) geometry.translate(x, y, z);
  return paint(geometry, color);
}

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
// Shared body pieces (mirror animal-variants.js cadetBase / bellyPatch / scarf)
// ---------------------------------------------------------------------------

function paintShaded(geometry, bottomColor, topColor) {
  geometry.computeBoundingBox();
  const minY = geometry.boundingBox.min.y;
  const span = Math.max(1e-5, geometry.boundingBox.max.y - minY);
  const c0 = new THREE.Color(bottomColor);
  const c1 = new THREE.Color(topColor);
  const tmp = new THREE.Color();
  const pos = geometry.attributes.position;
  const array = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - minY) / span));
    tmp.copy(c0).lerp(c1, t);
    array[i * 3] = tmp.r; array[i * 3 + 1] = tmp.g; array[i * 3 + 2] = tmp.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(array, 3));
  return geometry;
}

/** Position/rotate/scale and vertically shade one primitive (scale -> rx -> ry -> rz -> translate). */
function shadedPart(geometry, bottomColor, topColor, t = {}) {
  const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = t;
  if (sx !== 1 || sy !== 1 || sz !== 1) geometry.scale(sx, sy, sz);
  paintShaded(geometry, bottomColor, topColor);
  if (rx) geometry.rotateX(rx);
  if (ry) geometry.rotateY(ry);
  if (rz) geometry.rotateZ(rz);
  if (x || y || z) geometry.translate(x, y, z);
  return geometry;
}

function bodySphere(v) {
  return shadedPart(new THREE.SphereGeometry(0.17, 7, 5), v.furDark, v.fur, { y: 0.3, sy: 0.98, sz: 0.92 });
}
function headSphere(v) {
  return shadedPart(new THREE.SphereGeometry(0.155, 7, 5), v.furDark, v.fur, { y: 0.6, z: 0.03 });
}
function eyes(v) {
  const list = [
    part(new THREE.SphereGeometry(0.026, 4, 3), INK, { x: 0.062, y: 0.63, z: 0.155 }),
    part(new THREE.SphereGeometry(0.026, 4, 3), INK, { x: -0.062, y: 0.63, z: 0.155 }),
    // Sparkling eye catchlights
    part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: 0.069, y: 0.642, z: 0.176 }),
    part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: -0.055, y: 0.642, z: 0.176 }),
  ];
  if (v?.blush) {
    list.push(
      part(new THREE.OctahedronGeometry(0.026, 0), v.blush, { x: 0.095, y: 0.59, z: 0.145, sx: 1.1, sy: 0.6, sz: 0.5 }),
      part(new THREE.OctahedronGeometry(0.026, 0), v.blush, { x: -0.095, y: 0.59, z: 0.145, sx: 1.1, sy: 0.6, sz: 0.5 }),
    );
  }
  return list;
}
function bellyPatch(v, y = 0.28, z = 0.115, r = 0.11) {
  return shadedPart(new THREE.SphereGeometry(r, 6, 4), v.fur, v.cream, { y, z, sy: 1.05, sz: 0.5 });
}
function scarf(y = 0.47, radius = 0.13, tube = 0.035) {
  return part(new THREE.TorusGeometry(radius, tube, 4, 8), OWNER_WHITE, { y, z: 0.02, rx: Math.PI / 2 + 0.25 });
}
function scarfTail(y = 0.43, z = -0.11) {
  return part(new THREE.ConeGeometry(0.04, 0.12, 4, 1, true), OWNER_WHITE, { x: 0.05, y, z, rx: -0.65, rz: 0.25 });
}

// ---------------------------------------------------------------------------
// Legs: 2-bone chain (thigh + shin/foot), built straight down in bind pose.
// The motion engine poses them every frame with analytic 2-bone IK, so the
// bind pose only needs to be reasonable; foot bottom sits at hipY-L1-L2.
// ---------------------------------------------------------------------------

function thighGeometry(hip, L1, color) {
  return part(new THREE.CylinderGeometry(0.030, 0.024, L1, 4, 1, true), color, {
    x: hip[0], y: hip[1] - L1 / 2, z: hip[2],
  });
}

function shinGeometry(hip, L1, L2, footR, legColor, footColor, footStretch = 1.5) {
  const kneeY = hip[1] - L1;
  const geos = [
    part(new THREE.CylinderGeometry(0.022, 0.017, L2, 4, 1, true), legColor, {
      x: hip[0], y: kneeY - L2 / 2, z: hip[2],
    }),
    part(new THREE.SphereGeometry(footR, 4, 3), footColor, {
      x: hip[0], y: kneeY - L2 + footR * 0.55, z: hip[2] + footR * 0.5,
      sy: 0.55, sz: footStretch,
    }),
  ];
  return geos;
}

/** All leg geometries for a species, tagged with their part indices. */
function legGeometries(spec, partIndexByName, v, opts = {}) {
  const { thighColor = v.fur, shinColor = v.furDark, footColor = v.furDark, footR = 0.045, footStretch = 1.5, thin = false } = opts;
  const out = [];
  for (const p of spec.parts) {
    if (p.role === 'thigh') {
      const hip = p.pivot;
      const g = thin
        ? part(new THREE.CylinderGeometry(0.018, 0.014, p.L1, 4, 1, true), thighColor, { x: hip[0], y: hip[1] - p.L1 / 2, z: hip[2] })
        : thighGeometry(hip, p.L1, thighColor);
      out.push({ partIndex: partIndexByName.get(p.name), geos: [g] });
    } else if (p.role === 'shin') {
      const thigh = spec.parts[partIndexByName.get(p.parent)];
      const hip = thigh.pivot;
      const geos = thin
        ? [
            part(new THREE.CylinderGeometry(0.013, 0.010, p.L2, 4, 1, true), shinColor, { x: hip[0], y: hip[1] - thigh.L1 - p.L2 / 2, z: hip[2] }),
            part(new THREE.SphereGeometry(footR, 4, 3), footColor, { x: hip[0], y: hip[1] - thigh.L1 - p.L2 + footR * 0.5, z: hip[2] + footR * 0.9, sy: 0.5, sz: 1.9 }),
          ]
        : shinGeometry(hip, thigh.L1, p.L2, footR, shinColor, footColor, footStretch);
      out.push({ partIndex: partIndexByName.get(p.name), geos });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Species builders — silhouettes mirror animal-variants.js, split into parts.
// Each returns { body: [{partIndex, geos}], accent: [{partIndex, geos}] }.
// ---------------------------------------------------------------------------

function buildSquirrel(spec, idx, v) {
  const torso = idx.get('torso');
  const tail = idx.get('tail');
  const tailGeo = new THREE.TorusGeometry(0.13, 0.05, 4, 8, Math.PI * 1.35);
  tailGeo.rotateZ(-Math.PI / 2);
  tailGeo.rotateY(Math.PI / 2);
  return {
    body: [
      { partIndex: torso, geos: [
        bodySphere(v), bellyPatch(v), headSphere(v), ...eyes(v),
        part(new THREE.SphereGeometry(0.05, 4, 3), v.cream, { x: 0.1, y: 0.57, z: 0.12, sy: 0.8, sz: 0.7 }),
        part(new THREE.SphereGeometry(0.05, 4, 3), v.cream, { x: -0.1, y: 0.57, z: 0.12, sy: 0.8, sz: 0.7 }),
        part(new THREE.OctahedronGeometry(0.02, 0), INK, { y: 0.585, z: 0.185 }),
        part(new THREE.ConeGeometry(0.045, 0.09, 5, 1, true), v.fur, { x: 0.1, y: 0.74, z: 0.02, rz: -0.25 }),
        part(new THREE.ConeGeometry(0.045, 0.09, 5, 1, true), v.fur, { x: -0.1, y: 0.74, z: 0.02, rz: 0.25 }),
        part(new THREE.SphereGeometry(0.06, 4, 3), v.furDark, { y: 0.22, z: -0.13 }),
      ] },
      { partIndex: tail, geos: [
        shadedPart(tailGeo, v.furDark, v.fur, { y: 0.4, z: -0.14 }),
        part(new THREE.SphereGeometry(0.06, 4, 3), v.cream, { y: 0.52, z: -0.22 }),
      ] },
      ...legGeometries(spec, idx, v),
    ],
    accent: [
      { partIndex: torso, geos: [
        scarf(),
        scarfTail(),
        part(new THREE.ConeGeometry(0.085, 0.07, 6, 1, true), OWNER_WHITE, { y: 0.76, z: 0.02 }),
        part(new THREE.CylinderGeometry(0.015, 0.015, 0.05, 4, 1, true), OWNER_WHITE, { y: 0.815, z: 0.02 }),
      ] },
    ],
  };
}

function buildHedgehog(spec, idx, v) {
  const torso = idx.get('torso');
  const spines = [
    [0, 0.44, -0.13, 0], [0.09, 0.42, -0.11, -0.3], [-0.09, 0.42, -0.11, 0.3],
    [0.14, 0.34, -0.07, -0.5], [-0.14, 0.34, -0.07, 0.5],
    [0.05, 0.36, -0.15, -0.15], [-0.05, 0.36, -0.15, 0.15], [0, 0.52, -0.1, 0],
  ];
  return {
    body: [
      { partIndex: torso, geos: [
        bodySphere(v), bellyPatch(v), headSphere(v), ...eyes(v),
        shadedPart(new THREE.ConeGeometry(0.05, 0.1, 5, 1, true), v.fur, v.cream, { y: 0.56, z: 0.19, rx: Math.PI / 2 }),
        part(new THREE.SphereGeometry(0.025, 4, 3), INK, { y: 0.56, z: 0.245 }),
        part(new THREE.SphereGeometry(0.035, 4, 3), v.fur, { x: 0.09, y: 0.71, z: 0.02 }),
        part(new THREE.SphereGeometry(0.035, 4, 3), v.fur, { x: -0.09, y: 0.71, z: 0.02 }),
        ...spines.map(([x, y, z, rz]) => shadedPart(new THREE.ConeGeometry(0.032, 0.14, 4, 1, true), v.furDark, '#9e6f46', { x, y, z, rx: -0.85, rz })),
      ] },
      ...legGeometries(spec, idx, v, { footR: 0.04 }),
    ],
    accent: [
      { partIndex: torso, geos: [
        scarf(),
        scarfTail(),
        part(new THREE.CylinderGeometry(0.148, 0.148, 0.04, 8, 1, true), OWNER_WHITE, { y: 0.66, z: 0.03 }),
      ] },
    ],
  };
}

function buildFox(spec, idx, v) {
  const torso = idx.get('torso');
  const tail = idx.get('tail');
  return {
    body: [
      { partIndex: torso, geos: [
        bodySphere(v), bellyPatch(v), headSphere(v), ...eyes(v),
        shadedPart(new THREE.ConeGeometry(0.055, 0.1, 5, 1, true), v.furDark, v.fur, { x: 0.095, y: 0.755 }),
        shadedPart(new THREE.ConeGeometry(0.055, 0.1, 5, 1, true), v.furDark, v.fur, { x: -0.095, y: 0.755 }),
        part(new THREE.ConeGeometry(0.032, 0.07, 4, 1, true), INK, { x: 0.095, y: 0.825 }),
        part(new THREE.ConeGeometry(0.032, 0.07, 4, 1, true), INK, { x: -0.095, y: 0.825 }),
        part(new THREE.ConeGeometry(0.028, 0.06, 4, 1, true), v.cream, { x: 0.095, y: 0.75, z: 0.028 }),
        part(new THREE.ConeGeometry(0.028, 0.06, 4, 1, true), v.cream, { x: -0.095, y: 0.75, z: 0.028 }),
        shadedPart(new THREE.ConeGeometry(0.06, 0.14, 5, 1, true), v.fur, v.cream, { y: 0.57, z: 0.2, rx: Math.PI / 2 }),
        part(new THREE.SphereGeometry(0.028, 4, 3), INK, { y: 0.57, z: 0.27 }),
        part(new THREE.SphereGeometry(0.045, 4, 3), v.cream, { x: 0.11, y: 0.55, z: 0.1, sy: 0.75, sz: 0.6 }),
        part(new THREE.SphereGeometry(0.045, 4, 3), v.cream, { x: -0.11, y: 0.55, z: 0.1, sy: 0.75, sz: 0.6 }),
      ] },
      { partIndex: tail, geos: [
        shadedPart(new THREE.ConeGeometry(0.09, 0.38, 6, 1, true), v.furDark, v.fur, { y: 0.34, z: -0.18, rx: -0.93 }),
        part(new THREE.SphereGeometry(0.055, 4, 3), v.cream, { y: 0.47, z: -0.35 }),
      ] },
      ...legGeometries(spec, idx, v),
    ],
    accent: [
      { partIndex: torso, geos: [
        scarf(),
        scarfTail(),
        part(new THREE.ConeGeometry(0.06, 0.08, 6, 1, true), OWNER_WHITE, { y: 0.77, z: 0.08 }),
      ] },
    ],
  };
}

function buildRabbit(spec, idx, v) {
  const torso = idx.get('torso');
  const head = idx.get('head');
  const earL = idx.get('earL');
  const earR = idx.get('earR');
  const ear = (x, rz) => [
    shadedPart(new THREE.SphereGeometry(0.05, 5, 4), v.furDark, v.fur, { x, y: 0.87, sx: 0.75, sy: 2.6, sz: 0.55, rz }),
    part(new THREE.SphereGeometry(0.03, 4, 3), v.blush, { x, y: 0.86, z: 0.035, sx: 0.7, sy: 2.2, sz: 0.35, rz }),
  ];
  return {
    body: [
      { partIndex: torso, geos: [
        bodySphere(v), bellyPatch(v),
        part(new THREE.SphereGeometry(0.06, 4, 3), v.cream, { y: 0.28, z: -0.17 }),
      ] },
      { partIndex: head, geos: [
        headSphere(v), ...eyes(v),
        part(new THREE.SphereGeometry(0.07, 5, 3), v.cream, { y: 0.55, z: 0.13, sx: 1.2, sy: 0.8, sz: 0.8 }),
        part(new THREE.SphereGeometry(0.022, 4, 3), v.blush, { y: 0.575, z: 0.2 }),
      ] },
      { partIndex: earL, geos: ear(0.075, -0.1) },
      { partIndex: earR, geos: ear(-0.075, 0.1) },
      ...legGeometries(spec, idx, v, { footR: 0.05, footStretch: 1.7 }),
    ],
    accent: [
      { partIndex: torso, geos: [scarf(), scarfTail()] },
      { partIndex: head, geos: [
        part(new THREE.CylinderGeometry(0.125, 0.125, 0.035, 8, 1, true), OWNER_WHITE, { y: 0.7, z: 0.03 }),
      ] },
    ],
  };
}

function buildOwl(spec, idx, v) {
  const torso = idx.get('torso');
  const head = idx.get('head');
  const wingL = idx.get('wingL');
  const wingR = idx.get('wingR');
  return {
    body: [
      { partIndex: torso, geos: [
        shadedPart(new THREE.SphereGeometry(0.23, 7, 5), v.furDark, v.fur, { y: 0.28, sy: 1.05, sz: 0.95 }),
        shadedPart(new THREE.SphereGeometry(0.13, 6, 4), '#e8dcc0', v.cream, { y: 0.24, z: 0.16, sy: 1.2, sz: 0.5 }),
      ] },
      { partIndex: head, geos: [
        shadedPart(new THREE.SphereGeometry(0.16, 6, 5), v.furDark, v.fur, { y: 0.46, z: 0.02, sy: 0.95 }),
        part(new THREE.SphereGeometry(0.085, 5, 4), v.cream, { x: 0.08, y: 0.44, z: 0.19, sz: 0.35 }),
        part(new THREE.SphereGeometry(0.085, 5, 4), v.cream, { x: -0.08, y: 0.44, z: 0.19, sz: 0.35 }),
        part(new THREE.TorusGeometry(0.042, 0.011, 3, 6), v.detail, { x: 0.08, y: 0.44, z: 0.212 }),
        part(new THREE.TorusGeometry(0.042, 0.011, 3, 6), v.detail, { x: -0.08, y: 0.44, z: 0.212 }),
        part(new THREE.SphereGeometry(0.033, 4, 3), INK, { x: 0.08, y: 0.44, z: 0.216 }),
        part(new THREE.SphereGeometry(0.033, 4, 3), INK, { x: -0.08, y: 0.44, z: 0.216 }),
        part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: 0.088, y: 0.452, z: 0.242 }),
        part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: -0.072, y: 0.452, z: 0.242 }),
        part(new THREE.ConeGeometry(0.03, 0.08, 4, 1, true), v.detail, { y: 0.4, z: 0.22, rx: Math.PI / 2 }),
        part(new THREE.ConeGeometry(0.03, 0.08, 4, 1, true), v.furDark, { x: 0.13, y: 0.55, rz: -0.2 }),
        part(new THREE.ConeGeometry(0.03, 0.08, 4, 1, true), v.furDark, { x: -0.13, y: 0.55, rz: 0.2 }),
      ] },
      { partIndex: wingL, geos: [
        shadedPart(new THREE.SphereGeometry(0.09, 5, 4), '#3b4861', v.furDark, { x: 0.225, y: 0.26, z: -0.02, sx: 0.45, sy: 1.15, sz: 0.8, rz: 0.18 }),
      ] },
      { partIndex: wingR, geos: [
        shadedPart(new THREE.SphereGeometry(0.09, 5, 4), '#3b4861', v.furDark, { x: -0.225, y: 0.26, z: -0.02, sx: 0.45, sy: 1.15, sz: 0.8, rz: -0.18 }),
      ] },
      ...legGeometries(spec, idx, v, { thin: true, footR: 0.032, footColor: v.detail, shinColor: v.detail, thighColor: v.furDark }),
    ],
    accent: [
      { partIndex: torso, geos: [scarf(0.34, 0.21, 0.04)] },
      { partIndex: head, geos: [
        part(new THREE.SphereGeometry(0.1, 5, 4), OWNER_WHITE, { y: 0.56, sy: 0.5 }),
      ] },
    ],
  };
}

const BUILDERS = {
  squirrel: buildSquirrel,
  hedgehog: buildHedgehog,
  fox: buildFox,
  rabbit: buildRabbit,
  owl: buildOwl,
};

// ---------------------------------------------------------------------------
// Public: build one species rig
// ---------------------------------------------------------------------------

/**
 * Build merged, part-tagged body + accent geometries for a species.
 * @param {string} species one of SPECIES_IDS
 * @param {object} colors variant colors (from ANIMAL_VARIANTS)
 * @returns {{ body: THREE.BufferGeometry, accent: THREE.BufferGeometry,
 *   partCount: number, partIndexByName: Map<string,number>,
 *   restPivotsWorld: Float32Array, parents: Int32Array, roles: string[],
 *   triangles: { body: number, accent: number, total: number } }}
 */
export function buildSpeciesRig(species, colors) {
  const spec = RIG_SPECS[species];
  if (!spec) throw new Error(`animal-rig: unknown species "${species}"`);
  const idx = new Map();
  spec.parts.forEach((p, i) => idx.set(p.name, i));
  const built = BUILDERS[species](spec, idx, colors);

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
