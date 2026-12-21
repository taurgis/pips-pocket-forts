// Pip's Pocket Forts — biome world geometry: shared helpers + replacement terrain.
// Implements the terrain languages of the seven landmark-driven worlds in
// docs/research/island-design-directions.md (Rootstack Reach, Dune Step Mesa,
// Circuit Stack, Crescent Tide, Echo Geode, Basalt Kettle, Firefly Constellation).
// Feature systems live in biome-features.js (imports these helpers — one direction,
// no circular imports).
//
// Contract with BoardScene:
//   - createTerrain(style, ctx) returns a THREE.Group replacing the legacy island for
//     non-'island' styles. The play surface stays FLAT at y ≈ 0.13 across the whole
//     play area (towers/paths/cadets are simulation-anchored); all relief lives on the
//     rim, underside, landmark or background. Old default scenery is REPLACED, not
//     stacked (net world-layer budgets: island-design-directions.md §1.4).
//   - ctx: { random, level, biome, worldWidth, worldDepth, positions, preset }.
//
// Determinism: no Math.random, no wall-clock reads — everything derives from ctx.random.
// Cosmetic only: nothing here touches simulation state or the positions map.
// Matte rule: roughness ~1, metalness 0; emissive only as flat opaque accents with
// shared materials (no per-prop lights, refraction or environment reflections).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createTerrainSurfaceTexture, createIslandSideTexture } from '../textures.js';

// --- small helpers (exported for biome-features.js and BoardScene props) ------

export function transformed(geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) geometry.rotateX(rx);
  if (ry) geometry.rotateY(ry);
  if (rz) geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

function translated(geometry, x, y, z) {
  geometry.translate(x, y, z);
  return geometry;
}

/** Attach a uniform vertex-color attribute so merged parts keep their colors. */
export function paint(geometry, color, { ao = true } = {}) {
  const c = new THREE.Color(color);
  const position = geometry.attributes.position;
  const count = position.count;
  const array = new Float32Array(count * 3);
  // Baked vertex AO ("soft toy" look): the lower part of every prop is tinted
  // toward a cool shade so objects sit on the ground instead of floating on it.
  // Flat parts (ground patches) are left untouched. Free at runtime.
  let minY = Infinity;
  let maxY = -Infinity;
  if (ao) {
    for (let i = 0; i < count; i++) {
      const y = position.getY(i);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const height = maxY - minY;
  const shaded = ao && height > 0.06;
  for (let i = 0; i < count; i++) {
    let k = 1;
    if (shaded) {
      const t = Math.min(1, Math.max(0, (position.getY(i) - minY) / (height * 0.6)));
      k = 0.66 + 0.34 * t * t * (3 - 2 * t);
    }
    array[i * 3] = c.r * k * (k < 1 ? 0.96 + 0.04 * k : 1);
    array[i * 3 + 1] = c.g * k;
    array[i * 3 + 2] = c.b * Math.min(1, k * 1.06);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(array, 3));
  return geometry;
}

/**
 * Paint every part, then merge into ONE vertex-colored geometry (1 draw call).
 * Normalizes indexed/non-indexed parts first — mergeGeometries refuses mixed
 * inputs (e.g. Icosahedron is non-indexed, Torus is indexed) and returns null.
 */
export function mergeColored(parts) {
  const normalized = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  const merged = mergeGeometries(normalized, false);
  for (const part of parts) part.dispose();
  for (const part of normalized) if (!parts.includes(part)) part.dispose();
  return merged;
}

export function vertexMaterial(extra = {}) {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...extra });
}

export function basicMaterial(color, extra = {}) {
  return new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra });
}

/** One mesh from [[geometry, color], ...] parts — merged vertex-colored (1 draw call). */
export function coloredMesh(parts, extra = {}) {
  return new THREE.Mesh(
    mergeColored(parts.map(([geometry, color]) => paint(geometry, color))),
    vertexMaterial(extra),
  );
}

/** Deterministic point on the back arc (behind the island from the default camera). */
export function arcPoint(index, count, radius, spread = 0.9) {
  const angle = Math.PI * (0.55 + spread * (count <= 1 ? 0.5 : index / (count - 1)));
  return { x: Math.sin(angle) * radius, z: Math.cos(angle) * radius, angle };
}

/** Deterministic point on the rim ring just OUTSIDE the flat play area. */
function rimPoint(random, worldWidth, worldDepth, inset = 0.55) {
  const side = Math.floor(random() * 4);
  const hx = worldWidth / 2 + inset;
  const hz = worldDepth / 2 + inset;
  const t = random() * 2 - 1;
  if (side === 0) return { x: t * hx, z: -hz };
  if (side === 1) return { x: t * hx, z: hz };
  if (side === 2) return { x: -hx, z: t * hz };
  return { x: hx, z: t * hz };
}

/**
 * Rim point for a feature builder: on the procedural island (ctx.island) it is a seeded
 * point `1.125 - inset` inside the coast, clear of the flat play corridor; without an
 * island it falls back to the legacy rectangular rim ring.
 */
export function rimPointFor(ctx, inset = 0.55) {
  if (ctx.island) return ctx.island.rimPoint(ctx.random, Math.max(0.25, 1.125 - inset));
  return rimPoint(ctx.random, ctx.worldWidth, ctx.worldDepth, inset);
}

/** Default clearances for ground dressing (world units). */
export const DRESSING_CLEAR = Object.freeze({ inset: 0.4, road: 0.75, fort: 1.45, river: 0.75 });

/** True when (x, z) is on the island and clear of the play corridor (no island → true). */
export function dressingClear(island, x, z, clear = DRESSING_CLEAR) {
  if (!island) return true;
  if (island.inset(x, z) < clear.inset) return false;
  const mask = island.mask;
  if (mask && (mask.roadDistance(x, z) < clear.road || mask.fortDistance(x, z) < clear.fort)) return false;
  if (island.riverDistance && island.riverDistance(x, z) < clear.river) return false;
  return true;
}

/** Pull (x, z) inward toward island.center if it lies outside the coast. */
function ensureOnIsland(island, x, z) {
  if (!island || island.contains(x, z)) return { x, z };
  const { x: cx, z: cz } = island.center;
  for (let i = 1; i <= 20; i++) {
    const t = i / 20;
    const px = x + (cx - x) * t;
    const pz = z + (cz - z) * t;
    if (island.contains(px, pz)) return { x: px, z: pz };
  }
  return { x: cx, z: cz };
}

/**
 * First lateral offset (from `candidates`) at which a landmark side piece of footprint
 * radius `r` at (x0 + dx·off, z0 + dz·off) stays on land and off the play corridor;
 * null when none fits (the piece is then left out). No island → first candidate.
 */
export function clearOffset(island, x0, z0, dx, dz, candidates, r = 0.4) {
  if (!island) return candidates[0];
  const clear = { inset: 0.35, road: 0.55 + r, fort: 1.0 + r, river: 0.4 + r };
  for (const off of candidates) {
    if (dressingClear(island, x0 + dx * off, z0 + dz * off, clear)) return off;
  }
  return null;
}

/**
 * Coast anchor for a big landmark of footprint radius `r`: steps inland and, if it must,
 * shrinks the landmark until the whole footprint disc is on the island and off the play
 * corridor (visual audit 2026-12: pads and pyramids hung over narrow coast lobes).
 * Returns { x, z, scale }; the best effort (smallest, deepest) when nothing fits.
 */
export function fitLandmark(island, dir, inside, r) {
  const clear = { inset: 0.05, road: 0.45, fort: 1.0, river: 0.45 };
  const fits = (p, radius) => {
    if (!dressingClear(island, p.x, p.z, clear)) return false;
    for (let k = 0; k < 12; k++) {
      const th = (k / 12) * Math.PI * 2;
      if (!dressingClear(island, p.x + Math.cos(th) * radius, p.z + Math.sin(th) * radius, clear)) return false;
    }
    return true;
  };
  const dirs = dir === 'back' ? ['back', 'backLeft', 'backRight', 'left', 'right'] : [dir];
  for (const scale of [1, 0.85, 0.7, 0.55]) {
    for (const d of dirs) {
      for (const extra of [0, 0.4, 0.8, 1.2]) {
        const a = island.anchor(d, inside + extra);
        if (a && fits(a, r * scale)) return { x: a.x, z: a.z, scale };
      }
    }
  }
  const a = island.anchor(dir, inside + 0.4);
  return { x: a.x, z: a.z, scale: 0.55 };
}

/** Scale an instanced count by quality tier without exceeding capacity. */
export function tierCount(capacity, preset, basis = 'decorations', min = 0) {
  const total = basis === 'clouds' ? preset.clouds * 4 : preset.decorations;
  const full = basis === 'clouds' ? 28 : 30;
  return Math.max(min, Math.min(capacity, Math.round((capacity * total) / full)));
}

const TIER_RANK = { low: 0, medium: 1, high: 2 };

/** Lowest tier rank at which a feature stays visible (draw-call budget lever). */
export function tierRank(tier) {
  return TIER_RANK[tier] ?? 0;
}

// --- terrain shape helpers ----------------------------------------------------

export function roundedRectShape(width, depth, radius) {
  const x = -width / 2;
  const y = -depth / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + depth - radius);
  shape.quadraticCurveTo(x + width, y + depth, x + width - radius, y + depth);
  shape.lineTo(x + radius, y + depth);
  shape.quadraticCurveTo(x, y + depth, x, y + depth - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

/**
 * Rounded rectangle whose FRONT edge is a concave arc (a crescent bite).
 * biteDepth stays below the rim margin so the flat play rectangle stays covered.
 */
function crescentShape(width, depth, radius, biteDepth) {
  const w = width / 2;
  const d = depth / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-w + radius, d);
  shape.lineTo(-w, d - radius);
  shape.lineTo(-w, -d + radius);
  shape.quadraticCurveTo(-w, -d, -w + radius, -d);
  shape.lineTo(w - radius, -d);
  shape.quadraticCurveTo(w, -d, w, -d + radius);
  shape.lineTo(w, d - radius);
  shape.quadraticCurveTo(w, d, w - radius, d);
  // Concave front edge: dips inward (toward -z) by ~biteDepth at the center.
  shape.quadraticCurveTo(0, d - biteDepth * 2, -w + radius, d);
  return shape;
}

export function extrudedSlab(shape, height, bevel = 0.18) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height, steps: 1, bevelEnabled: true, bevelSegments: 2,
    bevelSize: bevel, bevelThickness: bevel, curveSegments: 8,
  });
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

function flatTopShape(shape, y, color, roughness = 1, map = null) {
  const geometry = new THREE.ShapeGeometry(shape, 8);
  geometry.rotateX(-Math.PI / 2);
  const params = { color, roughness, metalness: 0 };
  if (map) params.map = map;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(params));
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

function flatTop(width, depth, radius, y, color, roughness = 1, map = null) {
  return flatTopShape(roundedRectShape(width, depth, radius), y, color, roughness, map);
}

// --- replacement terrain languages ------------------------------------------

/**
 * Replacement terrain for non-'island' styles. Returns a group; the flat play
 * surface is always at y = 0.13 (legacy grass height) so gameplay anchoring is
 * untouched. 'island' is handled by BoardScene's legacy path (meadow parity).
 */
export function createTerrain(style, ctx) {
  const { biome, worldWidth, worldDepth, random, island } = ctx;
  const group = new THREE.Group();
  group.name = `Terrain: ${style}`;
  const width = worldWidth + 2.25;
  const depth = worldDepth + 2.25;
  const terrain = biome.terrain || {};
  let topMap;
  let sideMap;
  const getTopMap = () => {
    if (topMap === undefined) topMap = createTerrainSurfaceTexture(biome);
    return topMap;
  };
  const getSideMap = () => {
    if (sideMap === undefined) sideMap = createIslandSideTexture(biome);
    return sideMap;
  };
  const sideMatParams = (baseColor, extra = {}) => {
    const p = { color: baseColor, roughness: 1, metalness: 0, ...extra };
    const map = getSideMap();
    if (map) p.map = map;
    return new THREE.MeshStandardMaterial(p);
  };
  const addFallbackSlab = ({
    shape,
    height,
    bevel,
    baseColor,
    materialExtra,
    castShadow = true,
    tops,
  }) => {
    const base = new THREE.Mesh(
      extrudedSlab(shape, height, bevel),
      sideMatParams(baseColor, materialExtra),
    );
    base.position.y = -0.12;
    base.castShadow = castShadow;
    base.receiveShadow = true;
    group.add(base, ...tops);
  };
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  if (style === 'forest') {
    // Rootstack Reach floor: soil base, moss top, chunky root-flare skirt on the rim.
    if (!island) {
      addFallbackSlab({
        shape: roundedRectShape(width, depth, 1.75),
        height: 1.5,
        baseColor: terrain.base || biome.earth,
        castShadow: true,
        tops: [flatTop(width - 0.34, depth - 0.34, 1.62, 0.13, terrain.top || biome.grass, 1, getTopMap())],
      });
    }
    const flare = new THREE.InstancedMesh(
      new THREE.ConeGeometry(0.3, 1.0, 6),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true }),
      16,
    );
    for (let i = 0; i < 16; i++) {
      const p = rimPointFor(ctx, 0.75);
      const s = 0.7 + random() * 0.6;
      dummy.position.set(p.x, island ? island.heightAt(p.x, p.z) - 0.03 : 0.1, p.z);
      dummy.rotation.set(Math.PI * 0.85, random() * Math.PI * 2, 0); // flare outward over the rim
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      flare.setMatrixAt(i, dummy.matrix);
      flare.setColorAt(i, color.set(i % 2 === 0 ? '#5a4632' : '#6b5440'));
    }
    flare.castShadow = true;
    group.add(flare);
    // Ancient moss-covered standing-stone arch framing the back forest rim.
    const archParts = [
      [new THREE.BoxGeometry(0.45, 1.45, 0.45).translate(-0.75, 0.72, 0), '#7a8078'],
      [new THREE.BoxGeometry(0.45, 1.45, 0.45).translate(0.75, 0.72, 0), '#6d736c'],
      [new THREE.BoxGeometry(2.1, 0.36, 0.56).translate(0, 1.56, 0), '#828a80'],
      [new THREE.BoxGeometry(1.9, 0.12, 0.58).translate(0, 1.78, 0), '#58895c'],
    ];
    const arch = coloredMesh(archParts, { flatShading: true });
    const rawArchSpot = island ? island.anchor('back', 1.3) : { x: 0, z: -depth / 2 + 0.55 };
    const archSpot = ensureOnIsland(island, rawArchSpot.x, rawArchSpot.z);
    arch.position.set(archSpot.x, island ? island.heightAt(archSpot.x, archSpot.z) - 0.01 : 0.12, archSpot.z);
    arch.castShadow = true;
    group.add(arch);
    return group;
  }

  if (style === 'desert') {
    // Dune Step Mesa floor: stratified base + flat sand + two asymmetric dune ridges.
    if (!island) {
      const strata = [terrain.baseAlt || biome.rock, terrain.base || biome.earth, '#d9a05b'];
      const slabs = [];
      for (let i = 0; i < 3; i++) {
        const inset = i * 0.35;
        slabs.push(paint(translated(extrudedSlab(roundedRectShape(width - inset, depth - inset, 1.75 - i * 0.2), 0.55, 0.12), 0, -1.35 + i * 0.55, 0), strata[i]));
      }
      const base = new THREE.Mesh(mergeColored(slabs), vertexMaterial({ flatShading: true }));
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);
      group.add(flatTop(width - 0.9, depth - 0.9, 1.4, 0.13, terrain.top || biome.grass, 1, getTopMap()));
    }
    // Two asymmetric dune ridges framing the board (long windward, short lee slope).
    if (!island) {
    const duneA = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 7), new THREE.MeshStandardMaterial({ color: '#e8c07a', roughness: 1, metalness: 0, flatShading: true }));
    duneA.position.set(-worldWidth * 0.46, -0.2, worldDepth * 0.12);
    duneA.scale.set(2.8, 0.9, 1.6);
    const duneB = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 7), new THREE.MeshStandardMaterial({ color: '#f0d09a', roughness: 1, metalness: 0, flatShading: true }));
    duneB.position.set(worldWidth * 0.47, -0.25, -worldDepth * 0.18);
    duneB.scale.set(2.3, 0.75, 1.4);
    group.add(duneA, duneB);
    }
    // Broad wind-ripple strips on the sand (rim only).
    const ripples = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.02, 0.05),
      new THREE.MeshStandardMaterial({ color: terrain.topAlt || biome.grassLight, roughness: 1, metalness: 0 }),
      14,
    );
    let rippleCount = 0;
    for (let i = 0; i < 14; i++) {
      const p = rimPointFor(ctx, 0.2 + random() * 0.6);
      const yaw = random() * Math.PI;
      const len = 0.8 + random() * 1.4;
      // Audit 2026-12: a long strip near the coast could stick out over the lip or onto a fort.
      if (island) {
        const hx = Math.cos(yaw) * len * 0.5;
        const hz = -Math.sin(yaw) * len * 0.5;
        const clear = { inset: 0.15, road: 0.45, fort: 1.05, river: 0.5 };
        if (!dressingClear(island, p.x + hx, p.z + hz, clear)
          || !dressingClear(island, p.x - hx, p.z - hz, clear)) continue;
      }
      dummy.position.set(p.x, island ? island.heightAt(p.x, p.z) + 0.015 : 0.145, p.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(len, 1, 1);
      dummy.updateMatrix();
      ripples.setMatrixAt(rippleCount++, dummy.matrix);
    }
    ripples.count = rippleCount;
    group.add(ripples);
    // Ancient Antiquity landmarks: two sandstone pyramids + a golden-capped obelisk outside play area.
    const antiquity = coloredMesh([
      [new THREE.ConeGeometry(1.05, 1.75, 4).rotateY(Math.PI / 4).translate(-1.35, 0.87, 0), '#dfba74'],
      [new THREE.ConeGeometry(0.68, 1.15, 4).rotateY(Math.PI / 4).translate(0.05, 0.57, 0.25), '#c99f57'],
      [new THREE.CylinderGeometry(0.11, 0.19, 1.5, 4).rotateY(Math.PI / 4).translate(1.3, 0.75, -0.05), '#e8cb8e'],
      [new THREE.ConeGeometry(0.14, 0.28, 4).rotateY(Math.PI / 4).translate(1.3, 1.62, -0.05), '#ffd35c'],
    ], { flatShading: true });
    const rawAntSpot = island ? fitLandmark(island, 'back', 1.8, 2.45) : { x: 0, z: -depth / 2 + 0.7, scale: 1 };
    const antPos = ensureOnIsland(island, rawAntSpot.x, rawAntSpot.z);
    antiquity.position.set(antPos.x, island ? island.heightAt(antPos.x, antPos.z) - 0.01 : 0.12, antPos.z);
    antiquity.scale.setScalar(rawAntSpot.scale);
    antiquity.castShadow = true;
    group.add(antiquity);
    return group;
  }

  if (style === 'tech') {
    // Circuit Stack deck: powder-coated cream/lavender module pads, navy foundation,
    // navy rim strips and a cream cross-route inlay. Flat play surface at y = 0.13.
    if (!island) {
    const foundation = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.6, 1.1, depth - 0.6),
      new THREE.MeshStandardMaterial({ color: terrain.base || '#3a2f6e', roughness: 0.9, metalness: 0 }),
    );
    foundation.position.y = -0.62;
    group.add(foundation);
    const cols = 6;
    const rows = 5;
    const gap = 0.08;
    const tileW = (width - 0.4 - gap * (cols - 1)) / cols;
    const tileD = (depth - 0.4 - gap * (rows - 1)) / rows;
    const deck = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.18, 1),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0 }),
      cols * rows,
    );
    let index = 0;
    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        dummy.position.set(
          -width / 2 + 0.2 + tileW / 2 + cx * (tileW + gap),
          0.04,
          -depth / 2 + 0.2 + tileD / 2 + cz * (tileD + gap),
        );
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(tileW, 1, tileD);
        dummy.updateMatrix();
        deck.setMatrixAt(index, dummy.matrix);
        deck.setColorAt(index, color.set((cx + cz) % 2 === 0 ? (terrain.top || '#e8e0f0') : (terrain.topAlt || '#f4eef8')));
        index += 1;
      }
    }
    deck.receiveShadow = true;
    group.add(deck);
    // Navy rim strips around the deck edge.
    const rim = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.06, 0.1),
      new THREE.MeshStandardMaterial({ color: '#1c2b4a', roughness: 0.9, metalness: 0 }),
      12,
    );
    let s = 0;
    for (let i = 0; i < 4; i++) {
      for (const side of [-1, 1]) {
        dummy.position.set(side * (width / 2 - 0.25), 0.14, -depth / 2 + 0.5 + i * ((depth - 1) / 3));
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.set((depth - 1) / 3 - 0.15, 1, 1);
        dummy.updateMatrix();
        rim.setMatrixAt(s, dummy.matrix);
        dummy.position.set(-width / 2 + 0.5 + i * ((width - 1) / 3), 0.14, side * (depth / 2 - 0.25));
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set((width - 1) / 3 - 0.15, 1, 1);
        dummy.updateMatrix();
        rim.setMatrixAt(s + 1, dummy.matrix);
        s += 2;
      }
    }
    group.add(rim);
    // Futuristic alloy cross-route inlay with subtle cyan energy trace.
    group.add(coloredMesh([
      [new THREE.BoxGeometry(width - 1.2, 0.03, 0.42).translate(0, 0.142, 0), '#7b94bd'],
      [new THREE.BoxGeometry(0.42, 0.03, depth - 1.2).translate(0, 0.142, 0), '#7b94bd'],
      [new THREE.BoxGeometry(width - 1.4, 0.035, 0.08).translate(0, 0.145, 0), '#38e8d8'],
      [new THREE.BoxGeometry(0.08, 0.035, depth - 1.4).translate(0, 0.145, 0), '#38e8d8'],
    ]));
    }
    // Twin corner futuristic beacon pylons framing the back edge of the deck.
    for (const side of [-1, 1]) {
      const pylon = coloredMesh([
        [new THREE.CylinderGeometry(0.12, 0.26, 2.0, 6).translate(0, 1.0, 0), '#c8d6ef'],
        [new THREE.TorusGeometry(0.24, 0.045, 6, 12).rotateX(Math.PI / 2).translate(0, 1.55, 0), '#38e8d8'],
        [new THREE.OctahedronGeometry(0.17, 0).translate(0, 2.15, 0), '#f6c94c'],
      ], { flatShading: true });
      const pylonSpot = island ? island.anchor('back', 1.5) : { x: 0, z: -depth / 2 + 0.55 };
      // Audit 2026-12: a fixed ±2.6 offset could plant a pylon on a fort (levels 174/198).
      const off = clearOffset(island, pylonSpot.x, pylonSpot.z, side, 0, [2.6, 3.2, 2.0, 1.5], 0.3);
      if (off === null) { pylon.geometry.dispose(); pylon.material.dispose(); continue; }
      const rawPylonX = island ? pylonSpot.x + side * off : side * (width / 2 - 0.55);
      const pylonPos = ensureOnIsland(island, rawPylonX, pylonSpot.z);
      pylon.position.set(pylonPos.x, island ? island.heightAt(pylonPos.x, pylonPos.z) - 0.01 : 0.12, pylonPos.z);
      pylon.castShadow = true;
      group.add(pylon);
    }
    return group;
  }

  if (style === 'volcano') {
    // Basalt Kettle: flat front terrace + broad rounded cinder cone with bowl crater at back.
    if (!island) {
      addFallbackSlab({
        shape: roundedRectShape(width, depth, 1.75),
        height: 1.4,
        bevel: 0.2,
        baseColor: terrain.base || biome.earth,
        materialExtra: { flatShading: true },
        castShadow: true,
        tops: [flatTop(width - 0.34, depth - 0.34, 1.62, 0.13, terrain.top || biome.grass, 1, getTopMap())],
      });
    }
    const rawVolcanoSpot = island ? island.anchor('back', 1.6) : { x: 0, z: -depth / 2 + 1.1 };
    const volcanoSpot = ensureOnIsland(island, rawVolcanoSpot.x, rawVolcanoSpot.z);
    const cone = coloredMesh([
      [new THREE.CylinderGeometry(0.55, 1.9, 2.0, 14).translate(0, 1.0, 0), '#4a2c2a'],
      [new THREE.CylinderGeometry(0.42, 0.58, 0.35, 14).translate(0, 2.05, 0), '#2e1a1f'], // crater bowl rim
      [new THREE.CylinderGeometry(0.3, 0.3, 0.1, 14).translate(0, 1.92, 0), '#ff6f61'], // matte lava in the bowl
    ], { flatShading: true });
    cone.position.set(volcanoSpot.x, island ? island.heightAt(volcanoSpot.x, volcanoSpot.z) - 0.01 : 0.1, volcanoSpot.z);
    if (island) {
      for (const s of [1, 0.85, 0.72, 0.6]) {
        let ok = true;
        for (let k = 0; k < 12; k++) {
          const th = (k / 12) * Math.PI * 2;
          if (island.inset(volcanoSpot.x + Math.cos(th) * 1.9 * s, volcanoSpot.z + Math.sin(th) * 1.9 * s) < -0.45) {
            ok = false;
            break;
          }
        }
        if (ok) { cone.scale.set(s, 1, s); break; }
      }
    }
    cone.castShadow = true;
    group.add(cone);
    // Obsidian fortress watch-pillars flanking the volcano cone (each side slides
    // inward/outward to stay off forts and roads, or is left out — audit 2026-12, level 163).
    const pillarZ = island ? volcanoSpot.z + 0.6 : -depth / 2 + 0.8;
    const pillarParts = [];
    for (const side of [-1, 1]) {
      const off = clearOffset(island, volcanoSpot.x, pillarZ, side, 0, [2.45, 2.9, 2.1], 0.55);
      if (off === null) continue;
      const px = side * off;
      const py = island ? island.heightAt(volcanoSpot.x + px, pillarZ) - 0.01 : 0.12;
      pillarParts.push(
        [new THREE.BoxGeometry(0.58, 1.3, 0.58).translate(px, py + 0.65, 0), '#352229'],
        [new THREE.BoxGeometry(0.72, 0.22, 0.72).translate(px, py + 1.38, 0), '#4a2c2a'],
        [new THREE.BoxGeometry(0.32, 0.14, 0.32).translate(px, py + 1.56, 0), '#ff6f61'],
      );
    }
    if (pillarParts.length) {
      const pillars = coloredMesh(pillarParts, { flatShading: true });
      pillars.position.set(volcanoSpot.x, 0, pillarZ);
      pillars.castShadow = true;
      group.add(pillars);
    }
    return group;
  }

  if (style === 'crescent') {
    // Firefly Constellation: crescent-moon island (concave front bite) + two low
    // meadow terraces on the rim sides. Play rectangle stays fully covered.
    if (island) return group; // the procedural coast already carries the crescent cove + islets
    addFallbackSlab({
      shape: crescentShape(width, depth, 1.75, 0.95),
      height: 1.4,
      baseColor: terrain.base || biome.earth,
      castShadow: true,
      tops: [flatTopShape(crescentShape(width - 0.34, depth - 0.34, 1.62, 0.9), 0.13, terrain.top || biome.grass, 1, getTopMap())],
    });
    const terraces = coloredMesh([
      [new THREE.CylinderGeometry(1.5, 1.7, 0.25, 14).translate(-width / 2 - 0.4, 0.02, depth * 0.1), '#55708c'],
      [new THREE.CylinderGeometry(1.3, 1.5, 0.22, 14).translate(width / 2 + 0.4, 0.0, -depth * 0.1), '#4a5f7a'],
    ]);
    terraces.receiveShadow = true;
    group.add(terraces);
    return group;
  }

  if (style === 'coast') {
    // Crescent Tide: crescent sand base with a central green play disc; the exposed
    // sand ring around the disc reads as the beach rim.
    if (island) return group; // sand ring, bay and islets come from the procedural coast
    const coastTopMap = getTopMap();
    addFallbackSlab({
      shape: crescentShape(width, depth, 1.75, 1.0),
      height: 1.3,
      baseColor: terrain.base || '#f0d9a8',
      castShadow: true,
      tops: [
        flatTopShape(crescentShape(width - 0.2, depth - 0.2, 1.7, 0.95), 0.135, '#f0d9a8', 1, coastTopMap),
        flatTop(worldWidth + 0.5, worldDepth + 0.5, 1.5, 0.14, terrain.top || '#7fc8a0', 1, coastTopMap),
      ],
    });
    return group;
  }

  if (style === 'geode') {
    // Echo Geode: open bowl — raised rocky rim wall ringing the flat play disc.
    if (!island) {
      addFallbackSlab({
        shape: roundedRectShape(width, depth, 1.75),
        height: 1.4,
        baseColor: terrain.base || biome.earth,
        materialExtra: { flatShading: true },
        castShadow: false,
        tops: [flatTop(width - 0.34, depth - 0.34, 1.62, 0.13, terrain.top || biome.grass, 1, getTopMap())],
      });
    }
    const rim = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.5, 0),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true }),
      26,
    );
    for (let i = 0; i < 26; i++) {
      const p = rimPointFor(ctx, 0.85);
      const s = 0.7 + random() * 0.6;
      dummy.position.set(p.x, (island ? island.heightAt(p.x, p.z) : 0.13) + 0.12 + (i % 2) * 0.3, p.z);
      dummy.rotation.set(random(), random() * Math.PI, random());
      dummy.scale.set(s * 1.2, s, s * 1.2);
      dummy.updateMatrix();
      rim.setMatrixAt(i, dummy.matrix);
      rim.setColorAt(i, color.set(i % 3 === 0 ? '#4a3f6e' : i % 3 === 1 ? '#3a3158' : '#5a4f7e'));
    }
    rim.castShadow = true;
    rim.receiveShadow = true;
    group.add(rim);
    return group;
  }

  return group; // unknown style: empty group (BoardScene keeps the legacy path for 'island')
}
