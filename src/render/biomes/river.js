// Pip's Pocket Forts — procedural waterways (pure, no Three.js, no DOM).
//
// One seeded creek per island (on levels where it fits): it starts at a small
// spring pond inland and flows to the coast, where it spills over the cliff as a
// waterfall. The route is chosen from candidates and only accepted when
//   - it stays clear of every fort (FORT_CLEAR),
//   - it only touches a road where it CROSSES it (angle >= MIN_SIN), and every such
//     crossing has room for a low bridge on the ROAD (the river is never raised),
//   - it never hugs a road or runs under a hill-tunnel span.
// Bridges over the river are therefore always real: they span continuous water
// that flows from a source to the coast. Levels that carry `linkKinds` bridges
// route the river across those links when possible; if that is impossible the
// level simply has no river (and no bridge) rather than a fake one.
//
// Presentation only. Roads are read-only here; road-grade.js (applyRiverBridges)
// turns the returned crossings into bridge features on the roads.

import { mulberry32, polylineDistance } from './island-shape.js';
import { hashString } from '../board/road-geometry.js';

export const RIVER_HALF_WIDTH = 0.4;
export const RIVER_BANK = 0.3;
/** River centre-line to fort centre. Forts are ~1.02 wide; water + banks stay off the platform. */
export const FORT_CLEAR = 2.45;
/** Road centre-line distance below which the river must be crossing that road. */
const ROAD_NEAR = RIVER_HALF_WIDTH + RIVER_BANK + 0.28 + 0.4;
/** Water + bank + a little slack: the road span a bridge has to cover. */
const CROSS_REACH = RIVER_HALF_WIDTH + RIVER_BANK + 0.1;
/** |sin(angle)| between river and road tangents at a crossing. */
const MIN_SIN = 0.62;
const STEP = 0.12;
const POND_RADIUS = 0.62;
/** River arc length of the pond + first stretch where no crossing may happen. */
const SOURCE_MARGIN = 1.6;
const BRIDGE_RAMP = 0.7;
const BRIDGE_MARGIN = 0.85;
const RIVER_BRIDGE = Object.freeze({ type: 'bridge', h: 0.34, ramp: BRIDGE_RAMP, margin: BRIDGE_MARGIN });
const FEATURE_PAD = 0.3;

/** Biomes that never show a rainbow (night skies, neon, volcano, crystal caves). */
const NO_RAINBOW = new Set(['night', 'neon', 'boss', 'crystal']);
/** Biomes without a creek (lava island). */
const NO_RIVER = new Set(['boss']);

/**
 * Does this level get a creek, which links must it cross and is it forced?
 * Pure function of the level data + biome id.
 * @returns {{ want: boolean, force: boolean, targets: string[], bridgeLinks: number }}
 */
export function riverPolicy(level, biomeId) {
  if (!level || NO_RIVER.has(biomeId)) return { want: false, force: false, targets: [], bridgeLinks: 0 };
  const kinds = level.linkKinds || {};
  const targets = Object.keys(kinds).filter((k) => kinds[k] === 'bridge');
  const force = targets.length > 0 || level.family === 'bridge';
  const roll = level.id <= 3 ? 100 : hashString(`river|${level.id}`) % 100; // the first islands stay calm
  const chance = level.chapter === 8 ? 40 : 46;
  return { want: force || roll < chance, force, targets, bridgeLinks: targets.length };
}

// --- geometry helpers ----------------------------------------------------------

/** Centripetal-ish Catmull-Rom through `ctrl` ([x,z] pairs), resampled to equal arc steps. */
function sampleSpline(ctrl, step) {
  const dense = [];
  const n = ctrl.length;
  const at = (i) => ctrl[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1); const p1 = at(i); const p2 = at(i + 1); const p3 = at(i + 2);
    for (let k = 0; k < 14; k++) {
      const t = k / 14;
      const t2 = t * t;
      const t3 = t2 * t;
      dense.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  dense.push(ctrl[n - 1]);
  const out = [dense[0]];
  let carry = 0;
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let pos = step - carry;
    while (pos <= seg) {
      const t = pos / seg;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      pos += step;
    }
    carry = seg - (pos - step);
  }
  return out;
}

// --- candidate evaluation ---------------------------------------------------------

// The default game camera looks from +x/+z (Engine: camera at (10, 16, 18)).
// A waterfall on the far coast falls *behind* the island and the creek seems
// to stop dead (owner report), so mouths must sit on a coast facing the camera.
const CAM_XZ = [10 / Math.hypot(10, 18), 18 / Math.hypot(10, 18)];
const MIN_MOUTH_FACING = 0.2; // coast normal · camera heading
const MIN_MOUTH_FLOW = 0.55;
const GOOD_ENOUGH = 6; // complete candidates before the search stops // creek direction · coast normal (no sliding along the lip)

/** Outward coast normal at (x, z) from the island's inset field. */
export function coastNormal(island, x, z) {
  const e = 0.05;
  const gx = island.inset(x + e, z) - island.inset(x - e, z);
  const gz = island.inset(x, z + e) - island.inset(x, z - e);
  const gl = Math.hypot(gx, gz) || 1;
  return [-gx / gl, -gz / gl];
}

/** How a mouth reads from the default camera: `facing` and `flow` (see constants). */
export function mouthView(island, river) {
  const n = river.count;
  const x = river.xs[n - 1];
  const z = river.zs[n - 1];
  const fx = x - river.xs[Math.max(0, n - 4)];
  const fz = z - river.zs[Math.max(0, n - 4)];
  const fl = Math.hypot(fx, fz) || 1;
  const [nx, nz] = coastNormal(island, x, z);
  return { facing: nx * CAM_XZ[0] + nz * CAM_XZ[1], flow: (fx * nx + fz * nz) / fl, nx, nz };
}

function roadList(roads) {
  return roads instanceof Map ? [...roads.values()] : [...roads];
}

/**
 * Intersections of a river polyline with every road. Each crossing carries the
 * road arc length, the covered span [r0, r1] and the river arc length.
 * Returns null when the pair of curves touches badly (re-crossing, shallow angle).
 */
function findRiverCrossings(river, roads) {
  const { xs, zs, cum, count } = river;
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (let j = 0; j < count; j++) {
    if (xs[j] < minX) minX = xs[j];
    if (xs[j] > maxX) maxX = xs[j];
    if (zs[j] < minZ) minZ = zs[j];
    if (zs[j] > maxZ) maxZ = zs[j];
  }
  const pad = ROAD_NEAR + 0.2;
  const crossings = [];
  for (const road of roadList(roads)) {
    let rminX = Infinity; let rmaxX = -Infinity; let rminZ = Infinity; let rmaxZ = -Infinity;
    for (let i = 0; i <= road.n; i++) {
      if (road.px[i] < rminX) rminX = road.px[i];
      if (road.px[i] > rmaxX) rmaxX = road.px[i];
      if (road.pz[i] < rminZ) rminZ = road.pz[i];
      if (road.pz[i] > rmaxZ) rmaxZ = road.pz[i];
    }
    if (rmaxX + pad < minX || maxX + pad < rminX || rmaxZ + pad < minZ || maxZ + pad < rminZ) continue;
    const hits = [];
    for (let i = 0; i < road.n; i++) {
      const ax = road.px[i]; const az = road.pz[i];
      const bx = road.px[i + 1]; const bz = road.pz[i + 1];
      const sx = bx - ax; const sz = bz - az;
      for (let j = 0; j < count - 1; j++) {
        const cx = xs[j]; const cz = zs[j];
        const dx = xs[j + 1] - cx; const dz = zs[j + 1] - cz;
        const den = sx * dz - sz * dx;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((cx - ax) * dz - (cz - az) * dx) / den;
        const u = ((cx - ax) * sz - (cz - az) * sx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const rl = Math.hypot(sx, sz) || 1;
        const vl = Math.hypot(dx, dz) || 1;
        hits.push({
          s: road.cum[i] + t * (road.cum[i + 1] - road.cum[i]),
          sr: cum[j] + u * (cum[j + 1] - cum[j]),
          sin: Math.abs(sx * dz - sz * dx) / (rl * vl),
        });
      }
    }
    if (!hits.length) continue;
    hits.sort((p, q) => p.s - q.s);
    // Re-crossings within a bridge length of each other (wiggle on the road) are not allowed.
    const merged = [];
    for (const h of hits) {
      const last = merged[merged.length - 1];
      if (last && h.s - last.s < 0.25) { last.sin = Math.min(last.sin, h.sin); continue; }
      merged.push({ ...h });
    }
    for (let k = 1; k < merged.length; k++) {
      if (merged[k].s - merged[k - 1].s < 3.2 || Math.abs(merged[k].sr - merged[k - 1].sr) < 3.2) return null;
    }
    for (const h of merged) {
      if (h.sin < MIN_SIN) return null;
      // Span of the road within reach of the water, walked outward from the hit.
      let r0 = h.s;
      while (r0 > 0 && polylineDistance(xs, zs, count, ...roadPoint(road, r0)) < CROSS_REACH) r0 -= 0.04;
      let r1 = h.s;
      while (r1 < road.length && polylineDistance(xs, zs, count, ...roadPoint(road, r1)) < CROSS_REACH) r1 += 0.04;
      crossings.push({ roadKey: road.key, s: h.s, sr: h.sr, sin: h.sin, r0, r1, length: road.length });
    }
  }
  return crossings;
}

/** [x, z] on a road at arc length s (read-only linear lookup). */
function roadPoint(road, s) {
  const d = s < 0 ? 0 : s > road.length ? road.length : s;
  let lo = 0;
  let hi = road.n;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (road.cum[mid] <= d) lo = mid; else hi = mid;
  }
  const span = road.cum[hi] - road.cum[lo];
  const f = span > 1e-9 ? (d - road.cum[lo]) / span : 0;
  return [road.px[lo] + (road.px[hi] - road.px[lo]) * f, road.pz[lo] + (road.pz[hi] - road.pz[lo]) * f];
}

/** Bridge feature for a river crossing (road arc-length frame). */
export function bridgeForCrossing(crossing) {
  const c0 = crossing.r0 - 0.08;
  const c1 = crossing.r1 + 0.08;
  const { ramp, h } = RIVER_BRIDGE;
  return { type: 'bridge', s0: c0 - ramp, c0, c1, s1: c1 + ramp, h, ramp, water: true };
}

function featureConflict(road, f) {
  for (const o of road.features) {
    if (o.s0 - FEATURE_PAD < f.s1 && f.s0 < o.s1 + FEATURE_PAD) return true;
  }
  if (road.underground && f.s0 - 0.5 < road.underground.s1 && road.underground.s0 < f.s1 + 0.5) return true;
  return false;
}

/** Can a bridge for this crossing exist on its road? */
function bridgeFits(road, crossing) {
  const f = bridgeForCrossing(crossing);
  if (f.s0 < BRIDGE_MARGIN || f.s1 > road.length - BRIDGE_MARGIN) return false;
  return !featureConflict(road, f);
}

function buildPolyline(ctrl, island) {
  const pts = sampleSpline(ctrl, STEP);
  // Cut at the coast: the creek ends where it reaches the lip.
  // Consecutive spline samples are at most STEP apart and inset is 1-Lipschitz
  // (0.02 margin above 0.06 absorbs polar-chord sagitta and rounding).
  let end = -1;
  for (let i = 0; i < pts.length; ) {
    const ins = island.inset(pts[i][0], pts[i][1]);
    if (i === 0 && ins < 1.2) return null;
    if (ins < 0.06) { end = i; break; }
    i += 1 + Math.max(0, Math.floor((ins - 0.08) / STEP));
  }
  if (end < 40) return null; // at least ~4.8 units long
  const count = end + 1;
  const xs = new Float64Array(count);
  const zs = new Float64Array(count);
  const cum = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    xs[i] = pts[i][0];
    zs[i] = pts[i][1];
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  }
  return { xs, zs, cum, count, length: cum[count - 1] };
}

function evaluate(river, ctx) {
  const { forts, roads, targets } = ctx;
  // Cheap check first: the waterfall must be on a coast the camera can see.
  const view = mouthView(ctx.island, river);
  if (view.facing < MIN_MOUTH_FACING || view.flow < MIN_MOUTH_FLOW) return null;
  const { xs, zs, cum, count } = river;
  for (let j = 0; j < count; j += 2) {
    for (const f of forts) if (Math.hypot(xs[j] - f.x, zs[j] - f.z) < FORT_CLEAR) return null;
  }
  // The pond at the source needs a larger clearing than the creek itself.
  for (const f of forts) if (Math.hypot(xs[0] - f.x, zs[0] - f.z) < FORT_CLEAR + 0.5) return null;
  for (const road of roadList(roads)) {
    if (polylineDistance(road.px, road.pz, road.n + 1, xs[0], zs[0]) < POND_RADIUS + 1.1) return null;
  }
  const crossings = findRiverCrossings(river, roads);
  if (!crossings) return null;
  const byKey = new Map(roadList(roads).map((r) => [r.key, r]));
  for (const c of crossings) {
    if (c.sr < SOURCE_MARGIN + 0.3) return null;
    if (!bridgeFits(byKey.get(c.roadKey), c)) return null;
    // Bridge ends must be clear of every fort too (the ramp climbs near the water only).
    const road = byKey.get(c.roadKey);
    const f = bridgeForCrossing(c);
    for (const [s] of [[f.s0], [f.s1]]) {
      const [x, z] = roadPoint(road, s);
      for (const fort of forts) {
        if (fort.id === road.lo || fort.id === road.hi) continue;
        if (Math.hypot(x - fort.x, z - fort.z) < 1.5) return null;
      }
    }
  }
  if (crossings.length > 3) return null;
  // No hugging: close to a road is only allowed around a crossing of that road.
  for (let j = 0; j < count; j += 2) {
    for (const road of roadList(roads)) {
      const d = polylineDistance(road.px, road.pz, road.n + 1, xs[j], zs[j]);
      if (d >= ROAD_NEAR) continue;
      const ok = crossings.some((c) => c.roadKey === road.key && Math.abs(c.sr - cum[j]) < ROAD_NEAR + 1.4);
      if (!ok) return null;
    }
  }
  // Score: cross the required links, short of clutter, prefer the visible (front/side) coast.
  const hit = targets.filter((t) => crossings.some((c) => c.roadKey === t)).length;
  const mx = xs[count - 1] - xs[count - 2];
  const mz = zs[count - 1] - zs[count - 2];
  const ml = Math.hypot(mx, mz) || 1;
  let score = hit * 100 - crossings.length * 4 + Math.min(14, river.length) * 0.4;
  score += 7 * Math.max(0, mz / ml);
  if (ctx.force && !crossings.length) score -= 30;
  return { crossings, hit, score };
}

// --- candidate generation ----------------------------------------------------------

function randIn(rand, a, b) { return a + (b - a) * rand(); }

function targetedControls(road, rand, island, forts) {
  const t = randIn(rand, 0.28, 0.72);
  const s = t * road.length;
  const [px, pz] = roadPoint(road, s);
  const [ax, az] = roadPoint(road, Math.max(0, s - 0.3));
  const [bx, bz] = roadPoint(road, Math.min(road.length, s + 0.3));
  let tx = bx - ax;
  let tz = bz - az;
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl; tz /= tl;
  // Flow toward the camera-facing coast most of the time.
  const towardCam = (-tz) * CAM_XZ[0] + tx * CAM_XZ[1] >= 0 ? 1 : -1;
  const side = rand() < 0.85 ? towardCam : -towardCam;
  const nx = -tz * side;
  const nz = tx * side;
  const up = randIn(rand, 2.6, 4.4);
  const ctrl = [[px - nx * up, pz - nz * up], [px - nx * 1.1, pz - nz * 1.1], [px, pz], [px + nx * 1.1, pz + nz * 1.1]];
  // Downstream: march in the crossing direction, bending toward a coast point, until we leave the island.
  let x = px + nx * 1.1;
  let z = pz + nz * 1.1;
  let dx = nx;
  let dz = nz;
  const bend = randIn(rand, -0.5, 0.5);
  for (let k = 0; k < 10; k++) {
    const turn = bend * (k + 1) * 0.18 + randIn(rand, -0.22, 0.22);
    const c = Math.cos(turn); const sn = Math.sin(turn);
    let ndx = dx * c - dz * sn;
    let ndz = dx * sn + dz * c;
    ndx += CAM_XZ[0] * 0.25; ndz += CAM_XZ[1] * 0.25; // drift toward the visible coast
    const nl = Math.hypot(ndx, ndz) || 1;
    dx = ndx / nl; dz = ndz / nl;
    x += dx * 1.25; z += dz * 1.25;
    ctrl.push([x, z]);
    if (island.inset(x, z) < -0.6) break;
  }
  void forts;
  return ctrl;
}

function freeControls(rand, island, forts) {
  // Spring somewhere inland, mouth on a random coast side; gentle S between them.
  const { center } = island;
  let sx = center.x; let sz = center.z;
  for (let k = 0; k < 30; k++) {
    const th = rand() * Math.PI * 2;
    const r = island.radiusAt(th) * randIn(rand, 0.25, 0.8);
    const x = center.x + Math.cos(th) * r;
    const z = center.z + Math.sin(th) * r;
    if (island.inset(x, z) < 1.6) continue;
    if (forts.some((f) => Math.hypot(f.x - x, f.z - z) < FORT_CLEAR + 0.6)) continue;
    sx = x; sz = z; break;
  }
  const thm = Math.atan2(CAM_XZ[1], CAM_XZ[0]) + randIn(rand, -1.1, 1.1); // visible coast
  const R = island.radiusAt(thm);
  const mx = center.x + Math.cos(thm) * (R + 1.2);
  const mz = center.z + Math.sin(thm) * (R + 1.2);
  const dx = mx - sx; const dz = mz - sz;
  const L = Math.hypot(dx, dz) || 1;
  const px = -dz / L; const pz = dx / L;
  const w1 = randIn(rand, -1.4, 1.4);
  const w2 = randIn(rand, -1.4, 1.4);
  return [[sx, sz], [sx + dx * 0.33 + px * w1, sz + dz * 0.33 + pz * w1], [sx + dx * 0.66 + px * w2, sz + dz * 0.66 + pz * w2], [mx, mz]];
}

/** Two-link candidate: through a point on each target road (when the level has two bridge links). */
function pairControls(roadA, roadB, rand, island) {
  let [ax, az] = roadPoint(roadA, randIn(rand, 0.3, 0.7) * roadA.length);
  let [bx, bz] = roadPoint(roadB, randIn(rand, 0.3, 0.7) * roadB.length);
  // Run from the far road to the near one so the mouth lands on the visible coast.
  if ((bx - ax) * CAM_XZ[0] + (bz - az) * CAM_XZ[1] < 0) [ax, az, bx, bz] = [bx, bz, ax, az];
  const dx = bx - ax; const dz = bz - az;
  const L = Math.hypot(dx, dz) || 1;
  if (L < 3.4) return null;
  const ux = dx / L; const uz = dz / L;
  const ctrl = [[ax - ux * randIn(rand, 2.4, 4), az - uz * randIn(rand, 2.4, 4)], [ax - ux * 0.9, az - uz * 0.9], [ax, az], [(ax + bx) / 2 + (-uz) * randIn(rand, -0.5, 0.5), (az + bz) / 2 + ux * randIn(rand, -0.5, 0.5)], [bx, bz], [bx + ux * 1.1, bz + uz * 1.1]];
  let x = bx + ux * 1.1; let z = bz + uz * 1.1;
  let dirx = ux; let dirz = uz;
  for (let k = 0; k < 10 && island.inset(x, z) > -0.6; k++) {
    const turn = randIn(rand, -0.3, 0.3);
    const c = Math.cos(turn); const sn = Math.sin(turn);
    let ndx = dirx * c - dirz * sn;
    let ndz = dirx * sn + dirz * c;
    ndx += CAM_XZ[0] * 0.25; ndz += CAM_XZ[1] * 0.25;
    const nl = Math.hypot(ndx, ndz) || 1;
    dirx = ndx / nl; dirz = ndz / nl;
    x += dirx * 1.25; z += dirz * 1.25;
    ctrl.push([x, z]);
  }
  return ctrl;
}

/**
 * Plan the island's creek, or null when the level has none / none fits.
 *
 * @param {{ level: object, biomeId: string, island: object, roads: Map|Array, forts: {id:string,x:number,z:number}[] }} input
 * @returns {null | { xs, zs, cum, count, length, halfWidth, bank, pond, mouth, crossings, rainbow, targets, hit, seed }}
 */
function mouthDirection(island, x, z, fx, fz) {
  const [nx, nz] = coastNormal(island, x, z);
  const bx = fx + nx * 1.5;
  const bz = fz + nz * 1.5;
  const bl = Math.hypot(bx, bz) || 1;
  return { x, z, nx: bx / bl, nz: bz / bl };
}

export function planRiver({ level, biomeId, island, roads, forts }) {
  const policy = riverPolicy(level, biomeId);
  if (!policy.want || !island) return null;
  const list = roadList(roads);
  const rand = mulberry32(level.id * 2749 + 17);
  const byKey = new Map(list.map((r) => [r.key, r]));
  const targets = policy.targets.filter((k) => byKey.has(k));
  const ctx = { forts, roads: list, island, targets, force: policy.force };
  const tries = [];
  const targetRoads = targets.map((k) => byKey.get(k));
  const pool = list.filter((r) => r.length > 4.2);
  if (!pool.length && !list.length) return null;
  const budget = policy.force ? 360 : 80;
  let good = 0;
  for (let i = 0; i < budget; i++) {
    let ctrl = null;
    if (targetRoads.length === 2 && i % 3 === 0) ctrl = pairControls(targetRoads[0], targetRoads[1], rand, island);
    else if (targetRoads.length && i % 4 !== 3) ctrl = targetedControls(targetRoads[i % targetRoads.length], rand, island, forts);
    else if (i % 2 === 0 && pool.length) ctrl = targetedControls(pool[Math.floor(rand() * pool.length)], rand, island, forts);
    if (!ctrl) ctrl = freeControls(rand, island, forts);
    const line = buildPolyline(ctrl, island);
    if (!line) continue;
    const ev = evaluate(line, ctx);
    if (!ev) continue;
    tries.push({ line, ev });
    // Enough complete candidates: stop early (keeps level load fast on old iPads).
    const complete = ev.hit === targets.length && (!policy.force || ev.crossings.length > 0);
    if (complete && ++good >= GOOD_ENOUGH) break;
  }
  if (!tries.length) return null;
  tries.sort((p, q) => q.ev.score - p.ev.score);
  const pick = tries[0];
  if (policy.force && !pick.ev.crossings.length && policy.targets.length) return null; // no fake bridge
  const { line, ev } = pick;
  const n = line.count;
  const mdx = line.xs[n - 1] - line.xs[Math.max(0, n - 4)];
  const mdz = line.zs[n - 1] - line.zs[Math.max(0, n - 4)];
  const ml = Math.hypot(mdx, mdz) || 1;
  const dayBiome = !NO_RAINBOW.has(biomeId);
  const rainbow = dayBiome && (hashString(`rainbow|${level.id}`) % 100) < 35;
  return {
    ...line,
    halfWidth: RIVER_HALF_WIDTH,
    bank: RIVER_BANK,
    pond: { x: line.xs[0], z: line.zs[0], r: POND_RADIUS },
    mouth: mouthDirection(island, line.xs[n - 1], line.zs[n - 1], mdx / ml, mdz / ml),
    crossings: ev.crossings,
    rainbow,
    targets,
    hit: ev.hit,
    seed: level.id,
  };
}

