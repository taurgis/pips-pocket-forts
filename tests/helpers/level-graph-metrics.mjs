// SPDX-License-Identifier: MIT
// Pure graph-readability metrics for a level ({ towers, links, linkKinds, balloonIds }).
// Shared by tests/level-clarity.test.js and tools/level-clarity-report.mjs.
// Rules and sources: docs/research/level-clarity.md.

const key = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

function orient(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** Proper crossing of two straight chords (shared endpoints never count). */
export function chordsCross(a1, a2, b1, b2) {
  const d1 = orient(a1, a2, b1);
  const d2 = orient(a1, a2, b2);
  const d3 = orient(b1, b2, a1);
  const d4 = orient(b1, b2, a2);
  const eps = 1e-12;
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps))
    && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

export function levelMetrics(level) {
  const byId = new Map(level.towers.map((t) => [t.id, t]));
  const kinds = level.linkKinds || {};
  const special = (a, b) => ['bridge', 'tunnel'].includes(kinds[key(a, b)]);
  const degree = new Map(level.towers.map((t) => [t.id, 0]));
  const adj = new Map(level.towers.map((t) => [t.id, []]));
  for (const [a, b] of level.links) {
    degree.set(a, degree.get(a) + 1);
    degree.set(b, degree.get(b) + 1);
    adj.get(a).push(b);
    adj.get(b).push(a);
  }
  const crossings = [];
  for (let i = 0; i < level.links.length; i++) {
    for (let j = i + 1; j < level.links.length; j++) {
      const [a, b] = level.links[i];
      const [c, d] = level.links[j];
      if (new Set([a, b, c, d]).size < 4) continue;
      if (chordsCross(byId.get(a), byId.get(b), byId.get(c), byId.get(d))) {
        crossings.push({
          links: [[a, b], [c, d]],
          covered: special(a, b) || special(c, d),
        });
      }
    }
  }
  const isPlayer = (id) => byId.get(id).owner === 'player';
  const direct = new Set();
  for (const [a, b] of level.links) {
    if (isPlayer(a) && !isPlayer(b)) direct.add(key(a, b));
    if (isPlayer(b) && !isPlayer(a)) direct.add(key(a, b));
  }
  const seen = new Set([level.towers[0].id]);
  const stack = [level.towers[0].id];
  while (stack.length) {
    for (const next of adj.get(stack.pop())) {
      if (!seen.has(next)) { seen.add(next); stack.push(next); }
    }
  }
  const balloons = level.balloonIds || [];
  const n = level.towers.length;
  const playerBalloon = balloons.some((id) => isPlayer(id));
  const maxDegree = Math.max(...degree.values());
  const maxDegreeIds = [...degree].filter(([, d]) => d === maxDegree).map(([id]) => id);
  return {
    forts: n,
    links: level.links.length,
    ratio: level.links.length / n,
    degree,
    maxDegree,
    maxDegreeIds,
    // Extra (5th+) links at a fort that are bridge/tunnel kinds.
    degreeFiveSpecial: [...degree].every(([id, d]) => d <= 4 || (d === 5
      && level.links.some(([a, b]) => (a === id || b === id) && special(a, b)))),
    crossings,
    uncoveredCrossings: crossings.filter((c) => !c.covered),
    directFirstMoves: direct.size,
    connected: seen.size === n,
    balloonCount: balloons.length,
    playerBalloon,
    balloonFirstMoves: playerBalloon ? (n - 1) + direct.size : 0,
  };
}

/** Returns an array of human-readable rule violations for a level. */
export function clarityViolations(level) {
  const m = levelMetrics(level);
  const out = [];
  const ch = level.chapter;
  const fmt = (links) => links.map(([a, b]) => `${a}-${b}`).join(', ');
  const degCap = ch <= 2 ? 3 : 4;
  if (m.maxDegree > degCap && !(ch >= 7 && m.maxDegree === 5 && m.degreeFiveSpecial)) {
    const worst = m.maxDegreeIds.map((id) => `${id}[${level.links.filter(([a, b]) => a === id || b === id).map(([a, b]) => `${a}-${b}`).join(' ')}]`);
    out.push(`R1 degree: max ${m.maxDegree} > ${degCap} (chapter ${ch}) at ${worst.join('; ')}`);
  }
  if (m.ratio < 0.75 || m.ratio > 1.4) {
    out.push(`R2 links/forts: ${m.links}/${m.forts}=${m.ratio.toFixed(2)} outside 0.75..1.40`);
  }
  const directCap = ch <= 2 ? 3 : 3; // ch 1-2 prefers 2; 3 is the tolerated exception
  if (m.directFirstMoves > directCap) out.push(`R3 direct first moves: ${m.directFirstMoves} > ${directCap}`);
  if (ch <= 6 && m.crossings.length > 0) {
    out.push(`R4 crossings (chapter ${ch}, must be 0): ${m.crossings.map((c) => fmt(c.links)).join(' | ')}`);
  } else if (ch >= 7 && (m.crossings.length > 2 || m.uncoveredCrossings.length > 0)) {
    out.push(`R4 crossings (chapter ${ch}, <=2 and each bridge/tunnel): ${m.crossings.map((c) => `${fmt(c.links)}${c.covered ? ' (covered)' : ' (UNCOVERED)'}`).join(' | ')}`);
  }
  if (m.balloonCount > 1) out.push(`R5 balloons: ${m.balloonCount} > 1`);
  if (m.playerBalloon && (m.balloonFirstMoves > 9 || m.forts > 8)) {
    out.push(`R5 player balloon: first moves ${m.balloonFirstMoves} (cap 9), forts ${m.forts} (cap 8)`);
  }
  if (!m.connected) out.push('R6 graph not connected');
  if (!level.towers.some((t) => t.owner === 'player')) out.push('R6 no player fort');
  if (!level.towers.some((t) => /^enemy/.test(t.owner))) out.push('R6 no enemy fort');
  return out;
}
