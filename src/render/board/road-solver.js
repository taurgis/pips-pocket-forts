// SPDX-License-Identifier: MIT
// Playful road-curve solver (presentation only, deterministic, no three.js).
//
// Picks, for every link, the analytic (arc, sWave) pair that gives the biggest
// storybook meander that still: stays inside the island, keeps clear of third
// forts, keeps a minimum turning radius (so the ribbon never folds on itself),
// keeps fan-outs from one fort apart, and avoids needless crossings with the
// roads solved before it. Crossings that remain are grade-separated by
// road-grade.js (bridge or tunnel).
//
// Amplitudes are seeded per level (overall "wildness") and per link (variety),
// so two levels with the same graph never look the same.

import { evalLinkCurve } from '../animals/cadet-spatial.js';
import { hashString } from './road-geometry.js';

const PROBE_SAMPLES = 25; // polyline probes per candidate (t = 0..1)
const MIN_TURN_RADIUS = 1.05; // world units; road half-width is 0.28
const THIRD_FORT_CLEAR = 1.85;
const ROAD_CLEAR = 1.15;
const FAN_SEPARATION = 0.85; // min separation of roads leaving the same fort, beyond FAN_ZONE
const FAN_ZONE = 1.45;
const CROSSING_PENALTY = 2.6;
const SCALES = [1.0, 0.82, 0.64, 0.46, 0.28, 0];

function probe(entry, arc, sWave, out) {
  const dx = entry.bx - entry.ax;
  const dz = entry.bz - entry.az;
  const ux = dx / entry.L;
  const uz = dz / entry.L;
  for (let i = 0; i < PROBE_SAMPLES; i++) {
    const t = i / (PROBE_SAMPLES - 1);
    const off = arc !== 0 || sWave !== 0 ? evalLinkCurve(arc, sWave, t) : 0;
    out[i * 2] = entry.ax + dx * t + uz * off;
    out[i * 2 + 1] = entry.az + dz * t - ux * off;
  }
  return out;
}

/** Smallest turning radius along a probe polyline (Infinity when straight). */
function minTurnRadius(pts) {
  let worst = Infinity;
  for (let i = 1; i < PROBE_SAMPLES - 1; i++) {
    const ax = pts[i * 2] - pts[(i - 1) * 2];
    const az = pts[i * 2 + 1] - pts[(i - 1) * 2 + 1];
    const bx = pts[(i + 1) * 2] - pts[i * 2];
    const bz = pts[(i + 1) * 2 + 1] - pts[i * 2 + 1];
    const la = Math.hypot(ax, az);
    const lb = Math.hypot(bx, bz);
    if (la < 1e-6 || lb < 1e-6) continue;
    const cross = Math.abs(ax * bz - az * bx) / (la * lb);
    const dot = (ax * bx + az * bz) / (la * lb);
    const angle = Math.atan2(cross, dot);
    if (angle < 1e-4) continue;
    const radius = ((la + lb) / 2) / angle;
    if (radius < worst) worst = radius;
  }
  return worst;
}

function withBounds(item) {
  const pts = item.pts;
  item.minX = Infinity; item.maxX = -Infinity; item.minZ = Infinity; item.maxZ = -Infinity;
  for (let i = 0; i < PROBE_SAMPLES; i++) {
    if (pts[i * 2] < item.minX) item.minX = pts[i * 2];
    if (pts[i * 2] > item.maxX) item.maxX = pts[i * 2];
    if (pts[i * 2 + 1] < item.minZ) item.minZ = pts[i * 2 + 1];
    if (pts[i * 2 + 1] > item.maxZ) item.maxZ = pts[i * 2 + 1];
  }
  return item;
}

function segmentsCross(ax, az, bx, bz, cx, cz, dx, dz) {
  const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
  if (Math.abs(d) < 1e-12) return false;
  const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d;
  const u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d;
  return t > 0 && t < 1 && u > 0 && u < 1;
}

function countCrossings(pts, other, sharesFort) {
  let count = 0;
  for (let i = 0; i < PROBE_SAMPLES - 1; i++) {
    for (let j = 0; j < PROBE_SAMPLES - 1; j++) {
      if (segmentsCross(
        pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3],
        other[j * 2], other[j * 2 + 1], other[j * 2 + 2], other[j * 2 + 3],
      )) {
        // Roads leaving the same fort only count when they cross far from it.
        if (sharesFort && (i < 3 || i > PROBE_SAMPLES - 5)) continue;
        count++;
      }
    }
  }
  return count;
}

/**
 * Deterministic bold curve solver for a whole board.
 * Returns Map(canonicalKey -> { arc, sWave }).
 */
export function solveRoadCurves(links, positions, { worldWidth = 16.5, worldDepth = 13.0, seed = 0 } = {}) {
  const solved = new Map();
  const forts = [];
  for (const [id, p] of positions) forts.push({ id: String(id), x: p.x, z: p.z });

  const entries = [];
  const seen = new Set();
  for (const link of links || []) {
    const aId = Array.isArray(link) ? link[0] : link.a;
    const bId = Array.isArray(link) ? link[1] : link.b;
    const aStr = String(aId);
    const bStr = String(bId);
    const lo = aStr < bStr ? aStr : bStr;
    const hi = aStr < bStr ? bStr : aStr;
    const key = `${lo}|${hi}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const a = positions.get(lo) || forts.find((f) => f.id === lo);
    const b = positions.get(hi) || forts.find((f) => f.id === hi);
    if (!a || !b) continue;
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    entries.push({ key, lo, hi, ax: a.x, az: a.z, bx: b.x, bz: b.z, L });
  }
  // Longest links first so broad scenic arcs claim open space naturally.
  entries.sort((e1, e2) => e2.L - e1.L || (e1.key < e2.key ? -1 : 1));

  // Level-wide wildness in [0.8, 1.3]: the same graph meanders differently per level.
  const levelAmp = 0.8 + 0.5 * ((hashString(`wild|${seed}`) % 1000) / 999);
  const maxX = worldWidth * 0.46;
  const maxZ = worldDepth * 0.46;
  const solvedPts = []; // { entry, pts }
  const scratch = new Float32Array(PROBE_SAMPLES * 2);

  for (const entry of entries) {
    if (entry.L < 3.2) {
      solved.set(entry.key, { arc: 0, sWave: 0 });
      const pts = probe(entry, 0, 0, new Float32Array(PROBE_SAMPLES * 2));
      solvedPts.push(withBounds({ entry, pts }));
      continue;
    }

    const h = hashString(`${entry.key}|${seed}`);
    const linkAmp = 0.72 + 0.56 * (((h >>> 8) % 1000) / 999); // 0.72..1.28
    const prefArcSign = (h & 1) ? 1 : -1;
    const prefSSign = (h & 2) ? 1 : -1;
    // Bigger, more playful bends than the legacy 0.68 / 0.34 caps, scaled with
    // the chord so short links stay tame and long links sweep.
    const baseArc = Math.min(1.55, (entry.L - 2.8) * 0.21) * levelAmp * linkAmp;
    const baseSWave = entry.L >= 4.6 ? Math.min(0.85, (entry.L - 4.2) * 0.15) * levelAmp * (1.28 - (linkAmp - 0.72) * 0.6) : 0;

    let best = { arc: 0, sWave: 0 };
    let bestPts = probe(entry, 0, 0, new Float32Array(PROBE_SAMPLES * 2));
    let bestScore = -Infinity;

    for (const s of SCALES) {
      // Scores grow with the scale: once a candidate beats the best a smaller scale could reach, stop.
      if (bestScore >= s * 1.6 + 0.7) break;
      const signPairs = s === 0
        ? [[1, 1]]
        : [[prefArcSign, prefSSign], [-prefArcSign, prefSSign], [prefArcSign, -prefSSign], [-prefArcSign, -prefSSign]];
      for (const [aSign, wSign] of signPairs) {
        const arc = aSign * baseArc * s;
        const sWave = wSign * baseSWave * s;
        const pts = probe(entry, arc, sWave, scratch);

        let out = false;
        let minFort = Infinity;
        for (let i = 0; i < PROBE_SAMPLES; i++) {
          const px = pts[i * 2];
          const pz = pts[i * 2 + 1];
          if (Math.abs(px) > maxX || Math.abs(pz) > maxZ) { out = true; break; }
          if (i < 2 || i > PROBE_SAMPLES - 3) continue;
          for (const f of forts) {
            if (f.id === entry.lo || f.id === entry.hi) continue;
            const df = Math.hypot(px - f.x, pz - f.z);
            if (df < minFort) minFort = df;
          }
        }
        if (out) continue;
        const radius = minTurnRadius(pts);
        if (radius < MIN_TURN_RADIUS) continue;

        let minRoad = Infinity;
        let crossings = 0;
        let fanPenalty = 0;
        let cMinX = Infinity;
        let cMaxX = -Infinity;
        let cMinZ = Infinity;
        let cMaxZ = -Infinity;
        for (let i = 0; i < PROBE_SAMPLES; i++) {
          if (pts[i * 2] < cMinX) cMinX = pts[i * 2];
          if (pts[i * 2] > cMaxX) cMaxX = pts[i * 2];
          if (pts[i * 2 + 1] < cMinZ) cMinZ = pts[i * 2 + 1];
          if (pts[i * 2 + 1] > cMaxZ) cMaxZ = pts[i * 2 + 1];
        }
        for (const other of solvedPts) {
          // Far-away roads can neither cross nor crowd this candidate.
          if (other.maxX + ROAD_CLEAR < cMinX || other.minX - ROAD_CLEAR > cMaxX
            || other.maxZ + ROAD_CLEAR < cMinZ || other.minZ - ROAD_CLEAR > cMaxZ) continue;
          const shares = other.entry.lo === entry.lo || other.entry.lo === entry.hi
            || other.entry.hi === entry.lo || other.entry.hi === entry.hi;
          crossings += countCrossings(pts, other.pts, shares);
          for (let i = 2; i < PROBE_SAMPLES - 2; i++) {
            const px = pts[i * 2];
            const pz = pts[i * 2 + 1];
            for (let j = 0; j < PROBE_SAMPLES; j++) {
              const dr = Math.hypot(px - other.pts[j * 2], pz - other.pts[j * 2 + 1]);
              if (shares) {
                // Fan-out: keep roads leaving the same fort visibly apart once clear of it.
                const fort = (other.entry.lo === entry.lo || other.entry.lo === entry.hi)
                  ? positions.get(other.entry.lo) : positions.get(other.entry.hi);
                if (fort && Math.hypot(px - fort.x, pz - fort.z) > FAN_ZONE
                  && Math.hypot(other.pts[j * 2] - fort.x, other.pts[j * 2 + 1] - fort.z) > FAN_ZONE
                  && dr < FAN_SEPARATION) fanPenalty += (FAN_SEPARATION - dr) * 3;
              } else if (dr < minRoad) minRoad = dr;
            }
          }
        }

        const fortPenalty = minFort < THIRD_FORT_CLEAR ? (THIRD_FORT_CLEAR - minFort) * 10 : 0;
        const roadPenalty = minRoad < ROAD_CLEAR ? (ROAD_CLEAR - minRoad) * 6 : 0;
        const expressive = s * 1.6 + Math.min(0.5, Math.max(0, (radius === Infinity ? 6 : radius) - MIN_TURN_RADIUS) * 0.05);
        const prefBonus = (aSign === prefArcSign ? 0.1 : 0) + (wSign === prefSSign ? 0.05 : 0);
        const score = expressive + prefBonus - fortPenalty - roadPenalty - crossings * CROSSING_PENALTY - fanPenalty;
        if (score > bestScore) {
          bestScore = score;
          best = { arc, sWave };
          bestPts = Float32Array.from(pts);
        }
      }
    }

    solved.set(entry.key, best);
    solvedPts.push(withBounds({ entry, pts: bestPts }));
  }
  return solved;
}
