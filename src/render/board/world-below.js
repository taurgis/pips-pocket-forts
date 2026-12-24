/**
 * @file The world far below the floating island: sea with small isles, woods,
 * dunes, a city by night, rivers of lava. One mesh without a lamp: light, haze
 * and the shade of our own island are painted into its corners.
 *
 * It is made in steps (a generator), so that no single step holds up an old
 * tablet. The corner colours are screen colours (sRGB): the mesh looks the same
 * drawn straight to the screen and drawn into the picture of render/backdrop.js.
 */

import * as THREE from 'three';
import { LANDS } from './world-lands.js';

const DEEP = -13;
const WIDE = 150;
/** Vertices to make before the next step is offered. */
const STEP = 9000;

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Smooth hills and hollows, -1 to 1. */
function noise(seed) {
  const at = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const soft = (t) => t * t * (3 - 2 * t);
  const one = (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = soft(x - i);
    const v = soft(y - j);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return (top + (low - top) * v) * 2 - 1;
  };
  return (x, y) => one(x, y) * 0.72 + one(x * 2.3 + 7, y * 2.3 + 3) * 0.3 + one(x * 5.1, y * 5.1) * 0.1;
}

/** Linear light to screen colour, from a table: `pow` per corner is too slow. */
const SCREEN = new Float32Array(1025);
for (let i = 0; i <= 1024; i += 1) {
  const c = i / 1024;
  SCREEN[i] = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}
// Fine steps where the eye sees them: the table is read at the square root.
const DARK = new Float32Array(1025);
for (let i = 0; i <= 1024; i += 1) {
  const c = (i / 1024) ** 2;
  DARK[i] = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}
const screen = (c) => (c >= 0.25 ? SCREEN[Math.min(1024, Math.round(c * 1024))] : DARK[Math.round(Math.sqrt(Math.max(0, c)) * 1024)]);

/** A flat unlit material that puts the painted screen colours on the screen as they are. */
function paintedMaterial() {
  return new THREE.ShaderMaterial({
    // Behind the filters of the high tier the picture is in linear light (render/backdrop.js).
    uniforms: { uLinear: { value: false } },
    vertexShader: `attribute vec3 paint; varying vec3 vPaint;
      void main() { vPaint = paint; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: `uniform bool uLinear; varying vec3 vPaint;
      void main() {
        gl_FragColor = vec4( vPaint, 1.0 );
        if ( uLinear ) gl_FragColor = sRGBTransferEOTF( gl_FragColor );
      }`,
    fog: false,
    toneMapped: false,
  });
}

/**
 * @param {object} biome with `id` and `sky`
 * @param {{ seed: number, tier: string, width: number, depth: number }} options
 *   `width`, `depth` of our own island, for its shade
 * @yields {number} the number of corners made so far, between parts
 * @returns {Generator<number, THREE.Mesh>} which returns the mesh
 */
export function* worldBelowSteps(biome, { seed, tier, width, depth }) {
  const land = LANDS[biome.id] || LANDS.meadow;
  const cells = tier === 'high' ? 72 : 56;
  const few = tier === 'high' ? 1 : 0.75;
  const height = noise(seed);
  const size = land.size || 5.5;
  const up = land.rise || 1.1;
  const sky = new THREE.Color(biome.sky);
  const bands = land.bands.map(([from, colour]) => [from, new THREE.Color(colour)]);
  const shore = land.river ? 0.1 : 0.2;
  const levelAt = (x, z) => {
    const h = height(x / size, z / size);
    return land.river ? Math.abs(h) * 1.25 : h;
  };
  const dune = (x, z) => (land.dunes ? 0.55 * Math.abs(Math.sin(x * 0.42 + z * 0.75 + 1.6 * height(x / 9, z / 9))) : 0);
  const topAt = (x, z, h = levelAt(x, z)) => DEEP + (h > shore ? (0.18 + (h - shore) * 2.2 + dune(x, z)) * up : 0);

  let position = new Float32Array(3 * 96000);
  let paint = new Float32Array(3 * 96000);
  let used = 0;
  let offered = 0;
  const grow = () => {
    const [p, c] = [new Float32Array(position.length * 2), new Float32Array(paint.length * 2)];
    p.set(position);
    c.set(paint);
    position = p;
    paint = c;
  };
  /** Our island throws its shade on what lies below; the light comes from the left. */
  const shade = (x, z) => {
    const r = Math.hypot((x - 3) / (width * 0.62), (z + 1.5) / (depth * 0.62));
    return 1 - 0.22 * Math.max(0, Math.min(1, (1.45 - r) / 0.6));
  };
  const haze = land.haze ?? 0.24;
  const hazeAt = (x, z) => {
    const far = Math.min(1, Math.sqrt(x * x + z * z) / 62);
    return Math.min(1, haze + far * far * far * 0.8);
  };
  // A path of light on the water, running away from the eye.
  const glint = land.glint ? new THREE.Color(land.glint) : null;
  const glintAt = (x, z) => {
    const across = (x * 0.87 - z * 0.5 + 9 + Math.sin(z * 1.7 + x * 0.4) * 0.8) / 4.6;
    return 0.75 * Math.max(0, 1 - across * across);
  };
  const corner = (p, tint, light, wet) => {
    if (used === position.length) grow();
    const x = p[0];
    const z = p[2];
    const bright = (1 + light) * shade(x, z);
    const air = hazeAt(x, z);
    let r = tint.r * bright;
    let g = tint.g * bright;
    let b = tint.b * bright;
    if (glint && wet) {
      const k = glintAt(x, z);
      r += (glint.r - r) * k;
      g += (glint.g - g) * k;
      b += (glint.b - b) * k;
    }
    position[used] = x;
    position[used + 1] = p[1];
    position[used + 2] = z;
    paint[used] = screen(r + (sky.r - r) * air);
    paint[used + 1] = screen(g + (sky.g - g) * air);
    paint[used + 2] = screen(b + (sky.b - b) * air);
    used += 3;
  };
  const tri = (a, b, c, tint, light = 0, wet = false) => {
    corner(a, tint, light, wet);
    corner(b, tint, light, wet);
    corner(c, tint, light, wet);
  };
  /** True when enough was made to offer a pause. */
  const full = () => {
    if (used - offered < STEP * 3) return false;
    offered = used;
    return true;
  };

  // Small cells under the island, wide ones far off.
  const spread = (k) => { const s = (k / cells) * 2 - 1; return (0.34 * s + 0.66 * s ** 3) * WIDE * 0.5; };
  const grid = [];
  for (let j = 0; j <= cells; j += 1) {
    for (let i = 0; i <= cells; i += 1) {
      const x = spread(i) + (j % 2) * 0.5 * (spread(Math.min(cells, i + 1)) - spread(Math.min(cells - 1, i)));
      const z = spread(j);
      const h = levelAt(x, z);
      grid.push([x, topAt(x, z, h), z, h]);
    }
    if (j % 16 === 15) yield 0;
  }
  yield 0;
  /** Cut a face where one colour ends and the next begins, so that a coast is a clean line. */
  const cut = (points, at, above) => {
    const kept = [];
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const q = points[(i + 1) % points.length];
      const inside = above ? p[3] >= at : p[3] < at;
      const next = above ? q[3] >= at : q[3] < at;
      if (inside) kept.push(p);
      if (inside !== next) {
        const k = (at - p[3]) / (q[3] - p[3]);
        kept.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k, at]);
      }
    }
    return kept;
  };
  const face = (a, b, c) => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    const lit = Math.max(-0.2, Math.min(0.12, ((-nx * 0.6 + ny * 0.6 + nz * 0.3) / l - 0.6) * 0.5));
    const low = Math.min(a[3], b[3], c[3]);
    const high = Math.max(a[3], b[3], c[3]);
    // Soft where the slope meets the water: a steep face there draws a dark streak.
    const light = lit * (0.15 + 0.85 * Math.max(0, Math.min(1, (low - shore) / 0.3)));
    for (let n = 0; n < bands.length; n += 1) {
      const from = bands[n][0];
      const to = n + 1 < bands.length ? bands[n + 1][0] : 99;
      if (high < from || low >= to) continue;
      let piece = [a, b, c];
      if (low < from) piece = cut(piece, from, true);
      if (high >= to) piece = cut(piece, to, false);
      const wet = from < shore - 0.01;
      for (let k = 1; k + 1 < piece.length; k += 1) tri(piece[0], piece[k], piece[k + 1], bands[n][1], light, wet);
    }
  };
  const row = cells + 1;
  for (let j = 0; j < cells; j += 1) {
    for (let i = 0; i < cells; i += 1) {
      const a = grid[j * row + i];
      const b = grid[j * row + i + 1];
      const c = grid[(j + 1) * row + i + 1];
      const d = grid[(j + 1) * row + i];
      if (j % 2) { face(a, d, c); face(a, c, b); } else { face(a, d, b); face(b, d, c); }
    }
    if (full()) yield used / 3;
  }

  // What stands on it.
  const pick = random(seed * 97 + 11);
  const place = () => [(pick() - 0.5) * 78, (pick() - 0.5) * 66];
  /** A point or a round crown of `n` sides, lit from the left. */
  const cone = (x, y, z, r, high, tint, n = 6, round = false) => {
    const ring = (k, wide, rise) => [x + Math.cos((k / n) * Math.PI * 2) * r * wide, y + high * rise, z + Math.sin((k / n) * Math.PI * 2) * r * wide];
    const top = [x, y + high, z];
    for (let k = 0; k < n; k += 1) {
      const light = -0.07 - 0.15 * Math.cos(((k + 0.5) / n) * Math.PI * 2 - 0.5);
      if (round) {
        tri(ring(k + 1, 1, 0), ring(k, 1, 0), ring(k, 0.74, 0.7), tint, light - 0.06);
        tri(ring(k + 1, 1, 0), ring(k, 0.74, 0.7), ring(k + 1, 0.74, 0.7), tint, light - 0.06);
        tri(ring(k + 1, 0.74, 0.7), ring(k, 0.74, 0.7), top, tint, light + 0.1);
      } else tri(ring(k + 1, 1, 0), ring(k, 1, 0), top, tint, light);
    }
  };
  if (land.trees) {
    const tints = land.trees.map((c) => new THREE.Color(c));
    const many = (land.wood ? 620 : 900) * few;
    for (let n = 0; n < many; n += 1) {
      const [x, z] = place();
      const h = levelAt(x, z);
      if (h >= (land.wood ? 0.2 : 0.33)) {
        const r = (land.wood ? 0.6 : 0.34) + pick() * 0.3;
        cone(x, topAt(x, z, h) - 0.05, z, r, r * (land.round ? 1.2 : 2.3), tints[n % tints.length], land.wood ? 6 : 5, land.round);
      }
      if (full()) yield used / 3;
    }
  }
  if (land.spikes) {
    const tints = land.spikes.map((c) => new THREE.Color(c));
    for (let n = 0; n < 260 * few; n += 1) {
      const [x, z] = place();
      if (levelAt(x, z) >= 0.3) cone(x, topAt(x, z) - 0.1, z, 0.3 + pick() * 0.4, 1.2 + pick() * 2.2, tints[n % tints.length], 4);
      if (full()) yield used / 3;
    }
  }
  const tile = (x, z, a, b, y, tint, light) => {
    tri([x - a, y, z - b], [x - a, y, z + b], [x + a, y, z + b], tint, light);
    tri([x - a, y, z - b], [x + a, y, z + b], [x + a, y, z - b], tint, light);
  };
  // Short flecks of light lie on the water along that path.
  if (glint) {
    for (let n = 0; n < 2600 * few; n += 1) {
      const x = (pick() - 0.5) * 60;
      const z = (pick() - 0.5) * 60;
      const k = glintAt(x, z);
      if (k < 0.3 || pick() > k || levelAt(x, z) > 0) continue;
      tile(x, z, 0.14 + pick() * 0.3, 0.05, DEEP + 0.03, glint, 0.06);
      if (full()) yield used / 3;
    }
  }
  if (land.lights) {
    const tints = land.lights.map((c) => new THREE.Color(c));
    for (let n = 0; n < 700 * few; n += 1) {
      const [x, z] = place();
      const h = levelAt(x, z);
      if (h < 0.24 || h > 0.42) continue;
      const r = 0.09 + pick() * 0.09;
      tile(x, z, r, r, topAt(x, z, h) + 0.12, tints[n % tints.length], 0);
    }
  }
  if (land.city) {
    const [roof, glow, warm] = [land.roof, land.glow, land.warm].map((c) => new THREE.Color(c));
    const block = 3.4;
    const many = 12;
    const long = block * (many + 0.5);
    for (let j = -many; j <= many; j += 1) {
      // A few lit streets, not a grid of them: lines draw the eye.
      if (j % 3 === 0) tile(0, (j + 0.5) * block, long, 0.06, DEEP + 0.03, j % 2 ? warm : glow, 0);
      if (j % 4 === 0) tile((j + 0.5) * block, 0, 0.06, long, DEEP + 0.03, glow, 0);
      for (let i = -many; i <= many; i += 1) {
        const w = 0.7 + pick() * 0.65;
        const d = 0.7 + pick() * 0.65;
        const x = i * block;
        const z = j * block;
        const y = DEEP + 0.6 + pick() ** 2 * 4.5;
        const light = -0.15 + pick() * 0.25;
        tile(x, z, w, d, y, roof, light + 0.15);
        const wall = (p, q, k) => {
          tri([p[0], DEEP, p[1]], [q[0], DEEP, q[1]], [q[0], y, q[1]], roof, k);
          tri([p[0], DEEP, p[1]], [q[0], y, q[1]], [p[0], y, p[1]], roof, k);
        };
        wall([x - w, z + d], [x + w, z + d], light - 0.2);
        wall([x + w, z + d], [x + w, z - d], light - 0.3);
        wall([x - w, z - d], [x - w, z + d], light - 0.05);
        if (pick() < 0.3) tile(x + (pick() - 0.5) * w, z + (pick() - 0.5) * d, 0.13, 0.13, y + 0.03, pick() < 0.5 ? glow : warm, 0);
      }
      if (full()) yield used / 3;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position.slice(0, used), 3));
  geometry.setAttribute('paint', new THREE.BufferAttribute(paint.slice(0, used), 3));
  const mesh = new THREE.Mesh(geometry, paintedMaterial());
  mesh.name = 'World below';
  mesh.frustumCulled = false;
  return mesh;
}

/** The same world in one go. */
export function createWorldBelow(biome, options) {
  const steps = worldBelowSteps(biome, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
