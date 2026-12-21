// SPDX-License-Identifier: MIT
// Pip's Pocket Forts — island meshing (Three.js). Turns the pure island model from
// island-shape.js into ONE vertex-coloured shell mesh (sand/grass top, cliff walls
// with three rock strata, rounded underside, satellite islets), one soft foam ring
// mesh and one baked accent mesh (shells, pebbles, bushes, cacti…). No textures:
// all colour is per-vertex, so the whole island costs 3 draw calls on every tier.
//
// Winding/normals: top faces up, walls face outward; normals come from
// computeVertexNormals on a shared-vertex grid, so the coast lip is softly rounded
// ("soft toy" look) while strata boundaries use duplicate rings for crisp colour bands.

import * as THREE from 'three';
import { vertexMaterial, paint } from './biome-geometry.js';
import {
  PLAY_Y, fbm2, ringNoise, mulberry32,
} from './island-shape.js';

const TAU = Math.PI * 2;
const smooth = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

class Mesher {
  constructor() {
    this.pos = [];
    this.col = [];
    this.idx = [];
  }

  vert(x, y, z, c) {
    this.pos.push(x, y, z);
    this.col.push(c.r, c.g, c.b);
    return this.pos.length / 3 - 1;
  }

  tri(a, b, c) { this.idx.push(a, b, c); }

  get triangles() { return this.idx.length / 3; }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

/** Colours for one island, derived from the biome (all THREE.Color, linear-safe via set()). */
function islandPalette(biome, style) {
  const terrain = biome.terrain || {};
  const earth = new THREE.Color(terrain.base || biome.earth);
  const rock = new THREE.Color(terrain.baseAlt || biome.rock);
  const grass = new THREE.Color(terrain.top || biome.grass);
  const grassAlt = new THREE.Color(terrain.topAlt || biome.grassLight);
  const sand = new THREE.Color(style.sand);
  const s0 = earth.clone().lerp(new THREE.Color('#ffffff'), 0.1);
  const s1 = earth.clone().lerp(rock, 0.3);
  const s2 = earth.clone().lerp(rock, 0.65).multiplyScalar(0.86);
  const deep = s2.clone().multiplyScalar(0.7);
  const stone = new THREE.Color(biome.rock).lerp(grass, 0.45);
  return { grass, grassAlt, sand, s0, s1, s2, deep, stone, earth };
}

const ROCKINESS = { island: 0.0, forest: 0.12, desert: 0.35, tech: 0.0, volcano: 0.75, crescent: 0.1, coast: 0.15, geode: 0.8 };

/**
 * Build the island shell + foam + islets. Returns { group, triangles, bottomY, drawCalls }.
 * `detail` comes from tierDetail(); the island must have been generated with the same tier.
 */
export function buildIslandShell(island, biome) {
  const { style, detail, mask, center } = island;
  // Mesh the 96-point outline at tier resolution (every `stride`-th point): same coast, fewer facets.
  const stride = detail.stride;
  const N = Math.floor(island.segments / stride);
  const radii = Float64Array.from({ length: N }, (_, i) => island.radii[i * stride]);
  const pal = islandPalette(biome, style);
  const rockiness = ROCKINESS[style.key] ?? 0.1;
  const m = new Mesher();
  const tmp = new THREE.Color();
  const seed = island.levelId * 977 + 13;

  // ---- top surface rings (outer → inner) ----
  const beachW = Math.min(1.05, style.beach);
  const fixed = stride >= 3 ? [0, 0.45, beachW * 1.1] : [0, 0.26, 0.6, beachW * 0.8, beachW * 1.2, beachW + 0.9];
  const insets = [];
  for (const d of fixed) if (!insets.length || d - insets[insets.length - 1] > 0.18) insets.push(d);
  const dFix = insets[insets.length - 1];
  const sorted = Array.from(radii).sort((a, b) => a - b);
  const rRef = sorted[Math.floor(sorted.length * 0.85)];
  const inner = Math.max(1, Math.round((rRef - dFix) / detail.step) - 1);

  const ux = new Float64Array(N);
  const uz = new Float64Array(N);
  for (let i = 0; i < N; i++) { ux[i] = island.cosT[i * stride]; uz[i] = island.sinT[i * stride]; }

  const colorAt = (x, z, ins, y) => {
    const mott = fbm2(x * 0.32 + 4.7, z * 0.32 - 2.2, seed, 2);
    tmp.copy(pal.grass).lerp(pal.grassAlt, smooth(mott, 0.3, 0.8) * 0.8);
    const fd = mask.flatDistance(x, z);
    tmp.lerp(pal.grassAlt, 0.22 * (1 - smooth(fd, 0, 1.6)));
    const rel = (y - PLAY_Y);
    if (rel > 0.04 && rockiness > 0) tmp.lerp(pal.stone, smooth(rel, 0.08, 0.6) * rockiness + (style.key === 'geode' ? 0.3 * smooth(ins, 1.5, 0.2) : 0));
    const beachT = 1 - smooth(ins + (fbm2(x * 0.7, z * 0.7, seed + 9, 2) - 0.5) * 0.45, beachW * 0.45, beachW * 0.95);
    if (beachT > 0) tmp.lerp(pal.sand, beachT);
    return tmp;
  };

  const rings = []; // arrays of vertex indices
  const ringInset = [];
  const pushRing = (pointAt, insAt) => {
    const ring = [];
    for (let i = 0; i < N; i++) {
      const [x, z] = pointAt(i);
      const ins = insAt(i, x, z);
      const y = island.heightAt(x, z, Math.max(0, ins));
      ring.push(m.vert(x, y, z, colorAt(x, z, ins, y)));
    }
    rings.push(ring);
  };
  for (const d of insets) {
    pushRing(
      (i) => [center.x + ux[i] * radii[i] - ux[i] * d, center.z + uz[i] * radii[i] - uz[i] * d],
      () => d,
    );
    ringInset.push(d);
  }
  for (let j = 1; j <= inner; j++) {
    const f = 1 - j / (inner + 1);
    pushRing((i) => {
      const rho = Math.max(0.05, (radii[i] - dFix) * f);
      return [center.x + ux[i] * rho, center.z + uz[i] * rho];
    }, (i, x, z) => island.inset(x, z));
  }
  const centreY = island.heightAt(center.x, center.z);
  const centreVert = m.vert(center.x, centreY, center.z, colorAt(center.x, center.z, 8, centreY));
  const connect = (a, b, flip = false) => {
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      if (flip) { m.tri(a[i], b[i], b[j]); m.tri(a[i], b[j], a[j]); } else { m.tri(a[i], b[j], b[i]); m.tri(a[i], a[j], b[j]); }
    }
  };
  // Outer ring is index 0; "outer → inner" with up-facing winding.
  for (let k = 0; k < rings.length - 1; k++) connect(rings[k], rings[k + 1], true);
  const last = rings[rings.length - 1];
  for (let i = 0; i < N; i++) m.tri(last[i], centreVert, last[(i + 1) % N]);

  // ---- cliff wall: lip (shared ring 0) → 3 strata bands → rounded underside ----
  const D = style.cliff.depth;
  const rough = style.cliff.rough;
  const bulge = style.cliff.bulge;
  const rowDefs = [
    { f: 0.14, c: pal.s0, dup: false },
    { f: 0.34, c: pal.s0, dup: true, c2: pal.s1 },
    { f: 0.68, c: pal.s1, dup: true, c2: pal.s2 },
    { f: 1.0, c: pal.s2, dup: false },
  ];
  const wallRow = (f, color, k) => {
    const row = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU;
      const nd = 1 + (ringNoise(th, 3.1, seed + k * 17, 2) - 0.5) * 2 * rough;
      const out = bulge * D * Math.sin(Math.PI * Math.min(1, f * 1.15)) - style.cliff.taper * D * f * f;
      const r = radii[i] + out * nd;
      const y = -0.02 - D * f * nd;
      tmp.copy(color).multiplyScalar(0.94 + 0.12 * ringNoise(th * 1.0, 5.3, seed + k, 2));
      row.push(m.vert(center.x + ux[i] * r, y, center.z + uz[i] * r, tmp));
    }
    return row;
  };
  let prev = rings[0];
  let rowIndex = 0;
  for (const def of rowDefs) {
    const a = wallRow(def.f, def.c, rowIndex++);
    connect(prev, a, false);
    if (def.dup) {
      prev = wallRow(def.f, def.c2, rowIndex++);
    } else prev = a;
  }
  // Underside: two rounded rings and a tip (soft toy hull).
  const underRows = [[0.62, 0.34], [0.3, 0.78]];
  let bottomY = -0.02 - D;
  for (const [shrink, drop] of underRows.slice(0, detail.hills ? 2 : 1)) {
    const row = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU;
      const nd = 1 + (ringNoise(th, 2.3, seed + 71, 2) - 0.5) * 0.5;
      const r = (radii[i] + (style.cliff.taper * -D)) * shrink + 0.2;
      const y = -0.02 - D - drop * nd * (1 + D * 0.15);
      bottomY = Math.min(bottomY, y);
      row.push(m.vert(center.x + ux[i] * r, y, center.z + uz[i] * r, pal.deep));
    }
    connect(prev, row, false);
    prev = row;
  }
  const tipY = bottomY - 0.35;
  bottomY = tipY;
  const tip = m.vert(center.x, tipY, center.z, pal.deep);
  for (let i = 0; i < N; i++) m.tri(prev[i], prev[(i + 1) % N], tip);
  // wall + underside triangles reuse `connect(prev,a,false)` winding → outward faces.

  // ---- satellite islets ----
  for (const islet of island.islets.slice(0, detail.islets)) buildIslet(m, islet, pal, detail);

  const geometry = m.geometry();
  const shell = new THREE.Mesh(geometry, vertexMaterial());
  shell.name = 'Island shell';
  shell.castShadow = true;
  shell.receiveShadow = true;

  const group = new THREE.Group();
  group.name = `Island ${island.levelId} (${style.key})`;
  group.add(shell);
  let triangles = m.triangles;
  let drawCalls = 1;

  if (style.foam) {
    const foam = buildFoam(island);
    group.add(foam.mesh);
    triangles += foam.triangles;
    drawCalls += 1;
  }
  return { group, triangles, bottomY, drawCalls };
}

function buildIslet(m, islet, pal, detail) {
  const n = detail.stride === 1 ? 18 : detail.stride === 2 ? 12 : 8;
  const rand = mulberry32(islet.seed);
  const radii = [];
  for (let i = 0; i < n; i++) radii.push(islet.r * (0.82 + rand() * 0.36));
  const tmp = new THREE.Color();
  const ring = (rScale, y, color, shift = 0) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const th = (i / n) * TAU;
      const r = radii[i] * rScale;
      tmp.copy(color);
      out.push(m.vert(islet.x + Math.cos(th) * r + shift, y, islet.z + Math.sin(th) * r, tmp));
    }
    return out;
  };
  const link = (a, b) => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.tri(a[i], b[j], b[i]); m.tri(a[i], a[j], b[j]);
    }
  };
  const topColor = islet.kind === 'bar' ? pal.sand : pal.grass;
  const lipColor = pal.sand;
  const lip = ring(1, -0.02, lipColor);
  const wall = ring(0.96, islet.kind === 'bar' ? -0.35 : -0.55, pal.s1);
  const base = ring(0.6, islet.kind === 'bar' ? -0.6 : -1.0, pal.s2);
  link(lip, wall); link(wall, base);
  const tip = m.vert(islet.x, islet.kind === 'bar' ? -0.85 : -1.45, islet.z, pal.deep);
  for (let i = 0; i < n; i++) m.tri(base[i], base[(i + 1) % n], tip);
  // Top cap: sand rim inside, grass dome in the middle (rock islets only).
  const rimTop = ring(0.78, 0.04, islet.kind === 'bar' ? pal.sand : topColor);
  link(rimTop, lip);
  const cy = islet.kind === 'bar' ? 0.03 : 0.12;
  const c = m.vert(islet.x, cy, islet.z, topColor);
  for (let i = 0; i < n; i++) m.tri(rimTop[i], c, rimTop[(i + 1) % n]);
}

/** Soft foam skirt hugging the coast: white→transparent alpha ramp (one transparent mesh). */
function buildFoam(island) {
  const stride = island.detail.stride;
  const N = Math.floor(island.segments / stride);
  const center = island.center;
  const radii = Float64Array.from({ length: N }, (_, i) => island.radii[i * stride]);
  const pos = [];
  const col = [];
  const idx = [];
  const rings = stride >= 3 ? [[0, 0.55], [0.55, 0.0]] : [[0, 0.62], [0.28, 0.4], [0.62, 0.0]];
  for (const [out, alpha] of rings) {
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU;
      const wob = 1 + 0.18 * (ringNoise(th, 6.5, island.levelId + 5, 2) - 0.5);
      const r = radii[i] + out * wob + 0.04;
      pos.push(center.x + Math.cos(th) * r, -0.05, center.z + Math.sin(th) * r);
      col.push(1, 1, 1, alpha);
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const a = k * N + i; const a2 = k * N + j; const b = (k + 1) * N + i; const b2 = (k + 1) * N + j;
      idx.push(a, a2, b2, a, b2, b);
    }
  }
  for (const islet of island.islets.slice(0, island.detail.islets)) {
    const n = stride >= 3 ? 8 : 14;
    const base = pos.length / 3;
    for (const [out, alpha] of [[0, 0.62], [0.5, 0]]) {
      for (let i = 0; i < n; i++) {
        const th = (i / n) * TAU;
        pos.push(islet.x + Math.cos(th) * (islet.r + out), -0.05, islet.z + Math.sin(th) * (islet.r + out));
        col.push(1, 1, 1, alpha);
      }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(base + i, base + j, base + n + j, base + i, base + n + j, base + n + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'Island foam';
  mesh.renderOrder = -1;
  return { mesh, triangles: idx.length / 3 };
}

// --- accents: one baked, vertex-coloured mesh ----------------------------------------

const templateCache = new Map();

function template(kind) {
  if (templateCache.has(kind)) return templateCache.get(kind);
  // Positional shorthand: (geometry, colour, x, y, z, sx, sy, sz, rotX, rotZ) keeps the template table compact.
  // oxlint-disable-next-line max-params
  const P = (g, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.scale(sx, sy, sz);
    if (rx) geo.rotateX(rx);
    if (rz) geo.rotateZ(rz);
    geo.translate(x, y, z);
    return paint(geo, color);
  };
  let parts;
  switch (kind) {
    case 'pebble': parts = [P(new THREE.IcosahedronGeometry(0.12, 0), '#b4aec0', 0, 0.05, 0, 1.3, 0.7, 1), P(new THREE.IcosahedronGeometry(0.07, 0), '#9a94a8', 0.17, 0.03, 0.08, 1, 0.7, 1)]; break;
    case 'bush': parts = [P(new THREE.IcosahedronGeometry(0.26, 0), '#4f9f68', 0, 0.16, 0, 1.2, 0.8, 1.1), P(new THREE.IcosahedronGeometry(0.18, 0), '#67b57b', 0.2, 0.12, 0.1)]; break;
    case 'shell': parts = [P(new THREE.ConeGeometry(0.11, 0.1, 7), '#ffd9d0', 0, 0.05, 0, 1.2, 0.8, 1), P(new THREE.SphereGeometry(0.05, 5, 4), '#fff0e6', 0.14, 0.03, 0.05)]; break;
    case 'cactus': parts = [P(new THREE.CylinderGeometry(0.07, 0.085, 0.5, 6), '#5aa06a', 0, 0.25), P(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 5), '#6bb27a', 0.14, 0.3, 0, 1, 1, 1, 0, Math.PI / 2), P(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 5), '#6bb27a', 0.22, 0.38), P(new THREE.SphereGeometry(0.045, 5, 4), '#ff9eb5', 0, 0.52)]; break;
    case 'fern': parts = [0, 1, 2, 3, 4].map((i) => P(new THREE.ConeGeometry(0.05, 0.36, 4), i % 2 ? '#4e9a62' : '#3f8a55', Math.cos(i * 1.26) * 0.1, 0.12, Math.sin(i * 1.26) * 0.1, 1, 1, 0.5, Math.sin(i * 1.26) * 0.9, -Math.cos(i * 1.26) * 0.9)); break;
    case 'reed': parts = [0, 1, 2].map((i) => P(new THREE.ConeGeometry(0.025, 0.46, 4), '#7d9a5a', (i - 1) * 0.07, 0.23, (i % 2) * 0.05, 1, 1, 1, 0, (i - 1) * 0.12)); break;
    case 'ember': parts = [P(new THREE.IcosahedronGeometry(0.14, 0), '#3a2428', 0, 0.07, 0, 1.2, 0.8, 1), P(new THREE.ConeGeometry(0.04, 0.12, 4), '#ff8a5c', 0.05, 0.17, 0)]; break;
    case 'crystal': parts = [P(new THREE.OctahedronGeometry(0.11, 0), '#c9b8ff', 0, 0.2, 0, 1, 2.1, 1), P(new THREE.OctahedronGeometry(0.08, 0), '#8fd8ff', 0.13, 0.14, 0.05, 1, 1.9, 1, 0, 0.3), P(new THREE.OctahedronGeometry(0.07, 0), '#e0d4ff', -0.1, 0.12, 0.06, 1, 1.7, 1, 0, -0.35)]; break;
    case 'snow': parts = [P(new THREE.IcosahedronGeometry(0.2, 0), '#ffffff', 0, 0.06, 0, 1.3, 0.55, 1.1), P(new THREE.IcosahedronGeometry(0.11, 0), '#eef5ff', 0.2, 0.04, 0.05, 1, 0.6, 1)]; break;
    case 'gumdrop': parts = [P(new THREE.SphereGeometry(0.12, 6, 4), '#ffd0e6', 0, 0.09, 0, 1, 0.85, 1), P(new THREE.SphereGeometry(0.08, 6, 4), '#b8f3ef', 0.17, 0.06, 0.04, 1, 0.85, 1)]; break;
    case 'node': parts = [P(new THREE.BoxGeometry(0.22, 0.1, 0.22), '#c8d6ef', 0, 0.05), P(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 6), '#38e8d8', 0, 0.12)]; break;
    case 'glow': parts = [P(new THREE.IcosahedronGeometry(0.1, 0), '#ffe9a6', 0, 0.1), P(new THREE.CylinderGeometry(0.02, 0.03, 0.12, 4), '#8fa8c8', 0, 0.05)]; break;
    case 'driftwood': parts = [P(new THREE.CylinderGeometry(0.035, 0.045, 0.5, 5), '#a98458', 0, 0.04, 0, 1, 1, 1, 0, Math.PI / 2)]; break;
    default: parts = [P(new THREE.IcosahedronGeometry(0.1, 0), '#bbbbbb', 0, 0.05)];
  }
  const geos = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  let count = 0;
  for (const g of geos) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  for (const p of parts) p.dispose();
  const t = { pos, col, count };
  templateCache.set(kind, t);
  return t;
}

const GUMDROP_TINTS = ['#ffd0e6', '#d7c5ff', '#b8f3ef', '#fff3a6'].map((c) => new THREE.Color(c));

/** Which accent kind for a scatter point (shore: shells/pebbles/driftwood; inland: biome accent/bush/pebble). */
function accentKind(style, spot) {
  const pick = spot.pick;
  if (spot.zone === 'beach') {
    if (style.scatter.accent === 'reed') return pick < 0.5 ? 'reed' : 'pebble';
    if (style.key === 'volcano' || style.key === 'geode' || style.key === 'tech') return pick < 0.7 ? 'pebble' : style.scatter.accent;
    return pick < 0.5 ? 'shell' : pick < 0.88 ? 'pebble' : 'driftwood';
  }
  if (pick < 0.5) return style.scatter.accent;
  if (pick < 0.72) return style.key === 'desert' || style.key === 'tech' ? style.scatter.accent : 'bush';
  return 'pebble';
}

/** Bake all accents into a single merged, vertex-coloured mesh (1 draw call). */
export function buildAccentMesh(island, spots) {
  const style = island.style;
  const parts = [];
  let total = 0;
  for (const spot of spots) {
    const kind = accentKind(style, spot);
    const t = template(kind);
    parts.push({ spot, t, kind });
    total += t.count;
  }
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const { spot, t, kind } of parts) {
    const cs = Math.cos(spot.rotation);
    const sn = Math.sin(spot.rotation);
    const s = spot.scale * (kind === 'cactus' ? 1.1 : 1);
    const y0 = island.heightAt(spot.x, spot.z, spot.inset) - 0.01;
    const tint = kind === 'gumdrop' ? GUMDROP_TINTS[Math.floor(spot.pick * 40) % GUMDROP_TINTS.length] : null;
    for (let v = 0; v < t.count; v++) {
      const px = t.pos[v * 3] * s;
      const py = t.pos[v * 3 + 1] * s;
      const pz = t.pos[v * 3 + 2] * s;
      pos[(o + v) * 3] = spot.x + px * cs + pz * sn;
      pos[(o + v) * 3 + 1] = y0 + py;
      pos[(o + v) * 3 + 2] = spot.z - px * sn + pz * cs;
      const k = 0.92 + (spot.pick * 7 % 1) * 0.16;
      col[(o + v) * 3] = (tint ? tint.r : t.col[v * 3]) * k;
      col[(o + v) * 3 + 1] = (tint ? tint.g : t.col[v * 3 + 1]) * k;
      col[(o + v) * 3 + 2] = (tint ? tint.b : t.col[v * 3 + 2]) * k;
    }
    o += t.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, vertexMaterial({ flatShading: true }));
  mesh.name = 'Island accents';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, triangles: total / 3 };
}
