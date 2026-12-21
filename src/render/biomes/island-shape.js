// Pip's Pocket Forts — procedural island shape (pure, no Three.js, no DOM).
//
// Every level gets its own island, seeded from the level id: a smooth organic
// coastline that always encloses every fort and road with margin, a flat "play
// mask" corridor around forts/roads (the gameplay plane stays dead flat), gentle
// hills/terraces ONLY outside that corridor, and Poisson-disc scatter spots for
// trees/rocks/flowers/accents that never touch roads, forts or the coast.
//
// Pure + deterministic: same inputs → same island. Meshing lives in
// island-mesh.js; BoardScene only wires the two together.
//
// Coordinates are world units on the XZ plane. The island outline is a
// star-shaped polar curve r(θ) around `center`; that representation makes
// "contains everything" provable (see enclosure notes in buildOutline).

import { evalLinkCurve } from '../animals/cadet-spatial.js';

const TAU = Math.PI * 2;

/** Height of the flat play surface (legacy grass height; simulation anchored). */
export const PLAY_Y = 0.13;

// Prop clearances (the existing BoardScene rule: trees 1.28 from road centre-lines
// and 1.75 from forts; rocks 1.0 / 1.55). Small ground props use the rock rule.
export const TREE_CLEAR = Object.freeze({ road: 1.28, fort: 1.75 });
export const ROCK_CLEAR = Object.freeze({ road: 1.0, fort: 1.55 });
// Flat corridor: terrain relief only starts beyond these distances.
const FLAT_ROAD = 1.7;
const FLAT_FORT = 2.4;
// Coast margins: the outline keeps at least this far from road centre-lines/fort centres.
export const COAST_ROAD = 2.1;
export const COAST_FORT = 2.6;
/** Props keep this far inside the coast (beach band stays clear). */
export const PROP_COAST_INSET = 0.55;

// --- seeded noise ------------------------------------------------------------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth 2D value noise in [0, 1]. */
function valueNoise2(x, y, seed = 0) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Fractal value noise in [0, 1]. */
export function fbm2(x, y, seed = 0, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(fx, fy, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.03;
    fy *= 2.03;
  }
  return sum / norm;
}

/** Periodic noise around the circle (θ in radians) in [0, 1] — wraps seamlessly. */
export function ringNoise(theta, freq, seed = 0, octaves = 3) {
  return fbm2(Math.cos(theta) * freq + 17.3, Math.sin(theta) * freq - 9.1, seed, octaves);
}

const smoothstep = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// --- style parameters --------------------------------------------------------

/**
 * Per-terrain-style generator parameters. `biome.id` overrides `biome.terrain.style`
 * where a biome needs its own flavour (see styleFor). All lengths are world units.
 */
const BASE_STYLE = Object.freeze({
  extra: [0.5, 2.2], // coastline slack beyond the road/fort margin
  exponent: [2.1, 3.0], // superellipse squareness of the free coast
  noise: 0.16, // coast wobble amplitude (fraction of radius)
  noiseFreq: 1.35,
  lobes: [1, 3],
  bay: 0.0, // 0..0.5: depth of one deep cove
  hill: { amp: 0.8, scale: 0.2, power: 1.4, ridged: false, terrace: 0, rim: false },
  beach: 0.95, // sand band width at the coast
  cliff: { depth: 1.55, bulge: 0.12, rough: 0.12, taper: 0.5 },
  islets: [0, 3],
  foam: true,
  sand: '#f1dca8',
  strata: ['#d8b27c', '#b98e63', '#8f6c52'], // upper → lower cliff bands (overridden by biome)
  scatter: { tree: 1, rock: 1, ground: 1, accent: 'bush' },
});

const STYLE_OVERRIDES = Object.freeze({
  island: {},
  forest: { noise: 0.2, lobes: [2, 3], hill: { amp: 0.95, scale: 0.18, power: 1.3 }, beach: 0.55, sand: '#8a7a55', scatter: { tree: 1.4, rock: 0.8, ground: 1, accent: 'fern' } },
  desert: { noise: 0.12, noiseFreq: 1.0, exponent: [2.0, 2.6], hill: { amp: 0.95, scale: 0.12, power: 1.7 }, beach: 1.0, sand: '#ecc982', islets: [0, 1], foam: false, scatter: { tree: 0.55, rock: 1.3, ground: 1, accent: 'cactus' } },
  tech: { noise: 0.025, noiseFreq: 1.0, exponent: [3.8, 5.0], lobes: [0, 1], extra: [0.4, 1.4], hill: { amp: 0.34, scale: 0.15, power: 1, terrace: 0.17 }, beach: 0.5, cliff: { depth: 1.35, bulge: 0.0, rough: 0.02 }, islets: [0, 2], foam: false, sand: '#cdbfe6', scatter: { tree: 0.7, rock: 0.4, ground: 0.8, accent: 'node' } },
  volcano: { noise: 0.24, noiseFreq: 1.8, lobes: [2, 3], hill: { amp: 1.0, scale: 0.17, power: 1.1, ridged: true }, beach: 0.5, sand: '#5c4444', foam: false, cliff: { depth: 1.7, bulge: 0.05, rough: 0.2 }, scatter: { tree: 0.9, rock: 1.6, ground: 1, accent: 'ember' } },
  crescent: { noise: 0.14, bay: 0.34, hill: { amp: 0.6, scale: 0.17, power: 1.4 }, beach: 0.8, sand: '#9eb4cc', scatter: { tree: 1, rock: 1, ground: 0.8, accent: 'glow' } },
  coast: { noise: 0.13, bay: 0.4, exponent: [2.0, 2.6], hill: { amp: 0.45, scale: 0.14, power: 1.6 }, beach: 1.05, sand: '#f4e2b0', islets: [1, 3], scatter: { tree: 0.8, rock: 0.9, ground: 1, accent: 'shell' } },
  geode: { noise: 0.2, noiseFreq: 1.7, lobes: [2, 3], hill: { amp: 0.95, scale: 0.2, power: 1.1, ridged: true, rim: true }, beach: 0.35, foam: false, sand: '#6f6296', cliff: { depth: 1.7, bulge: 0.08, rough: 0.18 }, scatter: { tree: 0.35, rock: 1.8, ground: 1, accent: 'crystal' } },
});

const BIOME_STYLE_KEY = Object.freeze({ meadow: 'island', sunrise: 'island', rain: 'island', winter: 'island', candy: 'island' });

/** Resolved, frozen generator parameters for a biome variant (id + terrain.style). */
export function styleFor(biome) {
  const key = BIOME_STYLE_KEY[biome?.id] || biome?.terrain?.style || 'island';
  const over = STYLE_OVERRIDES[key] || STYLE_OVERRIDES.island;
  const style = { ...BASE_STYLE, ...over, key };
  style.hill = { ...BASE_STYLE.hill, ...(over.hill || {}) };
  style.cliff = { ...BASE_STYLE.cliff, ...(over.cliff || {}) };
  style.scatter = { ...BASE_STYLE.scatter, ...(over.scatter || {}) };
  // Gentle, per-biome flavour on the shared 'island' style (still all pure data).
  if (biome?.id === 'winter') { style.hill = { ...style.hill, amp: 0.9, power: 1.2 }; style.sand = '#f2f7fd'; style.scatter = { ...style.scatter, accent: 'snow' }; }
  if (biome?.id === 'candy') { style.hill = { ...style.hill, amp: 0.8, scale: 0.24 }; style.sand = '#ffe3f1'; style.scatter = { ...style.scatter, accent: 'gumdrop' }; }
  if (biome?.id === 'rain') { style.sand = '#cdbf9a'; style.scatter = { ...style.scatter, accent: 'reed' }; }
  if (biome?.id === 'sunrise') { style.sand = '#f6dcb4'; style.hill = { ...style.hill, amp: 0.4 }; }
  return style;
}

// --- tier resolution ----------------------------------------------------------

/** Outline resolution of the island model. The coast is identical on every tier. */
const OUTLINE_SEGMENTS = 96;

/**
 * Per-tier meshing detail. `stride` subsamples the 96-point outline (96/48/32 mesh
 * segments), `step` is the interior ring spacing, low drops relief entirely so its
 * mesh can stay coarse, `accents` caps the baked small props.
 */
const TIER_DETAIL = Object.freeze({
  low: { stride: 3, step: 3.4, hills: false, islets: 1, accents: 8 },
  medium: { stride: 2, step: 1.15, hills: true, islets: 2, accents: 46 },
  high: { stride: 1, step: 0.9, hills: true, islets: 3, accents: 96 },
});

function tierDetail(tier) {
  return TIER_DETAIL[tier] || TIER_DETAIL.low;
}

// --- tunnel sites -----------------------------------------------------------------

/**
 * Keep-out test for tunnel hills: a widening cone in front of every portal mouth,
 * the strip between a mouth and the (south) camera, and the hill footprint itself.
 * `sites` = { portals: [{x,z,fx,fz}], hills: [{x,z,r}] } from tunnelSites().
 */
export function siteBlocks(sites, x, z) {
  for (const p of sites.portals) {
    const dx = x - p.x;
    const dz = z - p.z;
    const d = dx * p.fx + dz * p.fz;
    const lat = Math.abs(dx * p.fz - dz * p.fx);
    if (d > -1.1 && d < 3.8 && lat < 1.05 + 0.3 * Math.max(0, d)) return true;
    if (Math.abs(dx) < 1.1 && dz > -0.3 && dz < 1.9) return true;
  }
  for (const h of sites.hills) {
    const dx = x - h.x;
    const dz = z - h.z;
    if (dx * dx + dz * dz < h.r * h.r) return true;
  }
  return false;
}

// --- play mask ---------------------------------------------------------------

/** Sample a curved road into a polyline [{x,z}] (same maths as the road clearance test). */
export function roadPolyline(a, b, curve, samples = 16) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L = Math.hypot(dx, dz) || 1;
  const ux = dx / L;
  const uz = dz / L;
  const arc = curve?.arc || 0;
  const sWave = curve?.sWave || 0;
  const pts = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const off = (arc !== 0 || sWave !== 0) ? evalLinkCurve(arc, sWave, t) : 0;
    pts.push({ x: a.x + dx * t + uz * off, z: a.z + dz * t - ux * off });
  }
  return pts;
}

/**
 * Gameplay footprint: forts (points) + roads (polylines). Cheap exact distance
 * queries; everything else (flat corridor, clearances, coast margin) derives from it.
 */
function createPlayMask(forts, roads, sites = null) {
  const fx = new Float64Array(forts.length);
  const fz = new Float64Array(forts.length);
  forts.forEach((f, i) => { fx[i] = f.x; fz[i] = f.z; });
  const segs = [];
  const samples = [];
  for (const line of roads) {
    for (let i = 0; i < line.length; i++) {
      samples.push(line[i]);
      if (i > 0) segs.push(line[i - 1].x, line[i - 1].z, line[i].x, line[i].z);
    }
  }
  const sg = Float64Array.from(segs);
  const segCount = sg.length / 4;

  const fortDistance = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < fx.length; i++) {
      const d = Math.hypot(x - fx[i], z - fz[i]);
      if (d < best) best = d;
    }
    return best;
  };
  const roadDistance = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < segCount; i++) {
      const o = i * 4;
      const ax = sg[o]; const az = sg[o + 1];
      const sx = sg[o + 2] - ax; const sz = sg[o + 3] - az;
      const len2 = sx * sx + sz * sz;
      const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / len2)) : 0;
      const dx = x - (ax + sx * t);
      const dz = z - (az + sz * t);
      const d2 = dx * dx + dz * dz;
      if (d2 < best) best = d2;
    }
    return Math.sqrt(best);
  };
  return {
    forts,
    roads,
    samples,
    fortDistance,
    roadDistance,
    /** < 0 inside the flat corridor; relief may start where this exceeds 0. */
    flatDistance: (x, z) => Math.min(roadDistance(x, z) - FLAT_ROAD, fortDistance(x, z) - FLAT_FORT),
    /** True when (x,z) clears every road and fort by the given distances. */
    clears: (x, z, clear = TREE_CLEAR) => fortDistance(x, z) >= clear.fort && roadDistance(x, z) >= clear.road
      && !(sites && siteBlocks(sites, x, z)),
  };
}

// --- outline -----------------------------------------------------------------

function circularBlur(values, passes) {
  const n = values.length;
  let a = Float64Array.from(values);
  let b = new Float64Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) b[i] = (a[(i + n - 1) % n] + 2 * a[i] + a[(i + 1) % n]) / 4;
    [a, b] = [b, a];
  }
  return a;
}

/** Distance along the ray (ux,uz) from the origin to the far side of the disc (qx,qz,m), or -1. */
function discFarHit(qx, qz, m, ux, uz) {
  const t = qx * ux + qz * uz;
  const d2 = qx * qx + qz * qz - t * t;
  if (d2 >= m * m) return -1;
  const far = t + Math.sqrt(m * m - d2);
  return far > 0 ? far : -1;
}

function rayBoxExit(cx, cz, ux, uz, hx, hz) {
  let t = Infinity;
  if (ux > 1e-9) t = Math.min(t, (hx - cx) / ux); else if (ux < -1e-9) t = Math.min(t, (-hx - cx) / ux);
  if (uz > 1e-9) t = Math.min(t, (hz - cz) / uz); else if (uz < -1e-9) t = Math.min(t, (-hz - cz) / uz);
  return Math.max(0, t);
}

/**
 * Outline radii r[i] at θ_i = i·2π/N around `center`.
 *
 * ENCLOSURE: `req[i]` is the largest far-side intersection of ray θ_i with the
 * margin discs of every fort and road sample, so every disc lies inside the
 * star-shaped polygon. The free coast (superellipse + lobes + bay + noise) can only
 * grow it; blur passes are always re-clamped to `req`, so the guarantee survives smoothing.
 */
function buildOutline({ levelId, mask, center, segments, style, rect, random }) {
  const N = segments;
  const req = new Float64Array(N);
  const discs = [];
  for (const f of mask.forts) discs.push([f.x - center.x, f.z - center.z, COAST_FORT]);
  for (const p of mask.samples) discs.push([p.x - center.x, p.z - center.z, COAST_ROAD]);
  for (let i = 0; i < N; i++) {
    const ux = Math.cos((i / N) * TAU);
    const uz = Math.sin((i / N) * TAU);
    let r = 0;
    for (const [qx, qz, m] of discs) {
      const hit = discFarHit(qx, qz, m, ux, uz);
      if (hit > r) r = hit;
    }
    req[i] = r;
  }
  // Fill the narrow valleys between discs so the hugging coast is smooth, never below req.
  const reqSmooth = circularBlur(req, 6);
  for (let i = 0; i < N; i++) reqSmooth[i] = Math.max(reqSmooth[i], req[i]);

  // Free coast: rotated superellipse with a little slack + lobes + a cove + noise.
  const seed = levelId * 7919 + 101;
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (const p of [...mask.forts, ...mask.samples]) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const extra = style.extra[0] + random() * (style.extra[1] - style.extra[0]);
  const ax = (maxX - minX) / 2 + COAST_FORT + extra;
  const az = (maxZ - minZ) / 2 + COAST_FORT + extra * (0.7 + random() * 0.6);
  const expo = style.exponent[0] + random() * (style.exponent[1] - style.exponent[0]);
  const rot = (random() - 0.5) * 0.7;
  const lobeCount = style.lobes[0] + Math.floor(random() * (style.lobes[1] - style.lobes[0] + 1));
  const lobes = [];
  for (let k = 0; k < lobeCount; k++) {
    lobes.push({ phi: random() * TAU, width: 0.35 + random() * 0.45, amp: 0.1 + random() * 0.2 });
  }
  const bayPhi = random() * TAU;
  const bayDepth = style.bay * (0.7 + random() * 0.6);
  const free = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const th = (i / N) * TAU;
    const c = Math.cos(th - rot);
    const s = Math.sin(th - rot);
    // Superellipse radius along θ: (|cx/a|^e + |sz/b|^e)^(-1/e)
    let r = Math.pow(Math.pow(Math.abs(c) / ax, expo) + Math.pow(Math.abs(s) / az, expo), -1 / expo);
    let bump = 1 + (ringNoise(th, style.noiseFreq * 1.6, seed, 3) - 0.5) * 2 * style.noise;
    for (const l of lobes) {
      let d = Math.abs(th - l.phi) % TAU;
      if (d > Math.PI) d = TAU - d;
      bump += l.amp * Math.exp(-(d * d) / (l.width * l.width));
    }
    if (bayDepth > 0) {
      let d = Math.abs(th - bayPhi) % TAU;
      if (d > Math.PI) d = TAU - d;
      bump -= bayDepth * Math.exp(-(d * d) / 0.18);
    }
    r *= bump;
    free[i] = r;
  }
  // Stay near the legacy footprint unless the gameplay itself needs more room.
  const hx = rect.width / 2 + 1.25;
  const hz = rect.depth / 2 + 1.25;
  const r0 = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const th = (i / N) * TAU;
    const cap = rayBoxExit(center.x, center.z, Math.cos(th), Math.sin(th), hx, hz);
    r0[i] = Math.max(reqSmooth[i], Math.min(free[i], Math.max(cap, 1)));
  }
  let r = circularBlur(r0, 2);
  for (let i = 0; i < N; i++) r[i] = Math.max(r[i], req[i], 2.6);
  r = circularBlur(r, 1);
  for (let i = 0; i < N; i++) r[i] = Math.max(r[i], req[i], 2.6);
  return r;
}

// --- public generator ----------------------------------------------------------

function pointSegDist(px, pz, ax, az, bx, bz) {
  const sx = bx - ax;
  const sz = bz - az;
  const len2 = sx * sx + sz * sz;
  const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * sx + (pz - az) * sz) / len2)) : 0;
  return Math.hypot(px - (ax + sx * t), pz - (az + sz * t));
}

/** Distance from (x,z) to a sampled polyline held in parallel arrays (first `count` points). */
export function polylineDistance(xs, zs, count, x, z) {
  let best = Infinity;
  for (let i = 0; i < count - 1; i++) {
    const d = pointSegDist(x, z, xs[i], zs[i], xs[i + 1], zs[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

const COAST_CHUNK_SIZE = 8;

/**
 * Precompute coast edge vectors, inverse squared lengths, and 8-edge chunk AABBs
 * for exact polygon distance queries in `island.inset`.
 */
function buildCoastInset(center, radii, vx, vz, N) {
  const ex = new Float64Array(N);
  const ez = new Float64Array(N);
  const invLen2 = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const sx = vx[j] - vx[i];
    const sz = vz[j] - vz[i];
    ex[i] = sx;
    ez[i] = sz;
    const len2 = sx * sx + sz * sz;
    invLen2[i] = len2 > 1e-12 ? 1 / len2 : 0;
  }

  const numChunks = Math.ceil(N / COAST_CHUNK_SIZE);
  const cMinX = new Float64Array(numChunks);
  const cMaxX = new Float64Array(numChunks);
  const cMinZ = new Float64Array(numChunks);
  const cMaxZ = new Float64Array(numChunks);
  for (let c = 0; c < numChunks; c++) {
    const start = c * COAST_CHUNK_SIZE;
    const end = Math.min(N, start + COAST_CHUNK_SIZE);
    let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
    for (let i = start; i < end; i++) {
      const j = (i + 1) % N;
      const ax = vx[i]; const az = vz[i];
      const bx = vx[j]; const bz = vz[j];
      if (ax < x0) x0 = ax; if (ax > x1) x1 = ax;
      if (bx < x0) x0 = bx; if (bx > x1) x1 = bx;
      if (az < z0) z0 = az; if (az > z1) z1 = az;
      if (bz < z0) z0 = bz; if (bz > z1) z1 = bz;
    }
    cMinX[c] = x0; cMaxX[c] = x1;
    cMinZ[c] = z0; cMaxZ[c] = z1;
  }

  const segDist2 = (x, z, i) => {
    const px = x - vx[i];
    const pz = z - vz[i];
    const sx = ex[i];
    const sz = ez[i];
    let t = (px * sx + pz * sz) * invLen2[i];
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const rx = px - sx * t;
    const rz = pz - sz * t;
    return rx * rx + rz * rz;
  };

  const cx = center.x;
  const cz = center.z;

  /** Distance to the coast (positive inside, negative outside). Exact polygon distance. */
  return (x, z) => {
    const dx = x - cx;
    const dz = z - cz;
    let u = (Math.atan2(dz, dx) / TAU) * N;
    u -= Math.floor(u / N) * N;
    const uFloor = Math.floor(u);
    const sec = uFloor % N; // % guards u === N after float rounding of tiny negatives
    const f = u - uFloor;
    const r = radii[sec] * (1 - f) + radii[(sec + 1) % N] * f;
    const inside = Math.hypot(dx, dz) <= r;

    const prev = sec === 0 ? N - 1 : sec - 1;
    const next = sec === N - 1 ? 0 : sec + 1;
    let best2 = segDist2(x, z, sec);
    let d2 = segDist2(x, z, prev);
    if (d2 < best2) best2 = d2;
    d2 = segDist2(x, z, next);
    if (d2 < best2) best2 = d2;

    for (let c = 0; c < numChunks; c++) {
      const bx = x < cMinX[c] ? cMinX[c] - x : (x > cMaxX[c] ? x - cMaxX[c] : 0);
      const bz = z < cMinZ[c] ? cMinZ[c] - z : (z > cMaxZ[c] ? z - cMaxZ[c] : 0);
      if (bx * bx + bz * bz >= best2) continue;
      const start = c * COAST_CHUNK_SIZE;
      const end = start + COAST_CHUNK_SIZE < N ? start + COAST_CHUNK_SIZE : N;
      for (let i = start; i < end; i++) {
        if (i === sec || i === prev || i === next) continue;
        const ed2 = segDist2(x, z, i);
        if (ed2 < best2) best2 = ed2;
      }
    }
    const best = Math.sqrt(best2);
    return inside ? best : -best;
  };
}

/**
 * Generate the island for one level.
 * @param {{levelId:number, forts:{x:number,z:number}[], roads:{x:number,z:number}[][],
 *   worldWidth:number, worldDepth:number, style:object, tier?:string}} input
 */
export function generateIsland({ levelId, forts, roads, worldWidth, worldDepth, style, tier = 'high', sites = null }) {
  const detail = tierDetail(tier);
  const random = mulberry32(levelId * 1597 + 31);
  const mask = createPlayMask(forts, roads, sites);
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (const p of [...forts, ...mask.samples]) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  if (!Number.isFinite(minX)) { minX = maxX = minZ = maxZ = 0; }
  // Centre the polar frame between the gameplay bbox and the world origin so the
  // coast stays balanced against the (origin-centred) camera framing.
  const center = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
  const N = OUTLINE_SEGMENTS;
  const radii = buildOutline({
    levelId, mask, center, segments: N, style, rect: { width: worldWidth, depth: worldDepth }, random,
  });

  const cosT = new Float64Array(N);
  const sinT = new Float64Array(N);
  const vx = new Float64Array(N);
  const vz = new Float64Array(N);
  const outline = [];
  let bx0 = Infinity; let bx1 = -Infinity; let bz0 = Infinity; let bz1 = -Infinity;
  for (let i = 0; i < N; i++) {
    cosT[i] = Math.cos((i / N) * TAU);
    sinT[i] = Math.sin((i / N) * TAU);
    const x = center.x + cosT[i] * radii[i];
    const z = center.z + sinT[i] * radii[i];
    vx[i] = x;
    vz[i] = z;
    outline.push({ x, z });
    bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z);
  }

  const radiusAt = (theta) => {
    let u = (theta / TAU) * N;
    u -= Math.floor(u / N) * N;
    const i = Math.floor(u) % N; // % guards u === N after float rounding of tiny negatives
    const f = u - Math.floor(u);
    return radii[i] * (1 - f) + radii[(i + 1) % N] * f;
  };
  const contains = (x, z) => {
    const dx = x - center.x;
    const dz = z - center.z;
    return Math.hypot(dx, dz) <= radiusAt(Math.atan2(dz, dx));
  };
  const inset = buildCoastInset(center, radii, vx, vz, N);

  const hillSeed = levelId * 4421 + 7;
  const hs = style.hill;
  const hillsOn = detail.hills && hs.amp > 0;
  const hillRand = mulberry32(hillSeed);
  const hox = hillRand() * 50;
  const hoz = hillRand() * 50;
  const warp = hillRand() * TAU;
  /** Raw relief in [0,1] before masking. */
  const relief = (x, z) => {
    const f = hs.scale;
    const wx = x + Math.sin(z * 0.23 + warp) * 1.4;
    const wz = z + Math.cos(x * 0.19 + warp) * 1.4;
    let v = fbm2(wx * f + hox, wz * f + hoz, hillSeed, 3);
    if (hs.ridged) v = 1 - Math.abs(v * 2 - 1);
    v = Math.pow(Math.max(0, (v - 0.34) / 0.66), hs.power);
    if (hs.terrace > 0) {
      const steps = Math.floor(v / hs.terrace);
      const frac = v / hs.terrace - steps;
      v = (steps + smoothstep(frac, 0.62, 1)) * hs.terrace;
    }
    return Math.min(1, v);
  };

  // Optional creek (river.js): relief fades out around it so the water lies on flat ground.
  let creek = null;
  const creekDistance = (x, z) => {
    if (!creek) return Infinity;
    const b = creek.box;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return Infinity;
    return polylineDistance(creek.river.xs, creek.river.zs, creek.river.count, x, z);
  };

  /** Terrain height. Exactly PLAY_Y inside the flat corridor; beach slope at the coast. */
  const heightAt = (x, z, insetKnown = null) => {
    const ins = insetKnown === null ? inset(x, z) : insetKnown;
    const beachW = style.beach;
    let h = PLAY_Y;
    if (hillsOn) {
      const flat = smoothstep(mask.flatDistance(x, z), 0.5, 2.3) * smoothstep(creekDistance(x, z), 0.7, 2.0);
      if (flat > 0) {
        const edge = hs.rim ? smoothstep(ins, 0.2, 1.4) : smoothstep(ins, beachW + 0.2, beachW + 1.9);
        h += hs.amp * relief(x, z) * flat * edge;
      }
    }
    // The beach slope never intrudes on the flat corridor (roads/forts stay exactly PLAY_Y).
    const corridor = 1 - smoothstep(mask.flatDistance(x, z), 0.0, 0.6);
    const beach = Math.max(smoothstep(ins, 0, beachW), corridor);
    return -0.02 + (h + 0.02) * beach;
  };

  const island = {
    levelId, style, tier, detail, mask, center, segments: N, radii, outline, cosT, sinT,
    bounds: { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 },
    radiusAt, contains, inset, heightAt, relief,
    islets: [],
    anchors: {},
  };

  /** Register the creek: flat banks, and props keep off the water (call before meshing/scatter). */
  island.river = null;
  island.attachRiver = (river) => {
    island.river = river;
    if (!river) { creek = null; return island; }
    const pad = 4.2;
    let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
    for (let i = 0; i < river.count; i++) {
      if (river.xs[i] < minX) minX = river.xs[i];
      if (river.xs[i] > maxX) maxX = river.xs[i];
      if (river.zs[i] < minZ) minZ = river.zs[i];
      if (river.zs[i] > maxZ) maxZ = river.zs[i];
    }
    creek = { river, box: { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad } };
    const baseClears = mask.clears;
    mask.clears = (x, z, clear = TREE_CLEAR) => baseClears(x, z, clear) && creekDistance(x, z) >= clear.road * 0.95;
    return island;
  };
  island.riverDistance = creekDistance;

  island.islets = buildIslets(island, random);
  for (const l of island.islets) {
    island.bounds.minX = Math.min(island.bounds.minX, l.x - l.r);
    island.bounds.maxX = Math.max(island.bounds.maxX, l.x + l.r);
    island.bounds.minZ = Math.min(island.bounds.minZ, l.z - l.r);
    island.bounds.maxZ = Math.max(island.bounds.maxZ, l.z + l.r);
  }

  /** Point on the coast side `dir` ('back'|'front'|'left'|'right'), pulled `inside` units landward. */
  island.anchor = (dir, inside = 0.7) => anchorFor(island, dir, inside);
  /** Seeded point inside the coast band `depth` units from the coast, clear of the flat corridor. */
  island.rimPoint = (rand, depth = 0.8) => rimPointFor(island, rand, depth);
  /** Coast + islet points pushed `pad` outward — the camera fits these instead of a box. */
  island.fitPoints = (pad = 0, every = 3) => {
    const pts = [];
    for (let i = 0; i < N; i += every) {
      pts.push({ x: outline[i].x + cosT[i] * pad, z: outline[i].z + sinT[i] * pad });
    }
    for (const l of island.islets) {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU;
        pts.push({ x: l.x + Math.cos(a) * (l.r + pad), z: l.z + Math.sin(a) * (l.r + pad) });
      }
    }
    return pts;
  };
  island.meanRadius = () => radii.reduce((a, b) => a + b, 0) / N;
  return island;
}

const DIRS = {
  back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0],
};

function anchorFor(island, dir, inside) {
  const key = `${dir}:${inside}`;
  if (island.anchors[key]) return island.anchors[key];
  const [dx, dz] = DIRS[dir] || DIRS.back;
  const lateral = [-dz, dx]; // perpendicular
  const { center, mask } = island;
  let best = null;
  const extent = 0.34 * Math.max(island.bounds.maxX - island.bounds.minX, island.bounds.maxZ - island.bounds.minZ);
  for (let s = -8; s <= 8; s++) {
    const off = (s / 8) * extent;
    const ox = center.x + lateral[0] * off;
    const oz = center.z + lateral[1] * off;
    if (!island.contains(ox, oz)) continue; // lateral line starts off-island (concave coast)
    // March outward until we leave the island.
    let t = 0;
    while (t < 60 && island.contains(ox + dx * (t + 0.25), oz + dz * (t + 0.25))) t += 0.25;
    const px = ox + dx * (t - inside);
    const pz = oz + dz * (t - inside);
    const clear = Math.min(mask.fortDistance(px, pz) - COAST_FORT, mask.roadDistance(px, pz) - COAST_ROAD, island.riverDistance(px, pz) - 3.8);
    const score = Math.min(clear, 3) - Math.abs(off) * 0.04;
    if (!best || score > best.score) best = { x: px, z: pz, nx: dx, nz: dz, clear, score };
  }
  if (!best) best = { x: center.x, z: center.z, nx: dx, nz: dz, clear: 0, score: 0 };
  // Lateral span of the island at the anchor (so strip-shaped features can shrink to fit).
  let span = 0;
  for (const sign of [-1, 1]) {
    let t = 0;
    while (t < 40 && island.contains(best.x + lateral[0] * sign * (t + 0.25), best.z + lateral[1] * sign * (t + 0.25))) t += 0.25;
    span += t;
  }
  best.span = span;
  island.anchors[key] = best;
  return best;
}

function rimPointFor(island, rand, depth) {
  const { center, mask } = island;
  for (let attempt = 0; attempt < 24; attempt++) {
    const th = rand() * TAU;
    const r = island.radiusAt(th) - depth;
    const x = center.x + Math.cos(th) * r;
    const z = center.z + Math.sin(th) * r;
    if (mask.fortDistance(x, z) >= FLAT_FORT && mask.roadDistance(x, z) >= FLAT_ROAD && island.riverDistance(x, z) >= 1.6) return { x, z };
  }
  const th = rand() * TAU;
  return { x: center.x + Math.cos(th) * (island.radiusAt(th) - depth), z: center.z + Math.sin(th) * (island.radiusAt(th) - depth) };
}

/** Small satellite islets just off the coast (decorative; never touch the main island). */
function buildIslets(island, random) {
  const { center, bounds } = island;
  const want = island.style.islets[0] + Math.floor(random() * (island.style.islets[1] - island.style.islets[0] + 1));
  const out = [];
  const limitX = [bounds.minX - 0.4, bounds.maxX + 0.4];
  const limitZ = [bounds.minZ - 0.4, bounds.maxZ + 0.4];
  for (let attempt = 0; attempt < 40 && out.length < want; attempt++) {
    const th = random() * TAU;
    const r = 0.55 + random() * 0.75;
    const dist = island.radiusAt(th) + r + 0.9 + random() * 0.9;
    const x = center.x + Math.cos(th) * dist;
    const z = center.z + Math.sin(th) * dist;
    // Keep islets near the island so camera framing is unaffected and nothing is cut off.
    if (x - r < limitX[0] - 1.0 || x + r > limitX[1] + 1.0 || z - r < limitZ[0] - 1.0 || z + r > limitZ[1] + 1.0) continue;
    if (Math.abs(z - center.z) > Math.max(6, (bounds.maxZ - bounds.minZ) / 2 + 1.2)) continue;
    if (island.inset(x, z) > -(r + 0.55)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 0.6)) continue;
    out.push({ x, z, r, seed: Math.floor(random() * 1e6), kind: random() < 0.3 ? 'bar' : 'rock' });
  }
  return out;
}

// --- scatter -------------------------------------------------------------------

/** Bridson Poisson-disc sampling over `bounds`, filtered by `accept(x,z)`. Deterministic. */
function poissonDisc(random, bounds, minDist, accept, maxPoints = 600, k = 16) {
  const cell = minDist / Math.SQRT2;
  const w = bounds.maxX - bounds.minX;
  const h = bounds.maxZ - bounds.minZ;
  const cols = Math.max(1, Math.ceil(w / cell));
  const rows = Math.max(1, Math.ceil(h / cell));
  const grid = new Int32Array(cols * rows).fill(-1);
  const points = [];
  const active = [];
  const place = (x, z) => {
    points.push({ x, z });
    active.push(points.length - 1);
    grid[Math.floor((z - bounds.minZ) / cell) * cols + Math.floor((x - bounds.minX) / cell)] = points.length - 1;
  };
  const free = (x, z) => {
    const gx = Math.floor((x - bounds.minX) / cell);
    const gz = Math.floor((z - bounds.minZ) / cell);
    for (let j = Math.max(0, gz - 2); j <= Math.min(rows - 1, gz + 2); j++) {
      for (let i = Math.max(0, gx - 2); i <= Math.min(cols - 1, gx + 2); i++) {
        const idx = grid[j * cols + i];
        if (idx >= 0 && Math.hypot(points[idx].x - x, points[idx].z - z) < minDist) return false;
      }
    }
    return true;
  };
  for (let seedTry = 0; seedTry < 60 && points.length === 0; seedTry++) {
    const x = bounds.minX + random() * w;
    const z = bounds.minZ + random() * h;
    if (accept(x, z)) place(x, z);
  }
  while (active.length && points.length < maxPoints) {
    const ai = Math.floor(random() * active.length);
    const base = points[active[ai]];
    let found = false;
    for (let n = 0; n < k; n++) {
      const a = random() * TAU;
      const d = minDist * (1 + random());
      const x = base.x + Math.cos(a) * d;
      const z = base.z + Math.sin(a) * d;
      if (x < bounds.minX || x >= bounds.maxX || z < bounds.minZ || z >= bounds.maxZ) continue;
      if (!accept(x, z) || !free(x, z)) continue;
      place(x, z);
      found = true;
      break;
    }
    if (!found) { active[ai] = active[active.length - 1]; active.pop(); }
  }
  return points;
}

/** Maximin ordering: each next point is the one farthest from those already chosen. */
export function spreadOrder(points, limit = points.length) {
  if (points.length <= 2) return points.slice();
  const out = [points[0]];
  const dist = points.map((p) => Math.hypot(p.x - points[0].x, p.z - points[0].z));
  const used = new Set([0]);
  while (out.length < Math.min(limit, points.length)) {
    let bi = -1;
    let bd = -1;
    for (let i = 0; i < points.length; i++) {
      if (used.has(i)) continue;
      if (dist[i] > bd) { bd = dist[i]; bi = i; }
    }
    if (bi < 0) break;
    used.add(bi);
    out.push(points[bi]);
    for (let i = 0; i < points.length; i++) {
      const d = Math.hypot(points[i].x - points[bi].x, points[i].z - points[bi].z);
      if (d < dist[i]) dist[i] = d;
    }
  }
  return out;
}

/**
 * Seeded prop scatter. Everything respects the existing BoardScene clearance rule
 * (trees ≥ 1.28 from roads / 1.75 from forts, small props ≥ 1.0 / 1.55) and stays
 * PROP_COAST_INSET inside the coast. `trees` are ordered farthest-point-first so
 * the first N (quality tiers) are always evenly spread over the island.
 */
export function scatterIsland(island, random) {
  const { mask, bounds, style } = island;
  const treeOk = (x, z) => island.inset(x, z) >= PROP_COAST_INSET + 0.35 && mask.clears(x, z, TREE_CLEAR);
  const raw = poissonDisc(random, bounds, 1.05, treeOk, 260);
  // Density field: clustered groves, open meadows.
  const seed = island.levelId * 313 + 5;
  const scored = raw.map((p) => ({ ...p, w: fbm2(p.x * 0.21 + 3.1, p.z * 0.21 - 1.7, seed, 2) + random() * 0.18 }));
  const bias = style.scatter.tree;
  const sorted = scored.slice().sort((a, b) => b.w - a.w);
  const treeCount = Math.min(30, Math.round(raw.length * 0.32 * Math.min(1.6, bias) + 8));
  const treePool = sorted.slice(0, Math.min(sorted.length, treeCount));
  const trees = spreadOrder(treePool).map((p) => ({
    x: p.x, z: p.z, scale: 0.7 + random() * 0.55, rotation: random() * TAU,
  }));
  // Rocks + ground cover come from their own, denser Poisson pass so they never starve when
  // trees claim the island (small props use the rock clearance and keep off the trees).
  const smallOk = (x, z) => island.inset(x, z) >= PROP_COAST_INSET && mask.clears(x, z, ROCK_CLEAR)
    && !trees.some((t) => Math.hypot(x - t.x, z - t.z) < 0.7);
  const pool = poissonDisc(random, bounds, 0.85, smallOk, 160);
  const byCoast = pool.slice().sort((a, b) => island.inset(a.x, a.z) - island.inset(b.x, b.z));
  const rockPick = byCoast.filter((p) => island.inset(p.x, p.z) < 3.2 || fbm2(p.x * 0.3, p.z * 0.3, seed + 3, 2) > 0.62);
  const rocks = rockPick.slice(0, Math.round(10 * style.scatter.rock)).map((p) => ({
    x: p.x, z: p.z, scale: 0.55 + random() * 0.55,
  }));
  const rockSet = new Set(rocks.map((r) => `${r.x},${r.z}`));
  const ground = spreadOrder(pool.filter((p) => !rockSet.has(`${p.x},${p.z}`)), 34)
    .map((p) => ({ x: p.x, z: p.z, rotation: random() * Math.PI }));
  return { trees, rocks, ground };
}

/** Small accents (beach shells, pebbles, bushes…): denser, closer to the coast, smaller clearance. */
export function scatterAccents(island, random, count) {
  const { mask, bounds } = island;
  const ok = (x, z) => island.inset(x, z) >= 0.25 && mask.clears(x, z, ROCK_CLEAR);
  const pts = poissonDisc(random, bounds, 0.62, ok, Math.max(count * 2, 40), 10);
  const taken = spreadOrder(pts, count);
  return taken.map((p) => {
    const ins = island.inset(p.x, p.z);
    return {
      x: p.x, z: p.z, inset: ins, rotation: random() * TAU, scale: 0.7 + random() * 0.6,
      zone: ins < island.style.beach ? 'beach' : 'land', pick: random(),
    };
  });
}
