// SPDX-License-Identifier: MIT
// Graph-clarity pass for campaign levels (see docs/research/level-clarity.md).
//
// Kids (~7+) hold about three visible choices in working memory, and edge
// crossings are the strongest graph-readability cost. This module thins a link
// list so the road map becomes (nearly) planar, low-degree and has few direct
// first moves, while the graph stays connected. It is pure, deterministic and
// data-only: no engine, AI, DOM or clock is consulted.

const EPS = 1e-12;
const orient = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

function cross(a1, a2, b1, b2) {
  const d1 = orient(a1, a2, b1);
  const d2 = orient(a1, a2, b2);
  const d3 = orient(b1, b2, a1);
  const d4 = orient(b1, b2, a2);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS))
    && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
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
  const byId = new Map(towers.map((t) => [t.id, t]));
  const keyOf = ([a, b]) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const len = ([a, b]) => Math.hypot(byId.get(a).x - byId.get(b).x, byId.get(a).y - byId.get(b).y);
  const isPlayer = (id) => byId.get(id).owner === 'player';
  let cur = links.map(([a, b]) => [a, b]);

  const components = (list) => {
    const comp = new Map();
    const adj = new Map(towers.map((t) => [t.id, []]));
    for (const [a, b] of list) { adj.get(a).push(b); adj.get(b).push(a); }
    let n = 0;
    for (const t of towers) {
      if (comp.has(t.id)) continue;
      const stack = [t.id];
      comp.set(t.id, n);
      while (stack.length) {
        for (const next of adj.get(stack.pop())) {
          if (!comp.has(next)) { comp.set(next, n); stack.push(next); }
        }
      }
      n++;
    }
    return { comp, count: n };
  };
  const removable = (link) => {
    if (keep.has(keyOf(link))) return false;
    const rest = cur.filter((l) => l !== link);
    return components(rest).count === 1;
  };
  const crossingsOf = (link) => cur.filter((other) => other !== link
    && new Set([...link, ...other]).size === 4
    && cross(byId.get(link[0]), byId.get(link[1]), byId.get(other[0]), byId.get(other[1])));
  const degreeOf = (id) => cur.filter(([a, b]) => a === id || b === id).length;
  const directLinks = () => cur.filter(([a, b]) => isPlayer(a) !== isPlayer(b));
  const drop = (link) => { cur = cur.filter((l) => l !== link); };
  // Highest score is dropped first: most crossings, then the longest road.
  const dropWorst = (candidates, weight) => {
    const ok = candidates.filter(removable).sort((x, y) => weight(y) - weight(x) || len(y) - len(x));
    if (!ok.length) return false;
    drop(ok[0]);
    return true;
  };
  const repair = () => {
    for (let guard = 0; guard < 20; guard++) {
      const { comp, count } = components(cur);
      if (count === 1) return;
      const have = new Set(cur.map(keyOf));
      const options = [];
      for (let i = 0; i < towers.length; i++) {
        for (let j = i + 1; j < towers.length; j++) {
          const a = towers[i];
          const b = towers[j];
          if (comp.get(a.id) === comp.get(b.id) || have.has(keyOf([a.id, b.id]))) continue;
          const cand = [a.id, b.id];
          if (crossingsOf(cand).length) continue;
          const blocked = towers.some((t) => t !== a && t !== b && segDist(t, a, b) < 0.09);
          options.push({ cand, cost: len(cand) + (blocked ? 1 : 0) });
        }
      }
      options.sort((x, y) => x.cost - y.cost);
      if (!options.length) return;
      cur.push(options[0].cand);
    }
  };

  // A direct road is redundant when another player fort already touches the same foe.
  const foe = (l) => (isPlayer(l[0]) ? l[1] : l[0]);
  const frontsAt = (l) => (isPlayer(l[0]) === isPlayer(l[1])
    ? 0 : directLinks().filter((m) => foe(m) === foe(l)).length - 1);

  for (let pass = 0; pass < 200; pass++) {
    const before = cur.length;
    const crossed = cur.filter((l) => crossingsOf(l).length);
    if (crossed.length) {
      const dropped = dropWorst(crossed, (l) => crossingsOf(l).length);
      if (!dropped) { // every crossing link is a bridge edge: drop the longest, then repair
        crossed.sort((x, y) => crossingsOf(y).length - crossingsOf(x).length || len(y) - len(x));
        const victim = crossed.find((l) => !keep.has(keyOf(l)));
        if (victim) { drop(victim); repair(); }
      }
      if (cur.length !== before) continue;
    }
    const heavy = towers.map((t) => t.id).filter((id) => degreeOf(id) > maxDegree);
    if (heavy.length) {
      const incident = cur.filter(([a, b]) => heavy.includes(a) || heavy.includes(b));
      if (dropWorst(incident, (l) => 10 * frontsAt(l) + Math.max(degreeOf(l[0]), degreeOf(l[1])))) continue;
    }
    const direct = directLinks();
    // Drop first the direct road to an enemy that another player fort also touches,
    // so every enemy keeps one front and the player keeps parallel routes.
    if (direct.length > maxDirect && dropWorst(direct, frontsAt)) continue;
    if (cur.length / towers.length > maxRatio && dropWorst(cur, (l) => Math.max(degreeOf(l[0]), degreeOf(l[1])))) continue;
    break;
  }
  repair();
  return cur;
}
