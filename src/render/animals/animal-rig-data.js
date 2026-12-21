// SPDX-License-Identifier: MIT
/**
 * Pure data for the articulated animal-cadet rigs (Pip's Pocket Forts).
 *
 * NO imports — this module is plain frozen data so it can be unit-tested in
 * node without three.js and shared by the geometry builder (animal-rig.js)
 * and the motion engine (animal-motion.js).
 *
 * Conventions (mirror src/render/animals/animal-variants.js / CadetBatch.js):
 *   - cadet-local rest space: origin at the feet, character faces +Z, +Y up.
 *   - pivots are in DESIGN units (pre-CADET_SCALE); world-space pivots are
 *     pivot * CADET_SCALE.
 *   - hierarchy: root -> torso -> { head -> ears, tail, wings, thighs -> shins }.
 *     The motion engine flattens this hierarchy on the CPU every frame and
 *     uploads per-part { pivot, euler, scale } to a data texture; the vertex
 *     shader rotates each part around its (flattened) pivot.
 *
 * Guarded by tests/animal-rig.test.js: CADET_SCALE must equal
 * animal-variants.js CADET_SCALE and GROUND_Y must equal CadetBatch.js.
 */

export const CADET_SCALE = 1.5; // must match src/render/animals/animal-variants.js
export const GROUND_Y = 0.14;   // must match src/render/animals/CadetBatch.js

/** Build the thigh+shin part entries for one leg (2-bone IK chain). */
function legParts(id, parent, hip, L1, L2) {
  return [
    Object.freeze({ name: `thigh${id}`, parent, pivot: Object.freeze(hip.slice()), role: 'thigh', leg: id, L1 }),
    Object.freeze({
      name: `shin${id}`, parent: `thigh${id}`,
      pivot: Object.freeze([hip[0], hip[1] - L1, hip[2]]), role: 'shin', leg: id, L2,
    }),
  ];
}

function part(name, parent, pivot, role, extra = null) {
  return Object.freeze({ name, parent, pivot: Object.freeze(pivot.slice()), role, ...(extra || {}) });
}

/**
 * Rig specs per species. Part order is canonical: the motion engine writes
 * per-part data in exactly this order and the geometry tags vertices with
 * the matching index. Pivots are rest-pose joint positions (design units).
 *
 * Leg hips: [x, y, z] with y = hip height, z = fore/aft (+Z forward).
 * L1 = thigh length, L2 = shin length (design units). L1 + L2 is deliberately
 * slightly longer than the hip height so the rest pose has a soft knee bend
 * and the 2-bone IK can absorb body bob while keeping feet planted.
 */
export const RIG_SPECS = Object.freeze({
  squirrel: Object.freeze({
    species: 'squirrel',
    variantId: 'treehouse',
    parts: Object.freeze([
      part('torso', null, [0, 0.30, 0], 'torso'),
      part('tail', 'torso', [0, 0.32, -0.12], 'tail'),
      ...legParts('FL', 'torso', [0.08, 0.20, 0.09], 0.11, 0.11),
      ...legParts('FR', 'torso', [-0.08, 0.20, 0.09], 0.11, 0.11),
      ...legParts('HL', 'torso', [0.08, 0.20, -0.07], 0.11, 0.11),
      ...legParts('HR', 'torso', [-0.08, 0.20, -0.07], 0.11, 0.11),
    ]),
  }),
  hedgehog: Object.freeze({
    species: 'hedgehog',
    variantId: 'cottage',
    parts: Object.freeze([
      part('torso', null, [0, 0.26, 0], 'torso'),
      ...legParts('FL', 'torso', [0.07, 0.16, 0.07], 0.09, 0.09),
      ...legParts('FR', 'torso', [-0.07, 0.16, 0.07], 0.09, 0.09),
      ...legParts('HL', 'torso', [0.07, 0.16, -0.06], 0.09, 0.09),
      ...legParts('HR', 'torso', [-0.07, 0.16, -0.06], 0.09, 0.09),
    ]),
  }),
  fox: Object.freeze({
    species: 'fox',
    variantId: 'fox-den',
    parts: Object.freeze([
      part('torso', null, [0, 0.30, 0], 'torso'),
      part('tail', 'torso', [0, 0.40, -0.12], 'tail'),
      ...legParts('FL', 'torso', [0.08, 0.20, 0.09], 0.12, 0.12),
      ...legParts('FR', 'torso', [-0.08, 0.20, 0.09], 0.12, 0.12),
      ...legParts('HL', 'torso', [0.08, 0.20, -0.07], 0.12, 0.12),
      ...legParts('HR', 'torso', [-0.08, 0.20, -0.07], 0.12, 0.12),
    ]),
  }),
  rabbit: Object.freeze({
    species: 'rabbit',
    variantId: 'rabbit-burrow',
    parts: Object.freeze([
      part('torso', null, [0, 0.30, 0], 'torso'),
      part('head', 'torso', [0, 0.50, 0.03], 'head'),
      part('earL', 'head', [0.075, 0.74, 0.01], 'ear', { side: 1 }),
      part('earR', 'head', [-0.075, 0.74, 0.01], 'ear', { side: -1 }),
      ...legParts('FL', 'torso', [0.07, 0.20, 0.09], 0.10, 0.10),
      ...legParts('FR', 'torso', [-0.07, 0.20, 0.09], 0.10, 0.10),
      ...legParts('HL', 'torso', [0.09, 0.18, -0.09], 0.11, 0.12),
      ...legParts('HR', 'torso', [-0.09, 0.18, -0.09], 0.11, 0.12),
    ]),
  }),
  owl: Object.freeze({
    species: 'owl',
    variantId: 'owl-nest',
    parts: Object.freeze([
      part('torso', null, [0, 0.28, 0], 'torso'),
      part('head', 'torso', [0, 0.36, 0.0], 'head'),
      part('wingL', 'torso', [0.16, 0.36, -0.02], 'wing', { side: 1 }),
      part('wingR', 'torso', [-0.16, 0.36, -0.02], 'wing', { side: -1 }),
      ...legParts('L', 'torso', [0.07, 0.14, 0.03], 0.08, 0.08),
      ...legParts('R', 'torso', [-0.07, 0.14, 0.03], 0.08, 0.08),
    ]),
  }),
});

export const SPECIES_IDS = Object.freeze(['squirrel', 'hedgehog', 'fox', 'rabbit', 'owl']);

/** variant id ('treehouse') -> species id ('squirrel'); mirrors ANIMAL_VARIANTS. */
export const VARIANT_TO_SPECIES = Object.freeze({
  treehouse: 'squirrel',
  cottage: 'hedgehog',
  'fox-den': 'fox',
  'rabbit-burrow': 'rabbit',
  'owl-nest': 'owl',
});

/** Part index lookup per species: name -> index in RIG_SPECS[species].parts. */
export function partIndexMap(species) {
  const spec = RIG_SPECS[species];
  if (!spec) throw new Error(`animal-rig-data: unknown species "${species}"`);
  const map = new Map();
  spec.parts.forEach((p, i) => map.set(p.name, i));
  return map;
}

/** World-space (post-CADET_SCALE) rest pivot for a part, into out[0..2]. */
export function restPivotWorld(species, partIndex, out) {
  const p = RIG_SPECS[species].parts[partIndex].pivot;
  out[0] = p[0] * CADET_SCALE;
  out[1] = p[1] * CADET_SCALE;
  out[2] = p[2] * CADET_SCALE;
  return out;
}
