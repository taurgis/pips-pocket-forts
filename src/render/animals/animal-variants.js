import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CADET_SCALE } from './animal-rig-data.js';
import { FORT_MAX_PULSE } from './cadet-spatial.js';

/**
 * Animal/habitat variation for Pip's Pocket Forts.
 *
 * Five stable habitat <-> animal pairs give every tower a readable identity and
 * let marching cadets match the fort they came from:
 *
 *   treehouse/squirrel · cottage/hedgehog · fox-den/fox · rabbit-burrow/rabbit · owl-nest/owl
 *
 * This module is pure data + geometry factories (no DOM, no Math.random):
 *   - ANIMAL_VARIANTS: frozen metadata (stable ids, labels, colors, silhouette notes)
 *   - variantIndexFor(towerId, levelId): deterministic string hash -> 0..4
 *   - createCadetGeometries(ref): merged low-poly { body, accent } geometries for
 *     InstancedMesh. `body` carries per-vertex fur/cream/ink colors; `accent` is
 *     painted white so a per-instance color (owner color) tints scarf + headwear.
 *   - createHabitatGeometries(ref): FULL architecture { structure, accent } that
 *     replaces the generic fort superstructure (treehouse with trunk/platform/
 *     railing/ladder/awning/canopy, cottage with walls/thatch roof/chimney/
 *     door/windows/garden, fox den with earth mound/arched entrance/roots/
 *     stones/vegetation, rabbit warren with three entrances/hill/garden, owl
 *     hollow tree with branches/nest/peeking owl). `structure` is vertex-colored
 *     nature material; `accent` is painted white for per-instance owner color
 *     (the shared owner kit: entrance frame + one prop accent per habitat —
 *     awning, flower boxes, banner, gate/sign, ribbon/lantern; roofs and
 *     canopies stay nature-colored per docs/research/habitat-design-directions.md).
 *   - createHabitatGeometry(ref): the structure geometry alone (compat).
 *   - createCadetMaterials() / createHabitatMaterials(): shared matte materials
 *     (high roughness, no emissive/additive glow) — create once, reuse everywhere.
 *
 * Cadet geometry conventions: origin at the feet, character faces +Z, built at
 * "design units" and uniformly scaled by CADET_SCALE so cadets read ~1.6-2x
 * larger than the old 0.75-unit capsule/cone (see docs/research/character-glowup.md P0-2).
 */

export const INK = '#173f45';
export const CREAM = '#fff3d6';

/**
 * Nature-material palette for the full habitat architectures, per
 * docs/research/habitat-design-directions.md (matte, warm, harmonized with the
 * game's cream + navy ink). Owner colors stay the only saturated hues.
 */
export const BARK = '#a67546';
export const BARK_DARK = '#7d532d';
export const LEAF = '#7fc468';
export const LEAF_DARK = '#528f46';
export const EARTH = '#c28d5d';
export const EARTH_DARK = '#996a3f';
export const STONE = '#b8b5ab';
export const STONE_DARK = '#8c897f';
export const THATCH = '#e6be6c';
export const THATCH_DARK = '#c49442';
const WINDOW_GLOW = '#ffe47a';
const TERRACOTTA = '#cf6d53';
const MUSHROOM_RED = '#f26b5b';
const FLOWER_PINK = '#ff9eb5';
const FLOWER_YELLOW = '#ffe066';

/**
 * Habitat size contract (full architectures replace the fort superstructure):
 * raw horizontal radius <= HABITAT_RADIUS_BUDGET (0.85, cadet-spatial.js),
 * placed centered on the fort at scale 1 with a uniform capture-pulse up to
 * FORT_MAX_PULSE (1.16, cadet-spatial.js), so the placed extent
 * (radius * FORT_MAX_PULSE <= 0.99) stays inside FORT_CLEARANCE_RADIUS
 * (1.02, cadet-spatial.js) and the cadet clearance guarantee keeps covering
 * every habitat. Pinned in tests/fort-habitats.test.js and
 * tests/cadet-clipping.test.js.
 */

export const ANIMAL_VARIANTS = Object.freeze([
  Object.freeze({
    id: 'treehouse',
    habitat: 'treehouse',
    animal: 'squirrel',
    pair: 'treehouse/squirrel',
    habitatLabel: 'Treehouse',
    animalLabel: 'Squirrel',
    silhouette: 'curled tail',
    colors: Object.freeze({
      fur: '#c07a49', furDark: '#824d2b', cream: '#ffefd2', blush: '#ffbfb0',
      detail: '#f7c948', habitat: '#7fc468', habitatDark: '#7d532d',
    }),
  }),
  Object.freeze({
    id: 'cottage',
    habitat: 'cottage',
    animal: 'hedgehog',
    pair: 'cottage/hedgehog',
    habitatLabel: 'Cottage',
    animalLabel: 'Hedgehog',
    silhouette: 'back spines',
    colors: Object.freeze({
      fur: '#dfb589', furDark: '#694428', cream: '#fff6de', blush: '#ffbfb0',
      detail: '#f26b5b', habitat: '#e6be6c', habitatDark: '#c49442',
    }),
  }),
  Object.freeze({
    id: 'fox-den',
    habitat: 'fox-den',
    animal: 'fox',
    pair: 'fox-den/fox',
    habitatLabel: 'Fox den',
    animalLabel: 'Fox',
    silhouette: 'pointed ears, snout and tail',
    colors: Object.freeze({
      fur: '#ec7c32', furDark: '#b34f16', cream: '#fff6de', blush: '#ffbfb0',
      detail: '#7fc468', habitat: '#c28d5d', habitatDark: '#996a3f',
    }),
  }),
  Object.freeze({
    id: 'rabbit-burrow',
    habitat: 'rabbit-burrow',
    animal: 'rabbit',
    pair: 'rabbit-burrow/rabbit',
    habitatLabel: 'Rabbit burrow',
    animalLabel: 'Rabbit',
    silhouette: 'long ears',
    colors: Object.freeze({
      fur: '#d1c8e3', furDark: '#9486b8', cream: '#fff8e8', blush: '#ffaec2',
      detail: '#ff8a3d', habitat: '#c28d5d', habitatDark: '#996a3f',
    }),
  }),
  Object.freeze({
    id: 'owl-nest',
    habitat: 'owl-nest',
    animal: 'owl',
    pair: 'owl-nest/owl',
    habitatLabel: 'Owl nest',
    animalLabel: 'Owl',
    silhouette: 'round facial disks and wings',
    colors: Object.freeze({
      fur: '#7d8fad', furDark: '#4d5d7a', cream: '#fff6de', blush: '#ffbfb0',
      detail: '#f7c438', habitat: '#a67546', habitatDark: '#7d532d',
    }),
  }),
]);

export const VARIANT_COUNT = ANIMAL_VARIANTS.length;

/**
 * Deterministic variant index (0..4) for a tower. cyrb128-style double hash over
 * "levelId:towerId" plus a murmur3 fmix32 finalizer on the combined state — the
 * finalizer matters: without it, short similar tower ids ('a', 'b', 'c'...)
 * cluster on one variant mod 5 and whole levels show only two habitats. No
 * Math.random — same inputs always give the same variant. Shared by FortBatch
 * and CadetBatch (both import this function), so fort and cadets always match.
 */
export function variantIndexFor(towerId, levelId = 0) {
  const text = `${levelId}:${String(towerId)}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  let h = (h1 ^ h2) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % VARIANT_COUNT;
}

/** Variant metadata for a tower id (deterministic, see variantIndexFor). */
export function variantForTower(towerId, levelId = 0) {
  return ANIMAL_VARIANTS[variantIndexFor(towerId, levelId)];
}

/**
 * Resolve a variant from an index (0..4), id ('fox-den'), animal ('fox') or
 * pair ('fox-den/fox'). Returns null when nothing matches.
 */
export function resolveVariant(ref) {
  if (typeof ref === 'number' && Number.isInteger(ref)) {
    return ref >= 0 && ref < VARIANT_COUNT ? ANIMAL_VARIANTS[ref] : null;
  }
  if (typeof ref !== 'string') return null;
  return ANIMAL_VARIANTS.find((variant) => (
    variant.id === ref || variant.animal === ref || variant.pair === ref
  )) || null;
}

/** Variant index for any ref accepted by resolveVariant, or -1 when unknown. */
export function resolveVariantIndex(ref) {
  const variant = resolveVariant(ref);
  return variant ? ANIMAL_VARIANTS.indexOf(variant) : -1;
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** Attach a uniform vertex-color attribute so merged parts keep their colors. */
function paint(geometry, color) {
  const c = new THREE.Color(color);
  const count = geometry.attributes.position.count;
  const array = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    array[i * 3] = c.r;
    array[i * 3 + 1] = c.g;
    array[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(array, 3));
  return geometry;
}

/**
 * Position, rotate, scale and paint one primitive part.
 * Transform order: scale -> rotateX -> rotateY -> rotateZ -> translate.
 * Pre-rotate the geometry itself first when a part needs a different order.
 */
function part(geometry, color, transform = {}) {
  const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = transform;
  if (sx !== 1 || sy !== 1 || sz !== 1) geometry.scale(sx, sy, sz);
  if (rx) geometry.rotateX(rx);
  if (ry) geometry.rotateY(ry);
  if (rz) geometry.rotateZ(rz);
  if (x || y || z) geometry.translate(x, y, z);
  return paint(geometry, color);
}

/**
 * Merge painted parts into one vertex-colored geometry and dispose the parts.
 * Parts are normalized to non-indexed first: polyhedron primitives (e.g.
 * DodecahedronGeometry) are non-indexed while the other primitives are indexed,
 * and mergeGeometries requires a consistent index state.
 */
function merge(parts) {
  const flat = parts.map((item) => (item.index ? item.toNonIndexed() : item));
  const merged = mergeGeometries(flat, false);
  for (const item of new Set([...parts, ...flat])) item.dispose();
  if (!merged) throw new Error('animal-variants: geometry merge failed (attribute mismatch)');
  return merged;
}

// ---------------------------------------------------------------------------
// Cadet geometry (origin at feet, facing +Z, design units before CADET_SCALE)
// ---------------------------------------------------------------------------

/** Attach a smooth vertical vertex-color gradient (bottom -> top) for plush volume. */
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
    array[i * 3] = tmp.r;
    array[i * 3 + 1] = tmp.g;
    array[i * 3 + 2] = tmp.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(array, 3));
  return geometry;
}

/** Position, rotate, scale and vertically shade one primitive part. */
function shadedPart(geometry, bottomColor, topColor, transform = {}) {
  const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = transform;
  if (sx !== 1 || sy !== 1 || sz !== 1) geometry.scale(sx, sy, sz);
  paintShaded(geometry, bottomColor, topColor);
  if (rx) geometry.rotateX(rx);
  if (ry) geometry.rotateY(ry);
  if (rz) geometry.rotateZ(rz);
  if (x || y || z) geometry.translate(x, y, z);
  return geometry;
}

/** Shared body plan for the four fur variants: shaded feet, body, head, sparkly eyes & rosy cheeks. */
function cadetBase(v) {
  return [
    shadedPart(new THREE.SphereGeometry(0.17, 7, 5), v.furDark, v.fur, { y: 0.3, sy: 0.98, sz: 0.92 }),
    part(new THREE.SphereGeometry(0.055, 4, 3), v.furDark, { x: 0.08, y: 0.05, z: 0.05, sy: 0.6, sz: 1.3 }),
    part(new THREE.SphereGeometry(0.055, 4, 3), v.furDark, { x: -0.08, y: 0.05, z: 0.05, sy: 0.6, sz: 1.3 }),
    shadedPart(new THREE.SphereGeometry(0.155, 7, 5), v.furDark, v.fur, { y: 0.6, z: 0.03 }),
    part(new THREE.SphereGeometry(0.026, 4, 3), INK, { x: 0.062, y: 0.63, z: 0.155 }),
    part(new THREE.SphereGeometry(0.026, 4, 3), INK, { x: -0.062, y: 0.63, z: 0.155 }),
    // Tiny eye catchlights for joyful life
    part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: 0.069, y: 0.642, z: 0.176 }),
    part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: -0.055, y: 0.642, z: 0.176 }),
    // Soft rosy blush cheeks
    part(new THREE.OctahedronGeometry(0.026, 0), v.blush, { x: 0.095, y: 0.59, z: 0.145, sx: 1.1, sy: 0.6, sz: 0.5 }),
    part(new THREE.OctahedronGeometry(0.026, 0), v.blush, { x: -0.095, y: 0.59, z: 0.145, sx: 1.1, sy: 0.6, sz: 0.5 }),
  ];
}

function bellyPatch(v, y = 0.28, z = 0.115, r = 0.11) {
  return shadedPart(new THREE.SphereGeometry(r, 6, 4), v.fur, v.cream, { y, z, sy: 1.05, sz: 0.5 });
}

/** Owner-color pieces are painted white; the instanced owner color tints them. */
const OWNER_WHITE = '#ffffff';

/** Loose neck scarf shared by the fur variants (torus, slightly tilted) + cute fluttering knot tail. */
function scarf(y = 0.47, radius = 0.13, tube = 0.035) {
  return part(new THREE.TorusGeometry(radius, tube, 4, 8), OWNER_WHITE, {
    y, z: 0.02, rx: Math.PI / 2 + 0.25,
  });
}

function scarfTail(y = 0.43, z = -0.11) {
  return part(new THREE.ConeGeometry(0.04, 0.12, 4, 1, true), OWNER_WHITE, { x: 0.05, y, z, rx: -0.65, rz: 0.25 });
}

function squirrelCadet(v) {
  const tail = new THREE.TorusGeometry(0.13, 0.05, 4, 8, Math.PI * 1.35);
  tail.rotateZ(-Math.PI / 2); // arc starts at the bottom and curls up
  tail.rotateY(Math.PI / 2); // move the curl into the YZ plane (side profile)
  const body = merge([
    ...cadetBase(v),
    bellyPatch(v),
    part(new THREE.SphereGeometry(0.05, 4, 3), v.cream, { x: 0.1, y: 0.57, z: 0.12, sy: 0.8, sz: 0.7 }),
    part(new THREE.SphereGeometry(0.05, 4, 3), v.cream, { x: -0.1, y: 0.57, z: 0.12, sy: 0.8, sz: 0.7 }),
    part(new THREE.OctahedronGeometry(0.02, 0), INK, { y: 0.585, z: 0.185 }),
    part(new THREE.ConeGeometry(0.045, 0.09, 5, 1, true), v.fur, { x: 0.1, y: 0.74, z: 0.02, rz: -0.25 }),
    part(new THREE.ConeGeometry(0.045, 0.09, 5, 1, true), v.fur, { x: -0.1, y: 0.74, z: 0.02, rz: 0.25 }),
    shadedPart(tail, v.furDark, v.fur, { y: 0.4, z: -0.14 }),
    part(new THREE.SphereGeometry(0.06, 4, 3), v.cream, { y: 0.52, z: -0.22 }), // fluffy cream tail plume
    part(new THREE.SphereGeometry(0.06, 4, 3), v.furDark, { y: 0.22, z: -0.13 }),
  ]);
  const accent = merge([
    scarf(),
    scarfTail(),
    part(new THREE.ConeGeometry(0.085, 0.07, 6, 1, true), OWNER_WHITE, { y: 0.76, z: 0.02 }), // acorn cap
    part(new THREE.CylinderGeometry(0.015, 0.015, 0.05, 4, 1, true), OWNER_WHITE, { y: 0.815, z: 0.02 }),
  ]);
  return { body, accent };
}

function hedgehogCadet(v) {
  const spines = [
    [0, 0.44, -0.13, 0], [0.09, 0.42, -0.11, -0.3], [-0.09, 0.42, -0.11, 0.3],
    [0.14, 0.34, -0.07, -0.5], [-0.14, 0.34, -0.07, 0.5],
    [0.05, 0.36, -0.15, -0.15], [-0.05, 0.36, -0.15, 0.15], [0, 0.52, -0.1, 0],
  ];
  const body = merge([
    ...cadetBase(v),
    bellyPatch(v),
    shadedPart(new THREE.ConeGeometry(0.05, 0.1, 5, 1, true), v.fur, v.cream, { y: 0.56, z: 0.19, rx: Math.PI / 2 }),
    part(new THREE.SphereGeometry(0.025, 4, 3), INK, { y: 0.56, z: 0.245 }),
    part(new THREE.SphereGeometry(0.035, 4, 3), v.fur, { x: 0.09, y: 0.71, z: 0.02 }),
    part(new THREE.SphereGeometry(0.035, 4, 3), v.fur, { x: -0.09, y: 0.71, z: 0.02 }),
    ...spines.map(([x, y, z, rz]) => shadedPart(
      new THREE.ConeGeometry(0.032, 0.14, 4, 1, true), v.furDark, '#9e6f46', { x, y, z, rx: -0.85, rz },
    )),
  ]);
  const accent = merge([
    scarf(),
    scarfTail(),
    part(new THREE.CylinderGeometry(0.148, 0.148, 0.04, 8, 1, true), OWNER_WHITE, { y: 0.66, z: 0.03 }), // headband
  ]);
  return { body, accent };
}

function foxCadet(v) {
  const body = merge([
    ...cadetBase(v),
    bellyPatch(v),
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
    shadedPart(new THREE.ConeGeometry(0.09, 0.38, 6, 1, true), v.furDark, v.fur, { y: 0.34, z: -0.18, rx: -0.93 }),
    part(new THREE.SphereGeometry(0.055, 4, 3), v.cream, { y: 0.47, z: -0.35 }),
  ]);
  const accent = merge([
    scarf(),
    scarfTail(),
    part(new THREE.ConeGeometry(0.06, 0.08, 6, 1, true), OWNER_WHITE, { y: 0.77, z: 0.08 }), // forehead peak
  ]);
  return { body, accent };
}

function rabbitCadet(v) {
  const body = merge([
    ...cadetBase(v),
    bellyPatch(v),
    shadedPart(new THREE.SphereGeometry(0.05, 5, 4), v.furDark, v.fur, { x: 0.075, y: 0.87, sx: 0.75, sy: 2.6, sz: 0.55, rz: -0.1 }),
    shadedPart(new THREE.SphereGeometry(0.05, 5, 4), v.furDark, v.fur, { x: -0.075, y: 0.87, sx: 0.75, sy: 2.6, sz: 0.55, rz: 0.1 }),
    part(new THREE.SphereGeometry(0.03, 4, 3), v.blush, { x: 0.075, y: 0.86, z: 0.035, sx: 0.7, sy: 2.2, sz: 0.35, rz: -0.1 }),
    part(new THREE.SphereGeometry(0.03, 4, 3), v.blush, { x: -0.075, y: 0.86, z: 0.035, sx: 0.7, sy: 2.2, sz: 0.35, rz: 0.1 }),
    part(new THREE.SphereGeometry(0.07, 5, 3), v.cream, { y: 0.55, z: 0.13, sx: 1.2, sy: 0.8, sz: 0.8 }),
    part(new THREE.SphereGeometry(0.022, 4, 3), v.blush, { y: 0.575, z: 0.2 }),
    part(new THREE.SphereGeometry(0.06, 4, 3), v.cream, { y: 0.28, z: -0.17 }),
  ]);
  const accent = merge([
    scarf(),
    scarfTail(),
    part(new THREE.CylinderGeometry(0.125, 0.125, 0.035, 8, 1, true), OWNER_WHITE, { y: 0.7, z: 0.03 }), // headband
  ]);
  return { body, accent };
}

function owlCadet(v) {
  const body = merge([
    shadedPart(new THREE.SphereGeometry(0.23, 7, 5), v.furDark, v.fur, { y: 0.3, sy: 1.12, sz: 0.95 }), // shaded egg body + head
    part(new THREE.SphereGeometry(0.04, 4, 3), v.detail, { x: 0.07, y: 0.05, z: 0.11, sy: 0.5, sz: 1.4 }),
    part(new THREE.SphereGeometry(0.04, 4, 3), v.detail, { x: -0.07, y: 0.05, z: 0.11, sy: 0.5, sz: 1.4 }),
    shadedPart(new THREE.SphereGeometry(0.13, 6, 4), '#e8dcc0', v.cream, { y: 0.24, z: 0.16, sy: 1.2, sz: 0.5 }),
    part(new THREE.SphereGeometry(0.085, 5, 4), v.cream, { x: 0.08, y: 0.44, z: 0.19, sz: 0.35 }), // facial disks
    part(new THREE.SphereGeometry(0.085, 5, 4), v.cream, { x: -0.08, y: 0.44, z: 0.19, sz: 0.35 }),
    part(new THREE.TorusGeometry(0.042, 0.011, 3, 6), v.detail, { x: 0.08, y: 0.44, z: 0.212 }), // golden eye rings
    part(new THREE.TorusGeometry(0.042, 0.011, 3, 6), v.detail, { x: -0.08, y: 0.44, z: 0.212 }),
    part(new THREE.SphereGeometry(0.033, 4, 3), INK, { x: 0.08, y: 0.44, z: 0.216 }),
    part(new THREE.SphereGeometry(0.033, 4, 3), INK, { x: -0.08, y: 0.44, z: 0.216 }),
    part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: 0.088, y: 0.452, z: 0.242 }),
    part(new THREE.OctahedronGeometry(0.01, 0), '#ffffff', { x: -0.072, y: 0.452, z: 0.242 }),
    part(new THREE.ConeGeometry(0.03, 0.08, 4, 1, true), v.detail, { y: 0.4, z: 0.22, rx: Math.PI / 2 }),
    shadedPart(new THREE.SphereGeometry(0.09, 5, 4), '#3b4861', v.furDark, { x: 0.225, y: 0.26, z: -0.02, sx: 0.45, sy: 1.15, sz: 0.8, rz: 0.18 }),
    shadedPart(new THREE.SphereGeometry(0.09, 5, 4), '#3b4861', v.furDark, { x: -0.225, y: 0.26, z: -0.02, sx: 0.45, sy: 1.15, sz: 0.8, rz: -0.18 }),
    part(new THREE.ConeGeometry(0.03, 0.08, 4, 1, true), v.furDark, { x: 0.13, y: 0.55, rz: -0.2 }),
    part(new THREE.ConeGeometry(0.03, 0.08, 4, 1, true), v.furDark, { x: -0.13, y: 0.55, rz: 0.2 }),
  ]);
  const accent = merge([
    scarf(0.34, 0.21, 0.04),
    part(new THREE.SphereGeometry(0.1, 5, 4), OWNER_WHITE, { y: 0.56, sy: 0.5 }), // little cap
  ]);
  return { body, accent };
}

const CADET_BUILDERS = {
  treehouse: squirrelCadet,
  cottage: hedgehogCadet,
  'fox-den': foxCadet,
  'rabbit-burrow': rabbitCadet,
  'owl-nest': owlCadet,
};

// ---------------------------------------------------------------------------
// Habitat architectures — FULL buildings that replace the generic fort
// superstructure (origin at base center = platform top, facing +Z, world units).
// Design direction: docs/research/habitat-design-directions.md. Each builder
// returns { structure, accent }: `structure` is vertex-colored nature material
// (bark/leaf/earth/stone/thatch); `accent` is painted white so a per-instance
// owner color tints the shared owner kit (entrance frame + one prop accent:
// awning, flower boxes, banner, gate/sign, ribbon/lantern).
// Contract: raw horizontal radius <= HABITAT_RADIUS_BUDGET (0.85); placed
// centered at scale 1 with capture pulse <= HABITAT_MAX_SCALE (1.16), so the
// placed extent stays inside FORT_CLEARANCE_RADIUS (1.02, cadet-spatial.js).
// ---------------------------------------------------------------------------

/** Horizontal rail/fence arc centered on +Z (front) or -Z (back), lying flat. */
function railArc(radius, tube, arcLength, y, color, back = false) {
  const geometry = new THREE.TorusGeometry(radius, tube, 3, 6, arcLength);
  geometry.rotateZ((back ? -Math.PI / 2 : Math.PI / 2) - arcLength / 2);
  return part(geometry, color, { y, rx: Math.PI / 2 });
}

/** Ring of small posts (fence/railing) around `radius`, skipping a front gap. */
function postRing(count, radius, postGeometry, color, y, gapHalfAngle = 0) {
  const posts = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const front = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));
    if (gapHalfAngle > 0 && front < gapHalfAngle) continue; // ladder/gate gap at +Z
    posts.push(part(postGeometry.clone(), color, {
      x: Math.sin(angle) * radius, y, z: Math.cos(angle) * radius, ry: angle,
    }));
  }
  postGeometry.dispose(); // the template is cloned per post; don't leak it
  return posts;
}

function treehouseHabitat(v) {
  const structure = merge([
    // shaded tapered chestnut trunk (open-ended cylinder saves hidden cap tris) + splayed roots
    shadedPart(new THREE.CylinderGeometry(0.13, 0.21, 2.15, 6, 1, true), BARK_DARK, BARK, { y: 1.075, ry: Math.PI / 6 }),
    part(new THREE.ConeGeometry(0.065, 0.28, 4, 1, true), BARK_DARK, { x: 0.16, y: 0.12, z: 0.05, rz: -0.9 }),
    part(new THREE.ConeGeometry(0.065, 0.28, 4, 1, true), BARK_DARK, { x: -0.15, y: 0.12, z: -0.06, rz: 0.9 }),
    part(new THREE.ConeGeometry(0.055, 0.24, 4, 1, true), BARK_DARK, { x: 0.02, y: 0.11, z: -0.17, rx: 0.9 }),
    // round deck platform + shaded skirt wrapping the trunk
    shadedPart(new THREE.CylinderGeometry(0.58, 0.58, 0.09, 8), BARK_DARK, '#c49360', { y: 1.08 }),
    part(new THREE.CylinderGeometry(0.58, 0.5, 0.12, 8, 1, true), BARK_DARK, { y: 0.99 }),
    // cozy cylindrical wooden cabin nestled behind the trunk on the deck + glowing golden porthole
    shadedPart(new THREE.CylinderGeometry(0.28, 0.3, 0.36, 7, 1, true), BARK_DARK, '#c99764', { y: 1.3, z: -0.06 }),
    part(new THREE.CircleGeometry(0.065, 6), WINDOW_GLOW, { x: 0.21, y: 1.33, z: 0.14, ry: 0.95 }),
    part(new THREE.CircleGeometry(0.065, 6), WINDOW_GLOW, { x: -0.21, y: 1.33, z: 0.14, ry: -0.95 }),
    // post-and-rail railing (gap at the ladder, front) + bark top rail
    ...postRing(7, 0.5, new THREE.BoxGeometry(0.05, 0.2, 0.05), BARK, 1.19, 0.5),
    part(new THREE.TorusGeometry(0.5, 0.028, 3, 6), BARK, { y: 1.3, rx: Math.PI / 2 }),
    // arched trunk door at deck level (dark inset; owner frame is the accent)
    part(new THREE.BoxGeometry(0.14, 0.2, 0.05), INK, { y: 1.23, z: 0.23 }),
    part(new THREE.CircleGeometry(0.07, 6), INK, { y: 1.33, z: 0.255 }),
    // ladder flush to the deck edge (two rails + three rungs)
    part(new THREE.BoxGeometry(0.04, 0.95, 0.04), BARK_DARK, { x: 0.09, y: 0.55, z: 0.62, rx: -0.25 }),
    part(new THREE.BoxGeometry(0.04, 0.95, 0.04), BARK_DARK, { x: -0.09, y: 0.55, z: 0.62, rx: -0.25 }),
    part(new THREE.BoxGeometry(0.22, 0.035, 0.035), BARK, { y: 0.32, z: 0.67 }),
    part(new THREE.BoxGeometry(0.22, 0.035, 0.035), BARK, { y: 0.58, z: 0.6 }),
    part(new THREE.BoxGeometry(0.22, 0.035, 0.035), BARK, { y: 0.84, z: 0.54 }),
    // awning support posts on the deck (striped awning itself is the accent)
    part(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 4, 1, true), BARK_DARK, { x: 0.3, y: 1.33, z: 0.34 }),
    part(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 4, 1, true), BARK_DARK, { x: -0.3, y: 1.33, z: 0.34 }),
    // drey ball tucked in the fork + plush shaded multi-tone emerald canopy puffs
    shadedPart(new THREE.SphereGeometry(0.17, 5, 4), BARK_DARK, BARK, { x: 0.24, y: 1.95, z: -0.14 }),
    shadedPart(new THREE.SphereGeometry(0.3, 5, 4), LEAF_DARK, '#9cd97d', { x: 0.36, y: 2.05, z: -0.06 }),
    shadedPart(new THREE.SphereGeometry(0.27, 5, 4), '#417838', v.habitat, { x: -0.34, y: 2.12, z: 0.05 }),
    shadedPart(new THREE.SphereGeometry(0.26, 5, 4), LEAF_DARK, '#aae08b', { x: 0.02, y: 2.28, z: -0.04 }),
    shadedPart(new THREE.SphereGeometry(0.19, 4, 3), '#417838', LEAF, { x: 0.12, y: 1.86, z: 0.26 }),
    // acorn bucket prop on the deck
    part(new THREE.CylinderGeometry(0.05, 0.04, 0.08, 6, 1, true), BARK_DARK, { x: -0.32, y: 1.17, z: 0.2 }),
    part(new THREE.OctahedronGeometry(0.032, 0), '#f7c948', { x: -0.32, y: 1.22, z: 0.2 }),
  ]);
  const accent = merge([
    // owner kit: arched door frame + scalloped awning over half the deck
    part(new THREE.TorusGeometry(0.09, 0.022, 3, 6, Math.PI), OWNER_WHITE, { y: 1.33, z: 0.26 }),
    part(new THREE.BoxGeometry(0.03, 0.2, 0.03), OWNER_WHITE, { x: 0.085, y: 1.23, z: 0.26 }),
    part(new THREE.BoxGeometry(0.03, 0.2, 0.03), OWNER_WHITE, { x: -0.085, y: 1.23, z: 0.26 }),
    part(new THREE.ConeGeometry(0.42, 0.16, 6, 1, true, -Math.PI / 2, Math.PI), OWNER_WHITE, { y: 1.62, z: 0.1, rx: 0.18 }),
  ]);
  return { structure, accent };
}

function cottageHabitat() {
  const structure = merge([
    // shaded stone base strip + warm cream plaster walls (open-ended saves hidden cap tris)
    shadedPart(new THREE.CylinderGeometry(0.62, 0.66, 0.14, 8, 1, true), STONE_DARK, STONE, { y: 0.07, ry: Math.PI / 8 }),
    shadedPart(new THREE.CylinderGeometry(0.55, 0.6, 0.62, 8, 1, true), '#f0dfbe', CREAM, { y: 0.45, ry: Math.PI / 8 }),
    // steep layered shaded honey-gold thatch roof with deep eaves + rounded ridge
    shadedPart(new THREE.ConeGeometry(0.82, 0.62, 8, 1, true), THATCH_DARK, '#f2d38a', { y: 1.07, ry: Math.PI / 8 }),
    shadedPart(new THREE.ConeGeometry(0.55, 0.42, 8, 1, true), '#a87a32', THATCH, { y: 1.32, ry: Math.PI / 8 }),
    part(new THREE.SphereGeometry(0.1, 4, 3), THATCH_DARK, { y: 1.52 }),
    part(new THREE.TorusGeometry(0.6, 0.05, 3, 6), THATCH, { y: 0.78, rx: Math.PI / 2 }), // eave band
    // stone chimney + terracotta chimney pot + fluffy smoke puffs
    shadedPart(new THREE.BoxGeometry(0.13, 0.4, 0.13), STONE_DARK, STONE, { x: 0.24, y: 1.15, z: -0.18 }),
    part(new THREE.BoxGeometry(0.17, 0.05, 0.17), TERRACOTTA, { x: 0.24, y: 1.37, z: -0.18 }),
    part(new THREE.CylinderGeometry(0.045, 0.038, 0.08, 5, 1, true), TERRACOTTA, { x: 0.24, y: 1.43, z: -0.18 }),
    part(new THREE.SphereGeometry(0.05, 4, 3), '#f5f5f5', { x: 0.24, y: 1.53, z: -0.18 }),
    part(new THREE.SphereGeometry(0.035, 4, 3), '#f5f5f5', { x: 0.3, y: 1.65, z: -0.18 }),
    // rear ventilation pipe (RSPB hedgehog-house detail), rooted through the roof
    part(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 5, 1, true), STONE_DARK, { x: -0.18, y: 0.95, z: -0.5 }),
    part(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 5, 1, true), STONE_DARK, { x: -0.18, y: 1.24, z: -0.5 }),
    // low arched door inset + porch hood (wind protection)
    part(new THREE.BoxGeometry(0.2, 0.26, 0.05), INK, { y: 0.13, z: 0.56 }),
    part(new THREE.CircleGeometry(0.1, 6), INK, { y: 0.26, z: 0.57 }),
    part(new THREE.ConeGeometry(0.16, 0.12, 4, 1, true), THATCH_DARK, { y: 0.44, z: 0.6, rx: 0.3 }),
    // warm glowing round windows with dark timber cross-frames
    part(new THREE.CircleGeometry(0.072, 6), WINDOW_GLOW, { x: 0.3, y: 0.5, z: 0.48, ry: 0.55 }),
    part(new THREE.TorusGeometry(0.074, 0.012, 3, 6), BARK_DARK, { x: 0.3, y: 0.5, z: 0.485, ry: 0.55 }),
    part(new THREE.CircleGeometry(0.072, 6), WINDOW_GLOW, { x: -0.3, y: 0.5, z: 0.48, ry: -0.55 }),
    part(new THREE.TorusGeometry(0.074, 0.012, 3, 6), BARK_DARK, { x: -0.3, y: 0.5, z: 0.485, ry: -0.55 }),
    // garden: fence arc with gate gap + bark gate, leaf pile, red toadstool, veg rows, doorstep
    ...postRing(6, 0.78, new THREE.BoxGeometry(0.04, 0.18, 0.04), BARK, 0.09, 0.35),
    railArc(0.78, 0.02, 2.0, 0.15, BARK),
    part(new THREE.BoxGeometry(0.2, 0.18, 0.04), BARK, { y: 0.09, z: 0.78 }),
    shadedPart(new THREE.SphereGeometry(0.12, 4, 3), LEAF_DARK, LEAF, { x: -0.5, y: 0.08, z: 0.45, sy: 0.7 }),
    part(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 4, 1, true), CREAM, { x: 0.55, y: 0.05, z: 0.4 }),
    part(new THREE.SphereGeometry(0.05, 4, 3), MUSHROOM_RED, { x: 0.55, y: 0.1, z: 0.4, sy: 0.6 }),
    part(new THREE.ConeGeometry(0.04, 0.14, 4, 1, true), LEAF_DARK, { x: 0.45, y: 0.09, z: 0.6 }),
    part(new THREE.ConeGeometry(0.04, 0.12, 4, 1, true), LEAF, { x: 0.58, y: 0.08, z: 0.55 }),
    part(new THREE.BoxGeometry(0.26, 0.05, 0.14), STONE, { y: 0.03, z: 0.66 }),
  ]);
  const accent = merge([
    // owner kit: arched door frame + flower boxes under the round windows
    part(new THREE.TorusGeometry(0.11, 0.025, 3, 6, Math.PI), OWNER_WHITE, { y: 0.26, z: 0.6 }),
    part(new THREE.BoxGeometry(0.03, 0.26, 0.03), OWNER_WHITE, { x: 0.115, y: 0.13, z: 0.6 }),
    part(new THREE.BoxGeometry(0.03, 0.26, 0.03), OWNER_WHITE, { x: -0.115, y: 0.13, z: 0.6 }),
    part(new THREE.BoxGeometry(0.16, 0.06, 0.08), OWNER_WHITE, { x: 0.3, y: 0.4, z: 0.5, ry: 0.55 }),
    part(new THREE.BoxGeometry(0.16, 0.06, 0.08), OWNER_WHITE, { x: -0.3, y: 0.4, z: 0.5, ry: -0.55 }),
  ]);
  return { structure, accent };
}

function foxDenHabitat(v) {
  const structure = merge([
    // shaded cinnamon-earth mound + lush sunlit emerald grass cap
    shadedPart(new THREE.SphereGeometry(0.7, 7, 5), EARTH_DARK, v.habitat, { y: 0.02, sx: 1.18, sy: 0.88, sz: 1.08 }),
    shadedPart(new THREE.SphereGeometry(0.55, 6, 4), LEAF_DARK, '#9cd97d', { y: 0.37, sx: 1.15, sy: 0.5, sz: 1.05 }),
    // hobbit-style arched doorway + glowing warm interior lantern orb + side bolt-hole
    part(new THREE.CircleGeometry(0.2, 10), INK, { y: 0.27, z: 0.64, rx: -0.45 }),
    part(new THREE.OctahedronGeometry(0.052, 0), WINDOW_GLOW, { y: 0.34, z: 0.61 }),
    part(new THREE.CircleGeometry(0.11, 8), INK, { x: -0.47, y: 0.2, z: 0.62, ry: -0.6 }),
    part(new THREE.TorusGeometry(0.13, 0.035, 3, 6, Math.PI), EARTH_DARK, { x: -0.47, y: 0.2, z: 0.62, ry: -0.6 }),
    // roots snaking over the mound
    part(new THREE.CylinderGeometry(0.03, 0.05, 0.5, 4, 1, true), BARK, { x: 0.28, y: 0.56, z: 0.15, rz: -0.8 }),
    part(new THREE.CylinderGeometry(0.03, 0.05, 0.45, 4, 1, true), BARK, { x: -0.3, y: 0.51, z: -0.1, rz: 0.9 }),
    part(new THREE.CylinderGeometry(0.025, 0.04, 0.4, 4, 1, true), BARK, { x: 0.05, y: 0.61, z: -0.28, rx: 0.8 }),
    // mossy stone ring at the entrance
    shadedPart(new THREE.IcosahedronGeometry(0.09, 0), STONE_DARK, STONE, { x: 0.22, y: 0.1, z: 0.66 }),
    shadedPart(new THREE.IcosahedronGeometry(0.07, 0), STONE_DARK, STONE, { x: -0.22, y: 0.08, z: 0.66 }),
    shadedPart(new THREE.IcosahedronGeometry(0.08, 0), STONE_DARK, '#d0cdc2', { x: 0, y: 0.07, z: 0.72 }),
    // shaded bushes + grass tufts + cheerful flowers on top
    shadedPart(new THREE.SphereGeometry(0.13, 5, 4), LEAF_DARK, LEAF, { x: 0.2, y: 0.66, z: -0.1 }),
    shadedPart(new THREE.SphereGeometry(0.11, 5, 4), LEAF_DARK, LEAF, { x: -0.25, y: 0.61, z: 0.05 }),
    part(new THREE.ConeGeometry(0.035, 0.14, 4, 1, true), LEAF, { x: 0.05, y: 0.68, z: 0.1 }),
    part(new THREE.ConeGeometry(0.035, 0.12, 4, 1, true), LEAF, { x: -0.1, y: 0.66, z: -0.2 }),
    part(new THREE.OctahedronGeometry(0.036, 0), FLOWER_YELLOW, { x: -0.14, y: 0.72, z: 0.14 }),
    part(new THREE.OctahedronGeometry(0.032, 0), FLOWER_PINK, { x: 0.22, y: 0.76, z: -0.02 }),
    // toadstool ring
    part(new THREE.CylinderGeometry(0.015, 0.018, 0.06, 4, 1, true), CREAM, { x: 0.4, y: 0.08, z: 0.5 }),
    part(new THREE.SphereGeometry(0.044, 4, 3), MUSHROOM_RED, { x: 0.4, y: 0.12, z: 0.5, sy: 0.6 }),
    part(new THREE.SphereGeometry(0.038, 4, 3), FLOWER_YELLOW, { x: -0.45, y: 0.1, z: 0.45, sy: 0.6 }),
    // banner posts rooted into the mound above the main entrance (banner = accent)
    part(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 4, 1, true), BARK_DARK, { x: 0.24, y: 0.5, z: 0.42 }),
    part(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 4, 1, true), BARK_DARK, { x: -0.24, y: 0.5, z: 0.42 }),
  ]);
  const accent = merge([
    // owner kit: main-arch entrance frame + festive overhead banner + paw sign
    part(new THREE.TorusGeometry(0.23, 0.04, 3, 8, Math.PI), OWNER_WHITE, { y: 0.27, z: 0.64, rx: -0.45 }),
    part(new THREE.BoxGeometry(0.5, 0.12, 0.03), OWNER_WHITE, { y: 0.62, z: 0.42 }),
    part(new THREE.BoxGeometry(0.16, 0.2, 0.05), OWNER_WHITE, { x: 0.38, y: 0.16, z: 0.6, ry: 0.4 }),
  ]);
  return { structure, accent };
}

function rabbitBurrowHabitat(v) {
  const structure = merge([
    // soft wide shaded hill + sunlit clover-green crown
    shadedPart(new THREE.SphereGeometry(0.66, 7, 5), EARTH_DARK, v.habitat, { y: 0.02, sx: 1.2, sy: 0.92, sz: 1.1 }),
    shadedPart(new THREE.SphereGeometry(0.48, 6, 4), LEAF_DARK, '#9cd97d', { y: 0.36, sx: 1.18, sy: 0.6, sz: 1.08 }),
    // three entrance holes with raised rims
    part(new THREE.CircleGeometry(0.15, 10), INK, { y: 0.28, z: 0.66 }),
    part(new THREE.CircleGeometry(0.11, 8), INK, { x: -0.45, y: 0.22, z: 0.6, ry: -0.6 }),
    part(new THREE.TorusGeometry(0.13, 0.03, 3, 6, Math.PI), EARTH_DARK, { x: -0.45, y: 0.22, z: 0.6, ry: -0.6 }),
    part(new THREE.CircleGeometry(0.1, 8), INK, { x: 0.47, y: 0.21, z: 0.6, ry: 0.6 }),
    part(new THREE.TorusGeometry(0.12, 0.03, 3, 6, Math.PI), EARTH_DARK, { x: 0.47, y: 0.21, z: 0.6, ry: 0.6 }),
    // spoil mound beside the main hole
    part(new THREE.SphereGeometry(0.1, 4, 3), EARTH_DARK, { x: 0.25, y: 0.08, z: 0.6, sy: 0.6 }),
    // garden terrace on the hilltop flank: lush carrot patch + round cabbage
    shadedPart(new THREE.CylinderGeometry(0.3, 0.34, 0.07, 5), EARTH_DARK, EARTH, { x: 0.18, y: 0.6, z: 0.18 }),
    part(new THREE.ConeGeometry(0.042, 0.19, 4, 1, true), v.detail, { x: 0.12, y: 0.72, z: 0.14, rx: Math.PI }),
    part(new THREE.ConeGeometry(0.028, 0.09, 4, 1, true), LEAF, { x: 0.12, y: 0.85, z: 0.14 }),
    part(new THREE.ConeGeometry(0.042, 0.19, 4, 1, true), v.detail, { x: 0.26, y: 0.72, z: 0.24, rx: Math.PI }),
    part(new THREE.ConeGeometry(0.028, 0.09, 4, 1, true), LEAF, { x: 0.26, y: 0.85, z: 0.24 }),
    part(new THREE.ConeGeometry(0.038, 0.17, 4, 1, true), v.detail, { x: 0.05, y: 0.71, z: 0.26, rx: Math.PI }),
    part(new THREE.ConeGeometry(0.025, 0.08, 4, 1, true), LEAF_DARK, { x: 0.05, y: 0.83, z: 0.26 }),
    shadedPart(new THREE.SphereGeometry(0.09, 4, 3), LEAF_DARK, '#9cd97d', { x: 0.22, y: 0.68, z: 0.33 }),
    // front fence with gate gap + cheerful wildflowers
    ...postRing(6, 0.75, new THREE.BoxGeometry(0.04, 0.18, 0.04), BARK, 0.11, 0.35),
    railArc(0.75, 0.02, 2.0, 0.17, BARK),
    part(new THREE.OctahedronGeometry(0.045, 0), FLOWER_PINK, { x: -0.55, y: 0.17, z: 0.4 }),
    part(new THREE.OctahedronGeometry(0.04, 0), FLOWER_YELLOW, { x: -0.35, y: 0.62, z: 0.2 }),
    part(new THREE.OctahedronGeometry(0.038, 0), '#ffffff', { x: -0.18, y: 0.69, z: -0.15 }),
    part(new THREE.OctahedronGeometry(0.036, 0), FLOWER_PINK, { x: 0.38, y: 0.18, z: 0.48 }),
    // burrow sign post planted at the hill edge (board is owner accent)
    part(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 4, 1, true), BARK_DARK, { x: -0.55, y: 0.24, z: 0.45 }),
  ]);
  const accent = merge([
    // owner kit: main-hole entrance frame + garden gate + burrow sign board
    part(new THREE.TorusGeometry(0.18, 0.035, 3, 8), OWNER_WHITE, { y: 0.28, z: 0.66 }),
    part(new THREE.BoxGeometry(0.2, 0.18, 0.04), OWNER_WHITE, { y: 0.11, z: 0.77 }),
    part(new THREE.BoxGeometry(0.18, 0.12, 0.03), OWNER_WHITE, { x: -0.55, y: 0.42, z: 0.45 }),
  ]);
  return { structure, accent };
}

function owlNestHabitat(v) {
  const structure = merge([
    // shaded ancient hollow oak trunk + gnarled splayed roots
    shadedPart(new THREE.CylinderGeometry(0.22, 0.31, 1.45, 8, 1, true), BARK_DARK, '#be8c5a', { y: 0.72, ry: Math.PI / 8 }),
    part(new THREE.ConeGeometry(0.08, 0.32, 4, 1, true), BARK_DARK, { x: 0.26, y: 0.11, z: 0.08, rz: -0.95 }),
    part(new THREE.ConeGeometry(0.08, 0.32, 4, 1, true), BARK_DARK, { x: -0.25, y: 0.11, z: -0.08, rz: 0.95 }),
    part(new THREE.TorusGeometry(0.22, 0.04, 3, 8), BARK_DARK, { y: 1.45, rx: Math.PI / 2 }),
    part(new THREE.CircleGeometry(0.19, 8), INK, { y: 1.46, rx: -Math.PI / 2 }),
    // round entrance hole + straw nest bowl + adorable peeking baby owlet!
    part(new THREE.CircleGeometry(0.095, 10), INK, { y: 1.0, z: 0.235 }),
    part(new THREE.TorusGeometry(0.112, 0.026, 3, 8), BARK_DARK, { y: 1.0, z: 0.23 }),
    part(new THREE.TorusGeometry(0.068, 0.02, 3, 6), THATCH, { y: 0.95, z: 0.245 }),
    part(new THREE.SphereGeometry(0.045, 4, 3), CREAM, { y: 1.01, z: 0.245 }), // baby owlet head
    part(new THREE.OctahedronGeometry(0.011, 0), INK, { x: 0.018, y: 1.02, z: 0.285 }),
    part(new THREE.OctahedronGeometry(0.011, 0), INK, { x: -0.018, y: 1.02, z: 0.285 }),
    part(new THREE.ConeGeometry(0.011, 0.025, 4, 1, true), v.detail, { y: 1.0, z: 0.292, rx: Math.PI / 2 }),
    // perch branch with twig + second branch
    part(new THREE.CylinderGeometry(0.05, 0.07, 0.7, 5, 1, true), BARK, { x: 0.3, y: 0.85, z: 0.05, rz: -1.35 }),
    part(new THREE.ConeGeometry(0.02, 0.15, 4, 1, true), BARK_DARK, { x: 0.62, y: 0.92, z: 0.05, rz: -1.2 }),
    part(new THREE.CylinderGeometry(0.04, 0.06, 0.5, 5, 1, true), BARK, { x: -0.26, y: 1.3, z: -0.05, rz: 0.9 }),
    // plush shaded layered emerald/sage canopy crown tufts seated on back edge
    shadedPart(new THREE.SphereGeometry(0.26, 5, 4), LEAF_DARK, '#9cd97d', { x: 0.05, y: 1.7, z: -0.18 }),
    shadedPart(new THREE.SphereGeometry(0.19, 4, 3), '#417838', LEAF, { x: 0.28, y: 1.56, z: -0.12 }),
    shadedPart(new THREE.SphereGeometry(0.21, 5, 4), LEAF_DARK, '#aae08b', { x: -0.26, y: 1.62, z: -0.1 }),
    // feather bunch prop on the perch
    part(new THREE.ConeGeometry(0.02, 0.12, 4, 1, true), CREAM, { x: 0.5, y: 0.95, z: 0.08, rz: -0.4 }),
    part(new THREE.ConeGeometry(0.02, 0.1, 4, 1, true), THATCH, { x: 0.54, y: 0.93, z: 0.02, rz: -0.5 }),
  ]);
  const accent = merge([
    // owner kit: round entrance-hole frame + trunk ribbon + hanging lantern
    part(new THREE.TorusGeometry(0.112, 0.016, 3, 8), OWNER_WHITE, { y: 1.0, z: 0.25 }),
    part(new THREE.TorusGeometry(0.28, 0.035, 3, 8), OWNER_WHITE, { y: 0.72, rx: Math.PI / 2 }),
    part(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 4, 1, true), OWNER_WHITE, { x: 0.55, y: 0.82, z: 0.05 }),
    part(new THREE.SphereGeometry(0.05, 4, 3), OWNER_WHITE, { x: 0.55, y: 0.74, z: 0.05 }),
  ]);
  return { structure, accent };
}

// ---------------------------------------------------------------------------
// Upgrade kits (docs/research/fort-upgrade-looks.md). Shared grammar on every
// hut: tier 2 = gold trim band on the platform + a hut-specific "kit2", tier 3
// = gold star on the flag pole + a hut-specific "kit3" on top of kit2. Kits are
// vertex-colored and stay inside the habitat clearance budget (see
// habitatClearanceReport) and below the habitat top + UPGRADE_TOP_MARGIN, so
// cadets never clip them and troop labels keep their place.
// ---------------------------------------------------------------------------
const GOLD = '#f6c94c';
const GOLD_DARK = '#c9962a';
export const UPGRADE_TOP_MARGIN = 0.12;

function starGeometry(outer, inner, depth) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
}

/** Shared tier geometries: `trim` (platform band, fort space) and `star` (pole finial, origin at its base). */
export function createUpgradeSharedGeometries() {
  const trim = merge([
    // gold band resting on the platform's top edge, studded with four gold rivets
    shadedPart(new THREE.TorusGeometry(0.875, 0.035, 4, 32), GOLD_DARK, GOLD, { y: 0.262, rx: Math.PI / 2 }),
    ...[0, 1, 2, 3].map((i) => part(new THREE.OctahedronGeometry(0.055, 0), GOLD, {
      x: Math.sin(i * Math.PI / 2 + Math.PI / 4) * 0.875, y: 0.3, z: Math.cos(i * Math.PI / 2 + Math.PI / 4) * 0.875,
    })),
  ]);
  const star = merge([
    shadedPart(starGeometry(0.075, 0.034, 0.04), GOLD_DARK, GOLD, { y: 0.035 }),
    part(new THREE.SphereGeometry(0.03, 5, 4), GOLD_DARK, { y: 0 }),
  ]);
  for (const geometry of [trim, star]) {
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
  }
  return { trim, star };
}

const gold = (geometry, transform) => shadedPart(geometry, GOLD_DARK, GOLD, transform);
const lantern = (x, y, z) => [
  part(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 4, 1, true), BARK_DARK, { x, y: y + 0.07, z }),
  part(new THREE.OctahedronGeometry(0.045, 0), WINDOW_GLOW, { x, y, z }),
];

const UPGRADE_BUILDERS = {
  treehouse: () => ({
    // tier 2: lookout pod in the canopy + gold top rail on the deck
    tier2: merge([
      shadedPart(new THREE.SphereGeometry(0.15, 6, 4), BARK_DARK, '#c99764', { x: -0.42, y: 1.86, z: 0.25, sy: 0.9 }),
      shadedPart(new THREE.ConeGeometry(0.17, 0.14, 6, 1, true), THATCH_DARK, '#f2d38a', { x: -0.42, y: 2.02, z: 0.25 }),
      gold(new THREE.OctahedronGeometry(0.035, 0), { x: -0.42, y: 2.11, z: 0.25 }),
      part(new THREE.CircleGeometry(0.05, 6), WINDOW_GLOW, { x: -0.42, y: 1.86, z: 0.395 }),
      gold(new THREE.TorusGeometry(0.505, 0.034, 3, 8), { y: 1.3, rx: Math.PI / 2 }),
    ]),
    // tier 3: lantern string under the canopy + gold crown collar at the pole foot
    tier3: merge([
      ...lantern(0.42, 1.62, 0.18), ...lantern(-0.42, 1.62, 0.18), ...lantern(0, 1.66, -0.4),
      gold(new THREE.TorusGeometry(0.1, 0.02, 3, 8), { y: 2.42, rx: Math.PI / 2 }),
      ...[0, 1, 2, 3, 4].map((i) => gold(new THREE.ConeGeometry(0.03, 0.09, 4), {
        x: Math.sin((i / 5) * Math.PI * 2) * 0.1, y: 2.47, z: Math.cos((i / 5) * Math.PI * 2) * 0.1,
      })),
    ]),
  }),
  cottage: () => ({
    // tier 2: front dormer window + gold ridge knob
    tier2: merge([
      shadedPart(new THREE.BoxGeometry(0.26, 0.2, 0.2), '#f0dfbe', CREAM, { y: 0.98, z: 0.5 }),
      shadedPart(new THREE.ConeGeometry(0.2, 0.14, 4, 1, true), THATCH_DARK, '#f2d38a', { y: 1.15, z: 0.5, ry: Math.PI / 4 }),
      part(new THREE.CircleGeometry(0.065, 6), WINDOW_GLOW, { y: 0.98, z: 0.605 }),
      gold(new THREE.SphereGeometry(0.115, 6, 4), { y: 1.52 }),
    ]),
    // tier 3: flower crown on the upper roof + gold welcome arch + chimney band
    tier3: merge([
      ...[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        return part(new THREE.OctahedronGeometry(0.058, 0), [FLOWER_PINK, FLOWER_YELLOW, '#ffffff'][i % 3], {
          x: Math.sin(a) * 0.39, y: 1.22, z: Math.cos(a) * 0.39,
        });
      }).filter((_, i) => i !== 2),
      gold(new THREE.TorusGeometry(0.13, 0.025, 3, 8, Math.PI), { y: 0.2, z: 0.78 }),
      gold(new THREE.TorusGeometry(0.055, 0.015, 3, 8), { x: 0.24, y: 1.43, z: -0.18, rx: Math.PI / 2 }),
    ]),
  }),
  'fox-den': () => ({
    // tier 2: back room with a warm window + stone arch with a gold keystone
    tier2: merge([
      shadedPart(new THREE.SphereGeometry(0.27, 6, 4), EARTH_DARK, LEAF, { x: -0.36, y: 0.3, z: -0.34, sy: 0.75 }),
      part(new THREE.CircleGeometry(0.05, 6), WINDOW_GLOW, { x: -0.5, y: 0.34, z: -0.2, ry: -0.8 }),
      shadedPart(new THREE.TorusGeometry(0.27, 0.05, 3, 8, Math.PI), STONE_DARK, STONE, { y: 0.27, z: 0.64, rx: -0.45 }),
      gold(new THREE.BoxGeometry(0.08, 0.09, 0.05), { y: 0.51, z: 0.6, rx: -0.45 }),
    ]),
    // tier 3: golden archway over the banner + lanterns on the entrance stones
    tier3: merge([
      gold(new THREE.TorusGeometry(0.26, 0.022, 3, 10, Math.PI), { y: 0.7, z: 0.42, sy: 0.45 }),
      gold(new THREE.SphereGeometry(0.035, 5, 4), { x: 0.24, y: 0.71, z: 0.42 }),
      gold(new THREE.SphereGeometry(0.035, 5, 4), { x: -0.24, y: 0.71, z: 0.42 }),
      part(new THREE.OctahedronGeometry(0.045, 0), WINDOW_GLOW, { x: 0.22, y: 0.2, z: 0.66 }),
      part(new THREE.OctahedronGeometry(0.045, 0), WINDOW_GLOW, { x: -0.22, y: 0.18, z: 0.66 }),
    ]),
  }),
  'rabbit-burrow': (v) => ({
    // tier 2: thatch hood over the main hole + a golden carrot in the garden
    tier2: merge([
      shadedPart(new THREE.ConeGeometry(0.2, 0.1, 6, 1, true, -Math.PI / 2, Math.PI), THATCH_DARK, '#f2d38a', { y: 0.47, z: 0.62, rx: 0.35 }),
      gold(new THREE.ConeGeometry(0.068, 0.26, 6, 1, true), { x: 0.3, y: 0.75, z: 0.06, rx: Math.PI }),
      part(new THREE.ConeGeometry(0.045, 0.12, 5, 1, true), LEAF, { x: 0.3, y: 0.93, z: 0.06 }),
    ]),
    // tier 3: gold rims on the side holes + two sunflowers
    tier3: merge([
      gold(new THREE.TorusGeometry(0.14, 0.03, 3, 8), { x: -0.45, y: 0.22, z: 0.6, ry: -0.6 }),
      gold(new THREE.TorusGeometry(0.14, 0.03, 3, 8), { x: 0.47, y: 0.21, z: 0.6, ry: 0.6 }),
      ...[[-0.05, 0.62, -0.05], [0.42, 0.4, -0.2]].flatMap(([x, y, z]) => [
        part(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 4, 1, true), LEAF_DARK, { x, y: y + 0.13, z }),
        part(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), FLOWER_YELLOW, { x, y: y + 0.28, z, rx: -0.6 }),
        part(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 6), v.furDark || GOLD_DARK, { x, y: y + 0.283, z: z + 0.004, rx: -0.6 }),
      ]),
    ]),
  }),
  'owl-nest': () => ({
    // tier 2: wooden landing ledge + gold ring around the hole
    tier2: merge([
      part(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 8, 1, false, -Math.PI / 2, Math.PI), BARK, { y: 0.86, z: 0.24 }),
      part(new THREE.TorusGeometry(0.14, 0.015, 3, 8, Math.PI), BARK_DARK, { y: 0.86, z: 0.24, rx: Math.PI / 2, rz: Math.PI / 2 - Math.PI / 2 }),
      gold(new THREE.TorusGeometry(0.135, 0.02, 3, 10), { y: 1.0, z: 0.24 }),
    ]),
    // tier 3: crescent moon charm + two star sparkles + gold broken-top rim
    tier3: merge([
      part(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 4, 1, true), BARK_DARK, { x: -0.42, y: 1.31, z: 0 }),
      gold(new THREE.TorusGeometry(0.07, 0.025, 3, 10, 4.2), { x: -0.42, y: 1.2, z: 0, rz: 1.0 }),
      gold(starGeometry(0.045, 0.02, 0.02), { x: 0.22, y: 1.7, z: 0.22 }),
      gold(starGeometry(0.045, 0.02, 0.02), { x: -0.2, y: 1.76, z: 0.2 }),
      gold(new THREE.TorusGeometry(0.23, 0.05, 3, 10), { y: 1.45, rx: Math.PI / 2 }),
    ]),
  }),
};

/**
 * Hut-specific upgrade kits for one variant: { tier2, tier3 } vertex-colored
 * geometries in habitat space (origin at the platform centre, facing +Z).
 */
export function createHabitatUpgradeGeometries(ref) {
  const variant = requireVariant(ref);
  const builder = UPGRADE_BUILDERS[variant.id];
  if (!builder) throw new Error(`animal-variants: no upgrade kit for "${variant.id}"`);
  const kits = builder(variant.colors);
  for (const geometry of [kits.tier2, kits.tier3]) {
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
  }
  return kits;
}

const HABITAT_BUILDERS = {
  treehouse: treehouseHabitat,
  cottage: cottageHabitat,
  'fox-den': foxDenHabitat,
  'rabbit-burrow': rabbitBurrowHabitat,
  'owl-nest': owlNestHabitat,
};

// ---------------------------------------------------------------------------
// Public factories
// ---------------------------------------------------------------------------

function requireVariant(ref) {
  const variant = resolveVariant(ref);
  if (!variant) throw new Error(`animal-variants: unknown variant "${ref}"`);
  return variant;
}

/**
 * Merged low-poly cadet geometries for one variant, ready for InstancedMesh.
 * Returns { body, accent }: `body` is vertex-colored (fur/cream/ink), `accent`
 * is painted white so a per-instance owner color tints scarf + headwear.
 * Origin at the feet, facing +Z, scaled by CADET_SCALE. Bounding volumes computed.
 */
export function createCadetGeometries(ref) {
  const variant = requireVariant(ref);
  const { body, accent } = CADET_BUILDERS[variant.id](variant.colors);
  for (const geometry of [body, accent]) {
    geometry.scale(CADET_SCALE, CADET_SCALE, CADET_SCALE);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
  }
  return { body, accent };
}

/**
 * FULL habitat architecture for one variant, ready for InstancedMesh.
 * Returns { structure, accent }: `structure` is vertex-colored nature material,
 * `accent` is painted white for per-instance owner color (the owner kit).
 * Origin at base center (sits on the fort platform), facing +Z. Both geometries
 * get bounding volumes computed; structure.boundingBox.max.y is the height
 * FortBatch uses to anchor flag pole, flag and troop label above the building.
 */
export function createHabitatGeometries(ref) {
  const variant = requireVariant(ref);
  const { structure, accent } = HABITAT_BUILDERS[variant.id](variant.colors);
  for (const geometry of [structure, accent]) {
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
  }
  return { structure, accent };
}

/** Structure geometry alone (compat wrapper around createHabitatGeometries). */
export function createHabitatGeometry(ref) {
  return createHabitatGeometries(ref).structure;
}

/** Shared matte cadet materials — create once per batch, reuse for all variants. */
export function createCadetMaterials() {
  return {
    body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }),
    accent: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }),
  };
}

/** Shared matte habitat materials: vertex-colored structure + white accent. */
export function createHabitatMaterials() {
  return {
    structure: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }),
    accent: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }),
  };
}

/** Compat alias: the structure material alone. */
export function createHabitatMaterial() {
  return createHabitatMaterials().structure;
}

// ---------------------------------------------------------------------------
// Clearance metadata interface (explicit contract with cadet-spatial.js)
// ---------------------------------------------------------------------------
// cadet-spatial.js owns the clipping fix and the canonical spatial constants
// (HABITAT_RADIUS_BUDGET / FORT_MAX_PULSE). The wiring lives on the CadetBatch
// side (owned by the clipping agent):
// CadetBatch.ensureClearanceSources() builds createHabitatGeometries() for all
// five variants, derives height-banded circles with deriveHabitatBands() and
// installs them via configureClearanceSources({ habitatCirclesFor, topYFor }).
// cadet-spatial.js stays pure (zero project imports, so importing
// FORT_MAX_PULSE here creates no cycle). Until that wiring runs, cadet-spatial
// falls back to a conservative centered circle (r = budget * max pulse, full
// height range) that already covers every habitat built here — both paths are
// verified in tests/fort-habitats.test.js. registerHabitatCircles(variantId,
// circles) remains available for explicit per-variant overrides.

let clearanceReportCache = null;

/**
 * Measure every habitat architecture once and return the frozen clearance
 * report: per variant { index, id, pair, rawRadius, topY, maxScale,
 * placedRadius }. rawRadius is the max horizontal vertex radius over
 * structure+accent; placedRadius = rawRadius * FORT_MAX_PULSE must stay
 * inside FORT_CLEARANCE_RADIUS (1.02, cadet-spatial.js) so the cadet clearance
 * guarantee keeps covering every habitat at the maximum capture pulse.
 * Geometries are measured and disposed; the frozen report is cached. This is
 * the explicit metadata interface for cross-agent review; the derived-circle
 * path consumes createHabitatGeometries() directly (see above).
 */
export function habitatClearanceReport() {
  if (clearanceReportCache) return clearanceReportCache;
  const report = ANIMAL_VARIANTS.map((variant, index) => {
    const { structure, accent } = createHabitatGeometries(variant.id);
    let rawRadius = 0;
    for (const geometry of [structure, accent]) {
      const array = geometry.attributes.position.array;
      for (let i = 0; i < array.length; i += 3) {
        const radius = Math.hypot(array[i], array[i + 2]);
        if (radius > rawRadius) rawRadius = radius;
      }
    }
    const entry = Object.freeze({
      index,
      id: variant.id,
      pair: variant.pair,
      rawRadius,
      topY: structure.boundingBox.max.y,
      maxScale: FORT_MAX_PULSE,
      placedRadius: rawRadius * FORT_MAX_PULSE,
    });
    structure.dispose();
    accent.dispose();
    return entry;
  });
  clearanceReportCache = Object.freeze(report);
  return clearanceReportCache;
}
