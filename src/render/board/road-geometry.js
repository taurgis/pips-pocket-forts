// SPDX-License-Identifier: MIT
// RoadCurve data model: the single source of truth for road geometry
// (presentation only, no three.js). road-curves.js builds whole networks.
//
// Every road link gets ONE RoadCurve, built once per level (and again when the
// board is re-laid out). The road mesh (PathBatch) and the marching animals
// (CadetBatch) both read it, so animals can never drift off the drawn road:
//   - the curve is a sampled polyline of the analytic (arc, sWave) offset plus
//     an arc-length table and per-sample tangents, so animals sample by
//     DISTANCE (uniform speed, heading = curve tangent), allocation-free;
//   - a per-sample HEIGHT profile `py` (0 on the flat ground) carries the
//     grade-separated crossings: bridge humps (+) and tunnel dips (-). The
//     mesh and the animals read the same profile.
//
// Curves are stored canonically from the lexicographically smaller endpoint id
// (`lo`) to the larger (`hi`); sampleRoad() handles the reverse direction.

import { evalLinkCurve, linkCurveParams } from '../animals/cadet-spatial.js';

/** Visual road width (world units): the road ribbon. */
export const ROAD_WIDTH = 0.56;
export const ROAD_HALF_WIDTH = ROAD_WIDTH / 2;
/** Lateral lane centres as multiples of LANE_SPACING, assigned centre-first. */
export const LANE_PATTERN = Object.freeze([0, -1, 1]);
export const LANE_SPACING = 0.1;
/** Minimum LUT resolution (samples per curve); long roads get more (see sampleCount). */
export const ROAD_SAMPLES = 64;
/** Target spacing between LUT samples (world units). */
const SAMPLE_SPACING = 0.11;
const MAX_SAMPLES = 220;

/** Canonical undirected key for a link (matches solveRoadCurves keys). */
export function roadKey(idA, idB) {
  const a = String(idA);
  const b = String(idB);
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** FNV-1a string hash -> uint32 (deterministic seeding for road decisions). */
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function sampleCount(chord, arc, sWave) {
  const est = chord + (Math.abs(arc) * 1.7 + Math.abs(sWave) * 2.4);
  return Math.max(ROAD_SAMPLES, Math.min(MAX_SAMPLES, Math.ceil(est / SAMPLE_SPACING)));
}

/**
 * Build a RoadCurve for chord lo(ax,az) -> hi(bx,bz) with the analytic
 * parameters (arc, sWave). The world offset at chord fraction t is
 * chord(t) + perp * evalLinkCurve(arc, sWave, t) with perp = (uz, -ux).
 */
export function buildRoadCurve(lo, hi, ax, az, bx, bz, arc, sWave) {
  const dx = bx - ax;
  const dz = bz - az;
  const chord = Math.hypot(dx, dz);
  const ux = chord > 1e-9 ? dx / chord : 1;
  const uz = chord > 1e-9 ? dz / chord : 0;
  const n = sampleCount(chord, arc, sWave);
  const px = new Float32Array(n + 1);
  const pz = new Float32Array(n + 1);
  const py = new Float32Array(n + 1);
  const cum = new Float32Array(n + 1);
  const tx = new Float32Array(n + 1);
  const tz = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const off = arc !== 0 || sWave !== 0 ? evalLinkCurve(arc, sWave, t) : 0;
    px[i] = ax + dx * t + uz * off;
    pz[i] = az + dz * t - ux * off;
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]);
  }
  // Smooth per-sample tangents (central differences, normalised).
  for (let i = 0; i <= n; i++) {
    const i0 = i > 0 ? i - 1 : 0;
    const i1 = i < n ? i + 1 : n;
    const sx = px[i1] - px[i0];
    const sz = pz[i1] - pz[i0];
    const len = Math.hypot(sx, sz) || 1;
    tx[i] = sx / len;
    tz[i] = sz / len;
  }
  return {
    key: `${lo}|${hi}`, lo: String(lo), hi: String(hi),
    ax, az, bx, bz, chord, arc, sWave, n, px, py, pz, cum, tx, tz,
    length: cum[n] || chord,
    features: [], // grade-separated spans: { type, s0, c0, c1, s1, h }
    underground: null, // secret-tunnel link: { s0, s1 } span with no road mesh
  };
}

/** Eased 0..1 ramp (C1 at both ends). */
function ease(x) {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

/** Height offset (world units, + up) of one feature at arc-length s. */
export function featureHeight(feature, s) {
  if (s <= feature.s0 || s >= feature.s1) return 0;
  if (s < feature.c0) return feature.h * ease((s - feature.s0) / (feature.c0 - feature.s0));
  if (s <= feature.c1) return feature.h;
  return feature.h * ease((feature.s1 - s) / (feature.s1 - feature.c1));
}

/** Height offset of a road at arc-length s (sum of its disjoint features). */
export function roadHeightAt(road, s) {
  let h = 0;
  const features = road.features;
  for (let i = 0; i < features.length; i++) h += featureHeight(features[i], s);
  return h;
}

/** Install the grade-separation features of a road and bake its height profile. */
export function setRoadFeatures(road, features) {
  road.features = features;
  for (let i = 0; i <= road.n; i++) road.py[i] = roadHeightAt(road, road.cum[i]);
}

/** Fallback curve (legacy parameters) for links missing from the network. `forts` = { x, z, count, skipA, skipB }. */
export function buildFallbackRoad(idA, idB, a, b, forts) {
  const aStr = String(idA);
  const bStr = String(idB);
  const flip = aStr > bStr;
  const lo = flip ? bStr : aStr;
  const hi = flip ? aStr : bStr;
  const p = flip ? b : a;
  const q = flip ? a : b;
  const params = linkCurveParams(
    lo, hi, p.x, p.z, q.x, q.z, forts.x, forts.z, forts.count, flip ? forts.skipB : forts.skipA, flip ? forts.skipA : forts.skipB,
  );
  return buildRoadCurve(lo, hi, p.x, p.z, q.x, q.z, params.arc, params.sWave);
}

/** True when `road` was built for (nearly) these endpoints (resize staleness). */
export function roadMatches(road, a, b, reversed) {
  const p = reversed ? b : a;
  const q = reversed ? a : b;
  return Math.abs(road.ax - p.x) < 1e-3 && Math.abs(road.az - p.z) < 1e-3
    && Math.abs(road.bx - q.x) < 1e-3 && Math.abs(road.bz - q.z) < 1e-3;
}

/**
 * Sample the road at arc-length `s` measured from the road's start in the
 * travel direction (`reversed` = travelling hi -> lo). Writes world x/z, the
 * height offset y (0 on flat ground) and the unit forward tangent tx/tz into
 * `out`. Allocation-free (binary search).
 */
export function sampleRoad(road, s, reversed, out) {
  const len = road.length;
  let d = s < 0 ? 0 : s > len ? len : s;
  if (reversed) d = len - d;
  const cum = road.cum;
  let lo = 0;
  let hi = road.n;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid; else hi = mid;
  }
  const span = cum[hi] - cum[lo];
  const f = span > 1e-9 ? (d - cum[lo]) / span : 0;
  out.x = road.px[lo] + (road.px[hi] - road.px[lo]) * f;
  out.z = road.pz[lo] + (road.pz[hi] - road.pz[lo]) * f;
  out.y = road.py[lo] + (road.py[hi] - road.py[lo]) * f;
  let tx = road.tx[lo] + (road.tx[hi] - road.tx[lo]) * f;
  let tz = road.tz[lo] + (road.tz[hi] - road.tz[lo]) * f;
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl;
  tz /= tl;
  if (reversed) { tx = -tx; tz = -tz; }
  out.tx = tx;
  out.tz = tz;
  return out;
}

/** Minimum distance from (x, z) to the road centreline polyline. */
export function distanceToRoad(road, x, z) {
  let best = Infinity;
  for (let i = 0; i < road.n; i++) {
    const sx = road.px[i + 1] - road.px[i];
    const sz = road.pz[i + 1] - road.pz[i];
    const l2 = sx * sx + sz * sz;
    let u = l2 > 1e-12 ? ((x - road.px[i]) * sx + (z - road.pz[i]) * sz) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const d = Math.hypot(x - (road.px[i] + sx * u), z - (road.pz[i] + sz * u));
    if (d < best) best = d;
  }
  return best;
}
