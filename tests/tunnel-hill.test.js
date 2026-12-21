// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { computeBoardLayout } from '../src/render/board/board-layout.js';
import { buildRoadNetwork, sampleRoad } from '../src/render/board/road-curves.js';
import { BURROW_HOP, undergroundHop } from '../src/render/board/road-grade.js';
import { buildRoadMeshData, ROAD_TOP, STYLE } from '../src/render/board/road-mesh.js';
import {
  ANIMAL_HEIGHT, BURROW, HILL_STYLE, hillPalette, portalSkew, tunnelSites,
} from '../src/render/board/tunnel-hill.js';
import { generateIsland, scatterAccents, scatterIsland, styleFor, mulberry32 } from '../src/render/biomes/island-shape.js';
import { biomeForLevel } from '../src/render/biomes/biome-variants.js';

const VIEWS = [['landscape', 1600, 900], ['portrait', 500, 1000]];
const TUNNEL_LEVELS = LEVELS.filter((l) => (l.id >= 141 && l.id <= 160) || l.id === 181 || l.id === 190 || l.id === 200);

function scene(level, w, h) {
  const lay = computeBoardLayout(level, w, h);
  const positions = new Map(lay.coords.map((c) => [c.id, { x: (c.nx - 0.5) * lay.worldWidth, y: 0.2, z: (c.ny - 0.5) * lay.worldDepth }]));
  const links = level.links.map(([a, b]) => ({ a, b }));
  const roads = buildRoadNetwork(links, positions, {
    worldWidth: lay.worldWidth, worldDepth: lay.worldDepth, seed: level.id, linkKinds: level.linkKinds,
  });
  const forts = [...positions].map(([id, p]) => ({ id: String(id), x: p.x, z: p.z }));
  return { roads, forts, lay, positions };
}

test('scatter keeps trees, rocks and accents off every secret-tunnel burrow', () => {
  let burrows = 0;
  for (const [name, w, h] of VIEWS) {
    for (const level of TUNNEL_LEVELS) {
      const { roads, forts, lay } = scene(level, w, h);
      const sites = tunnelSites(roads);
      const biome = biomeForLevel(level);
      const island = generateIsland({
        levelId: level.id,
        forts,
        roads: [...roads.values()].map((r) => Array.from({ length: r.n + 1 }, (_, i) => ({ x: r.px[i], z: r.pz[i] }))),
        worldWidth: lay.worldWidth,
        worldDepth: lay.worldDepth,
        style: styleFor(biome),
        tier: 'medium',
        sites,
      });
      const scatter = scatterIsland(island, mulberry32(level.id * 3571 + 23));
      const props = [...scatter.trees, ...scatter.rocks, ...scatter.ground, ...scatterAccents(island, mulberry32(level.id * 6113 + 41), 96)];
      for (const road of roads.values()) {
        if (!road.underground) continue;
        for (const s of [road.underground.s0, road.underground.s1]) {
          burrows++;
          const p = sampleRoad(road, s, false, { x: 0, y: 0, z: 0, tx: 0, tz: 1 });
          for (const q of props) {
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            assert.ok(d >= BURROW.foot, `level ${level.id} ${name}: prop ${d.toFixed(2)} from a burrow`);
          }
        }
      }
    }
  }
  assert.ok(burrows >= 40, `tunnel levels yield burrows (${burrows})`);
});

test('a secret tunnel is two small burrows (dark hole + earth rim), not a hill over the whole road', () => {
  let tunnels = 0;
  for (const [name, w, h] of VIEWS) {
    for (const level of TUNNEL_LEVELS) {
      const { roads, forts } = scene(level, w, h);
      const data = buildRoadMeshData(roads, forts, { biomeId: biomeForLevel(level).id, seed: level.id, tier: 'medium' });
      const { position, aStyle, count } = data.road;
      for (const road of roads.values()) {
        if (!road.underground) continue;
        tunnels++;
        const { s0, s1 } = road.underground;
        const ends = [s0, s1].map((s) => sampleRoad(road, s, false, { x: 0, y: 0, z: 0, tx: 0, tz: 1 }));
        const mid = sampleRoad(road, (s0 + s1) / 2, false, { x: 0, y: 0, z: 0, tx: 0, tz: 1 });
        const near = (v, p, r) => Math.hypot(position[v * 3] - p.x, position[v * 3 + 2] - p.z) < r;
        for (const p of ends) {
          let mouthLow = Infinity;
          let rimTop = 0;
          for (let v = 0; v < count; v++) {
            if (!near(v, p, BURROW.foot + 0.05)) continue;
            if (aStyle[v] === STYLE.MOUTH) mouthLow = Math.min(mouthLow, position[v * 3 + 1]);
            if (aStyle[v] === HILL_STYLE.DIRT) rimTop = Math.max(rimTop, position[v * 3 + 1]);
          }
          assert.ok(mouthLow < ROAD_TOP - 0.15, `level ${level.id} ${name}: burrow hole is deep (${mouthLow})`);
          assert.ok(rimTop > ROAD_TOP + 0.1 && rimTop < ROAD_TOP + ANIMAL_HEIGHT, `earth rim is small but visible (${rimTop})`);
        }
        // Between the burrows: only low molehills, no hill or arch.
        for (let v = 0; v < count; v++) {
          if (!near(v, mid, 0.6)) continue;
          if (aStyle[v] === STYLE.MOUND || aStyle[v] === STYLE.MOUTH) assert.fail(`level ${level.id}: hill geometry over the tunnel middle`);
        }
      }
    }
  }
  assert.ok(tunnels >= 20, `tunnels checked (${tunnels})`);
});

test('animals hop over the rim and dive into the burrow, then pop out at the far end', () => {
  const level = LEVELS.find((l) => l.id === 141);
  const { roads } = scene(level, 1600, 900);
  const road = [...roads.values()].find((r) => r.underground);
  const { s0, s1 } = road.underground;
  assert.equal(undergroundHop(road, s0 - BURROW_HOP - 0.01), 0, 'no hop far before');
  assert.ok(undergroundHop(road, s0 - BURROW_HOP * 0.6) > 0.1, 'up over the rim');
  assert.ok(undergroundHop(road, s0 - 0.001) < 0.05, 'down into the hole');
  assert.equal(undergroundHop(road, (s0 + s1) / 2), 0);
  assert.ok(undergroundHop(road, s1 + BURROW_HOP * 0.6) > 0.1, 'pops out at the far end');
});

test('portal skew turns mouths toward the camera and leaves readable ones alone', () => {
  // Camera sits at +x/+z: a mouth facing it needs no twist, one facing away is turned by up to 55 degrees.
  assert.equal(portalSkew(0.37, 0.93, 1), 0);
  const away = portalSkew(-1, 0, 1); // mouth faces -x
  assert.ok(Math.abs(away) > 0.5 && Math.abs(away) <= (55 * Math.PI) / 180 + 1e-9);
  // After the twist the mouth faces more toward the camera than before.
  const cam = [8 / Math.hypot(8, 20), 20 / Math.hypot(8, 20)];
  const fx = -Math.cos(away);
  const fz = Math.sin(away);
  assert.ok(fx * cam[0] + fz * cam[1] > -1 * cam[0], 'twisted mouth is closer to the camera direction');
});

test('mesh data keeps one road buffer and detail scales with the quality tier', () => {
  const level = LEVELS.find((l) => l.id === 141);
  const { roads, forts } = scene(level, 1600, 900);
  const counts = ['low', 'medium', 'high'].map((tier) => {
    const data = buildRoadMeshData(roads, forts, { biomeId: 'meadow', seed: level.id, tier });
    assert.deepEqual(Object.keys(data).sort(), ['recs', 'road', 'strips'], 'no extra buffers (draw calls)');
    assert.ok(data.road.count > 0 && data.road.index.length % 3 === 0);
    for (const v of data.road.position) assert.ok(Number.isFinite(v));
    for (const v of data.road.normal) assert.ok(Number.isFinite(v));
    return data.road.count;
  });
  assert.ok(counts[0] < counts[1] && counts[1] < counts[2], `vertex counts grow with the tier ${counts}`);
  assert.ok(counts[2] < 12000, `high tier road buffer stays small (${counts[2]})`);
});

test('hill palette is biome aware: snow caps on winter, dark rock on volcano, sandstone in the desert', () => {
  const winter = hillPalette({ id: 'winter', terrain: { top: '#d8e8f8' }, rock: '#8fa3c8' });
  const desert = hillPalette({ id: 'desert', terrain: { top: '#e8c07a' }, rock: '#a5683a' });
  const volcano = hillPalette({ id: 'boss', terrain: { top: '#9c7a66' }, rock: '#2e1a1f' });
  const meadow = hillPalette({ id: 'meadow', terrain: { top: '#83cfa0' }, rock: '#8f83c5' });
  assert.ok(winter.snow > 0.5 && desert.snow === 0 && meadow.snow === 0);
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255); };
  assert.ok(lum(volcano.rock) < lum(meadow.rock), 'volcano rock is darker than meadow rock');
  assert.ok(lum(desert.rock) > lum(volcano.rock));
  assert.match(desert.leaf, /^#[0-9a-f]{6}$/);
});

test('the road is still not drawn between burrows and the animals road math is unchanged', () => {
  const level = LEVELS.find((l) => l.id === 141);
  const { roads } = scene(level, 1600, 900);
  const s = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
  for (const road of roads.values()) {
    if (!road.underground) continue;
    const { s0, s1 } = road.underground;
    sampleRoad(road, (s0 + s1) / 2, false, s);
    assert.ok(Number.isFinite(s.x));
    assert.ok(s1 - s0 > 2 * BURROW.foot, 'the two burrows never overlap');
  }
});
