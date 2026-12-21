// Procedural islands: every one of the 200 levels gets its own seeded coast that encloses all
// forts/roads, keeps the play corridor dead flat, scatters props clear of roads/forts, and meshes
// within the per-tier triangle budget. Pure geometry + the real shell mesh (no WebGL needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.document = {
  createElement: () => ({
    width: 0, height: 0, style: {},
    getContext: () => new Proxy({}, {
      get: (target, prop) => (prop in target ? target[prop] : () => undefined),
      set: (target, prop, value) => { target[prop] = value; return true; },
    }),
  }),
};

const { BoardScene, bakedRoadPoints } = await import('../src/render/board/BoardScene.js');
const { LEVELS } = await import('../src/levels/index.js');
const { lookupRoadCurve, pointCurvedLinkDistance } = await import('../src/render/animals/cadet-spatial.js');
const { buildRoadNetwork } = await import('../src/render/board/road-curves.js');
const { biomeForLevel } = await import('../src/render/biomes/biome-variants.js');
const shape = await import('../src/render/biomes/island-shape.js');
const { buildIslandShell, buildAccentMesh } = await import('../src/render/biomes/island-mesh.js');

const VIEWPORTS = [[1280, 800], [390, 844]]; // desktop landscape, mobile portrait
const TIERS = ['low', 'medium', 'high'];

function layoutFor(level, width, height) {
  const fake = { level, worldWidth: 0, worldDepth: 0, positions: new Map(), engine: { scene: {} } };
  BoardScene.prototype.computePositions.call(fake, width, height);
  const curves = buildRoadNetwork(level.links.map(([a, b]) => ({ a, b })), fake.positions, {
    worldWidth: fake.worldWidth, worldDepth: fake.worldDepth, seed: level.id, linkKinds: level.linkKinds,
  });
  return {
    positions: fake.positions,
    curves,
    forts: [...fake.positions.values()].map((p) => ({ x: p.x, z: p.z })),
    roads: level.links.map(([a, b]) => {
      const road = curves.get(String(a) < String(b) ? `${a}|${b}` : `${b}|${a}`);
      return bakedRoadPoints(road);
    }),
    worldWidth: fake.worldWidth,
    worldDepth: fake.worldDepth,
  };
}

function island(level, layout, tier = 'high') {
  return shape.generateIsland({
    levelId: level.id, forts: layout.forts, roads: layout.roads,
    worldWidth: layout.worldWidth, worldDepth: layout.worldDepth,
    style: shape.styleFor(biomeForLevel(level)), tier,
  });
}

const cases = [];
for (const [w, h] of VIEWPORTS) for (const level of LEVELS) cases.push({ level, w, h, layout: layoutFor(level, w, h) });

test('there are 200 levels covered on both layouts', () => {
  assert.equal(LEVELS.length, 200);
  assert.equal(cases.length, 400);
});

test('same level id → same island; different levels → different coasts', () => {
  const signatures = new Set();
  for (const { level, layout, w } of cases) {
    const a = island(level, layout);
    const b = island(level, layout);
    assert.deepEqual(Array.from(a.radii), Array.from(b.radii), `level ${level.id} outline deterministic`);
    assert.deepEqual(a.islets, b.islets, `level ${level.id} islets deterministic`);
    const sa = shape.scatterIsland(a, shape.mulberry32(level.id));
    const sb = shape.scatterIsland(b, shape.mulberry32(level.id));
    assert.deepEqual(sa, sb, `level ${level.id} scatter deterministic`);
    if (w === 1280) signatures.add(Array.from(a.radii).map((r) => r.toFixed(2)).join(','));
  }
  assert.equal(signatures.size, LEVELS.length, 'every level has a unique coastline');
});

test('every fort and road sample lies inside the coast with margin; bounds contain everything', () => {
  for (const { level, layout } of cases) {
    const isl = island(level, layout);
    const b = isl.bounds;
    for (const f of layout.forts) {
      assert.ok(isl.inset(f.x, f.z) >= shape.COAST_FORT - 0.2, `level ${level.id} fort margin ${isl.inset(f.x, f.z).toFixed(2)}`);
      assert.ok(f.x >= b.minX && f.x <= b.maxX && f.z >= b.minZ && f.z <= b.maxZ, `level ${level.id} fort inside bounds`);
    }
    for (const line of layout.roads) {
      for (const p of line) {
        assert.ok(isl.inset(p.x, p.z) >= shape.COAST_ROAD - 0.2, `level ${level.id} road margin ${isl.inset(p.x, p.z).toFixed(2)}`);
        assert.ok(p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ, `level ${level.id} road inside bounds`);
      }
    }
    for (const p of isl.outline) assert.ok(p.x >= b.minX - 1e-9 && p.x <= b.maxX + 1e-9 && p.z >= b.minZ - 1e-9 && p.z <= b.maxZ + 1e-9);
    for (const l of isl.islets) {
      assert.ok(l.x - l.r >= b.minX - 1e-9 && l.x + l.r <= b.maxX + 1e-9 && l.z - l.r >= b.minZ - 1e-9 && l.z + l.r <= b.maxZ + 1e-9);
      assert.ok(isl.inset(l.x, l.z) < -l.r, `level ${level.id} islet stays off the main island`);
    }
  }
});

test('the play corridor is exactly flat on every tier (forts, roads and their surroundings)', () => {
  for (const { level, layout } of cases) {
    for (const tier of TIERS) {
      const isl = island(level, layout, tier);
      for (const f of layout.forts) {
        for (const [dx, dz] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) {
          assert.equal(isl.heightAt(f.x + dx, f.z + dz), shape.PLAY_Y, `level ${level.id}/${tier} fort ground flat`);
        }
      }
      for (const line of layout.roads) {
        for (const p of line) assert.equal(isl.heightAt(p.x, p.z), shape.PLAY_Y, `level ${level.id}/${tier} road ground flat`);
      }
    }
  }
});

test('scatter never touches roads, forts or the coast', () => {
  for (const { level, layout } of cases) {
    const isl = island(level, layout);
    const sc = shape.scatterIsland(isl, shape.mulberry32(level.id * 3571 + 23));
    const links = level.links.map(([a, b]) => ({
      pa: layout.positions.get(a), pb: layout.positions.get(b), curve: lookupRoadCurve(layout.curves, a, b) || { arc: 0, sWave: 0 },
    }));
    const clear = (p, rule, what) => {
      for (const f of layout.forts) assert.ok(Math.hypot(p.x - f.x, p.z - f.z) >= rule.fort - 1e-6, `level ${level.id} ${what} too close to a fort`);
      for (const l of links) {
        // Exact curved-road distance (the BoardScene clearance test); polyline sampling is within 0.03.
        assert.ok(pointCurvedLinkDistance(p.x, p.z, l.pa.x, l.pa.z, l.pb.x, l.pb.z, l.curve) >= rule.road - 0.06, `level ${level.id} ${what} too close to a road`);
      }
      assert.ok(isl.inset(p.x, p.z) >= shape.PROP_COAST_INSET, `level ${level.id} ${what} too close to the coast`);
    };
    for (const t of sc.trees) clear(t, shape.TREE_CLEAR, 'tree');
    for (const r of sc.rocks) clear(r, shape.ROCK_CLEAR, 'rock');
    for (const g of sc.ground) clear(g, shape.ROCK_CLEAR, 'ground cover');
    for (const a of shape.scatterAccents(isl, shape.mulberry32(level.id + 1), 96)) {
      for (const f of layout.forts) assert.ok(Math.hypot(a.x - f.x, a.z - f.z) >= shape.ROCK_CLEAR.fort - 1e-6, `level ${level.id} accent near fort`);
      assert.ok(isl.mask.roadDistance(a.x, a.z) >= shape.ROCK_CLEAR.road - 1e-6, `level ${level.id} accent near road`);
      assert.ok(isl.inset(a.x, a.z) >= 0.2, `level ${level.id} accent inside coast`);
    }
  }
});

test('anchors for landmarks sit on land and clear of forts/roads where the island allows', () => {
  let clear = 0;
  let total = 0;
  for (const { level, layout } of cases) {
    const isl = island(level, layout);
    for (const dir of ['back', 'front', 'left', 'right']) {
      const a = isl.anchor(dir, 0.7);
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.z) && a.span > 0, `level ${level.id} ${dir} anchor ${JSON.stringify(a)}`);
      assert.ok(isl.inset(a.x, a.z) > 0, `level ${level.id} ${dir} anchor on land`);
      total += 1;
      if (a.clear >= 0) clear += 1;
    }
  }
  assert.ok(clear / total > 0.9, `most anchors are clear of the play area (${clear}/${total})`);
});

test('shell mesh: finite, flat under every road/fort, within the tier triangle budget', () => {
  const sample = cases.filter(({ level }, i) => i % 9 === 0 && level.id % 2 === 1);
  assert.ok(sample.length >= 20);
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  const tris = { low: [], medium: [], high: [] };
  for (const { level, layout } of sample) {
    const biome = biomeForLevel(level);
    for (const tier of TIERS) {
      const isl = island(level, layout, tier);
      const shell = buildIslandShell(isl, biome);
      const mesh = shell.group.children[0];
      mesh.updateMatrixWorld(true);
      const pos = mesh.geometry.attributes.position.array;
      for (let i = 0; i < pos.length; i++) assert.ok(Number.isFinite(pos[i]), `level ${level.id}/${tier} finite vertices`);
      assert.ok(shell.drawCalls <= 2, 'shell + foam only');
      const points = [...layout.forts, ...layout.roads.flatMap((line) => line.filter((_, k) => k % 4 === 0))];
      for (const p of points) {
        ray.set(new THREE.Vector3(p.x, 5, p.z), down);
        const hit = ray.intersectObject(mesh, false).find((h) => h.face.normal.y > 0.2);
        assert.ok(hit, `level ${level.id}/${tier} ground exists under (${p.x.toFixed(1)},${p.z.toFixed(1)})`);
        assert.ok(Math.abs(hit.point.y - shape.PLAY_Y) < 0.01, `level ${level.id}/${tier} mesh flat under play area: ${hit.point.y.toFixed(3)}`);
      }
      const acc = buildAccentMesh(isl, shape.scatterAccents(isl, shape.mulberry32(level.id + 1), isl.detail.accents));
      tris[tier].push(shell.triangles + acc.triangles);
      shell.group.traverse((o) => { o.geometry?.dispose(); });
      acc.mesh.geometry.dispose();
    }
  }
  const max = (a) => Math.max(...a);
  // Legacy island (rounded-rect extrude + grass cap + 9 patches) cost, measured below.
  const legacy = legacyIslandTriangles();
  assert.ok(max(tris.low) <= legacy * 1.2, `low tier ${max(tris.low)} tris vs legacy ${legacy} (+20%)`);
  assert.ok(max(tris.medium) <= 4500, `medium tier ${max(tris.medium)} tris`);
  assert.ok(max(tris.high) <= 9500, `high tier ${max(tris.high)} tris`);
  assert.ok(max(tris.low) < max(tris.medium) && max(tris.medium) < max(tris.high));
});

function legacyIslandTriangles() {
  const shapeLegacy = new THREE.Shape();
  const w = 18; const d = 14; const r = 1.75;
  const x = -w / 2; const y = -d / 2;
  shapeLegacy.moveTo(x + r, y);
  shapeLegacy.lineTo(x + w - r, y);
  shapeLegacy.quadraticCurveTo(x + w, y, x + w, y + r);
  shapeLegacy.lineTo(x + w, y + d - r);
  shapeLegacy.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  shapeLegacy.lineTo(x + r, y + d);
  shapeLegacy.quadraticCurveTo(x, y + d, x, y + d - r);
  shapeLegacy.lineTo(x, y + r);
  shapeLegacy.quadraticCurveTo(x, y, x + r, y);
  const base = new THREE.ExtrudeGeometry(shapeLegacy, { depth: 1.3, steps: 1, bevelEnabled: true, bevelSegments: 3, bevelSize: 0.18, bevelThickness: 0.18, curveSegments: 8 });
  const grass = new THREE.ShapeGeometry(shapeLegacy, 8);
  const count = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  // + 9 grass patches (20-gon discs) + 9 hanging dodecahedra (36 tris each).
  return count(base) + count(grass) + 9 * 20 + 9 * 36;
}

// Wall-clock budgets are meaningless on shared CI runners that run all test
// files in parallel (measured 2-5x slower and noisy). The pre-commit hook runs
// this locally, which is where it guards against regressions.
test('generation stays fast (desktop budget ≈ 30 ms per level)', { skip: process.env.CI ? 'timing budget is checked locally (pre-commit), not on shared CI runners' : false }, () => {
  const samples = cases.filter((c) => c.w === 1280);
  const times = [];
  for (const { level, layout } of samples) {
    const t0 = performance.now();
    const isl = island(level, layout, 'high');
    shape.scatterIsland(isl, shape.mulberry32(level.id));
    shape.scatterAccents(isl, shape.mulberry32(level.id + 1), 96);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const p95 = times[Math.floor(times.length * 0.95)];
  console.log(`island generation: median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`);
  assert.ok(median < 30, `median ${median.toFixed(1)} ms`);
  assert.ok(p95 < 60, `p95 ${p95.toFixed(1)} ms`);
});

function bruteInset(isl, x, z) {
  const { outline } = isl;
  const n = outline.length;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    const sx = b.x - a.x;
    const sz = b.z - a.z;
    const len2 = sx * sx + sz * sz;
    const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / len2)) : 0;
    const d = Math.hypot(x - (a.x + sx * t), z - (a.z + sz * t));
    if (d < best) best = d;
  }
  return isl.contains(x, z) ? best : -best;
}

test('optimized island.inset matches brute-force edge distance within 1e-12 across all 200 levels', () => {
  const samples = cases.filter((c) => c.w === 1280);
  assert.equal(samples.length, 200);
  let checked = 0;
  for (const { level, layout } of samples) {
    const isl = island(level, layout, 'high');
    const rand = shape.mulberry32(level.id * 7919 + 13);
    const { bounds: b, center, outline } = isl;
    const pts = [
      [center.x, center.z],
      ...layout.forts.map((f) => [f.x, f.z]),
    ];
    // Include vertices, edge midpoints, and slightly inside/outside near-coast points.
    for (let i = 0; i < outline.length; i += 8) {
      const a = outline[i];
      const c = outline[(i + 1) % outline.length];
      const mx = (a.x + c.x) * 0.5;
      const mz = (a.z + c.z) * 0.5;
      pts.push([a.x, a.z], [mx, mz]);
      pts.push([center.x + (mx - center.x) * 0.92, center.z + (mz - center.z) * 0.92]);
      pts.push([center.x + (mx - center.x) * 1.08, center.z + (mz - center.z) * 1.08]);
    }
    // Random interior & exterior points across expanded bounding box.
    for (let k = 0; k < 24; k++) {
      const x = (b.minX - 3) + rand() * (b.maxX - b.minX + 6);
      const z = (b.minZ - 3) + rand() * (b.maxZ - b.minZ + 6);
      pts.push([x, z]);
    }
    for (const [x, z] of pts) {
      const got = isl.inset(x, z);
      const ref = bruteInset(isl, x, z);
      assert.ok(Math.abs(got - ref) <= 1e-12, `level ${level.id} at (${x.toFixed(3)},${z.toFixed(3)}): got ${got}, ref ${ref}`);
      checked++;
    }
  }
  assert.ok(checked >= 10000);
});

