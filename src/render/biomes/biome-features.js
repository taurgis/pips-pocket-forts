// Pip's Pocket Forts — biome feature systems (landmarks + dressing).
// Implements the dominant landmark, route dressing and prop vocabulary of the seven
// worlds in docs/research/island-design-directions.md. Imports shared helpers from
// biome-geometry.js (one-directional dependency, no cycles).
//
// Contract with BoardScene:
//   - createFeatureSystem(id, ctx) returns { group, minTier, update?, applyQuality? }
//     or null for unknown ids. `update(elapsed, reducedMotion)` is allocation-free
//     (cached dummies, property writes only). `applyQuality(preset)` scales instance
//     counts within pre-allocated capacities. `minTier` gates visibility for the
//     absolute draw-call ceilings (≤ 80 / 60 / 40 high/medium/low).
//   - ctx: { random, level, biome, worldWidth, worldDepth, positions, preset }.
//
// Determinism: no Math.random, no wall-clock reads. Cosmetic only. Matte materials.

import * as THREE from 'three';
import {
  transformed, paint, mergeColored, vertexMaterial, basicMaterial,
  coloredMesh, arcPoint, rimPointFor, tierCount, roundedRectShape, extrudedSlab, dressingClear, DRESSING_CLEAR, fitLandmark,
} from './biome-geometry.js';

// --- island-aware placement helpers -------------------------------------------
// Builders were authored for the legacy rectangle (worldWidth × worldDepth). On a
// procedural island (ctx.island) these keep ground dressing ON the coast outline,
// seated on the real ground height and clear of forts, roads, burrows and the creek
// (visual audit 2026-12: fences, conduits and crop rows hung off organic coasts).
const PLAY_DECK_Y = 0.13; // island-shape.js PLAY_Y: the legacy builders' ground level

/** Ground height at (x, z) on the island (legacy flat deck without one). */
function groundAt(ctx, x, z) {
  return ctx.island ? ctx.island.heightAt(x, z) : PLAY_DECK_Y;
}

/**
 * Sample ground height at (x, z) and check that it lies inside the island coast
 * above the waterline rim. Falls back to `fallbackY` when `ctx.island` is absent.
 */
function sampleGround(ctx, x, z, fallbackY = PLAY_DECK_Y, minInset = 0.15) {
  if (!ctx.island) return { ok: true, y: fallbackY };
  if (!ctx.island.contains(x, z) || ctx.island.inset(x, z) < minInset) return { ok: false, y: fallbackY };
  const y = ctx.island.heightAt(x, z);
  return { ok: y > 0.02, y };
}

/** Every sample along segment a→b (step ≤ 0.35) passes dressingClear. */
function segmentClear(island, ax, az, bx, bz, clear = DRESSING_CLEAR) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.35));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!dressingClear(island, ax + (bx - ax) * t, az + (bz - az) * t, clear)) return false;
  }
  return true;
}

/** Coast point at polar angle th, `depth` inside the coast (island centre frame). */
function coastPoint(island, th, depth) {
  const r = island.radiusAt(th) - depth;
  return { x: island.center.x + Math.cos(th) * r, z: island.center.z + Math.sin(th) * r };
}

// --- Forest — Rootstack Reach -------------------------------------------------

/** Rootstack landmark: trunk + three-blob crown + buttress arcs (back rim). */
function buildRootstack(ctx) {
  const { worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Rootstack landmark';
  const x = 0;
  const z = -worldDepth / 2 - 0.4;
  const trunk = coloredMesh([
    [new THREE.CylinderGeometry(0.32, 0.5, 3.0, 8).translate(x, 1.6, z), '#5a4632'],
    [new THREE.CylinderGeometry(0.2, 0.32, 1.0, 8).translate(x, 3.4, z), '#6b5440'],
  ], { flatShading: true });
  trunk.castShadow = true;
  group.add(trunk);
  // Three large overlapping canopy blobs with deliberate sky gaps (1 instanced call).
  const crown = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 9, 7),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true }),
    3,
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const blobs = [
    { dx: 0, y: 4.3, s: 1.5, tint: '#3f7a4a' },
    { dx: -1.1, y: 3.9, s: 1.1, tint: '#2f5d3a' },
    { dx: 1.15, y: 4.0, s: 1.2, tint: '#5f9f5f' },
  ];
  blobs.forEach((blob, i) => {
    dummy.position.set(x + blob.dx, blob.y, z);
    dummy.rotation.set(0, i * 1.3, 0);
    dummy.scale.set(blob.s * 1.25, blob.s * 0.8, blob.s * 1.2);
    dummy.updateMatrix();
    crown.setMatrixAt(i, dummy.matrix);
    crown.setColorAt(i, color.set(blob.tint));
  });
  crown.castShadow = true;
  group.add(crown);
  // Chunky buttress arcs half-embedded around the trunk base (1 instanced call).
  const buttress = new THREE.InstancedMesh(
    new THREE.TorusGeometry(0.75, 0.16, 6, 10, Math.PI / 2.4),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true }),
    5,
  );
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    dummy.position.set(x + Math.sin(angle) * 0.55, 0.35, z + Math.cos(angle) * 0.55);
    dummy.rotation.set(0, angle, Math.PI * 0.42);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    buttress.setMatrixAt(i, dummy.matrix);
    buttress.setColorAt(i, color.set(i % 2 === 0 ? '#5a4632' : '#6b5440'));
  }
  buttress.castShadow = true;
  group.add(buttress);
  return { group, minTier: 'low' };
}

/**
 * Two chunky root arches at the front rim. On a procedural island each arch is seated on
 * its own stretch of coast (tangent-aligned, on the real ground height, clear of the play
 * corridor); the legacy straight plank strip could not follow an organic coast and hung
 * off it into the sky (visual audit 2026-12, e.g. levels 9/45/57/141).
 */
function buildRootBridges(ctx) {
  const { worldWidth, worldDepth, island } = ctx;
  const group = new THREE.Group();
  group.name = 'Root bridges';
  if (!island) {
    const z = worldDepth / 2 + 0.55;
    const mesh = coloredMesh([
      [new THREE.BoxGeometry(worldWidth * 0.7, 0.12, 0.5).translate(0, 0.1, z), '#3a2e22'],
      [new THREE.TorusGeometry(0.85, 0.14, 6, 12, Math.PI).rotateX(Math.PI / 2).translate(-1.6, 0.28, z), '#6b5440'],
      [new THREE.TorusGeometry(0.85, 0.14, 6, 12, Math.PI).rotateX(Math.PI / 2).translate(1.6, 0.28, z), '#5a4632'],
    ], { flatShading: true });
    mesh.receiveShadow = true;
    group.add(mesh);
    return { group, minTier: 'medium' };
  }
  const parts = [];
  const clear = { inset: 0.25, road: 1.0, fort: 1.7, river: 1.0 };
  const tints = ['#6b5440', '#5a4632'];
  for (const side of [-1, 1]) {
    for (const step of [0, 0.15, -0.15, 0.3, -0.3, 0.45]) {
      const th = Math.PI / 2 + side * 0.5 + step;
      const p = coastPoint(island, th, 0.75);
      const a = coastPoint(island, th - 0.08, 0.75);
      const b = coastPoint(island, th + 0.08, 0.75);
      const yaw = -Math.atan2(b.z - a.z, b.x - a.x);
      const ux = Math.cos(-yaw) * 0.7;
      const uz = Math.sin(-yaw) * 0.7;
      if (!dressingClear(island, p.x, p.z, clear) || !dressingClear(island, p.x + ux, p.z + uz, clear)
        || !dressingClear(island, p.x - ux, p.z - uz, clear)) continue;
      const y = island.heightAt(p.x, p.z) - 0.04;
      const tint = tints[side < 0 ? 0 : 1];
      // Upright half-ring arch (a root looping out of the ground) + a root knuckle at each foot.
      parts.push([new THREE.TorusGeometry(0.62, 0.13, 6, 12, Math.PI).rotateY(yaw).translate(p.x, y, p.z), tint]);
      parts.push([new THREE.SphereGeometry(0.2, 6, 4).scale(1.3, 0.6, 1).rotateY(yaw).translate(p.x + ux * 0.9, y + 0.04, p.z + uz * 0.9), '#3a2e22']);
      parts.push([new THREE.SphereGeometry(0.2, 6, 4).scale(1.3, 0.6, 1).rotateY(yaw).translate(p.x - ux * 0.9, y + 0.04, p.z - uz * 0.9), '#3a2e22']);
      break;
    }
  }
  if (parts.length) {
    const mesh = coloredMesh(parts, { flatShading: true });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, minTier: 'medium' };
}

function buildLogs(ctx) {
  const { random } = ctx;
  const group = new THREE.Group();
  group.name = 'Fallen logs';
  const logGeometry = mergeColored([
    paint(transformed(new THREE.CylinderGeometry(0.16, 0.18, 1.1, 7), 0, 0.17, 0, 0, 0, Math.PI / 2), '#6b4a2f'),
    paint(transformed(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 7), 0.56, 0.17, 0, 0, 0, Math.PI / 2), '#c8a97e'),
    paint(transformed(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 7), -0.56, 0.17, 0, 0, 0, Math.PI / 2), '#c8a97e'),
  ]);
  const logs = new THREE.InstancedMesh(logGeometry, vertexMaterial(), 8);
  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let attempt = 0; placed < 8 && attempt < (ctx.island ? 40 : 8); attempt++) {
    const p = rimPointFor(ctx, 0.3 + random() * 0.6);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (!ground.ok) continue;
    const s = 0.7 + random() * 0.6;
    dummy.position.set(p.x, ground.y, p.z);
    dummy.rotation.set(0, random() * Math.PI * 2, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    logs.setMatrixAt(placed++, dummy.matrix);
  }
  logs.count = placed;
  logs.castShadow = true;
  group.add(logs);
  return { group, minTier: 'medium' };
}

function buildFerns(ctx) {
  const { random, preset } = ctx;
  const group = new THREE.Group();
  group.name = 'Ferns and understory';
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    parts.push(paint(
      transformed(new THREE.ConeGeometry(0.07, 0.55, 4), Math.sin(angle) * 0.14, 0.24, Math.cos(angle) * 0.14, Math.cos(angle) * 0.9, 0, -Math.sin(angle) * 0.9),
      i % 2 === 0 ? '#3f7a4a' : '#5f9f5f',
    ));
  }
  const fernGeometry = mergeColored(parts);
  const ferns = new THREE.InstancedMesh(fernGeometry, vertexMaterial({ flatShading: true }), 20);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  for (let attempt = 0; placed < 20 && attempt < (ctx.island ? 80 : 20); attempt++) {
    const p = rimPointFor(ctx, 0.15 + random() * 0.7);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (!ground.ok) continue;
    const s = 0.6 + random() * 0.7;
    dummy.position.set(p.x, ground.y, p.z);
    dummy.rotation.set(0, random() * Math.PI * 2, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    ferns.setMatrixAt(placed, dummy.matrix);
    ferns.setColorAt(placed, color.set('#ffffff'));
    placed += 1;
  }
  group.add(ferns);
  const applyQuality = (quality) => { ferns.count = tierCount(placed, quality, 'decorations', Math.min(4, placed)); };
  applyQuality(preset);
  return { group, minTier: 'medium', applyQuality };
}

// --- Desert — Dune Step Mesa ---------------------------------------------------

/** Dune Step Mesa landmark: one wide step mesa + one eroded butte (back rim). */
function buildMesaLandmark(ctx) {
  const { worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Step mesa landmark';
  const z = -worldDepth / 2 - 2.2;
  const mesh = coloredMesh([
    [new THREE.CylinderGeometry(2.1, 2.5, 0.7, 9).translate(-1.2, 0.35, z), '#a5683a'],
    [new THREE.CylinderGeometry(1.8, 2.0, 0.6, 9).translate(-1.2, 1.0, z), '#c68a4e'],
    [new THREE.CylinderGeometry(1.55, 1.7, 0.55, 9).translate(-1.2, 1.55, z), '#d9a05b'],
    [new THREE.TorusGeometry(1.5, 0.14, 6, 18).rotateX(Math.PI / 2).translate(-1.2, 1.85, z), '#e8c07a'],
    [new THREE.CylinderGeometry(1.45, 1.5, 0.12, 9).translate(-1.2, 1.9, z), '#f0d09a'],
    [new THREE.CylinderGeometry(0.7, 0.95, 0.9, 7).translate(2.4, 0.45, z + 0.8), '#a5683a'],
    [new THREE.CylinderGeometry(0.55, 0.65, 0.5, 7).translate(2.4, 1.15, z + 0.8), '#c68a4e'],
    [new THREE.CylinderGeometry(0.5, 0.55, 0.1, 7).translate(2.4, 1.45, z + 0.8), '#e8c07a'],
  ], { flatShading: true });
  mesh.position.y = -0.6;
  mesh.castShadow = true;
  group.add(mesh);
  return { group, minTier: 'low' };
}

/** Opaque sand-colored mirage arcs above the distant mesa (static, no shader). */
function buildMirage(ctx) {
  const { worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Mirage arcs';
  const z = -worldDepth / 2 - 2.2;
  const mesh = new THREE.Mesh(
    mergeColored([
      paint(new THREE.TorusGeometry(1.7, 0.05, 4, 20, Math.PI).translate(-1.2, 2.6, z), '#f0d09a'),
      paint(new THREE.TorusGeometry(1.3, 0.045, 4, 18, Math.PI).translate(-1.2, 3.0, z), '#e8c07a'),
      paint(new THREE.TorusGeometry(0.9, 0.04, 4, 16, Math.PI).translate(-1.2, 3.35, z), '#f0d09a'),
    ]),
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, toneMapped: false, depthWrite: false }),
  );
  group.add(mesh);
  return { group, minTier: 'medium' };
}

function buildTumbleweed(ctx) {
  const { random, worldWidth, worldDepth, island } = ctx;
  const group = new THREE.Group();
  group.name = 'Tumbleweed';
  const geometry = mergeColored([
    paint(new THREE.IcosahedronGeometry(0.28, 1), '#b08954'),
    paint(transformed(new THREE.TorusGeometry(0.3, 0.02, 4, 10), 0, 0, 0, Math.PI / 2), '#8a6a3f'),
    paint(transformed(new THREE.TorusGeometry(0.3, 0.02, 4, 10), 0, 0, 0, 0, Math.PI / 3), '#8a6a3f'),
  ]);
  const mesh = new THREE.Mesh(geometry, vertexMaterial({ flatShading: true }));
  mesh.castShadow = true;
  group.add(mesh);
  let x0 = -worldWidth / 2 - 2;
  let x1 = worldWidth / 2 + 2;
  let z = (random() - 0.5) * worldDepth * 0.5;
  if (island) {
    // Audit 2026-12: it rolled over the full legacy span, i.e. off the coast through
    // mid-air, and straight through fort huts. Now it rolls the longest stretch of a
    // line that stays on land and clear of forts (crossing a road is fine), growing in
    // at one end and shrinking out at the other.
    const clear = { inset: 0.5, road: 0, fort: 1.35, river: 0.6 };
    let best = null;
    for (let k = 0; k < 9; k++) {
      const zc = k === 0 ? z : (random() - 0.5) * worldDepth * 0.8;
      let start = null;
      for (let x = island.bounds.minX; x <= island.bounds.maxX + 0.2; x += 0.2) {
        const ok = x <= island.bounds.maxX && dressingClear(island, x, zc, clear);
        if (ok && start === null) start = x;
        if (!ok && start !== null) {
          if (!best || x - 0.2 - start > best.x1 - best.x0) best = { x0: start, x1: x - 0.2, z: zc };
          start = null;
        }
      }
    }
    if (!best || best.x1 - best.x0 < 2.4) {
      mesh.visible = false;
      return { group, minTier: 'medium', update: null };
    }
    ({ x0, x1, z } = best);
  }
  const span = x1 - x0;
  const speed = 1.6 + random() * 0.8;
  const phase = random() * span;
  const update = (elapsed, reducedMotion) => {
    const travel = reducedMotion ? span * 0.5 : (phase + elapsed * speed) % span;
    const x = x0 + travel;
    const grow = Math.min(1, travel / 0.6, (span - travel) / 0.6);
    mesh.scale.setScalar(Math.max(0.001, grow));
    mesh.position.set(x, groundAt(ctx, x, z) + 0.29 * grow, z);
    mesh.rotation.z = reducedMotion ? 0.4 : -(phase + elapsed * speed) / 0.28;
    mesh.rotation.y = reducedMotion ? 0.2 : elapsed * 0.7;
  };
  update(0, false);
  return { group, minTier: 'medium', update };
}

// --- High-tech — Circuit Stack --------------------------------------------------

/** Circuit Stack landmark: stepped cross of three thick pads + offset tower. */
function buildCircuitStack(ctx) {
  const { worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Circuit Stack landmark';
  const z = -worldDepth / 2 - 0.6;
  const pad = (w, d, h, y, tint, rot = 0) => [extrudedSlab(roundedRectShape(w, d, 0.18), h, 0.05).rotateY(rot).translate(0, y, z), tint];
  const mesh = coloredMesh([
    pad(3.4, 3.4, 0.35, 0.2, '#e8e0f0'),
    pad(2.6, 2.6, 0.35, 0.75, '#f4eef8', Math.PI / 2),
    pad(1.7, 1.7, 0.35, 1.3, '#d7c5ff'),
    [new THREE.CylinderGeometry(0.28, 0.36, 1.9, 8).translate(1.9, 1.15, z + 0.4), '#3a2f6e'],
    [new THREE.CylinderGeometry(0.34, 0.34, 0.14, 8).translate(1.9, 2.12, z + 0.4), '#9b7ede'],
    [new THREE.SphereGeometry(0.16, 8, 6).translate(1.9, 2.3, z + 0.4), '#f6c94c'],
    [new THREE.BoxGeometry(0.5, 0.1, 0.5).translate(0, 0.42, z + 1.5), '#1c2b4a'],
    [new THREE.BoxGeometry(0.5, 0.1, 0.5).translate(0, 0.97, z - 1.1), '#1c2b4a'],
  ], { flatShading: true });
  mesh.castShadow = true;
  group.add(mesh);
  return { group, minTier: 'low' };
}

/** Energy conduits: thick rounded inlays between circular nodes + shared pulse. */
function buildConduits(ctx) {
  const { random, worldWidth, worldDepth, island } = ctx;
  const group = new THREE.Group();
  group.name = 'Energy conduits';
  const material = basicMaterial('#ffffff', { transparent: true, opacity: 0.85 });
  const segments = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6).rotateZ(Math.PI / 2), material, 10);
  const nodes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), material, 10);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  // On an island a conduit is only kept when its whole run stays on the ground and
  // clear of roads/forts/burrows/creek (bounded attempts keep it deterministic).
  for (let attempt = 0; placed < 10 && attempt < (island ? 80 : 10); attempt++) {
    const horizontal = placed % 2 === 0;
    const length = 2.0 + random() * 3.0;
    const x = (random() - 0.5) * (worldWidth - length - 1);
    const z = (random() - 0.5) * (worldDepth - 1.5);
    const ex = horizontal ? x + length : x;
    const ez = horizontal ? z : z + length;
    if (island && !segmentClear(island, x, z, ex, ez, { inset: 0.5, road: 0.55, fort: 1.3, river: 0.6 })) continue;
    const i = placed++;
    const tint = i % 3 === 0 ? '#f6c94c' : '#9b7ede';
    const y = groundAt(ctx, (x + ex) / 2, (z + ez) / 2) + 0.04;
    dummy.position.set((x + ex) / 2, y, (z + ez) / 2);
    dummy.rotation.set(0, horizontal ? 0 : Math.PI / 2, 0);
    dummy.scale.set(length, 1, 1);
    dummy.updateMatrix();
    segments.setMatrixAt(i, dummy.matrix);
    segments.setColorAt(i, color.set(tint));
    dummy.position.set(ex, groundAt(ctx, ex, ez) + 0.04, ez);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    nodes.setMatrixAt(i, dummy.matrix);
    nodes.setColorAt(i, color.set(tint));
  }
  segments.count = placed;
  nodes.count = placed;
  group.add(segments, nodes);
  const update = (elapsed, reducedMotion) => {
    material.opacity = reducedMotion ? 0.85 : 0.6 + Math.sin(elapsed * 2.2) * 0.3;
  };
  return { group, minTier: 'low', update };
}

/** One flat opaque emissive map card above a chunky projector (navy backing). */
function buildHologramCard(ctx) {
  const { worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Hologram map card';
  const x = worldWidth * 0.22;
  const z = -worldDepth * 0.18;
  const projector = coloredMesh([
    [new THREE.CylinderGeometry(0.3, 0.38, 0.35, 8).translate(x, 0.3, z), '#3a2f6e'],
    [new THREE.CylinderGeometry(0.12, 0.2, 0.5, 8).translate(x, 0.7, z), '#1c2b4a'],
    [new THREE.BoxGeometry(1.15, 0.85, 0.08).translate(x, 1.65, z), '#1c2b4a'],
  ], { flatShading: true });
  projector.castShadow = true;
  group.add(projector);
  let faceMaterial = basicMaterial('#f6c94c', { side: THREE.DoubleSide });
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 96;
    const g = canvas.getContext('2d');
    g.fillStyle = '#1c2b4a';
    g.fillRect(0, 0, 128, 96);
    g.fillStyle = '#f6c94c';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? 34 : 14;
      const px = 64 + Math.cos(angle) * r;
      const py = 48 + Math.sin(angle) * r;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    faceMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide });
  }
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.75), faceMaterial);
  face.position.set(x, 1.65, z + 0.05);
  group.add(face);
  return { group, minTier: 'low' };
}

/** Three low-contrast stepped towers with rounded caps behind the playable stack. */
function buildSkylineTowers(ctx) {
  const { random, worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Stepped skyline towers';
  const parts = [];
  const radius = Math.max(worldWidth, worldDepth) * 0.5 + 4.5;
  for (let i = 0; i < 3; i++) {
    const p = arcPoint(i, 3, radius + random() * 1.5, 0.7);
    const h = 1.8 + random() * 1.6;
    const tint = ['#3a2f6e', '#4a3f7e', '#2e2657'][i];
    parts.push([new THREE.CylinderGeometry(0.55, 0.7, h, 8).translate(p.x, h / 2 - 0.8, p.z), tint]);
    parts.push([new THREE.CylinderGeometry(0.4, 0.5, 0.5, 8).translate(p.x, h - 0.55, p.z), tint]);
    parts.push([new THREE.SphereGeometry(0.4, 8, 6).scale(1, 0.5, 1).translate(p.x, h - 0.28, p.z), '#9b7ede']);
    // Audit 2026-12: the towers stood on nothing (cut-off bottoms floating in the sky).
    // Each now rides its own small floating rock, like the satellite islets.
    parts.push([new THREE.CylinderGeometry(1.0, 0.85, 0.22, 8).translate(p.x, -0.91, p.z), '#c8d6ef']);
    parts.push([new THREE.ConeGeometry(0.85, 1.3, 8).rotateX(Math.PI).translate(p.x, -1.67, p.z), tint]);
  }
  group.add(coloredMesh(parts, { flatShading: true }));
  return { group, minTier: 'medium' };
}

// --- Coast — Crescent Tide ------------------------------------------------------

/** Crescent Tide landmark: chunky banded lighthouse on the outer arc. */
function buildLighthouse(ctx) {
  const { worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Lighthouse landmark';
  const x = -worldWidth / 2 - 0.7;
  const z = worldDepth * 0.15;
  const mesh = coloredMesh([
    [new THREE.CylinderGeometry(0.34, 0.46, 0.5, 10).translate(x, 0.35, z), '#fffbf1'],
    [new THREE.CylinderGeometry(0.3, 0.34, 0.45, 10).translate(x, 0.82, z), '#ff6f61'],
    [new THREE.CylinderGeometry(0.26, 0.3, 0.45, 10).translate(x, 1.27, z), '#fffbf1'],
    [new THREE.CylinderGeometry(0.24, 0.26, 0.4, 10).translate(x, 1.7, z), '#ff6f61'],
    [new THREE.CylinderGeometry(0.34, 0.34, 0.1, 10).translate(x, 1.95, z), '#1c2b4a'],
    [new THREE.CylinderGeometry(0.2, 0.2, 0.28, 8).translate(x, 2.14, z), '#f6c94c'],
    [new THREE.ConeGeometry(0.28, 0.25, 8).translate(x, 2.4, z), '#ff6f61'],
  ], { flatShading: true });
  mesh.castShadow = true;
  group.add(mesh);
  return { group, minTier: 'low' };
}

/** Three round tidal pools cut into the rim: opaque matte discs with cream rims. */
function buildTidePools(ctx) {
  const { random } = ctx;
  const group = new THREE.Group();
  group.name = 'Tide pools';
  const poolGeometry = mergeColored([
    paint(new THREE.CircleGeometry(0.42, 16).rotateX(-Math.PI / 2), '#5fb8d8'),
    paint(new THREE.RingGeometry(0.42, 0.55, 16).rotateX(-Math.PI / 2), '#fffbf1'),
  ]);
  const pools = new THREE.InstancedMesh(poolGeometry, vertexMaterial(), 3);
  const dummy = new THREE.Object3D();
  let placed = 0;
  for (let attempt = 0; placed < 3 && attempt < (ctx.island ? 24 : 3); attempt++) {
    const p = rimPointFor(ctx, 0.35 + random() * 0.4);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (!ground.ok) continue;
    dummy.position.set(p.x, ground.y + 0.02, p.z);
    dummy.rotation.set(0, random() * Math.PI, 0);
    dummy.scale.set(1 + random() * 0.4, 1, 0.8 + random() * 0.3);
    dummy.updateMatrix();
    pools.setMatrixAt(placed++, dummy.matrix);
  }
  pools.count = placed;
  group.add(pools);
  return { group, minTier: 'medium' };
}

/** Two thick opaque wave ribbons following the crescent; deterministic drift. */
function buildWaveRibbons(ctx) {
  const { worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Wave ribbons';
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true });
  const seeds = [
    { grow: 0.45, y: -0.35, tint: '#fffbf1', phase: 0 },
    { grow: 1.15, y: -0.55, tint: '#8fd8e8', phase: 1.7 },
  ];
  const island = ctx.island;
  let meshes;
  if (island) {
    // Two open ribbons hugging the generated coast along its front half (z ≥ centre),
    // so they follow the actual shoreline instead of an ellipse around the bounds.
    meshes = seeds.map((seed) => {
      const pts = island.fitPoints(seed.grow, 1)
        .filter((p) => p.z >= island.center.z + 0.15 * (island.bounds.maxZ - island.bounds.minZ) * 0.5)
        .sort((p, q) => Math.atan2(p.z - island.center.z, p.x - island.center.x) - Math.atan2(q.z - island.center.z, q.x - island.center.x))
        .map((p) => new THREE.Vector3(p.x, 0, p.z));
      const curve = new THREE.CatmullRomCurve3(pts.length > 2 ? pts : [new THREE.Vector3(), new THREE.Vector3(1, 0, 0), new THREE.Vector3(2, 0, 0)]);
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 2), 0.09, 6, false), material.clone());
      mesh.material.color.set(seed.tint);
      group.add(mesh);
      return mesh;
    });
  } else {
    const ribbon = new THREE.InstancedMesh(new THREE.TorusGeometry(1, 0.09, 6, 28, Math.PI * 0.85), material, 2);
    const color = new THREE.Color();
    seeds.forEach((seed, i) => { ribbon.setColorAt(i, color.set(seed.tint)); });
    group.add(ribbon);
    meshes = [ribbon];
  }
  const dummy = new THREE.Object3D();
  const update = (elapsed, reducedMotion) => {
    const t = reducedMotion ? 0 : elapsed;
    seeds.forEach((seed, i) => {
      // Whole-ribbon deterministic translation (no water shader).
      const x = Math.sin(t * 0.5 + seed.phase) * 0.2;
      const y = seed.y + Math.sin(t * 0.7 + seed.phase) * 0.06;
      if (island) { meshes[i].position.set(x, y, 0); return; }
      const radius = Math.max(worldWidth, worldDepth) * 0.5 + 1.6 + i * 0.7;
      dummy.position.set(x, y, 0);
      dummy.rotation.set(Math.PI / 2, 0, Math.PI * 0.08);
      dummy.scale.set(radius, radius, 1);
      dummy.updateMatrix();
      meshes[0].setMatrixAt(i, dummy.matrix);
    });
    if (!island) meshes[0].instanceMatrix.needsUpdate = true;
  };
  update(0, true);
  return { group, minTier: 'low', update };
}

/** Wide plank dock with rounded piles, branching to two small docks. */
function buildDock(ctx) {
  const { worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Plank dock';
  const z = worldDepth / 2 + 0.9;
  const parts = [
    [new THREE.BoxGeometry(2.6, 0.12, 0.9).translate(0, 0.22, z), '#c8a97e'],
    [new THREE.BoxGeometry(1.0, 0.1, 1.6).rotateY(0.5).translate(-1.6, 0.2, z + 0.7), '#b08954'],
    [new THREE.BoxGeometry(1.0, 0.1, 1.6).rotateY(-0.5).translate(1.6, 0.2, z + 0.7), '#b08954'],
  ];
  for (const px of [-1.1, 0, 1.1]) {
    parts.push([new THREE.CylinderGeometry(0.09, 0.11, 0.9, 6).translate(px, 0.0, z + 0.35), '#8a6a3f']);
    parts.push([new THREE.CylinderGeometry(0.09, 0.11, 0.9, 6).translate(px, 0.0, z - 0.35), '#8a6a3f']);
  }
  const mesh = coloredMesh(parts, { flatShading: true });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return { group, minTier: 'medium' };
}

// --- Crystal — Echo Geode ---------------------------------------------------------

/** Echo Geode: three large blunt crystal clusters on the rim (1 instanced call). */
function buildCrystalClusters(ctx) {
  const { random } = ctx;
  const group = new THREE.Group();
  group.name = 'Crystal clusters';
  const clusterGeometry = mergeColored([
    paint(new THREE.CylinderGeometry(0.22, 0.3, 1.3, 6).translate(0, 0.65, 0), '#ffffff'),
    paint(new THREE.ConeGeometry(0.22, 0.25, 6).translate(0, 1.42, 0), '#ffffff'),
    paint(new THREE.CylinderGeometry(0.14, 0.2, 0.85, 6).rotateZ(0.35).translate(0.32, 0.42, 0.1), '#ffffff'),
    paint(new THREE.ConeGeometry(0.14, 0.2, 6).rotateZ(0.35).translate(0.47, 0.92, 0.1), '#ffffff'),
    paint(new THREE.CylinderGeometry(0.12, 0.17, 0.65, 6).rotateZ(-0.3).translate(-0.28, 0.32, -0.08), '#ffffff'),
    paint(new THREE.ConeGeometry(0.12, 0.18, 6).rotateZ(-0.3).translate(-0.38, 0.72, -0.08), '#ffffff'),
  ]);
  const clusters = new THREE.InstancedMesh(clusterGeometry, vertexMaterial({ flatShading: true }), 3);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const tints = ['#d7c5ff', '#8fd8ff', '#c8b8f0'];
  const insets = [0.9, 0.3, 0.3];
  let placed = 0;
  for (let i = 0; i < insets.length; i++) {
    let chosen = null;
    for (let attempt = 0; attempt < (ctx.island ? 12 : 1); attempt++) {
      const p = rimPointFor(ctx, insets[i]);
      const ground = sampleGround(ctx, p.x, p.z, 0.13);
      if (ground.ok) { chosen = { p, y: ground.y }; break; }
    }
    if (!chosen) continue;
    const s = 1.0 + i * 0.25;
    dummy.position.set(chosen.p.x, chosen.y, chosen.p.z);
    dummy.rotation.set(0, random() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.9 + random() * 0.4), s);
    dummy.updateMatrix();
    clusters.setMatrixAt(placed, dummy.matrix);
    clusters.setColorAt(placed, color.set(tints[i]));
    placed += 1;
  }
  clusters.count = placed;
  clusters.castShadow = true;
  group.add(clusters);
  return { group, minTier: 'low' };
}

/** Echo arch framing the play disc + shared emissive core gem. */
function buildEchoArch(ctx) {
  const { worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Echo arch landmark';
  const z = -worldDepth / 2 - 0.3;
  const arch = coloredMesh([
    [new THREE.CylinderGeometry(0.2, 0.28, 1.9, 7).translate(-1.1, 1.05, z), '#8a7fa8'],
    [new THREE.CylinderGeometry(0.2, 0.28, 1.9, 7).translate(1.1, 1.05, z), '#8a7fa8'],
    [new THREE.TorusGeometry(1.1, 0.2, 7, 16, Math.PI).translate(0, 1.95, z), '#d7c5ff'],
  ], { flatShading: true });
  arch.castShadow = true;
  group.add(arch);
  const coreMaterial = basicMaterial('#8fd8ff', { transparent: true, opacity: 0.95 });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), coreMaterial);
  core.position.set(0, 3.15, z);
  group.add(core);
  const update = (elapsed, reducedMotion) => {
    coreMaterial.opacity = reducedMotion ? 0.95 : 0.7 + Math.sin(elapsed * 1.6) * 0.25;
  };
  return { group, minTier: 'low', update };
}

/** Two short wide arch tunnels through the rim (cream rims, navy interiors). */
function buildTunnels(ctx) {
  const { worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Geode tunnels';
  const parts = [];
  for (const side of [-1, 1]) {
    let x = side * (worldWidth / 2 + 0.55);
    let z = worldDepth * 0.1;
    let groundY = PLAY_DECK_Y;
    if (ctx.island) {
      let chosen = null;
      for (const inside of [0.5, 0.9, 1.3]) {
        const spot = ctx.island.anchor(side < 0 ? 'left' : 'right', inside);
        if (!spot) continue;
        const ground = sampleGround(ctx, spot.x, spot.z, PLAY_DECK_Y, 0.15);
        if (ground.ok) { chosen = { x: spot.x, z: spot.z, y: ground.y }; break; }
      }
      if (!chosen) continue;
      ({ x, z, y: groundY } = chosen);
    }
    const dy = groundY - PLAY_DECK_Y;
    parts.push([new THREE.TorusGeometry(0.55, 0.14, 6, 14, Math.PI).rotateY(Math.PI / 2).translate(x, 0.55 + dy, z), '#fff0c7']);
    parts.push([new THREE.BoxGeometry(0.5, 0.7, 0.9).translate(x, (ctx.island ? 0.47 : 0.45) + dy, z), '#1c2b4a']);
  }
  if (parts.length) group.add(coloredMesh(parts, { flatShading: true }));
  return { group, minTier: 'medium' };
}

/** Three glowing cap-and-stem mushrooms (shared emissive cap pulse). */
function buildGlowMushrooms(ctx) {
  const { random } = ctx;
  const group = new THREE.Group();
  group.name = 'Glow mushrooms';
  const stems = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6),
    new THREE.MeshStandardMaterial({ color: '#e8e0f0', roughness: 1, metalness: 0 }),
    3,
  );
  const capMaterial = basicMaterial('#d7c5ff', { transparent: true, opacity: 0.95 });
  const caps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 8, 5).scale(1, 0.55, 1), capMaterial, 3);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const tints = ['#d7c5ff', '#8fd8ff', '#fff3a6'];
  let placed = 0;
  for (let attempt = 0; placed < 3 && attempt < (ctx.island ? 24 : 3); attempt++) {
    const p = rimPointFor(ctx, 0.3 + random() * 0.5);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (!ground.ok) continue;
    dummy.position.set(p.x, ground.y + 0.09, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stems.setMatrixAt(placed, dummy.matrix);
    dummy.position.set(p.x, ground.y + 0.2, p.z);
    dummy.updateMatrix();
    caps.setMatrixAt(placed, dummy.matrix);
    caps.setColorAt(placed, color.set(tints[placed]));
    placed += 1;
  }
  stems.count = placed;
  caps.count = placed;
  group.add(stems, caps);
  const update = (elapsed, reducedMotion) => {
    capMaterial.opacity = reducedMotion ? 0.95 : 0.7 + Math.sin(elapsed * 1.8) * 0.25;
  };
  return { group, minTier: 'medium', update };
}

// --- Volcano — Basalt Kettle -------------------------------------------------------

/** Basalt Kettle: blunt hexagonal columns + two safe stepping terraces. */
function buildBasaltColumns(ctx) {
  const { random, worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Basalt columns';
  const columns = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.24, 0.28, 1, 6),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, flatShading: true }),
    10,
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  for (let attempt = 0; placed < 10 && attempt < (ctx.island ? 48 : 10); attempt++) {
    const h = 0.5 + random() * 1.1;
    const spot = ctx.island ? rimPointFor(ctx, 0.3 + random() * 0.6) : null;
    const x = spot ? spot.x : -worldWidth / 2 - 0.5 + (random() - 0.5) * 0.8;
    const z = spot ? spot.z : (random() - 0.5) * worldDepth * 0.7;
    const ground = sampleGround(ctx, x, z, 0.13);
    if (!ground.ok) continue;
    dummy.position.set(x, ground.y + h / 2, z);
    dummy.rotation.set(0, random() * Math.PI, 0);
    dummy.scale.set(1, h, 1);
    dummy.updateMatrix();
    columns.setMatrixAt(placed, dummy.matrix);
    columns.setColorAt(placed, color.set(placed % 3 === 0 ? '#3a2a2e' : placed % 3 === 1 ? '#2e1a1f' : '#4a3038'));
    placed += 1;
  }
  columns.count = placed;
  columns.castShadow = true;
  columns.receiveShadow = true;
  group.add(columns);
  const pickPad = (fallback) => {
    if (!ctx.island) return { x: fallback.x, z: fallback.z, y: PLAY_DECK_Y, ok: true };
    for (let attempt = 0; attempt < 16; attempt++) {
      const p = rimPointFor(ctx, 0.5);
      const ground = sampleGround(ctx, p.x, p.z, PLAY_DECK_Y);
      if (ground.ok) return { x: p.x, z: p.z, y: ground.y, ok: true };
    }
    return { x: fallback.x, z: fallback.z, y: PLAY_DECK_Y, ok: false };
  };
  const padA = pickPad({ x: worldWidth * 0.32, z: worldDepth * 0.28 });
  const padB = pickPad({ x: worldWidth * 0.42, z: worldDepth * 0.05 });
  const terraceParts = [];
  if (padA.ok) terraceParts.push([new THREE.CylinderGeometry(0.9, 1.0, 0.22, 8).translate(padA.x, ctx.island ? padA.y + 0.1 : 0.2, padA.z), '#4a3038']);
  if (padB.ok) terraceParts.push([new THREE.CylinderGeometry(0.7, 0.8, 0.18, 8).translate(padB.x, ctx.island ? padB.y + 0.08 : 0.16, padB.z), '#3a2a2e']);
  if (terraceParts.length) {
    const terraces = coloredMesh(terraceParts, { flatShading: true });
    terraces.receiveShadow = true;
    group.add(terraces);
  }
  return { group, minTier: 'low' };
}

/** Lava channel below the play surface with wide dark crust banks. */
/**
 * Island version of the lava channel: two short, coast-aligned lava pools in basalt rims,
 * each seated on the ground and clear of the play corridor. The legacy straight strip
 * could not follow an organic coast: its banks sank into the relief and hung over the
 * lip as loose black bars (visual audit 2026-12, e.g. levels 7/31/43/55).
 */
function buildLavaPools(ctx) {
  const { island, random } = ctx;
  const group = new THREE.Group();
  group.name = 'Lava channel';
  const lavaMaterial = basicMaterial('#f6c94c', { transparent: true, opacity: 0.95 });
  const rims = [];
  const pools = [];
  const clear = { inset: 0.35, road: 0.85, fort: 1.5, river: 0.8 };
  const spots = [];
  for (let attempt = 0; spots.length < 2 && attempt < 30; attempt++) {
    const p = island.rimPoint(random, 1.25 + random() * 0.4);
    if (spots.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3)) continue;
    const th = Math.atan2(p.z - island.center.z, p.x - island.center.x);
    const yaw = -(th + Math.PI / 2); // long axis along the coast
    const ux = Math.cos(th + Math.PI / 2) * 0.95;
    const uz = Math.sin(th + Math.PI / 2) * 0.95;
    if (!dressingClear(island, p.x, p.z, clear) || !dressingClear(island, p.x + ux, p.z + uz, clear)
      || !dressingClear(island, p.x - ux, p.z - uz, clear)) continue;
    spots.push({ x: p.x, z: p.z, yaw });
  }
  for (const spot of spots) {
    const y = island.heightAt(spot.x, spot.z);
    rims.push([new THREE.CylinderGeometry(0.62, 0.7, 0.14, 10).scale(1.6, 1, 1).rotateY(spot.yaw).translate(spot.x, y + 0.03, spot.z), '#2e1a1f']);
    rims.push([new THREE.DodecahedronGeometry(0.2, 0).scale(1, 0.7, 1).translate(spot.x + 0.3, y + 0.12, spot.z - 0.35), '#3a2a2e']);
    pools.push(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 10).scale(1.6, 1, 1).rotateY(spot.yaw).translate(spot.x, y + 0.085, spot.z));
  }
  if (spots.length) {
    group.add(coloredMesh(rims, { flatShading: true }));
    group.add(new THREE.Mesh(mergeColored(pools.map((g) => paint(g, '#f6c94c'))), lavaMaterial));
  }
  const update = (elapsed, reducedMotion) => {
    lavaMaterial.opacity = reducedMotion ? 0.95 : 0.8 + Math.sin(elapsed * 1.4) * 0.15;
  };
  return { group, minTier: 'low', update };
}

function buildLavaChannel(ctx) {
  if (ctx.island) return buildLavaPools(ctx);
  const { worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Lava channel';
  const z = worldDepth / 2 + 0.75;
  const lift = ctx.island ? 0.12 : 0; // island decks sit at PLAY_Y; keep the channel on top of it
  group.position.y = lift;
  const lavaMaterial = basicMaterial('#f6c94c', { transparent: true, opacity: 0.95 });
  const lava = new THREE.Mesh(new THREE.BoxGeometry(worldWidth * 0.8, 0.08, 0.42), lavaMaterial);
  lava.position.set(0, 0.02, z);
  group.add(lava);
  const banks = coloredMesh([
    [new THREE.BoxGeometry(worldWidth * 0.86, 0.16, 0.22).translate(0, 0.1, z - 0.36), '#2e1a1f'],
    [new THREE.BoxGeometry(worldWidth * 0.86, 0.16, 0.22).translate(0, 0.1, z + 0.36), '#2e1a1f'],
    [new THREE.CylinderGeometry(0.28, 0.32, 0.14, 7).translate(-worldWidth * 0.2, 0.12, z), '#3a2a2e'],
    [new THREE.CylinderGeometry(0.22, 0.26, 0.12, 7).translate(worldWidth * 0.22, 0.11, z), '#3a2a2e'],
  ], { flatShading: true });
  group.add(banks);
  const update = (elapsed, reducedMotion) => {
    lavaMaterial.opacity = reducedMotion ? 0.95 : 0.8 + Math.sin(elapsed * 1.4) * 0.15;
  };
  return { group, minTier: 'low', update };
}

// --- Night — Firefly Constellation --------------------------------------------------

/** Firefly Constellation landmark: three star nodes joined by thick inlay lines. */
function buildConstellation(ctx) {
  const { worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Constellation arch';
  const z = -worldDepth / 2 - 0.8;
  const nodes = [
    { x: -2.2, y: 2.6, z, s: 0.22 },
    { x: 0, y: 3.6, z: z - 0.3, s: 0.3 },
    { x: 2.2, y: 2.6, z, s: 0.22 },
  ];
  const starMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1, 0),
    basicMaterial('#ffffff', { transparent: true, opacity: 0.95 }),
    3,
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  nodes.forEach((node, i) => {
    dummy.position.set(node.x, node.y, node.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(node.s);
    dummy.updateMatrix();
    starMesh.setMatrixAt(i, dummy.matrix);
    starMesh.setColorAt(i, color.set(i === 1 ? '#fff3a6' : '#d7c5ff'));
  });
  group.add(starMesh);
  group.add(coloredMesh([
    [new THREE.CylinderGeometry(0.05, 0.05, 2.55, 6).rotateZ(Math.PI / 2 - 0.38).translate(-1.1, 3.1, z - 0.15), '#9b7ede'],
    [new THREE.CylinderGeometry(0.05, 0.05, 2.55, 6).rotateZ(Math.PI / 2 + 0.38).translate(1.1, 3.1, z - 0.15), '#9b7ede'],
  ]));
  const update = (elapsed, reducedMotion) => {
    const t = reducedMotion ? 0 : elapsed;
    nodes.forEach((node, i) => {
      dummy.position.set(node.x, node.y, node.z);
      dummy.rotation.set(0, t * 0.4 + i, 0);
      dummy.scale.setScalar(node.s * (reducedMotion ? 1 : 1 + Math.sin(t * 2 + i * 2) * 0.12));
      dummy.updateMatrix();
      starMesh.setMatrixAt(i, dummy.matrix);
    });
    starMesh.instanceMatrix.needsUpdate = true;
  };
  return { group, minTier: 'low', update };
}

function buildFireflies(ctx) {
  const { random, preset } = ctx;
  const group = new THREE.Group();
  group.name = 'Fireflies';
  const count = 16;
  const mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.035, 6, 4),
    basicMaterial('#ffffff', { transparent: true, opacity: 0.9, depthWrite: false }),
    count,
  );
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const seeds = [];
  for (let i = 0; i < count; i++) {
    const p = rimPointFor(ctx, -0.5 + random() * 1.6);
    seeds.push({ x: p.x, y: 0.4 + random() * 1.2, z: p.z, phase: random() * Math.PI * 2, freq: 0.5 + random() * 0.8 });
    mesh.setColorAt(i, color.set(i % 2 === 0 ? '#fff3a6' : '#d8f3a6'));
  }
  mesh.frustumCulled = false;
  group.add(mesh);
  const applyQuality = (quality) => { mesh.count = tierCount(count, quality, 'decorations', 5); };
  applyQuality(preset);
  const update = (elapsed, reducedMotion) => {
    const t = reducedMotion ? 0 : elapsed;
    for (let i = 0; i < mesh.count; i++) {
      const seed = seeds[i];
      const blink = reducedMotion ? 0.85 : 0.35 + 0.65 * Math.max(0, Math.sin(t * 2 * seed.freq + seed.phase));
      dummy.position.set(
        seed.x + Math.sin(t * 0.3 + seed.phase) * 0.3,
        seed.y + Math.sin(t * 0.5 + seed.phase) * 0.15,
        seed.z + Math.cos(t * 0.25 + seed.phase) * 0.3,
      );
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(0.5 + blink);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0, true);
  return { group, minTier: 'low', update, applyQuality };
}

// --- Shared dressing (sunrise / rain / winter / candy) ------------------------------

function buildRipples(ctx) {
  const { random, preset } = ctx;
  const group = new THREE.Group();
  group.name = 'Rain ripples';
  const count = 14;
  const geometry = new THREE.RingGeometry(0.08, 0.12, 12);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(
    geometry,
    basicMaterial('#dfeefc', { transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
    count,
  );
  const dummy = new THREE.Object3D();
  const seeds = [];
  for (let attempt = 0; seeds.length < count && attempt < (ctx.island ? 56 : count); attempt++) {
    const p = rimPointFor(ctx, -1.2 + random() * 2.2);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (!ground.ok) continue;
    seeds.push({ x: p.x, y: ground.y + 0.035, z: p.z, phase: random() * Math.PI * 2 });
  }
  group.add(mesh);
  const applyQuality = (quality) => { mesh.count = tierCount(seeds.length, quality, 'decorations', Math.min(4, seeds.length)); };
  applyQuality(preset);
  const update = (elapsed, reducedMotion) => {
    const t = reducedMotion ? 0 : elapsed;
    for (let i = 0; i < mesh.count; i++) {
      const seed = seeds[i];
      const cycle = reducedMotion ? 0.35 : (t * 0.9 + seed.phase) % 1;
      const s = 0.4 + cycle * 2.6;
      dummy.position.set(seed.x, seed.y, seed.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s, 1, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0, true);
  return { group, minTier: 'medium', update, applyQuality };
}

function buildIcicles(ctx) {
  const { random } = ctx;
  const group = new THREE.Group();
  group.name = 'Icicles';
  const geometry = new THREE.ConeGeometry(0.07, 1, 5);
  geometry.rotateX(Math.PI);
  geometry.translate(0, -0.5, 0);
  const mesh = new THREE.InstancedMesh(geometry, basicMaterial('#dfeefc', { transparent: true, opacity: 0.85 }), 16);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 16; i++) {
    const p = rimPointFor(ctx, -0.2 - random() * 0.9);
    dummy.position.set(p.x, -1.25, p.z);
    dummy.rotation.set(0, random() * Math.PI, 0);
    dummy.scale.set(0.7 + random() * 0.8, 0.3 + random() * 0.9, 0.7 + random() * 0.8);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  group.add(mesh);
  return { group, minTier: 'medium' };
}

function buildFrozenPond(ctx) {
  const group = new THREE.Group();
  group.name = 'Frozen pond';
  // 1.6 deep: the 1.17-wide oval stays on land (rimPoint keeps it off roads/forts/creek).
  let p = null;
  let y = PLAY_DECK_Y + 0.02;
  for (let attempt = 0; attempt < (ctx.island ? 16 : 1); attempt++) {
    const cand = ctx.island ? ctx.island.rimPoint(ctx.random, 1.6) : rimPointFor(ctx, 0.4);
    const ground = sampleGround(ctx, cand.x, cand.z, PLAY_DECK_Y);
    if (ground.ok) { p = cand; y = ground.y + 0.02; break; }
  }
  if (!p) return { group, minTier: 'medium' };
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(0.9, 20).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#b8dcf0', roughness: 0.6, metalness: 0, transparent: true, opacity: 0.92 }),
  );
  pond.position.set(p.x, y, p.z);
  pond.scale.set(1.3, 1, 0.9);
  const rim = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.02, 20).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 }),
  );
  rim.position.set(p.x, y + 0.002, p.z);
  rim.scale.set(1.3, 1, 0.9);
  group.add(pond, rim);
  return { group, minTier: 'medium' };
}

function buildSnowman(ctx) {
  const { random } = ctx;
  const group = new THREE.Group();
  group.name = 'Snowman';
  const geometry = mergeColored([
    paint(transformed(new THREE.SphereGeometry(0.3, 10, 8), 0, 0.28, 0), '#ffffff'),
    paint(transformed(new THREE.SphereGeometry(0.22, 10, 8), 0, 0.72, 0), '#f4f8ff'),
    paint(transformed(new THREE.SphereGeometry(0.15, 10, 8), 0, 1.05, 0), '#ffffff'),
    paint(transformed(new THREE.ConeGeometry(0.045, 0.22, 6), 0, 1.05, 0.2, Math.PI / 2), '#ff8f80'),
    paint(transformed(new THREE.SphereGeometry(0.025, 5, 4), -0.06, 1.1, 0.13), '#173f45'),
    paint(transformed(new THREE.SphereGeometry(0.025, 5, 4), 0.06, 1.1, 0.13), '#173f45'),
    paint(transformed(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 10), 0, 1.19, 0), '#173f45'),
    paint(transformed(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 10), 0, 1.28, 0), '#173f45'),
  ]);
  const mesh = new THREE.Mesh(geometry, vertexMaterial({ flatShading: true }));
  let chosen = null;
  for (let attempt = 0; attempt < (ctx.island ? 16 : 1); attempt++) {
    const p = rimPointFor(ctx, 0.5);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (ground.ok) { chosen = { x: p.x, y: ground.y, z: p.z }; break; }
  }
  if (!chosen) {
    geometry.dispose();
    mesh.material.dispose();
    return { group, minTier: 'medium' };
  }
  mesh.position.set(chosen.x, chosen.y, chosen.z);
  mesh.rotation.y = random() * Math.PI * 2;
  mesh.castShadow = true;
  group.add(mesh);
  return { group, minTier: 'medium' };
}

function buildAurora() {
  const group = new THREE.Group();
  group.name = 'Aurora ribbons';
  const materials = [];
  for (let r = 0; r < 2; r++) {
    const segments = 24;
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const colors = new Float32Array((segments + 1) * 2 * 3);
    const indices = [];
    const green = new THREE.Color('#7fffd4');
    const purple = new THREE.Color('#9b7ede');
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const angle = Math.PI * (0.15 + 0.7 * u);
      const radius = 26 + r * 4;
      const x = Math.cos(angle) * radius;
      const z = -Math.abs(Math.sin(angle)) * radius - 12;
      const y = 9 + Math.sin(u * Math.PI) * 3 + r * 1.5;
      const width = 1.6 + Math.sin(u * Math.PI) * 1.2;
      positions.set([x, y, z, x, y + width, z], i * 6);
      const c = green.clone().lerp(purple, u);
      colors.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    const material = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.22,
      side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false,
    });
    materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  const update = (elapsed, reducedMotion) => {
    const shimmer = reducedMotion ? 0.22 : 0.18 + Math.sin(elapsed * 0.5) * 0.06;
    materials.forEach((material, i) => { material.opacity = shimmer - i * 0.05; });
  };
  return { group, minTier: 'medium', update };
}

/** Swirl lollipop texture (canvas). Returns null without a DOM (Node tests). */
function swirlTexture() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff6ec';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#ff6f61';
  ctx.lineWidth = 10;
  ctx.beginPath();
  for (let a = 0; a < Math.PI * 12; a += 0.1) {
    const r = 4 + a * 2.4;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    if (a === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildLollipops(ctx) {
  const { random, preset } = ctx;
  const group = new THREE.Group();
  group.name = 'Swirl lollipops';
  const count = 8;
  const texture = swirlTexture();
  const discMaterial = texture
    ? new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, metalness: 0, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color: '#ff6f61', roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const discs = new THREE.InstancedMesh(new THREE.CircleGeometry(0.3, 20), discMaterial, count);
  const sticks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.7, 6),
    new THREE.MeshStandardMaterial({ color: '#fff6ec', roughness: 0.9, metalness: 0 }),
    count,
  );
  const dummy = new THREE.Object3D();
  const seeds = [];
  for (let attempt = 0; seeds.length < count && attempt < (ctx.island ? 40 : count); attempt++) {
    const p = rimPointFor(ctx, 0.3 + random() * 0.7);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (!ground.ok) continue;
    seeds.push({ x: p.x, y: ground.y, z: p.z, tilt: -0.5 - random() * 0.4, spin: random() * Math.PI * 2, s: 0.8 + random() * 0.5 });
  }
  group.add(discs, sticks);
  const applyQuality = (quality) => {
    const n = tierCount(seeds.length, quality, 'decorations', Math.min(3, seeds.length));
    discs.count = n;
    sticks.count = n;
  };
  applyQuality(preset);
  const update = (elapsed, reducedMotion) => {
    const t = reducedMotion ? 0 : elapsed;
    for (let i = 0; i < discs.count; i++) {
      const seed = seeds[i];
      dummy.position.set(seed.x, seed.y + 0.78 * seed.s, seed.z);
      dummy.rotation.set(seed.tilt, seed.spin + t * 0.5, 0);
      dummy.scale.setScalar(seed.s);
      dummy.updateMatrix();
      discs.setMatrixAt(i, dummy.matrix);
      dummy.position.set(seed.x, seed.y + 0.35 * seed.s, seed.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(seed.s, seed.s, seed.s);
      dummy.updateMatrix();
      sticks.setMatrixAt(i, dummy.matrix);
    }
    discs.instanceMatrix.needsUpdate = true;
    sticks.instanceMatrix.needsUpdate = true;
  };
  update(0, true);
  return { group, minTier: 'low', update, applyQuality };
}

function buildCandyRocks(ctx) {
  const { random } = ctx;
  const group = new THREE.Group();
  group.name = 'Wrapped candy rocks';
  const geometry = mergeColored([
    paint(new THREE.SphereGeometry(0.2, 8, 6), '#ffffff'),
    paint(transformed(new THREE.ConeGeometry(0.12, 0.18, 6), 0.26, 0, 0, 0, 0, -Math.PI / 2), '#ffffff'),
    paint(transformed(new THREE.ConeGeometry(0.12, 0.18, 6), -0.26, 0, 0, 0, 0, Math.PI / 2), '#ffffff'),
  ]);
  const mesh = new THREE.InstancedMesh(geometry, vertexMaterial({ flatShading: true }), 10);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const tints = ['#ffd9ec', '#d7c5ff', '#b8f3ef', '#fff3a6', '#ff8f80'];
  let placed = 0;
  for (let attempt = 0; placed < 10 && attempt < (ctx.island ? 48 : 10); attempt++) {
    const p = rimPointFor(ctx, 0.2 + random() * 0.7);
    const ground = sampleGround(ctx, p.x, p.z, 0.13);
    if (!ground.ok) continue;
    const s = 0.7 + random() * 0.7;
    dummy.position.set(p.x, ground.y + 0.18 * s, p.z);
    dummy.rotation.set(0, random() * Math.PI * 2, (random() - 0.5) * 0.6);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);
    mesh.setColorAt(placed, color.set(tints[placed % tints.length]));
    placed += 1;
  }
  mesh.count = placed;
  mesh.castShadow = true;
  group.add(mesh);
  return { group, minTier: 'medium' };
}

function buildFrosting(ctx) {
  const { random, worldWidth, worldDepth, island } = ctx;
  const group = new THREE.Group();
  group.name = 'Frosting drips';
  const mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 7, 5),
    new THREE.MeshStandardMaterial({ color: '#fff6ec', roughness: 0.9, metalness: 0 }),
    22,
  );
  const dummy = new THREE.Object3D();
  const hx = worldWidth / 2 + 1.0;
  const hz = worldDepth / 2 + 1.0;
  let placed = 0;
  for (let i = 0; i < 22; i++) {
    let x;
    let z;
    if (island) {
      // Drips sit ON the organic coast lip (not on the legacy rectangle in mid-air),
      // never in the creek mouth / waterfall.
      const p = coastPoint(island, ((i + random() * 0.6) / 22) * Math.PI * 2, 0.08);
      if (!island.contains(p.x, p.z)) continue;
      if (island.riverDistance && island.riverDistance(p.x, p.z) < 0.9) continue;
      x = p.x;
      z = p.z;
    } else {
      const side = i % 4;
      const t = (Math.floor(i / 4) / 5) * 2 - 1;
      x = side < 2 ? t * hx : (side === 2 ? -hx : hx);
      z = side < 2 ? (side === 0 ? -hz : hz) : t * hz;
    }
    const s = 0.14 + random() * 0.14;
    dummy.position.set(x, groundAt(ctx, x, z) - 0.03 - random() * 0.12, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(s * 1.2, s * (1.4 + random()), s * 1.2);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed++, dummy.matrix);
  }
  mesh.count = placed;
  group.add(mesh);
  return { group, minTier: 'medium' };
}

function buildCropRows(ctx) {
  const { random, island } = ctx;
  const group = new THREE.Group();
  group.name = 'Crop rows';
  const rows = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.08, 0.22),
    new THREE.MeshStandardMaterial({ color: '#8a6a4f', roughness: 1, metalness: 0 }),
    8,
  );
  const sprouts = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.05, 0.14, 5),
    new THREE.MeshStandardMaterial({ color: '#7fbf7f', roughness: 1, metalness: 0 }),
    24,
  );
  const dummy = new THREE.Object3D();
  let sprout = 0;
  let row = 0;
  const placedRows = [];
  for (let attempt = 0; row < 8 && attempt < (island ? 40 : 8); attempt++) {
    const p = island ? island.rimPoint(random, 0.9 + random() * 0.9) : rimPointFor(ctx, 0.4 + random() * 0.5);
    const length = 1.2 + random() * 1.6;
    const angle = random() * Math.PI;
    const hx = Math.cos(angle) * length * 0.5;
    const hz = -Math.sin(angle) * length * 0.5;
    // A furrow whose ends would hang off the coast or touch the play corridor is skipped.
    if (island && !segmentClear(island, p.x - hx, p.z - hz, p.x + hx, p.z + hz, { inset: 0.35, road: 0.7, fort: 1.4, river: 0.6 })) continue;
    // Furrows never cross each other (crossed rows read as dropped planks).
    if (island && placedRows.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < (q.len + length) * 0.5 + 0.3)) continue;
    placedRows.push({ x: p.x, z: p.z, len: length });
    const ground = groundAt(ctx, p.x, p.z) - PLAY_DECK_Y;
    dummy.position.set(p.x, 0.15 + ground, p.z);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(length, 1, 1);
    dummy.updateMatrix();
    rows.setMatrixAt(row++, dummy.matrix);
    for (let k = 0; k < 3 && sprout < 24; k++) {
      const along = (k - 1) * length * 0.3;
      const sx = p.x + Math.cos(angle) * along;
      const sz = p.z - Math.sin(angle) * along;
      dummy.position.set(sx, groundAt(ctx, sx, sz) + 0.09, sz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sprouts.setMatrixAt(sprout, dummy.matrix);
      sprout += 1;
    }
  }
  rows.count = row;
  sprouts.count = sprout;
  group.add(rows, sprouts);
  return { group, minTier: 'medium' };
}

function buildFence(ctx) {
  const { worldWidth, worldDepth, island } = ctx;
  const group = new THREE.Group();
  group.name = 'Pasture fence';
  const material = new THREE.MeshStandardMaterial({ color: '#fff3d6', roughness: 0.9, metalness: 0 });
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.4, 0.07), material, 12);
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.04), material, 20);
  const dummy = new THREE.Object3D();
  let post = 0;
  let rail = 0;
  const addRun = (points) => {
    let prev = null;
    for (const p of points) {
      if (!p) { prev = null; continue; }
      if (post >= 12) break;
      const y = groundAt(ctx, p.x, p.z);
      dummy.position.set(p.x, y + 0.2, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(post++, dummy.matrix);
      if (prev && rail + 2 <= 20) {
        const len = Math.hypot(p.x - prev.x, p.z - prev.z);
        const yaw = -Math.atan2(p.z - prev.z, p.x - prev.x);
        const base = (y + prev.y) / 2;
        for (const h of [0.15, 0.29]) {
          dummy.position.set((p.x + prev.x) / 2, base + h, (p.z + prev.z) / 2);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(len, 1, 1);
          dummy.updateMatrix();
          rails.setMatrixAt(rail++, dummy.matrix);
        }
      }
      prev = { x: p.x, z: p.z, y };
    }
  };
  if (island) {
    // Two short runs that follow the front coast 0.7 inland; a post that would stand
    // on a road, fort, burrow or the creek breaks the run (no rail across it).
    const clear = { inset: 0.45, road: 0.9, fort: 1.6, river: 0.9 };
    for (const side of [1, -1]) {
      const pts = [];
      let th = Math.PI / 2 + side * 0.22;
      for (let i = 0; i < 6; i++) {
        const p = coastPoint(island, th, 0.7);
        pts.push(dressingClear(island, p.x, p.z, clear) ? p : null);
        th += side * (0.85 / Math.max(2, island.radiusAt(th)));
      }
      addRun(pts);
    }
  } else {
    for (let run = 0; run < 2; run++) {
      const z = worldDepth / 2 + 0.7;
      const x0 = run === 0 ? -worldWidth / 2 - 0.6 : 0.4;
      const x1 = run === 0 ? -0.4 : worldWidth / 2 + 0.6;
      const pts = [];
      for (let i = 0; i <= 4; i++) pts.push({ x: x0 + ((x1 - x0) * i) / 4, z });
      addRun(pts);
    }
  }
  posts.count = post;
  rails.count = rail;
  group.add(posts, rails);
  return { group, minTier: 'medium' };
}

function buildMist(ctx) {
  const { random, worldWidth, worldDepth } = ctx;
  const group = new THREE.Group();
  group.name = 'Morning mist';
  const count = 5;
  const geometry = new THREE.CircleGeometry(1, 18);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geometry, basicMaterial('#ffffff', { transparent: true, opacity: 0.1, depthWrite: false }), count);
  const dummy = new THREE.Object3D();
  const seeds = [];
  for (let i = 0; i < count; i++) {
    seeds.push({
      x: (random() - 0.5) * (worldWidth + 4),
      z: (random() - 0.5) * (worldDepth + 3),
      s: 1.6 + random() * 1.6,
      phase: random() * Math.PI * 2,
    });
  }
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  group.add(mesh);
  const span = worldWidth + 6;
  const update = (elapsed, reducedMotion) => {
    const t = reducedMotion ? 0 : elapsed;
    for (let i = 0; i < count; i++) {
      const seed = seeds[i];
      const drift = reducedMotion ? 0 : ((t * 0.25 + seed.phase) % span) - span / 2;
      dummy.position.set(seed.x + drift, 0.35 + i * 0.05, seed.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(seed.s * 1.6, 1, seed.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0, true);
  return { group, minTier: 'medium', update };
}


// --- island anchoring ------------------------------------------------------------
// Landmark builders bake coordinates around the legacy rectangular footprint. With a
// procedural island (ctx.island) each landmark group is moved onto the matching coast
// anchor instead: orig = where the builder put it, dir/inside = which coast and how far
// inland it should sit (negative = beyond the coast), len = strip length to shrink to fit.
const FEATURE_ANCHORS = {
  rootstack: (c) => ({ dir: 'back', x: 0, z: -c.worldDepth / 2 - 0.4, inside: 0.7 }),
  'mesa-landmark': (c) => ({ dir: 'back', x: 0.6, z: -c.worldDepth / 2 - 2.2, inside: -1.1 }),
  mirage: (c) => ({ dir: 'back', x: 0.6, z: -c.worldDepth / 2 - 2.2, inside: -1.1 }),
  // 3.4-wide base pad: 1.3 inland left half of it hanging over the coast (audit 2026-12).
  'circuit-stack': (c) => ({ dir: 'back', x: 0, z: -c.worldDepth / 2 - 0.6, inside: 1.9, footprint: 2.3 }),
  'hologram-card': (c) => ({ dir: 'right', x: c.worldWidth * 0.22, z: -c.worldDepth * 0.18, inside: 1.1 }),
  lighthouse: (c) => ({ dir: 'left', x: -c.worldWidth / 2 - 0.7, z: c.worldDepth * 0.15, inside: 0.5 }),
  dock: (c) => ({ dir: 'front', x: 0, z: c.worldDepth / 2 + 0.9, inside: 0.9, ground: false }),
  'echo-arch': (c) => ({ dir: 'back', x: 0, z: -c.worldDepth / 2 - 0.3, inside: 1.0 }),
  constellation: (c) => ({ dir: 'back', x: 0, z: -c.worldDepth / 2 - 0.8, inside: 0.5, ground: false }),
};

function anchorToIsland(group, spec, island) {
  let a = island.anchor(spec.dir, spec.inside);
  if (!a) return;
  let scale = 1;
  if (spec.footprint) {
    // Big landmark: step inland / shrink until its footprint is on land and off the
    // play corridor (audit 2026-12: circuit stack pad over the coast on 162, road on 174).
    const fit = fitLandmark(island, spec.dir, spec.inside, spec.footprint);
    a = { ...a, x: fit.x, z: fit.z };
    scale = fit.scale;
  }
  let sx = spec.len ? Math.min(1, Math.max(0.3, (a.span * 0.45 - 1.2) / spec.len)) : 1;
  if (spec.len) {
    // A straight strip on an organic coast: shrink until its whole footprint is on
    // land and off the play corridor; drop it when even a stub does not fit
    // (visual audit 2026-12: root bridges / lava channel hung off curved coasts).
    const depth = spec.depth ?? 0.5;
    const clear = { inset: 0.3, road: 0.75, fort: 1.45, river: 0.7 };
    const fits = (k) => {
      const half = (spec.len * k) / 2;
      for (let t = -1; t <= 1.0001; t += 0.125) {
        for (const dz of [-depth, 0, depth]) {
          if (!dressingClear(island, a.x + t * half, a.z + dz, clear)) return false;
        }
      }
      return true;
    };
    while (sx > 0.2 && !fits(sx)) sx -= 0.05;
    if (!fits(sx)) {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      group.clear();
      return;
    }
  }
  const groundShift = spec.inside > 0 && spec.ground !== false
    ? island.heightAt(a.x, a.z) - PLAY_DECK_Y * scale
    : 0;
  if (scale !== 1) {
    group.scale.setScalar(scale);
    group.position.set(a.x - spec.x * scale, group.position.y + groundShift, a.z - spec.z * scale);
    return;
  }
  group.scale.x = sx;
  group.position.set(a.x - spec.x * sx, group.position.y + groundShift, a.z - spec.z);
}

// --- registry ------------------------------------------------------------------

const FEATURE_BUILDERS = {
  // Forest — Rootstack Reach
  rootstack: buildRootstack,
  'root-bridges': buildRootBridges,
  logs: buildLogs,
  ferns: buildFerns,
  // Desert — Dune Step Mesa
  'mesa-landmark': buildMesaLandmark,
  mirage: buildMirage,
  tumbleweed: buildTumbleweed,
  // High-tech — Circuit Stack
  'circuit-stack': buildCircuitStack,
  conduits: buildConduits,
  'hologram-card': buildHologramCard,
  'skyline-towers': buildSkylineTowers,
  // Coast — Crescent Tide
  lighthouse: buildLighthouse,
  'tide-pools': buildTidePools,
  'wave-ribbons': buildWaveRibbons,
  dock: buildDock,
  // Crystal — Echo Geode
  'crystal-clusters': buildCrystalClusters,
  'echo-arch': buildEchoArch,
  tunnels: buildTunnels,
  'glow-mushrooms': buildGlowMushrooms,
  // Volcano — Basalt Kettle
  'basalt-columns': buildBasaltColumns,
  'lava-channel': buildLavaChannel,
  // Night — Firefly Constellation
  constellation: buildConstellation,
  fireflies: buildFireflies,
  // Shared dressing (sunrise/rain/winter/candy)
  ripples: buildRipples,
  icicles: buildIcicles,
  'frozen-pond': buildFrozenPond,
  snowman: buildSnowman,
  aurora: buildAurora,
  lollipops: buildLollipops,
  'candy-rocks': buildCandyRocks,
  frosting: buildFrosting,
  'crop-rows': buildCropRows,
  fence: buildFence,
  mist: buildMist,
};

export const FEATURE_IDS = Object.freeze(Object.keys(FEATURE_BUILDERS));

const FEATURE_MIN_TIERS = Object.freeze({
  rootstack: 'low',
  'mesa-landmark': 'low',
  'circuit-stack': 'low',
  conduits: 'low',
  'hologram-card': 'low',
  lighthouse: 'low',
  'wave-ribbons': 'low',
  'crystal-clusters': 'low',
  'echo-arch': 'low',
  'basalt-columns': 'low',
  'lava-channel': 'low',
  constellation: 'low',
  fireflies: 'low',
  lollipops: 'low',
});

/** Minimum quality tier required to build/display a feature (defaults to 'medium'). */
export function getFeatureMinTier(id) {
  return FEATURE_MIN_TIERS[id] || 'medium';
}

/**
 * Build one feature system. Returns null for unknown ids so a data typo can
 * never crash a level load. The caller owns disposal (scene-graph traversal).
 */
export function createFeatureSystem(id, ctx) {
  const builder = FEATURE_BUILDERS[id];
  if (!builder) return null;
  const system = builder(ctx);
  const anchorSpec = ctx.island && FEATURE_ANCHORS[id];
  if (anchorSpec) anchorToIsland(system.group, anchorSpec(ctx), ctx.island);
  return {
    id,
    group: system.group,
    minTier: system.minTier || getFeatureMinTier(id),
    update: system.update || null,
    applyQuality: system.applyQuality || null,
  };
}
