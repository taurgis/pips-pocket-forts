// SPDX-License-Identifier: MIT
// Grade separation of crossing roads (presentation only, deterministic).
//
// Wherever two road polylines intersect (or come closer than one road width)
// away from their shared fort, one road becomes a small arched BRIDGE over the
// other, or the other dips into a short TUNNEL underneath. The choice is seeded
// by level id + link ids and prefers bridges for readability. Decisions are
// written as height features onto the RoadCurves (road-geometry.js), so the
// road mesh, the portals and the marching animals all read the same profile.

import { ROAD_WIDTH, hashString, sampleRoad, setRoadFeatures } from './road-geometry.js';

/** Centre distance below which two road footprints touch (width + safety). */
export const CONFLICT_DISTANCE = ROAD_WIDTH + 0.16;
/** Both samples within this distance of a shared fort are the fort, not a crossing. */
const SHARED_FORT_ZONE = 1.2;
/** Roads leaving the same fort may fan out as a fork; only true intersections count. */
const FORK_TOUCH = 0.16;
/** Features never start closer than this (arc length) to a fort centre. */
const END_MARGIN = 1.05;
/** Extra flat run kept on a passive road either side of a crossing. */
const FLAT_PAD = 0.2;
/** Minimum height gap (world units) between two crossing roads. */
export const MIN_GRADE_GAP = 0.5;

// Bridge/tunnel shapes. h is the plateau offset (+ up / - down); ramp is the
// eased run on each side of the plateau.
const SHAPES = {
  bridge: { type: 'bridge', h: 0.86, ramp: 1.9, margin: END_MARGIN },
  bridgeCompact: { type: 'bridge', h: 0.74, ramp: 1.4, margin: END_MARGIN },
  tunnel: { type: 'tunnel', h: -0.62, ramp: 1.1, margin: END_MARGIN },
  tunnelCompact: { type: 'tunnel', h: -0.62, ramp: 0.8, margin: END_MARGIN },
  // Last resort on cramped links: a short, steep dip that starts closer to the fort.
  tunnelTight: { type: 'tunnel', h: -0.62, ramp: 0.6, margin: 0.8 },
};

/** Road heights below this are buried under the ground (no mesh, animals hidden). */
export const UNDERGROUND_Y = -0.2;

const SPAN_SCRATCH = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };

/**
 * Where a road is hidden: dips under another road (tunnel features: from the
 * point the profile passes UNDERGROUND_Y on the way in to the one on the way
 * out) and secret-tunnel links (`road.underground`). Each span is
 * { s0, s1, kind: 'dip' | 'link' } in the road's arc-length frame; nothing is
 * drawn (road mesh) and no animal is visible between s0 and s1.
 */
export function hiddenSpans(road) {
  const spans = [];
  for (const f of road.features) {
    if (f.type !== 'tunnel') continue;
    let sIn = f.c0;
    for (let s = f.s0; s <= f.c0; s += 0.03) {
      sampleRoad(road, s, false, SPAN_SCRATCH);
      if (SPAN_SCRATCH.y <= UNDERGROUND_Y) { sIn = s; break; }
    }
    let sOut = f.c1;
    for (let s = f.s1; s >= f.c1; s -= 0.03) {
      sampleRoad(road, s, false, SPAN_SCRATCH);
      if (SPAN_SCRATCH.y <= UNDERGROUND_Y) { sOut = s; break; }
    }
    spans.push({ s0: sIn, s1: sOut, kind: 'dip' });
  }
  if (road.underground) spans.push({ s0: road.underground.s0, s1: road.underground.s1, kind: 'link' });
  return spans;
}

/** Distance before a portal over which a walking animal shrinks into the dark opening. */
const PORTAL_APPROACH = 0.36;

/**
 * Visibility of an animal at canonical road arc length `s` for secret-tunnel
 * links: 0 between the portals (it is walking through the hill: it reappears
 * only after really covering the hidden span), easing 1 -> 0.12 over the last
 * PORTAL_APPROACH before a portal and back after it. 1 on roads without one.
 */
export function undergroundScale(road, s) {
  const u = road.underground;
  if (!u) return 1;
  if (s > u.s0 && s < u.s1) return 0;
  const d = s <= u.s0 ? u.s0 - s : s - u.s1;
  if (d >= PORTAL_APPROACH) return 1;
  const k = d / PORTAL_APPROACH;
  return 0.12 + 0.88 * k * k * (3 - 2 * k);
}

/** Length of the little hop into (and out of) a secret-tunnel burrow. */
export const BURROW_HOP = 0.6;

/**
 * Extra height of an animal near a burrow: a small hop up over the earth rim,
 * then a dive down into the hole (mirrored when it pops out the far end).
 * 0 on roads without a secret tunnel, between the burrows and far from them.
 */
export function undergroundHop(road, s) {
  const u = road.underground;
  if (!u || (s > u.s0 && s < u.s1)) return 0;
  const d = s <= u.s0 ? u.s0 - s : s - u.s1;
  if (d >= BURROW_HOP) return 0;
  const t = 1 - d / BURROW_HOP; // 0 at the hop start -> 1 at the hole
  return 0.3 * Math.sin(Math.PI * Math.min(1, t * 1.25)) - 0.28 * t * t * t;
}

function sharedFort(a, b) {
  if (a.lo === b.lo) return { x: a.ax, z: a.az };
  if (a.lo === b.hi) return { x: a.ax, z: a.az };
  if (a.hi === b.lo) return { x: a.bx, z: a.bz };
  if (a.hi === b.hi) return { x: a.bx, z: a.bz };
  return null;
}

function bounds(road) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i <= road.n; i++) {
    if (road.px[i] < minX) minX = road.px[i];
    if (road.px[i] > maxX) maxX = road.px[i];
    if (road.pz[i] < minZ) minZ = road.pz[i];
    if (road.pz[i] > maxZ) maxZ = road.pz[i];
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Every place where road `a` and road `b` conflict (footprints touch), as
 * clusters. Returns [{ a, b, a0, a1, b0, b1 }]: the arc-length spans on each
 * road that must clear the other. Robust against shallow angles and tangent
 * touches because it works on distances between dense samples, not on exact
 * segment intersections.
 */
export function conflictsBetween(a, b, distance = CONFLICT_DISTANCE) {
  const fort = sharedFort(a, b);
  const fortR2 = SHARED_FORT_ZONE * SHARED_FORT_ZONE;
  const d2 = distance * distance;
  const out = [];
  let cluster = null;
  let lastI = -10;
  const touch2 = FORK_TOUCH * FORK_TOUCH;
  for (let i = 0; i <= a.n; i++) {
    const x = a.px[i];
    const z = a.pz[i];
    if (fort && (x - fort.x) * (x - fort.x) + (z - fort.z) * (z - fort.z) < fortR2) continue;
    let jMin = -1;
    let jMax = -1;
    let touching = false;
    for (let j = 0; j <= b.n; j++) {
      const dx = x - b.px[j];
      const dz = z - b.pz[j];
      const dd = dx * dx + dz * dz;
      if (dd >= d2) continue;
      if (fort && (b.px[j] - fort.x) * (b.px[j] - fort.x) + (b.pz[j] - fort.z) * (b.pz[j] - fort.z) < fortR2) continue;
      if (jMin < 0) jMin = j;
      jMax = j;
      if (dd < touch2) touching = true;
    }
    if (jMin < 0) continue;
    if (!cluster || i - lastI > 3) {
      cluster = { a, b, i0: i, i1: i, j0: jMin, j1: jMax, touching };
      out.push(cluster);
    } else {
      if (touching) cluster.touching = true;
      cluster.i1 = i;
      if (jMin < cluster.j0) cluster.j0 = jMin;
      if (jMax > cluster.j1) cluster.j1 = jMax;
    }
    lastI = i;
  }
  return out.filter((c) => !fort || c.touching).map((c) => {
    const half = 0.5 * (a.length / a.n);
    const halfB = 0.5 * (b.length / b.n);
    return {
      a, b,
      a0: Math.max(0, a.cum[c.i0] - half), a1: Math.min(a.length, a.cum[c.i1] + half),
      b0: Math.max(0, b.cum[c.j0] - halfB), b1: Math.min(b.length, b.cum[c.j1] + halfB),
    };
  });
}

/** All crossings of a road set (array of RoadCurves), deterministic order. */
export function findCrossings(roads) {
  const list = roads.slice().sort((p, q) => (p.key < q.key ? -1 : 1));
  const boxes = list.map(bounds);
  const out = [];
  const pad = CONFLICT_DISTANCE;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const p = boxes[i];
      const q = boxes[j];
      if (p.maxX + pad < q.minX || q.maxX + pad < p.minX || p.maxZ + pad < q.minZ || q.maxZ + pad < p.minZ) continue;
      for (const c of conflictsBetween(list[i], list[j])) out.push(c);
    }
  }
  return out;
}

// --- planning ---------------------------------------------------------------

function overlaps(a0, a1, b0, b1) {
  return a0 < b1 && b0 < a1;
}

/** Does feature f noticeably lift/dip the road anywhere inside [lo, hi]? (ramp tails < 4% ignored) */
function affects(f, lo, hi) {
  const trim = 0.12 * f.ramp;
  return overlaps(f.s0 + trim, f.s1 - trim, lo, hi);
}

function cloneFeature(f) {
  return { type: f.type, s0: f.s0, c0: f.c0, c1: f.c1, s1: f.s1, h: f.h, ramp: f.ramp };
}

/**
 * Try to give road `x` a `shape` feature covering [x0, x1] while road `y`
 * stays flat over [y0, y1]. Works on copies; returns the new state or null.
 */
function tryPlan(state, crossing, shape, xIsA) {
  const x = xIsA ? crossing.a : crossing.b;
  const y = xIsA ? crossing.b : crossing.a;
  const x0 = xIsA ? crossing.a0 : crossing.b0;
  const x1 = xIsA ? crossing.a1 : crossing.b1;
  const y0 = xIsA ? crossing.b0 : crossing.a0;
  const y1 = xIsA ? crossing.b1 : crossing.a1;
  const sx = state.get(x.key);
  const sy = state.get(y.key);

  // The passive road must be flat across its span (and not inside another's ramp).
  for (const f of sy.features) if (affects(f, y0 - FLAT_PAD, y1 + FLAT_PAD)) return null;

  let c0 = x0;
  let c1 = x1;
  const absorbed = [crossing];
  const features = sx.features.map(cloneFeature);
  let guard = 0;
  while (guard++ < 12) {
    const s0 = c0 - shape.ramp;
    const s1 = c1 + shape.ramp;
    if (s0 < shape.margin || s1 > x.length - shape.margin) return null;
    let grew = false;
    // Merge with same-type features; refuse to touch opposite-type ones.
    for (let k = features.length - 1; k >= 0; k--) {
      const f = features[k];
      if (!affects(f, s0 + 0.12 * shape.ramp - 0.2, s1 - 0.12 * shape.ramp + 0.2)) continue;
      if (f.type !== shape.type) return null;
      c0 = Math.min(c0, f.c0);
      c1 = Math.max(c1, f.c1);
      features.splice(k, 1);
      grew = true;
    }
    // A road may not be flat-required where it is raised or dipped.
    for (const [lo, hi] of sx.flat) if (overlaps(lo, hi, s0 + 0.12 * shape.ramp, s1 - 0.12 * shape.ramp)) return null;
    // Undecided crossings of this road inside the ramps: fold them into the span.
    for (const other of state.pending) {
      if (other.done || absorbed.includes(other)) continue;
      const own = other.a === x ? [other.a0, other.a1, other.b, other.b0, other.b1]
        : other.b === x ? [other.b0, other.b1, other.a, other.a0, other.a1] : null;
      if (!own || !overlaps(own[0], own[1], s0 + 0.12 * shape.ramp, s1 - 0.12 * shape.ramp)) continue;
      const partnerState = state.get(own[2].key);
      for (const f of partnerState.features) if (affects(f, own[3] - FLAT_PAD, own[4] + FLAT_PAD)) return null;
      absorbed.push(other);
      const nc0 = Math.min(c0, own[0]);
      const nc1 = Math.max(c1, own[1]);
      if (nc0 !== c0 || nc1 !== c1) { c0 = nc0; c1 = nc1; grew = true; }
    }
    if (!grew) {
      features.push({ type: shape.type, s0, c0, c1, s1, h: shape.h, ramp: shape.ramp });
      return { x, y, features, absorbed, c0, c1, y0, y1 };
    }
  }
  return null;
}

/**
 * Decide bridges and tunnels for every crossing of `roads` (Map key -> road)
 * and bake the height profiles. `seed` is the level id. Returns the crossing
 * list with decisions: [{ a, b, over, type, resolved }].
 */
export function planGradeSeparation(roads, seed = 0) {
  const list = [...roads.values()];
  for (const road of list) setRoadFeatures(road, []);
  const crossings = findCrossings(list);
  const state = new Map();
  for (const road of list) state.set(road.key, { features: [], flat: [] });
  state.pending = crossings;

  for (const c of crossings) {
    if (c.done) continue;
    const h = hashString(`${seed}|${c.a.key}|${c.b.key}|${Math.round(c.a0 * 10)}`);
    const aOver = (h & 1) === 0;
    const wantTunnel = ((h >>> 3) % 100) < 14; // bridges for readability; the odd tunnel for variety
    const bridges = [
      ['bridge', aOver], ['bridge', !aOver],
    ];
    const tunnels = [
      ['tunnel', !aOver], ['tunnel', aOver],
    ];
    const plans = wantTunnel
      ? [...tunnels, ...bridges, ['bridgeCompact', aOver], ['bridgeCompact', !aOver], ['tunnelCompact', !aOver], ['tunnelCompact', aOver], ['tunnelTight', !aOver], ['tunnelTight', aOver]]
      : [...bridges, ...tunnels, ['bridgeCompact', aOver], ['bridgeCompact', !aOver], ['tunnelCompact', !aOver], ['tunnelCompact', aOver], ['tunnelTight', !aOver], ['tunnelTight', aOver]];
    for (const [shapeName, xIsA] of plans) {
      // For bridges X is the road on top; for tunnels X is the road dipping under.
      const result = tryPlan(state, c, SHAPES[shapeName], xIsA);
      if (!result) continue;
      const sx = state.get(result.x.key);
      sx.features = result.features;
      for (const item of result.absorbed) {
        item.done = true;
        item.over = SHAPES[shapeName].type === 'bridge' ? result.x : result.y;
        item.type = SHAPES[shapeName].type;
        const partner = item.a === result.x ? item.b : item.a;
        const span = item.a === result.x ? [item.b0, item.b1] : [item.a0, item.a1];
        state.get(partner.key).flat.push(span);
      }
      c.resolved = true;
      break;
    }
  }
  for (const road of list) setRoadFeatures(road, state.get(road.key).features);
  return crossings;
}

/**
 * Give every road that crosses the creek a low bridge over it (the river is
 * never raised: only the ROAD lifts). `crossings` come from river.js
 * (planRiver): [{ roadKey, r0, r1 }] in the road's arc-length frame; `make`
 * turns one into a bridge feature. Returns the crossings that were applied.
 * Existing grade-separation features are kept (the planner already checked
 * that the new span does not touch them).
 */
export function applyRiverBridges(roads, crossings, make) {
  const applied = [];
  const byKey = roads instanceof Map ? roads : new Map([...roads].map((r) => [r.key, r]));
  const perRoad = new Map();
  for (const c of crossings) {
    if (!byKey.has(c.roadKey)) continue;
    if (!perRoad.has(c.roadKey)) perRoad.set(c.roadKey, []);
    perRoad.get(c.roadKey).push(c);
  }
  for (const [key, list] of perRoad) {
    const road = byKey.get(key);
    const features = road.features.slice();
    for (const c of list) { features.push(make(c)); applied.push(c); }
    features.sort((p, q) => p.s0 - q.s0);
    setRoadFeatures(road, features);
  }
  return applied;
}

/**
 * Independent verification (used by tests and the dev diagnostics): every
 * conflict between two roads must be separated by at least MIN_GRADE_GAP in
 * height at every conflicting sample pair. Returns the list of violations.
 */
export function gradeViolations(roads) {
  const list = roads instanceof Map ? [...roads.values()] : [...roads];
  const bad = [];
  for (const c of findCrossings(list)) {
    const { a, b } = c;
    const fort = sharedFort(a, b);
    const fortR2 = SHARED_FORT_ZONE * SHARED_FORT_ZONE;
    let worst = Infinity;
    for (let i = 0; i <= a.n; i++) {
      if (a.cum[i] < c.a0 || a.cum[i] > c.a1) continue;
      for (let j = 0; j <= b.n; j++) {
        if (b.cum[j] < c.b0 || b.cum[j] > c.b1) continue;
        const dx = a.px[i] - b.px[j];
        const dz = a.pz[i] - b.pz[j];
        if (dx * dx + dz * dz >= CONFLICT_DISTANCE * CONFLICT_DISTANCE) continue;
        if (fort && (((a.px[i] - fort.x) ** 2 + (a.pz[i] - fort.z) ** 2 < fortR2)
          || ((b.px[j] - fort.x) ** 2 + (b.pz[j] - fort.z) ** 2 < fortR2))) continue;
        const gap = Math.abs(a.py[i] - b.py[j]);
        if (gap < worst) worst = gap;
      }
    }
    if (worst < MIN_GRADE_GAP) bad.push({ a: a.key, b: b.key, gap: worst, a0: c.a0, b0: c.b0 });
  }
  return bad;
}
