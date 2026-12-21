// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { computeBoardLayout } from '../src/render/board/board-layout.js';
import {
  buildRoadNetwork, findCrossings, gradeViolations, roadHeightAt, sampleRoad, ROAD_WIDTH,
} from '../src/render/board/road-curves.js';
import { UNDERGROUND_Y } from '../src/render/board/road-grade.js';
import { buildRoadMeshData, visibleIntervals } from '../src/render/board/road-mesh.js';

const VIEWS = [['landscape', 1600, 900], ['portrait', 500, 1000]];

function network(level, w, h) {
  const lay = computeBoardLayout(level, w, h);
  const positions = new Map(lay.coords.map((c) => [c.id, { x: (c.nx - 0.5) * lay.worldWidth, y: 0.2, z: (c.ny - 0.5) * lay.worldDepth }]));
  const links = level.links.map(([a, b]) => ({ a, b }));
  const roads = buildRoadNetwork(links, positions, {
    worldWidth: lay.worldWidth, worldDepth: lay.worldDepth, seed: level.id, linkKinds: level.linkKinds,
  });
  return { roads, positions, lay };
}

test('all 200 levels (portrait + landscape): no two roads overlap at the same height', () => {
  let crossings = 0;
  let features = 0;
  for (const [name, w, h] of VIEWS) {
    for (const level of LEVELS) {
      const { roads, positions } = network(level, w, h);
      const list = [...roads.values()];
      assert.deepEqual(gradeViolations(roads), [], `level ${level.id} ${name} has flat crossings`);
      for (const r of list) features += r.features.length;

      // Independent brute-force check on the baked polylines.
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          const shared = [a.lo, a.hi].filter((id) => id === b.lo || id === b.hi)[0];
          const fort = shared === undefined ? null : positions.get(shared);
          for (let p = 0; p <= a.n; p++) {
            for (let q = 0; q <= b.n; q++) {
              const dx = a.px[p] - b.px[q];
              const dz = a.pz[p] - b.pz[q];
              // Forks of a shared fort may hug each other; only genuinely touching ribbons count there.
              const reach = fort ? 0.2 : ROAD_WIDTH * 0.8;
              if (dx * dx + dz * dz > reach * reach) continue;
              if (fort && (Math.hypot(a.px[p] - fort.x, a.pz[p] - fort.z) < 1.5
                || Math.hypot(b.px[q] - fort.x, b.pz[q] - fort.z) < 1.5)) continue;
              assert.ok(Math.abs(a.py[p] - b.py[q]) >= 0.45,
                `level ${level.id} ${name}: ${a.key} and ${b.key} touch at the same height`);
            }
          }
        }
      }
      crossings += findCrossings(list).length;
    }
  }
  // Levels are planar by design (tests/level-clarity.test.js), so crossings are
  // rare here; the X-crossing fixtures below exercise grade separation.
  assert.ok(features >= crossings, `every crossing is solved with a bridge/tunnel (${features} features, ${crossings} crossings)`);
});

/** Synthetic island with two roads that must cross (an X), varied by seed. */
function crossingNetwork(seed) {
  const jitter = (k) => ((Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1) * 0.6;
  const positions = new Map([
    ['a', { x: -5 + jitter(1), y: 0.2, z: -4 + jitter(2) }],
    ['b', { x: 5 + jitter(3), y: 0.2, z: 4 + jitter(4) }],
    ['c', { x: -5 + jitter(5), y: 0.2, z: 4 + jitter(6) }],
    ['d', { x: 5 + jitter(7), y: 0.2, z: -4 + jitter(8) }],
  ]);
  const links = [{ a: 'a', b: 'b' }, { a: 'c', b: 'd' }];
  return buildRoadNetwork(links, positions, { worldWidth: 16.5, worldDepth: 13, seed });
}

test('a real crossing gets exactly ONE raised or sunken road; the other stays at ground level', () => {
  let solved = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const roads = crossingNetwork(seed);
    const list = [...roads.values()];
    if (!findCrossings(list).length) continue;
    solved++;
    assert.deepEqual(gradeViolations(roads), [], `seed ${seed} has a flat crossing`);
    const withFeature = list.filter((r) => r.features.length > 0);
    assert.equal(withFeature.length, 1, `seed ${seed}: exactly one road bridges/tunnels the crossing`);
  }
  assert.ok(solved >= 20, `fixture exercises crossings (${solved})`);
});

test('every flat-conflicting crossing is covered by a bridge or tunnel on one of its roads', () => {
  for (const level of LEVELS.filter((l) => l.id % 3 === 0)) {
    const { roads } = network(level, 1600, 900);
    for (const c of findCrossings([...roads.values()])) {
      const covered = (road, s0, s1) => road.features.some((f) => f.s0 < s1 && f.s1 > s0);
      const shared = c.a.lo === c.b.lo || c.a.lo === c.b.hi || c.a.hi === c.b.lo || c.a.hi === c.b.hi;
      if (shared) continue; // forks at a common fort may touch
      assert.ok(covered(c.a, c.a0, c.a1) || covered(c.b, c.b0, c.b1), `level ${level.id} crossing ${c.a.key} x ${c.b.key} is grade separated`);
    }
  }
});

test('network building is deterministic and reasonably fast', () => {
  const level = LEVELS.find((l) => l.id === 104);
  const first = network(level, 1600, 900).roads;
  const second = network(level, 1600, 900).roads;
  for (const [key, road] of first) {
    const other = second.get(key);
    assert.equal(other.length, road.length);
    assert.deepEqual(other.features, road.features);
    assert.deepEqual(Array.from(other.py), Array.from(road.py));
  }
  const started = performance.now();
  for (const l of LEVELS.slice(0, 40)) network(l, 1600, 900);
  const perLevel = (performance.now() - started) / 40;
  assert.ok(perLevel < 60, `average build ${perLevel.toFixed(1)}ms per level`);
});

test('height profile: bridges rise, tunnels dip below ground, animals sample the same height', () => {
  let bridge = null;
  let tunnel = null;
  for (let seed = 1; seed <= 200; seed++) {
    const roads = crossingNetwork(seed);
    for (const r of roads.values()) {
      for (const f of r.features) {
        if (f.type === 'bridge') bridge ||= { r, f };
        else tunnel ||= { r, f };
      }
    }
    if (bridge && tunnel) break;
  }
  assert.ok(bridge && tunnel, 'found one of each');
  const out = { x: 0, y: 0, z: 0, tx: 0, tz: 0 };
  const mid = (f) => (f.c0 + f.c1) / 2;
  sampleRoad(bridge.r, mid(bridge.f), false, out);
  assert.ok(out.y > 0.3, `bridge deck is raised (${out.y})`);
  assert.ok(Math.abs(out.y - roadHeightAt(bridge.r, mid(bridge.f))) < 0.02, 'sampleRoad and roadHeightAt agree');
  sampleRoad(bridge.r, bridge.f.s0 - 0.01, false, out);
  assert.ok(Math.abs(out.y) < 0.02, 'road is flat before the ramp');
  sampleRoad(tunnel.r, mid(tunnel.f), false, out);
  assert.ok(out.y <= UNDERGROUND_Y, `tunnel interior is underground (${out.y})`);
});

test('mesh data: crossings add bridge/portal geometry without extra draw buffers', () => {
  const level = LEVELS.find((l) => l.id === 141);
  const { roads, positions } = network(level, 1600, 900);
  const forts = [...positions].map(([id, p]) => ({ id: String(id), x: p.x, z: p.z }));
  const data = buildRoadMeshData(roads, forts, { biomeId: 'forest', seed: level.id });
  assert.ok(data.road.index.length > 0 && data.strips.index.length > 0);
  assert.equal(data.recs.length, roads.size);
  for (const road of roads.values()) {
    const spans = visibleIntervals(road, forts, 0.88, 1.17, []);
    for (const iv of spans) assert.ok(iv[1] > iv[0], 'visible intervals never invert');
  }
});
