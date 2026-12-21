// SPDX-License-Identifier: MIT
// Tunnel hills (presentation only, build-time, no GPU objects).
//
// Secret-tunnel links are two small burrows (earth rim + dark hole) with a
// dotted molehill trail between them: animals hop in one hole and pop out of
// the other. Roads that dip under a crossing road keep the short stone-arched
// mounds below. (Historic note: secret tunnels used to be one long hill.)
//
// A dip tunnel reads as "a hill with a tunnel through it": an irregular,
// rounded hill (2-3 humps, wider than the road, grassy crown, boulders at the
// foot, bushes and one tree on top) with a big stone-arched, near-black mouth at
// each end that faces along the road. Everything is emitted into the SAME road
// buffers through a tiny `sink` (vertex + tri + box), so the draw call count
// never changes. Styles (aStyle) are shaded in PathBatch's road fragment shader.
//
// Also exports the portal "sites" the island scatter uses to keep trees and
// props out of a cone in front of every mouth (and off the hill itself).

import { sampleRoad } from './road-geometry.js';
import { hiddenSpans } from './road-grade.js';

/** Extra aStyle codes (road-mesh STYLE re-exports them). */
export const HILL_STYLE = Object.freeze({ MOUND: 8, ROCK: 9, LEAF: 10, TRUNK: 11, MOUTH: 12, KEY: 13, DIRT: 14 });
const BLOCK = 4;
const LANTERN = 6;

const HILL_BASE = 0.07; // buried foot of the hill (the grass top is 0.13)
/** The portal face stands this far inside the hidden span (arch front = span start). */
export const GATE_FACE = 0.4;
/** Stone arch: stilted round arch. Opening = 2 * inner wide, spring + inner tall. */
export const ARCH = Object.freeze({ spring: 0.38, inner: 0.46, outer: 0.66, depth: 0.4, tube: 0.8 });
/** Hill height above HILL_BASE at a portal face; the humps only ever add to it. */
export const HILL_END_HEIGHT = 1.3;
/** Tallest cadet incl. hat/ears above the road top (tests: hill is taller along the whole span). */
export const ANIMAL_HEIGHT = 0.75;
/** Default game camera heading (xz, toward the camera): mouths turn up to SKEW_MAX toward it. */
const CAM = [8 / Math.hypot(8, 20), 20 / Math.hypot(8, 20)];
const SKEW_FROM = (50 * Math.PI) / 180;
const SKEW_MAX = (55 * Math.PI) / 180;
const SKEW_LEN = 1.0;
/** Tube floor: just above the island ground (0.13), or the ground plane would show through the mouth. */
const TUBE_FLOOR = 0.14;
const HILL_MIN_HALF = 0.8;
const HILL_WANT_HALF = 1.4;

// --- deterministic noise ---------------------------------------------------------

function rnd(seed, a, b = 0) {
  let h = (seed ^ Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise1(seed, x) {
  const i = Math.floor(x);
  const f = x - i;
  const s = f * f * (3 - 2 * f);
  return rnd(seed, i) * (1 - s) + rnd(seed, i + 1) * s;
}
function noise2(seed, x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = rnd(seed, ix, iy) * (1 - sx) + rnd(seed, ix + 1, iy) * sx;
  const b = rnd(seed, ix, iy + 1) * (1 - sx) + rnd(seed, ix + 1, iy + 1) * sx;
  return a * (1 - sy) + b * sy;
}
function ease(x) {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

// --- level-of-detail ---------------------------------------------------------------

/** Mesh density per quality tier (build-time only; one merged buffer either way). */
export function hillDetail(tier) {
  if (tier === 'low') return { cols: 11, row: 0.2, bushes: 1, boulders: 3, tree: true };
  if (tier === 'medium') return { cols: 13, row: 0.15, bushes: 3, boulders: 5, tree: true };
  return { cols: 15, row: 0.12, bushes: 4, boulders: 7, tree: true };
}

// --- palette ---------------------------------------------------------------------------

function hexToRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(c) {
  return `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
}
function mix(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

const LEAF_BY_BIOME = {
  winter: '#2f6a5a', desert: '#8a9a4a', boss: '#5a4a3e', candy: '#ff8fbd', night: '#2c5a52', neon: '#3a8f9f', crystal: '#7a6fc0',
};
const ROCK_BY_BIOME = {
  winter: '#8a9bb8', desert: '#c28a55', boss: '#4a3a40', candy: '#d6b4ec', night: '#4a5c80', crystal: '#8a7fb8',
};

/**
 * Biome-aware hill materials: grass top (existing terrain colour), rock, foliage
 * and a cap (snow on winter). Plain hex strings; PathBatch turns them into uniforms.
 */
export function hillPalette(biome) {
  const id = biome?.id || 'meadow';
  const top = biome?.terrain?.top || biome?.grass || '#83cfa0';
  const rockBase = ROCK_BY_BIOME[id] || mix('#8f8e8a', biome?.rock || '#8f8e8a', 0.3);
  const leaf = LEAF_BY_BIOME[id] || mix(mix(top, '#2f7d46', 0.65), '#16301c', 0.25);
  return { top, rock: rockBase, leaf, snow: id === 'winter' ? 0.95 : 0, dust: id === 'desert' ? '#e7cf9a' : '#d9d2bf' };
}

/**
 * Signed yaw (rad) by which the last rows of a hill twist so a mouth that would face
 * away from / edge-on to the default camera turns toward it. `facing` = -1 at a span
 * start, +1 at its end (the mouth faces facing*tangent). 0 when already readable.
 */
export function portalSkew(tx, tz, facing) {
  const dotCam = clamp(tx * facing * CAM[0] + tz * facing * CAM[1], -1, 1);
  const phi = clamp(Math.acos(dotCam) - SKEW_FROM, 0, SKEW_MAX);
  if (phi <= 0) return 0;
  const score = (th) => facing * ((tx * Math.cos(th) + tz * Math.sin(th)) * CAM[0] + (tz * Math.cos(th) - tx * Math.sin(th)) * CAM[1]);
  return score(phi) >= score(-phi) ? phi : -phi;
}

// --- hill field (analytic height field around the road) ------------------------------

/**
 * Describes one hill: arc length `len`, humps, half-width and a centre-line wobble.
 * `portalStart` / `portalEnd` end in a stone mouth (full height); a free end tapers to the ground.
 */
function makeField(len, seed, portalStart, portalEnd, wantHalf) {
  const humps = len < 1.5 ? 2 : len < 3.6 ? 2 + (rnd(seed, 1) < 0.5 ? 1 : 0) : 3;
  const bumps = [];
  for (let i = 0; i < humps; i++) {
    const t = clamp((i + 0.5) / humps + (rnd(seed, 10 + i) - 0.5) * (0.5 / humps), 0.1, 0.9);
    bumps.push({ t, a: 0.14 + rnd(seed, 20 + i) * 0.22, w: 0.42 / humps + rnd(seed, 30 + i) * 0.06 });
  }
  const free = (off) => {
    const a = portalStart ? 1 : ease(off / len);
    const b = portalEnd ? 1 : ease((len - off) / len);
    return Math.min(a, b);
  };
  const portalBlend = (off) => {
    let d = Infinity;
    if (portalStart) d = Math.min(d, off);
    if (portalEnd) d = Math.min(d, len - off);
    return ease(d / 0.9);
  };
  return {
    len, seed, bumps, humps,
    taper: free,
    blend: portalBlend,
    height(off) {
      const t = off / len;
      const blend = portalBlend(off);
      let h = HILL_END_HEIGHT;
      for (const b of bumps) h += b.a * Math.exp(-(((t - b.t) / b.w) ** 2)) * blend;
      return h * free(off);
    },
    half(off) {
      const wob = (noise1(seed + 1, off * 0.9) - 0.5) * 0.36;
      const swell = this.height(off) - HILL_END_HEIGHT * free(off);
      return Math.max(0.2, wantHalf * (1 + wob * portalBlend(off) + swell * 0.12) * (0.55 + 0.45 * free(off)));
    },
    shift(off) {
      return (noise1(seed + 2, off * 0.7) - 0.5) * 0.4 * portalBlend(off) * Math.min(1, len / 2.2);
    },
  };
}

/** Section height above HILL_BASE at lateral fraction u in [-1,1]. */
function sectionY(field, off, u) {
  const q = Math.max(0, 1 - u * u);
  const blend = field.blend(off);
  const p = 0.3 + 0.75 * blend; // boxy shoulders at the mouths, rounded crown between them
  const h = field.height(off);
  const lump = 0.075 * (noise2(field.seed + 3, off * 2.3, u * 2.1 + 5) - 0.5) * 2 * blend * Math.min(1, q * 3);
  const tilt = 1 + 0.1 * u * (noise1(field.seed + 4, off * 0.6) - 0.5) * 2 * blend;
  return HILL_BASE + (h * Math.pow(q, p) + lump * h) * tilt;
}

// --- geometry helpers ---------------------------------------------------------------

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Convex-ish polygon fan; reorders vertices so the geometric normal faces `n`. */
function face(sink, pts, n, style) {
  const g = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
  const list = g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0 ? pts.slice().reverse() : pts;
  const ids = list.map((p) => sink.v(p[0], p[1], p[2], n[0], n[1], n[2], style, p[5] ?? p[0] + p[2], p[4] ?? p[1], p[3] ?? 0));
  for (let i = 1; i < ids.length - 1; i++) sink.tri(ids[0], ids[i], ids[i + 1]);
}

// Icosahedron for boulders and foliage blobs.
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO_V = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]]
  .map((v) => norm(v));
const ICO_F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];

/** Lumpy blob (boulder: flat faces; foliage: smooth normals). Sits with its centre at (x,y,z). */
function blob(sink, x, y, z, rx, ry, rz, seed, style, smooth, lift = 0) {
  const verts = ICO_V.map((v, i) => {
    const k = 1 + (rnd(seed, i) - 0.5) * (smooth ? 0.28 : 0.5);
    return [x + v[0] * rx * k, y + v[1] * ry * k + lift, z + v[2] * rz * k];
  });
  const tone = rnd(seed, 99);
  if (smooth) {
    const ids = verts.map((p, i) => {
      const n = norm([ICO_V[i][0] / rx, ICO_V[i][1] / ry, ICO_V[i][2] / rz]);
      return sink.v(p[0], p[1], p[2], n[0], n[1], n[2], style, p[0], p[2], tone);
    });
    for (const f of ICO_F) sink.tri(ids[f[0]], ids[f[1]], ids[f[2]]);
  } else {
    for (const f of ICO_F) {
      const a = verts[f[0]];
      const b = verts[f[1]];
      const c = verts[f[2]];
      const n = norm(cross(sub(b, a), sub(c, a)));
      const ids = [a, b, c].map((p) => sink.v(p[0], p[1], p[2], n[0], n[1], n[2], style, p[0], p[2], tone));
      sink.tri(ids[0], ids[1], ids[2]);
    }
  }
}

// --- portal --------------------------------------------------------------------------

/** Outline points of a stilted arch of outer/inner radius r: [lateral, height, outwardX, outwardY]. */
function archOutline(r, steps) {
  const pts = [[-r, 0, -1, 0], [-r, ARCH.spring * 0.5, -1, 0]];
  for (let k = 0; k <= steps; k++) {
    const a = Math.PI - (Math.PI * k) / steps;
    pts.push([r * Math.cos(a), ARCH.spring + r * Math.sin(a), Math.cos(a), Math.sin(a)]);
  }
  pts.push([r, ARCH.spring * 0.5, 1, 0], [r, 0, 1, 0]);
  return pts;
}

/** First hit of the ray (px,py)+t(dx,dy), t>0, with the polyline of [lat,y]; returns {t, k} (k = fractional index). */
function rayPolyline(line, px, py, dx, dy) {
  let best = null;
  for (let i = 0; i < line.length - 1; i++) {
    const ax = line[i][0];
    const ay = line[i][1];
    const ex = line[i + 1][0] - ax;
    const ey = line[i + 1][1] - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - px) * ey - (ay - py) * ex) / den;
    const s = ((ax - px) * dy - (ay - py) * dx) / den;
    if (t > 0.02 && s >= -1e-6 && s <= 1 + 1e-6 && (!best || t < best.t)) best = { t, k: i + clamp(s, 0, 1) };
  }
  return best;
}

/**
 * Stone-arched mouth built into the end row of a hill. `row` = { x, z, rx, rz, line }
 * where `line` is the section polyline [lateral, height] of that row. `fx,fz` = the
 * direction the mouth faces (toward open air).
 */
function emitPortal(sink, row, fx, fz) {
  const P = (lat, y, fwd) => [row.x + row.rx * lat + fx * fwd, y, row.z + row.rz * lat + fz * fwd];
  const yaw = Math.atan2(fx, fz);
  const y0 = HILL_BASE;
  const N = [fx, 0, fz];
  const steps = 10;
  const outer = archOutline(ARCH.outer, steps);
  const inner = archOutline(ARCH.inner, steps);

  // Rocky facade between the arch and the hill's end-row outline (wedge per outline segment).
  const hits = outer.map((o) => {
    // Post points leave horizontally, arc points radially from the spring centre.
    const dy = o[3] === 0 && o[1] < 0.01 ? 0.05 : o[3];
    const py = y0 + o[1];
    const hit = rayPolyline(row.line, o[0], py, o[2], dy);
    return hit ? { lat: o[0] + o[2] * hit.t, y: py + dy * hit.t, k: hit.k } : { lat: o[0] + o[2] * 0.8, y: py + dy * 0.8, k: 0 };
  });
  for (let j = 0; j < outer.length - 1; j++) {
    const a0 = outer[j];
    const a1 = outer[j + 1];
    const poly = [P(a0[0], y0 + a0[1], 0)];
    poly.push(P(hits[j].lat, hits[j].y, 0));
    for (let k = Math.floor(hits[j].k) + 1; k <= Math.floor(hits[j + 1].k); k++) {
      if (k >= hits[j].k && k <= hits[j + 1].k && row.line[k]) poly.push(P(row.line[k][0], row.line[k][1], 0));
    }
    poly.push(P(hits[j + 1].lat, hits[j + 1].y, 0));
    poly.push(P(a1[0], y0 + a1[1], 0));
    for (const p of poly) { p[3] = rnd(row.seed, Math.round(p[0] * 7), Math.round(p[1] * 7)); p[4] = p[1]; p[5] = p[0] + p[2]; }
    if (poly.length >= 3) face(sink, poly, N, HILL_STYLE.ROCK);
  }

  // Stone ring: front, outer reveal, inner reveal; then the dark tube.
  const D = ARCH.depth;
  for (let j = 0; j < outer.length - 1; j++) {
    const o0 = outer[j]; const o1 = outer[j + 1];
    const i0 = inner[j]; const i1 = inner[j + 1];
    const along = j * 0.2;
    const q = (a, y, f, b) => { const p = P(a, y0 + y, f); p[4] = b; p[3] = 0; p[5] = a; return p; };
    face(sink, [q(i0[0], i0[1], D, along), q(i1[0], i1[1], D, along + 0.2), q(o1[0], o1[1], D, along + 0.2), q(o0[0], o0[1], D, along)], N, BLOCK);
    const on = norm([row.rx * (o0[2] + o1[2]) * 0.5, (o0[3] + o1[3]) * 0.5, row.rz * (o0[2] + o1[2]) * 0.5]);
    face(sink, [q(o0[0], o0[1], 0, along), q(o1[0], o1[1], 0, along + 0.2), q(o1[0], o1[1], D, along + 0.2), q(o0[0], o0[1], D, along)], on, BLOCK);
    const inn = [-on[0], -on[1], -on[2]];
    face(sink, [q(i0[0], i0[1], 0, along), q(i1[0], i1[1], 0, along + 0.2), q(i1[0], i1[1], D, along + 0.2), q(i0[0], i0[1], D, along)], inn, BLOCK);
    // Tube: from the face into the hill, darker the deeper it goes.
    const d0 = (a, y, f, depth) => { const p = P(a, y0 + y, f); p[3] = depth; p[4] = y; p[5] = a; return p; };
    face(sink, [d0(i0[0], i0[1], 0, 0), d0(i1[0], i1[1], 0, 0), d0(i1[0], i1[1], -ARCH.tube, 1), d0(i0[0], i0[1], -ARCH.tube, 1)], inn, HILL_STYLE.MOUTH);
  }
  // Floor and back wall of the dark tube (never lit).
  const fl = (a, f, depth) => { const p = P(a, TUBE_FLOOR, f); p[3] = depth; p[4] = 0; p[5] = a; return p; };
  face(sink, [fl(-ARCH.inner, D, 0), fl(ARCH.inner, D, 0), fl(ARCH.inner, -ARCH.tube, 1), fl(-ARCH.inner, -ARCH.tube, 1)], [0, 1, 0], HILL_STYLE.MOUTH);
  const back = inner.map((o) => { const p = P(o[0], y0 + o[1], -ARCH.tube); p[3] = 1; p[4] = o[1]; p[5] = o[0]; return p; });
  face(sink, back, N, HILL_STYLE.MOUTH);

  // Keystone, plus a lantern either side so the mouth sparkles from far away.
  const keyY = y0 + ARCH.spring + (ARCH.inner + ARCH.outer) * 0.5;
  const kc = P(0, keyY, D * 0.5 + 0.04);
  sink.box(kc, yaw, [0.13, (ARCH.outer - ARCH.inner) * 0.5 + 0.06, D * 0.5 + 0.05], HILL_STYLE.KEY);
  for (const side of [-1, 1]) {
    const lc = P(side * (ARCH.outer + 0.16), y0 + 0.62, D * 0.55);
    sink.box(lc, yaw, [0.06, 0.08, 0.06], LANTERN);
  }
}

// --- hill ------------------------------------------------------------------------------

/** Hill half-width at (x,z): never swallows another road or a third fort. */
function hillWidth(road, others, forts, x, z, want) {
  let w = want;
  for (const o of others) {
    if (o === road) continue;
    for (let i = 0; i <= o.n; i++) {
      const d = Math.hypot(o.px[i] - x, o.pz[i] - z);
      if (d - 0.38 < w) w = Math.max(HILL_MIN_HALF, d - 0.38);
    }
  }
  for (const f of forts) {
    if (f.id === road.lo || f.id === road.hi) continue;
    const d = Math.hypot(f.x - x, f.z - z);
    if (d - 1.15 < w) w = Math.max(HILL_MIN_HALF, d - 1.15);
  }
  return w;
}

const SCRATCH = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };

/**
 * One hill swept along road [sa, sb] (arc length). Returns the highest/lowest
 * crown height of the span (for tests) via the field.
 */
function emitTunnelHill(sink, road, sa, sb, shape, ctx) {
  const len = sb - sa;
  if (len < 0.2) return null;
  const { others, forts, detail, seed } = ctx;
  const field = makeField(len, seed, shape.portalStart, shape.portalEnd, shape.half || HILL_WANT_HALF);
  const COLS = detail.cols;
  const skewLen = Math.min(SKEW_LEN, len * 0.5);
  let skewS = 0;
  let skewE = 0;
  if (shape.portalStart) { sampleRoad(road, sa, false, SCRATCH); skewS = portalSkew(SCRATCH.tx, SCRATCH.tz, -1); }
  if (shape.portalEnd) { sampleRoad(road, sb, false, SCRATCH); skewE = portalSkew(SCRATCH.tx, SCRATCH.tz, 1); }
  const rows = Math.max(3, Math.ceil(len / detail.row) + 1);
  const grid = [];
  for (let k = 0; k < rows; k++) {
    const off = (len * k) / (rows - 1);
    const s = sa + off;
    sampleRoad(road, s, false, SCRATCH);
    // Rows near a mouth twist toward the camera (see portalSkew); frame = rotated tangent/right.
    const th = skewS * (1 - ease(off / skewLen)) + skewE * (1 - ease((len - off) / skewLen));
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const ttx = SCRATCH.tx * ct + SCRATCH.tz * st;
    const ttz = SCRATCH.tz * ct - SCRATCH.tx * st;
    const rx = SCRATCH.tz * ct - SCRATCH.tx * st;
    const rz = -SCRATCH.tx * ct - SCRATCH.tz * st;
    const want = field.half(off);
    const half = Math.min(want, hillWidth(road, others, forts, SCRATCH.x, SCRATCH.z, want));
    const shift = field.shift(off) * (half / want);
    const row = { s, off, x: SCRATCH.x, z: SCRATCH.z, tx: ttx, tz: ttz, rx, rz, half, shift, pts: [], limited: half < want * 0.92, seed };
    for (let c = 0; c < COLS; c++) {
      const u = Math.sin(-Math.PI / 2 + (Math.PI * c) / (COLS - 1));
      const lat = shift + u * half;
      row.pts.push([SCRATCH.x + rx * lat, sectionY(field, off, u), SCRATCH.z + rz * lat, u, lat]);
    }
    grid.push(row);
  }
  // Smooth vertex normals from the grid (finite differences), then emit.
  const ids = grid.map(() => []);
  for (let k = 0; k < rows; k++) {
    for (let c = 0; c < COLS; c++) {
      const r0 = grid[Math.max(0, k - 1)].pts[c];
      const r1 = grid[Math.min(rows - 1, k + 1)].pts[c];
      const c0 = grid[k].pts[Math.max(0, c - 1)];
      const c1 = grid[k].pts[Math.min(COLS - 1, c + 1)];
      let n = norm(cross(sub(r1, r0), sub(c1, c0)));
      if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
      const p = grid[k].pts[c];
      const tone = noise2(seed + 7, grid[k].s * 1.7, p[3] * 2.4);
      ids[k].push(sink.v(p[0], p[1], p[2], n[0], n[1], n[2], HILL_STYLE.MOUND, p[4], grid[k].s, tone));
    }
  }
  for (let k = 0; k < rows - 1; k++) {
    for (let c = 0; c < COLS - 1; c++) {
      sink.tri(ids[k][c], ids[k + 1][c], ids[k][c + 1]);
      sink.tri(ids[k][c + 1], ids[k + 1][c], ids[k + 1][c + 1]);
    }
  }

  const portal = (rowIdx, facing) => {
    const g = grid[rowIdx];
    const line = g.pts.map((p) => [p[4], p[1]]);
    const fx = g.tx * facing;
    const fz = g.tz * facing;
    emitPortal(sink, { x: g.x, z: g.z, rx: g.rx, rz: g.rz, line, seed }, fx, fz);
    // Boulders flanking the mouth.
    if (!g.limited) {
      for (const side of [-1, 1]) {
        const lat = side * (g.half + 0.02 + rnd(seed, 200 + side) * 0.08);
        const r = 0.2 + rnd(seed, 210 + side) * 0.1;
        blob(sink, g.x + g.rx * lat + fx * 0.28, HILL_BASE + r * 0.28, g.z + g.rz * lat + fz * 0.28, r, r * 0.75, r, seed + side * 17, HILL_STYLE.ROCK, false);
      }
    }
  };
  if (shape.portalStart) portal(0, -1);
  if (shape.portalEnd) portal(rows - 1, 1);

  // Boulders along the foot and plants on top (skipped where another road squeezes the hill).
  const surface = (off, u) => {
    const k = clamp(Math.round((off / len) * (rows - 1)), 0, rows - 1);
    const g = grid[k];
    sampleRoad(road, sa + off, false, SCRATCH);
    const lat = g.shift + u * g.half;
    return [SCRATCH.x + g.rx * lat, sectionY(field, off, u), SCRATCH.z + g.rz * lat, g];
  };
  const inner = (t) => t > 0.12 && t < 0.88;
  for (let i = 0; i < detail.boulders; i++) {
    const t = 0.1 + 0.8 * ((i + rnd(seed, 300 + i) * 0.7) / detail.boulders);
    if (!inner(t)) continue;
    const side = rnd(seed, 320 + i) < 0.5 ? -1 : 1;
    const p = surface(len * t, side * 0.99);
    if (p[3].limited) continue;
    const r = 0.14 + rnd(seed, 340 + i) * 0.16;
    blob(sink, p[0], HILL_BASE + r * 0.3, p[2], r, r * 0.72, r, seed + i * 31, HILL_STYLE.ROCK, false);
  }
  if (len > 1.1) {
    // One tree on the tallest hump, bushes on the shoulders.
    let crest = field.bumps[0];
    for (const b of field.bumps) if (b.a > crest.a) crest = b;
    if (detail.tree) {
      const p = surface(len * crest.t, (rnd(seed, 400) - 0.5) * 0.3);
      {
        const base = p[1] - 0.04;
        sink.box([p[0], base + 0.21, p[2]], 0, [0.055, 0.22, 0.055], HILL_STYLE.TRUNK);
        blob(sink, p[0], base + 0.5, p[2], 0.34, 0.3, 0.34, seed + 401, HILL_STYLE.LEAF, true);
        blob(sink, p[0] + 0.02, base + 0.76, p[2] - 0.02, 0.24, 0.22, 0.24, seed + 402, HILL_STYLE.LEAF, true);
      }
    }
    for (let i = 0; i < detail.bushes; i++) {
      const t = 0.14 + 0.72 * ((i + rnd(seed, 420 + i) * 0.8) / detail.bushes);
      const side = rnd(seed, 440 + i) < 0.5 ? -1 : 1;
      const p = surface(len * t, side * (0.35 + rnd(seed, 460 + i) * 0.35));
      const r = 0.14 + rnd(seed, 480 + i) * 0.08;
      blob(sink, p[0], p[1] - 0.02, p[2], r * 1.2, r, r * 1.2, seed + 500 + i, HILL_STYLE.LEAF, true);
    }
  }
  return { field, rows, minHeight: minCrown(field, len) };
}

function minCrown(field, len) {
  let m = Infinity;
  const n = 40;
  for (let i = 0; i <= n; i++) m = Math.min(m, HILL_BASE + field.height((len * i) / n));
  return m;
}

/** Hills for every hidden span of a road: one long hill per secret tunnel, short buttresses for dips. */
export function emitTunnelHills(sink, road, spans, ctx) {
  const out = [];
  for (const span of spans) {
    const len = span.s1 - span.s0;
    const seed = ctx.seedBase + Math.round(span.s0 * 100);
    if (span.kind === 'link') {
      // Secret tunnel: a small burrow at each end, a dotted molehill trail in between.
      emitBurrow(sink, road, span.s0, seed, ctx.detail);
      emitBurrow(sink, road, span.s1, seed + 7, ctx.detail);
      emitMoleTrail(sink, road, span.s0 + BURROW.foot + 0.15, span.s1 - BURROW.foot - 0.15, seed);
      out.push({ span, burrows: 2 });
    } else {
      // The road above crosses mid-span: only short mounds against each gate, tapering toward the crossing.
      const l = Math.max(0.3, Math.min(0.8, (len - 0.95) / 2));
      const shape = { half: 0.95 };
      emitTunnelHill(sink, road, span.s0 + GATE_FACE, span.s0 + GATE_FACE + l, { ...shape, portalStart: true, portalEnd: false }, { ...ctx, seed });
      emitTunnelHill(sink, road, span.s1 - GATE_FACE - l, span.s1 - GATE_FACE, { ...shape, portalStart: false, portalEnd: true }, { ...ctx, seed: seed + 1 });
    }
  }
  return out;
}

// --- secret-tunnel burrows ------------------------------------------------------------

/**
 * Burrow profile (radii from the hole centre, heights in world y): a dark hole
 * that sinks below the road, a raised earth rim and a foot buried in the grass.
 */
export const BURROW = Object.freeze({ hole: 0.3, rim: 0.4, foot: 0.78, rimY: 0.47, floorY: 0.06, stretch: 1.18 });
const BURROW_RINGS = [
  // [radius, y, style, depth]  (depth feeds the mouth shader: 0 lip -> 1 deep)
  [0.0, BURROW.floorY, HILL_STYLE.MOUTH, 1],
  [0.6, BURROW.floorY + 0.05, HILL_STYLE.MOUTH, 0.9],
  [1.0, 0.36, HILL_STYLE.MOUTH, 0.0],
  [1.0, 0.36, HILL_STYLE.DIRT, 0.0],
  [1.18, BURROW.rimY, HILL_STYLE.DIRT, 0.0],
  [1.42, 0.44, HILL_STYLE.DIRT, 0.0],
  [1.85, 0.3, HILL_STYLE.DIRT, 0.0],
  [2.58, 0.1, HILL_STYLE.DIRT, 0.0],
];

/** One burrow at arc length `s` of `road`, slightly stretched along the road. */
function emitBurrow(sink, road, s, seed, detail) {
  sampleRoad(road, s, false, SCRATCH);
  const cx = SCRATCH.x;
  const cz = SCRATCH.z;
  const tx = SCRATCH.tx;
  const tz = SCRATCH.tz;
  const cols = detail && detail.cols >= 15 ? 20 : 16;
  const unit = BURROW.hole;
  const rings = [];
  for (let r = 0; r < BURROW_RINGS.length; r++) {
    const [rad, y, style, depth] = BURROW_RINGS[r];
    const ring = [];
    for (let c = 0; c < cols; c++) {
      const a = (c / cols) * Math.PI * 2;
      const wob = rad > 1.05 ? 1 + (noise1(seed + r, c * 0.9) - 0.5) * 0.16 : 1;
      const along = Math.cos(a) * rad * unit * BURROW.stretch * wob;
      const side = Math.sin(a) * rad * unit * wob;
      const x = cx + tx * along + tz * side;
      const z = cz + tz * along - tx * side;
      const yy = y + (rad > 1.05 && rad < 2.5 ? (noise1(seed + 31, c * 1.3) - 0.5) * 0.05 : 0);
      ring.push({ x, y: yy, z, style, depth, a });
    }
    rings.push(ring);
  }
  const vid = (p, nx, ny, nz) => sink.v(p.x, p.y, p.z, nx, ny, nz, p.style, p.x, p.z, p.style === HILL_STYLE.MOUTH ? p.depth : rnd(seed, Math.round(p.a * 10)));
  for (let r = 0; r < rings.length - 1; r++) {
    const A = rings[r];
    const B = rings[r + 1];
    if (A[0].style !== B[0].style) continue; // the lip seam (mouth -> dirt) is a hard edge
    const ids = [];
    for (let c = 0; c < cols; c++) {
      for (const p of [A[c], B[c]]) {
        // Normal from the radial slope: inward walls face the hole, outer slopes face out.
        const dr = (B[c].x - A[c].x) * (B[c].x - A[c].x) + (B[c].z - A[c].z) * (B[c].z - A[c].z);
        const run = Math.sqrt(dr) || 1e-6;
        const rise = B[c].y - A[c].y;
        const ox = (B[c].x - A[c].x) / run;
        const oz = (B[c].z - A[c].z) / run;
        const n = norm([-ox * rise, run, -oz * rise]);
        ids.push(vid(p, n[0], n[1], n[2]));
      }
    }
    for (let c = 0; c < cols; c++) {
      const c2 = (c + 1) % cols;
      // Wound counter-clockwise seen from above (front faces up / toward the camera).
      sink.tri(ids[c * 2], ids[c2 * 2 + 1], ids[c2 * 2]);
      sink.tri(ids[c * 2], ids[c * 2 + 1], ids[c2 * 2 + 1]);
    }
  }
  // A few pebbles and a grass tuft on the rim.
  const pebbles = detail ? Math.min(4, 1 + Math.floor(detail.boulders / 2)) : 2;
  for (let k = 0; k < pebbles; k++) {
    const a = (k / pebbles) * Math.PI * 2 + rnd(seed, 50 + k) * 1.2 + 0.6;
    const rad = unit * (1.6 + rnd(seed, 60 + k) * 0.5);
    const along = Math.cos(a) * rad * BURROW.stretch;
    const side = Math.sin(a) * rad;
    const size = 0.045 + rnd(seed, 70 + k) * 0.035;
    blob(sink, cx + tx * along + tz * side, 0.4, cz + tz * along - tx * side, size, size * 0.7, size, seed + 80 + k, HILL_STYLE.ROCK, false);
  }
  const ta = rnd(seed, 90) * Math.PI * 2;
  const tr = unit * 1.95;
  blob(sink, cx + tx * Math.cos(ta) * tr * BURROW.stretch + tz * Math.sin(ta) * tr, 0.34, cz + tz * Math.cos(ta) * tr * BURROW.stretch - tx * Math.sin(ta) * tr,
    0.09, 0.07, 0.09, seed + 91, HILL_STYLE.LEAF, true);
}

/** Small earth bumps every ~0.55 along the hidden span: "someone is digging here". */
function emitMoleTrail(sink, road, a, b, seed) {
  if (b - a < 0.3) return;
  const n = Math.max(1, Math.round((b - a) / 0.55));
  for (let k = 0; k <= n; k++) {
    const s = a + ((b - a) * k) / n;
    sampleRoad(road, s, false, SCRATCH);
    const big = k % 2 === 0 ? 1 : 0.75;
    blob(sink, SCRATCH.x, 0.13, SCRATCH.z, 0.13 * big, 0.065 * big, 0.11 * big, seed + 200 + k, HILL_STYLE.DIRT, true);
  }
}

// --- portal sites (island scatter clearance) ----------------------------------------

/**
 * Portal mouths and hill footprints of a road network, for the island scatter:
 * { portals: [{x,z,fx,fz}], hills: [{x,z,r}] }.
 */
export function tunnelSites(roads) {
  const portals = [];
  const hills = [];
  const list = roads instanceof Map ? [...roads.values()] : roads;
  for (const road of list || []) {
    for (const span of hiddenSpans(road)) {
      if (span.kind === 'link') {
        // Burrows: keep props off the two holes and off the molehill trail.
        for (const s of [span.s0, span.s1]) {
          sampleRoad(road, s, false, SCRATCH);
          hills.push({ x: SCRATCH.x, z: SCRATCH.z, r: BURROW.foot + 0.35 });
        }
        for (let s = span.s0; s <= span.s1; s += 0.5) {
          sampleRoad(road, s, false, SCRATCH);
          hills.push({ x: SCRATCH.x, z: SCRATCH.z, r: 0.4 });
        }
        continue;
      }
      const ends = [[span.s0 + GATE_FACE, 1], [span.s1 - GATE_FACE, -1]];
      for (const [s, dir] of ends) {
        sampleRoad(road, s, false, SCRATCH);
        const th = portalSkew(SCRATCH.tx, SCRATCH.tz, -dir);
        const ux = SCRATCH.tx * Math.cos(th) + SCRATCH.tz * Math.sin(th);
        const uz = SCRATCH.tz * Math.cos(th) - SCRATCH.tx * Math.sin(th);
        portals.push({ x: SCRATCH.x, z: SCRATCH.z, fx: -ux * dir, fz: -uz * dir });
      }
      const spanLen = span.s1 - span.s0;
      const step = 0.6;
      const mark = (a, b) => {
        for (let s = a; s <= b + 1e-6; s += step) {
          sampleRoad(road, s, false, SCRATCH);
          hills.push({ x: SCRATCH.x, z: SCRATCH.z, r: HILL_WANT_HALF + 0.55 });
        }
      };
      if (span.kind === 'link') mark(span.s0, span.s1);
      else { mark(span.s0, span.s0 + Math.min(0.9, spanLen / 2)); mark(span.s1 - Math.min(0.9, spanLen / 2), span.s1); }
    }
  }
  return { portals, hills };
}
