// SPDX-License-Identifier: MIT
/**
 * Fundamental full-scale clearance / layout / road-routing study (READ ONLY).
 *
 * For every level x aspect x directed link x species:
 *   - exact union of full-scale fort-exclusion intervals on the centerline;
 *   - complementary clear center-domain intervals and longest contiguous one;
 *   - current CadetBatch segment length and scale grid;
 *   - center gap/segment length required by the CURRENT 0.4 progress/s, 1s
 *     spawn contract to keep adjacent swept envelopes from overlapping.
 *
 * For the short/middle/long sample it also attempts a continuous full-scale
 * visibility-graph detour with exact segment/circle collision checks. A found
 * path is a candidate, not an integration claim. No path at finite angular
 * sampling is NOT proof of impossibility. No files under src/ or levels are
 * changed and no coordinate candidate is applied.
 */
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { LEVELS } from '../src/levels/index.js';
import { ANIMAL_VARIANTS, variantIndexFor } from '../src/render/animals/animal-variants.js';
import { registerProductionEnvelope, hashString, envelopeDataHash } from '../src/render/animals/animal-envelope.js';
import {
  CLEARANCE_MARGIN, CADET_ORIGIN_Y, CADET_BOB_MAX, VISIBILITY_FLOOR,
} from '../src/render/animals/cadet-spatial.js';
import { GAITS } from '../src/render/animals/animal-motion.js';

const GROUP_SPEED = 0.4;
const STREAM_INTERVAL = 1;
const ROUTE_MARGIN = 0.05;
const ROUTE_ENDPOINT_EPS = 0.0001;
const ROUTE_ANGLES = Object.freeze([12, 24]);
const MAX_DETOUR_WAYPOINT_RADIUS = 2.0;
const ASPECTS = Object.freeze([
  Object.freeze({ name: 'desktop-1280x800', width: 13, depth: 10.5, cssWidth: 1280, cssHeight: 800 }),
  Object.freeze({ name: 'mobile-390x844', width: 10.5, depth: 14.5, cssWidth: 390, cssHeight: 844 }),
]);
const SPECIES = ANIMAL_VARIANTS.map((v) => v.animal);
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = arg('out', 'docs/reference/animal-fullscale-layout-metrics.json');
const ROUTING_LIMIT = Number(arg('routing-limit', '0')); // 0 = all selected; N = first N selected records
const round = (v, n = 6) => +Number(v).toFixed(n);
const pct = (a, b) => b ? round(100 * a / b, 3) : 0;

registerProductionEnvelope();
const batch = new CadetBatch(new THREE.Group(), 16);
const bandsHash = hashString(JSON.stringify(batch.variants.map((v) => v.bands)));

function positionsFor(level, aspect) {
  return new Map(level.towers.map((t) => [t.id,
    new THREE.Vector3((t.x - 0.5) * aspect.width, 0.2, (t.y - 0.5) * aspect.depth)]));
}

function setLevel(level) {
  const variants = new Map(level.towers.map((t) => [t.id,
    ANIMAL_VARIANTS[variantIndexFor(String(t.id), level.id)].id]));
  batch.setLevelContext(level.id, variants);
}

function bandOverlapsAtFullScale(band, circle) {
  const lo = CADET_ORIGIN_Y + band.h0;
  const hi = CADET_ORIGIN_Y + CADET_BOB_MAX + band.h1;
  return lo <= circle.y1 && circle.y0 <= hi;
}

/** One conservative circle per fort/circle; equal-center band radii union to max. */
function buildObstacles(speciesIndex, fortIds) {
  const bands = batch.variants[speciesIndex].bands;
  const obstacles = [];
  for (let f = 0; f < batch.fortCount; f++) {
    const circles = batch.fortCirclesList[f];
    for (let ci = 0; ci < circles.length; ci++) {
      const circle = circles[ci];
      let radius = 0;
      for (const band of bands) {
        if (!bandOverlapsAtFullScale(band, circle)) continue;
        radius = Math.max(radius, circle.r + band.r + CLEARANCE_MARGIN);
      }
      if (radius <= 0) continue;
      obstacles.push({
        x: batch.fortX[f] + circle.ox, z: batch.fortZ[f] + circle.oz,
        r: radius, fortId: fortIds[f], fortIndex: f, circleIndex: ci,
      });
    }
  }
  return obstacles;
}

/** Exact concentric union across species for all-species route candidates. */
function unionObstacles(obstaclesBySpecies) {
  const byCircle = new Map();
  for (const obstacles of obstaclesBySpecies) {
    for (const o of obstacles) {
      const key = `${o.fortIndex}:${o.circleIndex}`;
      const existing = byCircle.get(key);
      if (!existing) byCircle.set(key, { ...o });
      else existing.r = Math.max(existing.r, o.r);
    }
  }
  return [...byCircle.values()];
}

function clearIntervals(obstacles, A, B) {
  const dx = B.x - A.x, dz = B.z - A.z;
  const L = Math.hypot(dx, dz);
  if (L < 1e-9) return { L, clear: [], excluded: [] };
  const ux = dx / L, uz = dz / L;
  const excluded = [];
  for (const o of obstacles) {
    const rx = o.x - A.x, rz = o.z - A.z;
    const t = rx * ux + rz * uz;
    const perpendicular2 = Math.max(0, rx * rx + rz * rz - t * t);
    if (perpendicular2 >= o.r * o.r) continue;
    const w = Math.sqrt(Math.max(0, o.r * o.r - perpendicular2));
    const lo = Math.max(0, t - w), hi = Math.min(L, t + w);
    if (hi > lo) excluded.push({ lo, hi, fortId: o.fortId });
  }
  excluded.sort((a, b) => a.lo - b.lo || a.hi - b.hi);
  const merged = [];
  for (const interval of excluded) {
    const last = merged.at(-1);
    if (last && interval.lo <= last.hi + 1e-9) {
      last.hi = Math.max(last.hi, interval.hi);
      last.sources.add(interval.fortId);
    } else {
      merged.push({ lo: interval.lo, hi: interval.hi, sources: new Set([interval.fortId]) });
    }
  }
  const clear = [];
  let cursor = 0;
  let startSources = [];
  for (const interval of merged) {
    if (interval.lo > cursor + 1e-9) {
      clear.push({ start: cursor, end: interval.lo, startSources, endSources: [...interval.sources] });
    }
    if (interval.hi > cursor) {
      cursor = interval.hi;
      startSources = [...interval.sources];
    }
  }
  if (cursor < L - 1e-9) clear.push({ start: cursor, end: L, startSources, endSources: [] });
  return {
    L, clear,
    excluded: merged.map((x) => ({ lo: x.lo, hi: x.hi, sources: [...x.sources] })),
    ux, uz,
  };
}

function longestClear(clear) {
  return clear.reduce((best, interval) => !best || interval.end - interval.start > best.end - best.start ? interval : best, null);
}

function currentSegment(level, positions, from, to, species, requiredSegment, clear) {
  const group = { from, to, owner: 'player', count: 1, progress: 0.5, variant: species, pid: 1, lane: 0 };
  batch.computePoses([group], positions, 1 / 60);
  if (batch.poseCount === 0) {
    return {
      midpointHidden: true, segmentLength: 0, insetA: 0, insetB: 0,
      exactFullScaleClearLength: 0, exactFullScaleFraction: 0, exactFullScaleContained: false,
      scaleGridMinScale: 0, scaleGridFullScaleFraction: 0, scaleGridBelowFloorSamples: 11,
      geometricFullScaleAndLengthSufficient: false,
      productionSampledFullScaleAndLengthSufficient: false,
    };
  }
  const pose = batch.poses[0];
  const A = positions.get(from), B = positions.get(to);
  const L = Math.hypot(B.x - A.x, B.z - A.z);
  const ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
  const segmentStart = pose.insetA;
  const segmentEnd = pose.insetA + pose.segmentLength;
  // Exact center-domain containment, not an 11-sample visibility claim.
  let exactFullScaleClearLength = 0;
  for (const interval of clear) {
    exactFullScaleClearLength += Math.max(0,
      Math.min(segmentEnd, interval.end) - Math.max(segmentStart, interval.start));
  }
  const exactFullScaleContained = pose.segmentLength > 0 &&
    exactFullScaleClearLength >= pose.segmentLength - 1e-7;
  // Retain the production scale-grid scan as a diagnostic only.
  let minScale = Infinity, full = 0, below = 0;
  for (let i = 0; i <= 10; i++) {
    const progress = i / 10;
    const distance = segmentStart + progress * pose.segmentLength;
    const scale = batch.clearanceAt(A.x + ux * distance, A.z + uz * distance, pose.variantIndex);
    minScale = Math.min(minScale, scale);
    if (scale >= 0.999) full++;
    if (scale <= VISIBILITY_FLOOR) below++;
  }
  return {
    midpointHidden: false,
    segmentLength: round(pose.segmentLength), insetA: round(pose.insetA), insetB: round(pose.insetB),
    exactFullScaleClearLength: round(exactFullScaleClearLength),
    exactFullScaleFraction: pose.segmentLength > 0 ? round(exactFullScaleClearLength / pose.segmentLength, 4) : 0,
    exactFullScaleContained,
    scaleGridMinScale: round(minScale, 4), scaleGridFullScaleFraction: round(full / 11, 4),
    scaleGridBelowFloorSamples: below,
    geometricFullScaleAndLengthSufficient: pose.segmentLength + 1e-9 >= requiredSegment && exactFullScaleContained,
    productionSampledFullScaleAndLengthSufficient: pose.segmentLength + 1e-9 >= requiredSegment &&
      exactFullScaleContained && minScale >= 0.999,
  };
}

function segmentClear(a, b, obstacles, extraMargin = 0) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const length2 = dx * dx + dz * dz;
  for (const o of obstacles) {
    const r = o.r + extraMargin;
    const t = length2 > 1e-12 ? Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / length2)) : 0;
    const x = a.x + t * dx - o.x, z = a.z + t * dz - o.z;
    if (x * x + z * z < r * r - 1e-9) return false;
  }
  return true;
}

function pathLength(nodes, path) {
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += Math.hypot(nodes[path[i]].x - nodes[path[i - 1]].x, nodes[path[i]].z - nodes[path[i - 1]].z);
  }
  return length;
}

function orientation(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function onSegment(a, b, p) {
  const eps = 1e-8;
  return p.x >= Math.min(a.x, b.x) - eps && p.x <= Math.max(a.x, b.x) + eps &&
    p.z >= Math.min(a.z, b.z) - eps && p.z <= Math.max(a.z, b.z) + eps;
}

function segmentsIntersect(a, b, c, d) {
  const eps = 1e-9;
  const sign = (v) => v > eps ? 1 : v < -eps ? -1 : 0;
  const o1 = sign(orientation(a, b, c)), o2 = sign(orientation(a, b, d));
  const o3 = sign(orientation(c, d, a)), o4 = sign(orientation(c, d, b));
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  return (o1 === 0 && onSegment(a, b, c)) || (o2 === 0 && onSegment(a, b, d)) ||
    (o3 === 0 && onSegment(c, d, a)) || (o4 === 0 && onSegment(c, d, b));
}

/** Reject self-crossing and collinear backtracking in bounded detour candidates. */
function pathIsSimple(nodes, path) {
  for (let i = 0; i + 1 < path.length; i++) {
    for (let j = i + 2; j + 1 < path.length; j++) {
      if (segmentsIntersect(nodes[path[i]], nodes[path[i + 1]], nodes[path[j]], nodes[path[j + 1]])) return false;
    }
    if (i + 2 < path.length) {
      const shared = nodes[path[i + 1]], before = nodes[path[i]], after = nodes[path[i + 2]];
      const ax = before.x - shared.x, az = before.z - shared.z;
      const bx = after.x - shared.x, bz = after.z - shared.z;
      if (Math.abs(ax * bz - az * bx) <= 1e-8 && ax * bx + az * bz > 0) return false;
    }
  }
  return true;
}

/**
 * Visibility graph around circular obstacles; every emitted edge is checked.
 * The shortest path alone cannot prove that no length-sufficient route exists.
 * If it is too short, also search simple one/two-waypoint candidates and select
 * the shortest found candidate that meets requiredLength. Failure of this
 * bounded search remains NOT an impossibility proof.
 */
function visibilityRoute(start, end, obstacles, angles, requiredLength, bounds) {
  const directLength = Math.hypot(end.x - start.x, end.z - start.z);
  const nodes = [{ x: start.x, z: start.z }, { x: end.x, z: end.z }];
  const minX = Math.min(start.x, end.x) - MAX_DETOUR_WAYPOINT_RADIUS;
  const maxX = Math.max(start.x, end.x) + MAX_DETOUR_WAYPOINT_RADIUS;
  const minZ = Math.min(start.z, end.z) - MAX_DETOUR_WAYPOINT_RADIUS;
  const maxZ = Math.max(start.z, end.z) + MAX_DETOUR_WAYPOINT_RADIUS;
  for (const o of obstacles) {
    if (o.x < minX || o.x > maxX || o.z < minZ || o.z > maxZ) continue;
    for (let i = 0; i < angles; i++) {
      const angle = 2 * Math.PI * i / angles;
      const x = o.x + Math.cos(angle) * (o.r + ROUTE_MARGIN);
      const z = o.z + Math.sin(angle) * (o.r + ROUTE_MARGIN);
      if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) continue;
      nodes.push({ x, z, fortId: o.fortId });
    }
  }
  const N = nodes.length;
  const adjacency = new Uint8Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      if (!segmentClear(nodes[i], nodes[j], obstacles, ROUTE_MARGIN)) continue;
      adjacency[i * N + j] = adjacency[j * N + i] = 1;
    }
  }
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const used = new Uint8Array(N);
  dist[0] = 0;
  for (let iteration = 0; iteration < N; iteration++) {
    let u = -1, best = Infinity;
    for (let i = 0; i < N; i++) if (!used[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0) break;
    if (u === 1) break;
    used[u] = 1;
    for (let v = 0; v < N; v++) {
      if (!adjacency[u * N + v] || used[v]) continue;
      const candidate = dist[u] + Math.hypot(nodes[v].x - nodes[u].x, nodes[v].z - nodes[u].z);
      if (candidate < dist[v]) { dist[v] = candidate; prev[v] = u; }
    }
  }
  if (!Number.isFinite(dist[1])) return { found: false, angles, nodeCount: N };
  const shortestPath = [];
  for (let at = 1; at >= 0; at = prev[at]) {
    shortestPath.push(at);
    if (at === 0) break;
  }
  shortestPath.reverse();
  const shortestLength = pathLength(nodes, shortestPath);
  let sufficientPath = shortestLength + 1e-9 >= requiredLength ? shortestPath : null;
  let candidatePathsEvaluated = 0, nonSimpleCandidatesRejected = 0;
  if (!sufficientPath) {
    let bestLength = Infinity;
    const consider = (path) => {
      candidatePathsEvaluated++;
      const length = pathLength(nodes, path);
      if (length + 1e-9 < requiredLength || length >= bestLength) return;
      if (!pathIsSimple(nodes, path)) { nonSimpleCandidatesRejected++; return; }
      bestLength = length;
      sufficientPath = path;
    };
    for (let i = 2; i < N; i++) {
      if (!adjacency[i * N]) continue; // start -> i
      if (adjacency[i * N + 1]) consider([0, i, 1]);
      for (let j = 2; j < N; j++) {
        if (j === i || !adjacency[i * N + j] || !adjacency[j * N + 1]) continue;
        consider([0, i, j, 1]);
      }
    }
  }
  const path = sufficientPath || shortestPath;
  const length = pathLength(nodes, path);
  const points = path.map((i) => ({ x: nodes[i].x, z: nodes[i].z, fortId: nodes[i].fortId ?? null }));
  return {
    found: true, angles, nodeCount: N, points,
    length, directLength, detourRatio: length / Math.max(1e-9, directLength),
    shortestPathLength: shortestLength,
    shortestPathDetourRatio: shortestLength / Math.max(1e-9, directLength),
    shortestPathLengthSufficient: shortestLength + 1e-9 >= requiredLength,
    lengthSufficientForCurrentRules: length + 1e-9 >= requiredLength,
    selectedPath: sufficientPath && sufficientPath !== shortestPath ? 'bounded-length-candidate' : 'shortest-path',
    boundedLengthSearch: {
      performed: shortestLength + 1e-9 < requiredLength,
      maxIntermediateWaypoints: 2,
      candidatePathsEvaluated, nonSimpleCandidatesRejected,
      sufficientCandidateFound: Boolean(sufficientPath),
      meaning: 'bounded candidate search only; no candidate is NOT proof that no longer safe route exists',
    },
    allEdgesCheckedWithMargin: ROUTE_MARGIN,
  };
}

function attemptRoute(start, end, obstacles, requiredLength, bounds) {
  const attempts = [];
  let fallback = null;
  for (const angles of ROUTE_ANGLES) {
    const result = visibilityRoute(start, end, obstacles, angles, requiredLength, bounds);
    attempts.push({ angles, found: result.found, nodeCount: result.nodeCount,
      shortestPathLength: result.shortestPathLength, lengthSufficient: result.lengthSufficientForCurrentRules });
    if (!result.found) continue;
    if (result.lengthSufficientForCurrentRules) return { ...result, attempts };
    if (!fallback || result.shortestPathLength < fallback.shortestPathLength) fallback = result;
  }
  return fallback ? { ...fallback, attempts } : { found: false, attempts };
}

function attemptClearRoute(A, B, baseIntervals, obstacles, requiredLength, bounds) {
  // Endpoint domains and edge checks use the same inflated route margin.
  const routeObstacles = obstacles.map((o) => ({ ...o, r: o.r + ROUTE_MARGIN }));
  const routeIntervals = clearIntervals(routeObstacles, A, B);
  const first = routeIntervals.clear[0], last = routeIntervals.clear.at(-1);
  if (!first || !last) return { result: { found: false, reason: 'no-full-scale-endpoints-at-route-margin' } };
  const startEps = Math.min(ROUTE_ENDPOINT_EPS, (first.end - first.start) / 2);
  const endEps = Math.min(ROUTE_ENDPOINT_EPS, (last.end - last.start) / 2);
  const startT = first.start + startEps, endT = last.end - endEps;
  if (startT >= endT - 1e-9) return { result: { found: false, reason: 'no-positive-length-endpoint-domain-at-route-margin' } };
  const start = { x: A.x + baseIntervals.ux * startT, z: A.z + baseIntervals.uz * startT };
  const end = { x: A.x + baseIntervals.ux * endT, z: A.z + baseIntervals.uz * endT };
  if ([start, end].some((p) => p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ)) {
    return { result: { found: false, reason: 'endpoint-outside-world-bounds' } };
  }
  const result = attemptRoute(start, end, obstacles, requiredLength, bounds);
  if (result.found) {
    result.startDistanceFromSource = round(startT, 5);
    result.endDistanceFromTarget = round(baseIntervals.L - endT, 5);
    result.worldBounds = bounds;
    result.allPointsWithinWorldBounds = true;
  }
  return { result, routeIntervals };
}

function selectedKeys() {
  const keys = new Map();
  for (const aspect of ASPECTS) {
    const all = [];
    for (const level of LEVELS) {
      const positions = positionsFor(level, aspect);
      for (const [a, b] of level.links) {
        const A = positions.get(a), B = positions.get(b);
        all.push({ levelId: level.id, a, b, L: Math.hypot(B.x - A.x, B.z - A.z) });
      }
    }
    all.sort((a, b) => a.L - b.L || a.levelId - b.levelId || a.a.localeCompare(b.a));
    const middle = Math.max(0, Math.floor(all.length / 2) - 6);
    const chosen = [
      ...all.slice(0, 12).map((x) => ({ ...x, bucket: 'short' })),
      ...all.slice(middle, middle + 12).map((x) => ({ ...x, bucket: 'medium' })),
      ...all.slice(-12).map((x) => ({ ...x, bucket: 'long' })),
    ];
    for (const x of chosen) keys.set(`${x.levelId}|${aspect.name}|${x.a}|${x.b}`, x.bucket);
  }
  return keys;
}

const selected = selectedKeys();
const records = [];
const routing = [];
const allSpeciesRouting = [];
let routingCount = 0;
let allSpeciesRoutingCount = 0;
for (const aspect of ASPECTS) {
  const bounds = Object.freeze({
    minX: -aspect.width / 2, maxX: aspect.width / 2,
    minZ: -aspect.depth / 2, maxZ: aspect.depth / 2,
  });
  for (const level of LEVELS) {
    const positions = positionsFor(level, aspect);
    const fortIds = [...positions.keys()];
    setLevel(level);
    batch.updateForts(positions);
    const obstaclesBySpecies = SPECIES.map((_, index) => buildObstacles(index, fortIds));
    const allObstacles = unionObstacles(obstaclesBySpecies);
    const allSpeciesRadius = Math.max(...batch.variants.map((v) => v.radius));
    const allSpeciesRequiredSegment = 2 * allSpeciesRadius / (GROUP_SPEED * STREAM_INTERVAL);
    const allSpeciesThreeCadetCenterSpan = 4 * allSpeciesRadius;
    for (const [a, b] of level.links) {
      const bucket = selected.get(`${level.id}|${aspect.name}|${a}|${b}`) || 'unselected';
      for (let speciesIndex = 0; speciesIndex < SPECIES.length; speciesIndex++) {
        const species = SPECIES[speciesIndex];
        const obstacles = obstaclesBySpecies[speciesIndex];
        const radius = batch.variants[speciesIndex].radius;
        const adjacentPairCenterGap = 2 * radius;
        const requiredSegment = adjacentPairCenterGap / (GROUP_SPEED * STREAM_INTERVAL);
        const threeCadetCenterSpan = 2 * adjacentPairCenterGap;
        for (const [from, to] of [[a, b], [b, a]]) {
          const A = positions.get(from), B = positions.get(to);
          const intervals = clearIntervals(obstacles, A, B);
          const longest = longestClear(intervals.clear);
          const longestLength = longest ? longest.end - longest.start : 0;
          const totalClear = intervals.clear.reduce((n, x) => n + x.end - x.start, 0);
          const current = currentSegment(level, positions, from, to, species, requiredSegment, intervals.clear);
          const thirdPartyBlockers = longest
            ? [...new Set([...longest.startSources, ...longest.endSources])].filter((id) => id !== from && id !== to)
            : [];
          const deficit = Math.max(0, requiredSegment - longestLength);
          const record = {
            levelId: level.id, aspect: aspect.name, cssViewport: [aspect.cssWidth, aspect.cssHeight],
            worldDims: [aspect.width, aspect.depth], selectionBucket: bucket,
            from, to, species, linkLength: round(intervals.L, 4),
            radius: round(radius, 5), strideRef: GAITS[species].strideRef,
            adjacentPairCenterGap: round(adjacentPairCenterGap, 5),
            requiredSegmentCurrentRules: round(requiredSegment, 5),
            threeCadetCenterSpan: round(threeCadetCenterSpan, 5),
            fullScaleIntervalCount: intervals.clear.length,
            fullScaleClearTotalLength: round(totalClear, 5),
            longestFullScaleClearSegment: round(longestLength, 5),
            longestInterval: longest ? {
              start: round(longest.start, 5), end: round(longest.end, 5),
              startSources: longest.startSources, endSources: longest.endSources,
            } : null,
            fullScaleCurrentConvoyFeasible: longestLength + 1e-9 >= requiredSegment && longestLength + 1e-9 >= threeCadetCenterSpan,
            fullScaleDeficit: round(deficit, 5),
            thirdPartyBlockers,
            layoutClass: !longest ? 'no-full-scale-center-point' : deficit <= 1e-9 ? 'full-scale-length-sufficient'
              : thirdPartyBlockers.length ? 'third-fort-layout-or-routing' : 'endpoint-clearance-layout',
            current,
            clearIntervals: deficit > 1e-9 || bucket !== 'unselected'
              ? intervals.clear.map((x) => ({ start: round(x.start, 5), end: round(x.end, 5), startSources: x.startSources, endSources: x.endSources }))
              : undefined,
          };
          if (deficit > 1e-9 && thirdPartyBlockers.length === 0 && longest) {
            // Local endpoint-separation estimate only. Incident links and all
            // other forts must be re-swept before any coordinate edit is allowed.
            const move = deficit / 2;
            const ux = intervals.ux, uz = intervals.uz;
            const aTower = level.towers.find((t) => t.id === from);
            const bTower = level.towers.find((t) => t.id === to);
            const candidate = {
              from: { x: aTower.x - ux * move / aspect.width, y: aTower.y - uz * move / aspect.depth },
              to: { x: bTower.x + ux * move / aspect.width, y: bTower.y + uz * move / aspect.depth },
            };
            record.endpointSeparationCandidate = {
              worldDistance: round(deficit, 5), normalizedCoordinates: candidate,
              withinZeroOne: Object.values(candidate).every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1),
              localEstimateOnly: true, incidentLinksRequireFullSweep: true,
              graphTopologyAndRulesMustRemainByteIdentical: true,
            };
          }
          records.push(record);

          const shouldRoute = bucket !== 'unselected' && (ROUTING_LIMIT <= 0 || routingCount < ROUTING_LIMIT);
          if (shouldRoute) {
            routingCount++;
            const { result: routeResult } = attemptClearRoute(A, B, intervals, obstacles, requiredSegment, bounds);
            if (routeResult.found) {
              const safeSpecies = [];
              for (let other = 0; other < SPECIES.length; other++) {
                let safe = true;
                for (let i = 1; i < routeResult.points.length && safe; i++) {
                  if (!segmentClear(routeResult.points[i - 1], routeResult.points[i], obstaclesBySpecies[other], ROUTE_MARGIN)) safe = false;
                }
                if (safe) safeSpecies.push(SPECIES[other]);
              }
              routeResult.safeSpecies = safeSpecies;
              routeResult.safeSpeciesMargin = ROUTE_MARGIN;
              routeResult.allSpeciesSafe = safeSpecies.length === SPECIES.length;
              routeResult.renderedSpeedAtCurrentProgressRule = round(GROUP_SPEED * routeResult.length, 4);
            }
            routing.push({
              levelId: level.id, aspect: aspect.name, selectionBucket: bucket,
              from, to, species, requiredSegmentCurrentRules: round(requiredSegment, 5),
              longestFullScaleClearSegment: round(longestLength, 5), result: routeResult,
              caveat: 'candidate only; finite angles and bounded 1/2-waypoint length search; shared-road, cross-link and production integration still require full sweep',
            });
          }

          if (speciesIndex === 0) {
            const shouldRouteAll = bucket !== 'unselected' &&
              (ROUTING_LIMIT <= 0 || allSpeciesRoutingCount < ROUTING_LIMIT);
            if (shouldRouteAll) {
              allSpeciesRoutingCount++;
              const allIntervals = clearIntervals(allObstacles, A, B);
              const allLongest = longestClear(allIntervals.clear);
              const allLongestLength = allLongest ? allLongest.end - allLongest.start : 0;
              const { result: allResult } = attemptClearRoute(A, B, allIntervals, allObstacles, allSpeciesRequiredSegment, bounds);
              if (allResult.found) {
                const safeSpecies = [];
                for (let other = 0; other < SPECIES.length; other++) {
                  let safe = true;
                  for (let i = 1; i < allResult.points.length && safe; i++) {
                    if (!segmentClear(allResult.points[i - 1], allResult.points[i], obstaclesBySpecies[other], ROUTE_MARGIN)) safe = false;
                  }
                  if (safe) safeSpecies.push(SPECIES[other]);
                }
                allResult.safeSpecies = safeSpecies;
                allResult.safeSpeciesMargin = ROUTE_MARGIN;
                allResult.allSpeciesSafe = safeSpecies.length === SPECIES.length;
                allResult.renderedSpeedAtCurrentProgressRule = round(GROUP_SPEED * allResult.length, 4);
              }
              const allThirdPartyBlockers = allLongest
                ? [...new Set([...allLongest.startSources, ...allLongest.endSources])].filter((id) => id !== from && id !== to)
                : [];
              const allDeficit = Math.max(0, allSpeciesRequiredSegment - allLongestLength);
              allSpeciesRouting.push({
                levelId: level.id, aspect: aspect.name, selectionBucket: bucket, from, to,
                requiredSegmentAllSpecies: round(allSpeciesRequiredSegment, 5),
                threeCadetCenterSpanAllSpecies: round(allSpeciesThreeCadetCenterSpan, 5),
                longestFullScaleClearSegmentAllSpecies: round(allLongestLength, 5),
                fullScaleDeficitAllSpecies: round(allDeficit, 5),
                fullScaleCurrentConvoyFeasibleAllSpecies: allLongestLength + 1e-9 >= allSpeciesRequiredSegment &&
                  allLongestLength + 1e-9 >= allSpeciesThreeCadetCenterSpan,
                thirdPartyBlockersAllSpecies: allThirdPartyBlockers,
                layoutClassAllSpecies: !allLongest ? 'no-full-scale-center-point' : allDeficit <= 1e-9 ? 'full-scale-length-sufficient'
                  : allThirdPartyBlockers.length ? 'third-fort-layout-or-routing' : 'endpoint-clearance-layout',
                result: allResult,
                caveat: 'union-obstacle candidate only; finite angles and bounded 1/2-waypoint length search; failure is not impossibility proof; shared-road, cross-link and production integration still require full sweep',
              });
            }
          }
        }
      }
    }
    console.log(`full-scale level ${level.id} ${aspect.name}`);
  }
}

const summary = {};
for (const aspect of ASPECTS) {
  for (const species of SPECIES) {
    const rows = records.filter((r) => r.aspect === aspect.name && r.species === species);
    const key = `${aspect.name}|${species}`;
    const feasible = rows.filter((r) => r.fullScaleCurrentConvoyFeasible).length;
    const geometricSufficient = rows.filter((r) => r.current.geometricFullScaleAndLengthSufficient).length;
    const productionSampledSufficient = rows.filter((r) => r.current.productionSampledFullScaleAndLengthSufficient).length;
    summary[key] = {
      records: rows.length,
      fullScaleCurrentConvoyFeasible: feasible,
      fullScaleCurrentConvoyFeasiblePct: pct(feasible, rows.length),
      currentSegmentExactFullScaleContained: rows.filter((r) => r.current.exactFullScaleContained).length,
      currentSegmentGeometricFullScaleAndLengthSufficient: geometricSufficient,
      currentSegmentGeometricFullScaleAndLengthSufficientPct: pct(geometricSufficient, rows.length),
      currentSegmentProductionSampledFullScaleAndLengthSufficient: productionSampledSufficient,
      currentSegmentProductionSampledFullScaleAndLengthSufficientPct: pct(productionSampledSufficient, rows.length),
      midpointHiddenCurrentPoses: rows.filter((r) => r.current.midpointHidden).length,
      noFullScaleCenterPoint: rows.filter((r) => !r.longestInterval).length,
      medianLongestFullScaleClearSegment: round(rows.map((r) => r.longestFullScaleClearSegment).sort((a, b) => a - b)[Math.floor((rows.length - 1) / 2)]),
      medianRequiredSegmentCurrentRules: round(rows.map((r) => r.requiredSegmentCurrentRules).sort((a, b) => a - b)[Math.floor((rows.length - 1) / 2)]),
      layoutClasses: Object.fromEntries(['no-full-scale-center-point', 'endpoint-clearance-layout', 'third-fort-layout-or-routing', 'full-scale-length-sufficient'].map((name) => [name, rows.filter((r) => r.layoutClass === name).length])),
    };
  }
}
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? round(sorted[Math.floor((sorted.length - 1) / 2)], 4) : null;
};
const foundRoutes = routing.filter((r) => r.result.found);
const routeSummary = {
  attempted: routing.length,
  found: foundRoutes.length,
  foundAndLengthSufficient: foundRoutes.filter((r) => r.result.lengthSufficientForCurrentRules).length,
  boundedLengthCandidateSelected: foundRoutes.filter((r) => r.result.selectedPath === 'bounded-length-candidate').length,
  allSpeciesSafe: foundRoutes.filter((r) => r.result.allSpeciesSafe).length,
  allSpeciesSafeAndLengthSufficient: foundRoutes.filter((r) => r.result.allSpeciesSafe && r.result.lengthSufficientForCurrentRules).length,
  medianDetourRatioFound: median(foundRoutes.map((r) => r.result.detourRatio)),
  medianShortestDetourRatioFound: median(foundRoutes.map((r) => r.result.shortestPathDetourRatio)),
  notFoundMeaning: 'no path at 12/24 angular samples; NOT proof of geometric impossibility',
  noLengthSufficientCandidateMeaning: 'shortest path and bounded simple 1/2-waypoint search did not meet required length; longer/more-waypoint routes are NOT excluded',
};

const allSpeciesFoundRoutes = allSpeciesRouting.filter((r) => r.result.found);
const allSpeciesRouteSummary = {
  attempted: allSpeciesRouting.length,
  found: allSpeciesFoundRoutes.length,
  foundAndLengthSufficient: allSpeciesFoundRoutes.filter((r) => r.result.lengthSufficientForCurrentRules).length,
  boundedLengthCandidateSelected: allSpeciesFoundRoutes.filter((r) => r.result.selectedPath === 'bounded-length-candidate').length,
  verifiedAllSpeciesSafe: allSpeciesFoundRoutes.filter((r) => r.result.allSpeciesSafe).length,
  verifiedAllSpeciesSafeAndLengthSufficient: allSpeciesFoundRoutes.filter((r) => r.result.allSpeciesSafe && r.result.lengthSufficientForCurrentRules).length,
  fullScaleGeometryFeasibleBeforeRouting: allSpeciesRouting.filter((r) => r.fullScaleCurrentConvoyFeasibleAllSpecies).length,
  medianDetourRatioFound: median(allSpeciesFoundRoutes.map((r) => r.result.detourRatio)),
  medianShortestDetourRatioFound: median(allSpeciesFoundRoutes.map((r) => r.result.shortestPathDetourRatio)),
  notFoundMeaning: 'no union-obstacle path at 12/24 angular samples; NOT proof of geometric impossibility',
  noLengthSufficientCandidateMeaning: 'union-obstacle shortest path and bounded simple 1/2-waypoint search did not meet the strictest species length; longer/more-waypoint routes are NOT excluded',
};

const datasetHash = hashString(JSON.stringify({
  methodVersion: 4,
  levels: LEVELS.map((l) => ({ id: l.id, towers: l.towers, links: l.links })),
  aspects: ASPECTS, species: SPECIES, directions: 'both', scaleGrid: 11,
  groupSpeed: GROUP_SPEED, streamInterval: STREAM_INTERVAL,
  routeMargin: ROUTE_MARGIN, routeEndpointEps: ROUTE_ENDPOINT_EPS, routeAngles: ROUTE_ANGLES,
  maxDetourWaypointRadius: MAX_DETOUR_WAYPOINT_RADIUS, maxBoundedIntermediateWaypoints: 2,
  currentSegmentExactIntervalContainment: true,
  allSpeciesUnionObstacleRouting: true,
  worldBoundsEnforcedForEveryWaypoint: true,
  selected: [...selected.entries()], routingLimit: ROUTING_LIMIT,
}));
writeFileSync(OUT, JSON.stringify({
  measuredAt: new Date().toISOString(), datasetHash,
  envelopeDataHash: envelopeDataHash(), bandsHash,
  methodology: {
    fullScale: 'exact union of circle/centerline exclusion intervals at scale 1 with CLEARANCE_MARGIN; clear intervals are center domains, not road-mesh lengths',
    requiredSegment: 'nominal current contract: 2 * registered max swept radius / (GROUP_SPEED * STREAM_INTERVAL); adjacent centers at current progress spacing must be at least one envelope diameter apart; actual fixed-dt spawn timing is re-simulated separately',
    fullScaleCurrentConvoyFeasible: 'geometry-only: some full-scale clear center interval can contain the required segment and three-cadet span; NOT a claim that the current rendered segment already does so',
    threeCadetCenterSpan: 'two adjacent gaps for three centers; full-scale clear interval must also cover that span',
    currentSegment: 'geometric sufficiency uses exact containment of the production trimmed segment in the clear intervals plus required length; productionSampled sufficiency additionally requires scale>=0.999 at all 11 production clearanceAt samples; boundary floating-point/scan differences are reported separately; midpointHidden describes progress=0.5 only',
    overlapMeaning: 'conservative swept-envelope requirement on one directed link/species stream, not triangle-intersection or exhaustive cross-link traffic claim',
    layoutCandidates: 'local estimates only; no coordinate changes applied; graph topology, tower/link identity and simulation rules must remain unchanged and full layout + oracle runs are required',
    routing: 'endpoints selected with the same inflated route margin as edge checks; every waypoint is inside aspect world bounds; shortest visibility-graph path plus bounded simple 1/2-waypoint length search; directLength is between trimmed visible endpoints, not fort centers; found paths are candidates and finite/bounded failure is not impossibility proof; shared roads and cross-link traffic still require full sweep',
    allSpeciesRouting: 'separate selected-link candidates using the exact concentric union of all five species obstacles and the strictest required segment; every found path is re-checked against every species with ROUTE_MARGIN; this avoids mistaking a species-optimized path for an exhaustive all-species search',
  },
  summary, routeSummary, allSpeciesRouteSummary, records, routing, allSpeciesRouting,
}, null, 2));
console.log(`Wrote ${OUT}: ${records.length} records, ${routing.length} species routing attempts, ${allSpeciesRouting.length} all-species routing attempts`);
batch.dispose();
