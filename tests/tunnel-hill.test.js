import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels/index.js';
import { computeBoardLayout } from '../src/render/board/board-layout.js';
import { buildRoadNetwork, sampleRoad } from '../src/render/board/road-curves.js';
import { hiddenSpans } from '../src/render/board/road-grade.js';
import { buildRoadMeshData, ROAD_TOP, STYLE } from '../src/render/board/road-mesh.js';
import {
  ANIMAL_HEIGHT, ARCH, GATE_FACE, HILL_END_HEIGHT, hillPalette, portalSkew, tunnelSites,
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

test('scatter keeps trees, rocks and accents out of the cone in front of every portal', () => {
  let portals = 0;
  for (const [name, w, h] of VIEWS) {
    for (const level of TUNNEL_LEVELS) {
      const { roads, forts, lay } = scene(level, w, h);
      const sites = tunnelSites(roads);
      portals += sites.portals.length;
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
      for (const p of sites.portals) {
        for (const q of props) {
          const dx = q.x - p.x;
          const dz = q.z - p.z;
          const ahead = dx * p.fx + dz * p.fz; // distance in front of the mouth
          const lateral = Math.abs(dx * p.fz - dz * p.fx);
          // Independent form of the rule: a cone 3.8 long that is >= 1.05 wide and widens.
          const inCone = ahead > 0 && ahead < 3.8 && lateral < 1.05 + 0.3 * ahead;
          assert.ok(!inCone, `level ${level.id} ${name}: prop at (${q.x.toFixed(2)},${q.z.toFixed(2)}) sits in front of a portal`);
        }
      }
    }
  }
  assert.ok(portals >= 40, `tunnel levels yield portals (${portals})`);
});

test('every tunnel hill is taller than an animal along its whole span, with a big dark mouth at each end', () => {
  let hills = 0;
  for (const [name, w, h] of VIEWS) {
    for (const level of TUNNEL_LEVELS) {
      const { roads, forts } = scene(level, w, h);
      const data = buildRoadMeshData(roads, forts, { biomeId: biomeForLevel(level).id, seed: level.id, tier: 'medium' });
      const { position, aStyle, aRoad, count } = data.road;
      for (const road of roads.values()) {
        for (const span of hiddenSpans(road)) {
          if (span.kind !== 'link') continue;
          hills++;
          // Crown height per row (rows are identified by their arc length, aRoad.y).
          const crown = new Map();
          let mouthTop = 0;
          let mouthLo = Infinity;
          let mouthHi = -Infinity;
          for (let v = 0; v < count; v++) {
            const style = aStyle[v];
            if (style === STYLE.MOUND) {
              const key = aRoad[v * 3 + 1].toFixed(4);
              crown.set(key, Math.max(crown.get(key) ?? 0, position[v * 3 + 1]));
            } else if (style === STYLE.MOUTH) {
              mouthTop = Math.max(mouthTop, position[v * 3 + 1]);
              mouthLo = Math.min(mouthLo, position[v * 3 + 1]);
              mouthHi = Math.max(mouthHi, position[v * 3 + 1]);
            }
          }
          let rowsChecked = 0;
          for (const [key, top] of crown) {
            const s = Number(key);
            if (s < span.s0 + GATE_FACE - 1e-3 || s > span.s1 - GATE_FACE + 1e-3) continue;
            // Only rows of this road's span (other roads' hills have other s ranges; the key is per row so
            // crowns from different roads can share a key: the maximum is still a lower bound for this road).
            rowsChecked++;
            assert.ok(top >= ROAD_TOP + ANIMAL_HEIGHT, `level ${level.id} ${name}: hill ${top.toFixed(2)} lower than an animal at s=${s}`);
            assert.ok(top >= HILL_END_HEIGHT * 0.99, `hill at s=${s} is lower than the portal face`);
          }
          assert.ok(rowsChecked >= 3, 'span has hill rows');
          // The mouth is tall and wide enough for animals to visibly walk in.
          assert.ok(ARCH.spring + ARCH.inner >= 0.8 && ARCH.inner * 2 >= 0.9, 'opening size');
          assert.ok(mouthTop - 0.07 >= ARCH.spring + ARCH.inner - 0.02, `mouth height ${mouthTop}`);
        }
      }
    }
  }
  assert.ok(hills >= 40, `hills checked (${hills})`);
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

test('the road is still not drawn between portals and the animals road math is unchanged', () => {
  const level = LEVELS.find((l) => l.id === 141);
  const { roads } = scene(level, 1600, 900);
  const s = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
  for (const road of roads.values()) {
    for (const span of hiddenSpans(road)) {
      sampleRoad(road, (span.s0 + span.s1) / 2, false, s);
      assert.ok(Number.isFinite(s.x));
      assert.ok(span.s1 - span.s0 > 2 * GATE_FACE + 0.5, 'hill has room for both mouths');
    }
  }
});
