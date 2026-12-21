// SPDX-License-Identifier: MIT
// Road network builder: solve the curves, bake the RoadCurves, grade-separate
// crossings. The data model lives in road-geometry.js and is re-exported here
// so callers have one import for everything road related.

import { buildRoadCurve } from './road-geometry.js';
import { solveRoadCurves } from './road-solver.js';
import { gradeViolations, planGradeSeparation } from './road-grade.js';

export { gradeViolations };

export * from './road-geometry.js';
export { findCrossings } from './road-grade.js';

function findById(positions, idStr) {
  for (const [id, p] of positions) if (String(id) === idStr) return p;
  return null;
}

/**
 * Solve + build the road network of a board: Map(key -> RoadCurve).
 * `options.seed` (level id) seeds the curve variety and the bridge/tunnel
 * choices; `options.linkKinds` marks secret-tunnel links, whose middle section
 * runs underground (no road mesh, animals hidden).
 */
export function buildRoadNetwork(links, positions, dims = {}) {
  const seed = dims.seed || 0;
  let best = null;
  let bestBad = Infinity;
  // The first attempt almost always separates every crossing; on the rare cramped
  // island, re-roll the meander seed (deterministic) until nothing conflicts.
  for (let attempt = 0; attempt < 6 && bestBad > 0; attempt++) {
    const roads = bakeNetwork(links, positions, dims, attempt === 0 ? seed : seed * 131 + attempt);
    planGradeSeparation(roads, seed);
    const bad = gradeViolations(roads).length;
    if (bad < bestBad) { best = roads; bestBad = bad; }
  }
  return best;
}

function bakeNetwork(links, positions, dims, curveSeed) {
  const solved = solveRoadCurves(links, positions, { worldWidth: dims.worldWidth, worldDepth: dims.worldDepth, seed: curveSeed });
  const roads = new Map();
  for (const [key, curve] of solved) {
    const sep = key.indexOf('|');
    const lo = key.slice(0, sep);
    const hi = key.slice(sep + 1);
    const a = positions.get(lo) || findById(positions, lo);
    const b = positions.get(hi) || findById(positions, hi);
    if (!a || !b) continue;
    const road = buildRoadCurve(lo, hi, a.x, a.z, b.x, b.z, curve.arc, curve.sWave);
    if (dims.linkKinds && dims.linkKinds[key] === 'tunnel' && road.length > 4) {
      const tuck = Math.min(0.25 * road.length, 1.8 / Math.max(1e-6, road.chord) * road.length);
      road.underground = { s0: tuck, s1: road.length - tuck };
    }
    roads.set(key, road);
  }
  return roads;
}
