// Graph-clarity pass for campaign levels (see docs/research/level-clarity.md).
//
// Kids (~7+) hold about three visible choices in working memory, and edge
// crossings are the strongest graph-readability cost. This module thins a link
// list so the road map becomes (nearly) planar, low-degree and has few direct
// first moves, while the graph stays connected. It is pure, deterministic and
// data-only: no engine, AI, DOM or clock is consulted.

const EPS = 1e-12;
function crossCoords(ax1, ay1, ax2, ay2, bx1, by1, bx2, by2) {
  const adx = ax2 - ax1;
  const ady = ay2 - ay1;
  const d1 = adx * (by1 - ay1) - ady * (bx1 - ax1);
  const d2 = adx * (by2 - ay1) - ady * (bx2 - ax1);
  if (!((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS))) return false;
  const bdx = bx2 - bx1;
  const bdy = by2 - by1;
  const d3 = bdx * (ay1 - by1) - bdy * (ax1 - bx1);
  const d4 = bdx * (ay2 - by1) - bdy * (ax2 - bx1);
  return (d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS);
}

function segDist(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Thin `links` for readability.
 * @param {Array<{id:string,x:number,y:number,owner:string}>} towers
 * @param {Array<[string,string]>} links
 * @param {{maxDegree:number, maxRatio:number, maxDirect:number, keep?:Set<string>}} opts
 *   `keep` holds "a:b" (sorted) link keys that must never be dropped.
 * @returns {Array<[string,string]>} the kept (and, if needed, repaired) links
 */
export function clarifyLinks(towers, links, opts) {
  const { maxDegree, maxRatio, maxDirect, keep = new Set() } = opts;
  const vCount = towers.length;
  const idToIdx = new Map();
  const tx = new Float64Array(vCount);
  const ty = new Float64Array(vCount);
  const isPlayer = new Uint8Array(vCount);
  for (let i = 0; i < vCount; i++) {
    const t = towers[i];
    idToIdx.set(t.id, i);
    tx[i] = t.x;
    ty[i] = t.y;
    isPlayer[i] = t.owner === 'player' ? 1 : 0;
  }

  const keyOf = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const makeLink = (a, b, u, v) => {
    const direct = isPlayer[u] !== isPlayer[v];
    return {
      a,
      b,
      u,
      v,
      len: Math.hypot(tx[u] - tx[v], ty[u] - ty[v]),
      kept: keep.has(keyOf(a, b)),
      direct,
      foe: isPlayer[u] ? v : u,
      crossings: 0,
    };
  };

  const cur = new Array(links.length);
  for (let i = 0; i < links.length; i++) {
    const pair = links[i];
    const a = pair[0];
    const b = pair[1];
    cur[i] = makeLink(a, b, idToIdx.get(a), idToIdx.get(b));
  }

  // Reusable graph buffers to avoid per-pass Map/Set/array allocations.
  const comp = new Int32Array(vCount);
  const stack = new Int32Array(vCount);
  const visited = new Int32Array(vCount);
  const deg = new Int32Array(vCount);
  const adjStart = new Int32Array(vCount + 1);
  const adjFill = new Int32Array(vCount);
  const directToFoe = new Int32Array(vCount);
  let adjCap = Math.max(cur.length * 2 + 16, 32);
  let adjTo = new Int32Array(adjCap);
  let adjEdge = new Int32Array(adjCap);
  let visitStamp = 0;
  let directCount = 0;

  const buildAdj = () => {
    const eCount = cur.length;
    const needed = eCount * 2;
    if (needed > adjCap) {
      adjCap = needed + 16;
      adjTo = new Int32Array(adjCap);
      adjEdge = new Int32Array(adjCap);
    }
    deg.fill(0);
    directToFoe.fill(0);
    directCount = 0;
    for (let i = 0; i < eCount; i++) {
      const l = cur[i];
      deg[l.u]++;
      deg[l.v]++;
      if (l.direct) {
        directCount++;
        directToFoe[l.foe]++;
      }
    }
    let offset = 0;
    for (let v = 0; v < vCount; v++) {
      adjStart[v] = offset;
      adjFill[v] = offset;
      offset += deg[v];
    }
    adjStart[vCount] = offset;
    for (let i = 0; i < eCount; i++) {
      const l = cur[i];
      const pu = adjFill[l.u]++;
      adjTo[pu] = l.v;
      adjEdge[pu] = i;
      const pv = adjFill[l.v]++;
      adjTo[pv] = l.u;
      adjEdge[pv] = i;
    }
  };

  const computeComponents = () => {
    buildAdj();
    comp.fill(-1);
    let n = 0;
    for (let v = 0; v < vCount; v++) {
      if (comp[v] !== -1) continue;
      let sp = 0;
      comp[v] = n;
      stack[sp++] = v;
      while (sp > 0) {
        const u = stack[--sp];
        const start = adjStart[u];
        const end = adjStart[u + 1];
        for (let p = start; p < end; p++) {
          const next = adjTo[p];
          if (comp[next] === -1) {
            comp[next] = n;
            stack[sp++] = next;
          }
        }
      }
      n++;
    }
    return n;
  };

  const removable = (skipIdx) => {
    if (cur[skipIdx].kept || vCount === 0 || cur.length - 1 < vCount - 1) return false;
    visitStamp++;
    let sp = 0;
    visited[0] = visitStamp;
    stack[sp++] = 0;
    let seen = 1;
    while (sp > 0) {
      const u = stack[--sp];
      const start = adjStart[u];
      const end = adjStart[u + 1];
      for (let p = start; p < end; p++) {
        if (adjEdge[p] === skipIdx) continue;
        const next = adjTo[p];
        if (visited[next] !== visitStamp) {
          visited[next] = visitStamp;
          stack[sp++] = next;
          seen++;
        }
      }
    }
    return seen === vCount;
  };

  const linksCross = (u1, v1, u2, v2) => {
    if (u1 === u2 || u1 === v2 || v1 === u2 || v1 === v2) return false;
    return crossCoords(tx[u1], ty[u1], tx[v1], ty[v1], tx[u2], ty[u2], tx[v2], ty[v2]);
  };

  const hasCrossing = (u, v) => {
    for (let i = 0; i < cur.length; i++) {
      const other = cur[i];
      if (linksCross(u, v, other.u, other.v)) return true;
    }
    return false;
  };

  // A direct road is redundant when another player fort already touches the same foe.
  const frontsAt = (l) => (l.direct ? directToFoe[l.foe] - 1 : 0);

  // Highest score is dropped first: highest weight, then the longest road, then earliest index.
  const dropWorst = (matches, weightOf) => {
    let bestIdx = -1;
    let bestW = -Infinity;
    let bestLen = -Infinity;
    for (let i = 0; i < cur.length; i++) {
      const l = cur[i];
      if (l.kept || (matches && !matches(l))) continue;
      const w = weightOf(l);
      if (bestIdx !== -1 && (w < bestW || (w === bestW && l.len <= bestLen))) continue;
      if (!removable(i)) continue;
      bestIdx = i;
      bestW = w;
      bestLen = l.len;
    }
    if (bestIdx === -1) return false;
    cur.splice(bestIdx, 1);
    return true;
  };

  const repair = () => {
    for (let guard = 0; guard < 20; guard++) {
      const count = computeComponents();
      if (count <= 1) return;
      const have = new Set();
      for (let i = 0; i < cur.length; i++) {
        const l = cur[i];
        have.add(l.u < l.v ? l.u * vCount + l.v : l.v * vCount + l.u);
      }
      let bestU = -1;
      let bestV = -1;
      let bestCost = Infinity;
      for (let i = 0; i < vCount; i++) {
        const a = towers[i];
        const compI = comp[i];
        for (let j = i + 1; j < vCount; j++) {
          if (compI === comp[j] || have.has(i * vCount + j)) continue;
          if (hasCrossing(i, j)) continue;
          const b = towers[j];
          let blocked = false;
          for (let k = 0; k < vCount; k++) {
            if (k !== i && k !== j && segDist(towers[k], a, b) < 0.09) {
              blocked = true;
              break;
            }
          }
          const cost = Math.hypot(tx[i] - tx[j], ty[i] - ty[j]) + (blocked ? 1 : 0);
          if (cost < bestCost) {
            bestCost = cost;
            bestU = i;
            bestV = j;
          }
        }
      }
      if (bestU === -1) return;
      cur.push(makeLink(towers[bestU].id, towers[bestV].id, bestU, bestV));
    }
  };

  for (let pass = 0; pass < 200; pass++) {
    const before = cur.length;
    buildAdj();

    let hasCrossed = false;
    for (let i = 0; i < before; i++) cur[i].crossings = 0;
    for (let i = 0; i < before; i++) {
      const li = cur[i];
      for (let j = i + 1; j < before; j++) {
        const lj = cur[j];
        if (linksCross(li.u, li.v, lj.u, lj.v)) {
          li.crossings++;
          lj.crossings++;
          hasCrossed = true;
        }
      }
    }

    if (hasCrossed) {
      const dropped = dropWorst((l) => l.crossings > 0, (l) => l.crossings);
      if (!dropped) { // every crossing link is a bridge edge: drop the longest, then repair
        let victimIdx = -1;
        let victimC = -1;
        let victimLen = -Infinity;
        for (let i = 0; i < cur.length; i++) {
          const l = cur[i];
          if (l.crossings <= 0 || l.kept) continue;
          if (victimIdx === -1 || l.crossings > victimC || (l.crossings === victimC && l.len > victimLen)) {
            victimIdx = i;
            victimC = l.crossings;
            victimLen = l.len;
          }
        }
        if (victimIdx !== -1) {
          cur.splice(victimIdx, 1);
          repair();
        }
      }
      if (cur.length !== before) continue;
    }

    let hasHeavy = false;
    for (let v = 0; v < vCount; v++) {
      if (deg[v] > maxDegree) { hasHeavy = true; break; }
    }
    if (hasHeavy) {
      if (dropWorst(
        (l) => deg[l.u] > maxDegree || deg[l.v] > maxDegree,
        (l) => 10 * frontsAt(l) + Math.max(deg[l.u], deg[l.v]),
      )) continue;
    }

    // Drop first the direct road to an enemy that another player fort also touches,
    // so every enemy keeps one front and the player keeps parallel routes.
    if (directCount > maxDirect && dropWorst((l) => l.direct, frontsAt)) continue;
    if (cur.length / vCount > maxRatio && dropWorst(null, (l) => Math.max(deg[l.u], deg[l.v]))) continue;
    break;
  }
  repair();

  const out = new Array(cur.length);
  for (let i = 0; i < cur.length; i++) out[i] = [cur[i].a, cur[i].b];
  return out;
}
