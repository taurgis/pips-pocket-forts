// Road mesh builder (presentation only, no GPU objects): turns the shared
// RoadCurves into ONE merged indexed ribbon mesh, ONE merged overlay-strip mesh
// and the arrow anchors. Everything is precomputed once per level build.
//
// Why a polyline ribbon instead of the old bent box: the ribbon is offset along
// the true curve normal at every row, so its visible width stays constant on
// steep bends (the old shader shifted the straight ribbon sideways and
// narrowed it). The same rows carry the height profile, so bridges rise and
// tunnels dip with the road itself; bridge embankments (arch fill, rails) and
// tunnel portals are extra rows/boxes in the SAME buffers - no extra draw calls.

import { sampleRoad, hashString } from './road-geometry.js';
import { UNDERGROUND_Y, hiddenSpans } from './road-grade.js';
import {
  ROAD_THIRD_ZONE,
  OVERLAY_THIRD_ZONE,
  OVERLAY_ENDPOINT_INSET,
  ROAD_ENDPOINT_TUCK,
} from '../animals/cadet-spatial.js';

export const ROAD_TOP = 0.315; // matches ROAD_TOP_Y in cadet-spatial.js
const ROAD_THICK = 0.23;
const GROUND_BOTTOM = 0.05; // embankment foot
const STRIP_LIFT = 0.008; // overlay ribbon above the road top (flat, zero thickness)
const HALF = 0.28;
const STRIP_HALF = 0.12;
const ROW_STEP = 0.14;
const STRIP_STEP = 0.2;
const SCAN_STEP = 0.04;
const MIN_INTERVAL = 0.12;
const RAIL_H = 0.11;
const RAIL_U = 0.78;
const ARCH_EDGE = 0.5;
const BIAS_STEP = 0.003; // per-road lift so forks of overlapping roads never z-fight

/** Per-vertex material codes read by the road fragment shader. */
export const STYLE = Object.freeze({
  COBBLE: 0, PLANK: 1, BOARDWALK: 2, STONES: 3, BLOCK: 4, DARK: 5, LANTERN: 6, RAIL: 7, MOUND: 8,
});

function ease(x) {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

/** Growable typed-array vertex writer (build-time only). */
class Writer {
  constructor(layout, vertexCap = 4096, indexCap = 12288) {
    this.layout = layout; // { name: size }
    this.names = Object.keys(layout);
    this.vcap = vertexCap;
    this.arrays = {};
    for (const name of this.names) this.arrays[name] = new Float32Array(vertexCap * layout[name]);
    this.index = new Uint32Array(indexCap);
    this.vcount = 0;
    this.icount = 0;
  }

  vertex(values) {
    if (this.vcount >= this.vcap) {
      this.vcap *= 2;
      for (const name of this.names) {
        const next = new Float32Array(this.vcap * this.layout[name]);
        next.set(this.arrays[name]);
        this.arrays[name] = next;
      }
    }
    const v = this.vcount++;
    for (const name of this.names) {
      const size = this.layout[name];
      const src = values[name];
      const dst = this.arrays[name];
      if (size === 1) dst[v] = src;
      else for (let k = 0; k < size; k++) dst[v * size + k] = src[k];
    }
    return v;
  }

  tri(a, b, c) {
    if (this.icount + 3 > this.index.length) {
      const next = new Uint32Array(this.index.length * 2);
      next.set(this.index);
      this.index = next;
    }
    this.index[this.icount++] = a;
    this.index[this.icount++] = b;
    this.index[this.icount++] = c;
  }

  finish() {
    const out = { index: this.index.slice(0, this.icount), count: this.vcount };
    for (const name of this.names) out[name] = this.arrays[name].slice(0, this.vcount * this.layout[name]);
    return out;
  }
}

// Idle cobblestone grey #b4b1a6 in the linear working space (what Color.set() yields).
const IDLE = [0.4564, 0.4397, 0.3813, 0];

/**
 * Arc-length intervals of `road` that are drawn: inside the end tuck, outside
 * every third fort's zone, above ground and not in a secret-tunnel span.
 */
export function visibleIntervals(road, forts, tuckWanted, zone, scratch) {
  const tuck = Math.min(tuckWanted, 0.48 * road.length);
  const lo = tuck;
  const hi = road.length - tuck;
  const out = [];
  if (hi - lo < MIN_INTERVAL) return out;
  const z2 = zone * zone;
  let open = -1;
  const steps = Math.ceil((hi - lo) / SCAN_STEP);
  for (let k = 0; k <= steps; k++) {
    const s = k === steps ? hi : lo + k * SCAN_STEP;
    sampleRoad(road, s, false, scratch);
    let visible = scratch.y > UNDERGROUND_Y;
    if (visible && road.underground && s > road.underground.s0 && s < road.underground.s1) visible = false;
    if (visible) {
      for (let f = 0; f < forts.length; f++) {
        const fort = forts[f];
        if (fort.id === road.lo || fort.id === road.hi) continue;
        const dx = scratch.x - fort.x;
        const dz = scratch.z - fort.z;
        if (dx * dx + dz * dz < z2) { visible = false; break; }
      }
    }
    if (visible && open < 0) open = s;
    if ((!visible || k === steps) && open >= 0) {
      const end = visible ? s : s - SCAN_STEP;
      if (end - open >= MIN_INTERVAL) out.push([open, end]);
      open = -1;
    }
  }
  return out;
}

/** Surface style of a road at arc-length s (decorative sections + bridges). */
function sectionStyle(sections, s) {
  for (let i = 0; i < sections.length; i++) if (s >= sections[i].s0 && s <= sections[i].s1) return sections[i].style;
  return STYLE.COBBLE;
}

/**
 * Seeded decorative surface sections for a road: boardwalk planks over a
 * stretch of coast/rain roads, stepping stones over meadow/forest/crystal
 * stretches. Never overlaps bridges/tunnels, never touches the fort ends.
 */
export function decorativeSections(road, biomeId, seed) {
  const kinds = DECOR_BY_BIOME[biomeId];
  if (!kinds || road.length < 5.6) return [];
  const h = hashString(`decor|${road.key}|${seed}`);
  if ((h % 100) >= kinds.chance) return [];
  const style = kinds.styles[(h >>> 8) % kinds.styles.length];
  const span = Math.min(road.length - 3.2, 2.2 + ((h >>> 12) % 100) / 100 * 2.6);
  const start = 1.6 + ((h >>> 20) % 100) / 100 * Math.max(0, road.length - 3.2 - span);
  const section = { s0: start, s1: start + span, style };
  for (const f of road.features) if (section.s0 < f.s1 + 0.4 && f.s0 - 0.4 < section.s1) return [];
  if (road.underground) return [];
  return [section];
}

const DECOR_BY_BIOME = {
  coast: { chance: 78, styles: [STYLE.BOARDWALK] },
  rain: { chance: 55, styles: [STYLE.BOARDWALK, STYLE.STONES] },
  sunrise: { chance: 40, styles: [STYLE.BOARDWALK] },
  meadow: { chance: 40, styles: [STYLE.STONES] },
  forest: { chance: 70, styles: [STYLE.STONES, STYLE.BOARDWALK] },
  crystal: { chance: 55, styles: [STYLE.STONES] },
  candy: { chance: 45, styles: [STYLE.STONES] },
  desert: { chance: 30, styles: [STYLE.BOARDWALK] },
};

/** Embankment fill (0 = open arch, 1 = solid) at s for a road's bridge features. */
function bridgeFill(road, s) {
  let fill = 1;
  for (const f of road.features) {
    if (f.type !== 'bridge' || s <= f.s0 || s >= f.s1) continue;
    let open;
    if (s >= f.c0 && s <= f.c1) open = 1;
    else if (s < f.c0) open = 1 - ease((f.c0 - s) / ARCH_EDGE);
    else open = 1 - ease((s - f.c1) / ARCH_EDGE);
    fill = Math.min(fill, 1 - open);
  }
  return fill;
}

function inBridge(road, s) {
  for (const f of road.features) if (f.type === 'bridge' && s > f.s0 && s < f.s1) return true;
  return false;
}

const SAMPLE = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
const vals = { position: [0, 0, 0], normal: [0, 1, 0], aRoad: [0, 0, 0], aStyle: 0, aDyn: IDLE };

/**
 * Cross-section points (u in half-widths, y) of one row; edges link consecutive
 * points. Roads that carry a bridge use the 8-point section (rails + underside)
 * on every row so the topology never changes along the road; plain roads need
 * only walls + top (the underside is never seen).
 */
function rowProfile(top, bot, rail, withBridge, out) {
  if (withBridge) {
    out[0] = [-1, bot]; out[1] = [-1, top + rail]; out[2] = [-RAIL_U, top + rail]; out[3] = [-RAIL_U, top];
    out[4] = [RAIL_U, top]; out[5] = [RAIL_U, top + rail]; out[6] = [1, top + rail]; out[7] = [1, bot];
    out.length = 8;
    return 8;
  }
  out[0] = [-1, bot]; out[1] = [-1, top]; out[2] = [1, top]; out[3] = [1, bot];
  out.length = 4;
  return 3;
}

const BRIDGE_EDGE_STYLE = [STYLE.BLOCK, STYLE.RAIL, STYLE.RAIL, STYLE.PLANK, STYLE.RAIL, STYLE.RAIL, STYLE.BLOCK, STYLE.BLOCK];

/**
 * Emit the ribbon rows for [sa, sb] of one road. `info` carries the road's
 * decorative sections and z-fight bias.
 */
function emitRibbon(w, road, sa, sb, info) {
  const rows = Math.max(2, Math.ceil((sb - sa) / ROW_STEP) + 1);
  const profile = [];
  let prev = null;
  for (let k = 0; k < rows; k++) {
    const s = sa + ((sb - sa) * k) / (rows - 1);
    sampleRoad(road, s, false, SAMPLE);
    const bridge = inBridge(road, s);
    const top = ROAD_TOP + SAMPLE.y + info.bias;
    const rail = bridge ? RAIL_H * ease(SAMPLE.y / 0.22) : 0;
    const bot = bridge ? top - ROAD_THICK + (GROUND_BOTTOM - (top - ROAD_THICK)) * bridgeFill(road, s) : top - ROAD_THICK;
    const edges = rowProfile(top, bot, rail, info.hasBridge, profile);
    const row = {
      s, x: SAMPLE.x, z: SAMPLE.z, rx: SAMPLE.tz, rz: -SAMPLE.tx, bridge,
      style: bridge ? STYLE.PLANK : sectionStyle(info.sections, s), t: s / road.length, edges, pts: profile.map((p) => p.slice()),
    };
    if (prev) emitRowPair(w, prev, row);
    prev = row;
  }
}

function emitRowPair(w, r0, r1) {
  const n = r0.pts.length;
  for (let e = 0; e < r0.edges; e++) {
    const a = r0.pts[e];
    const b = r0.pts[(e + 1) % n];
    const c = r1.pts[e];
    const d = r1.pts[(e + 1) % n];
    // Outward edge normal in the (u, y) section plane: n = (-dv, du).
    let du = (b[0] - a[0]) * HALF;
    let dv = b[1] - a[1];
    if (Math.abs(du) + Math.abs(dv) < 1e-6) { du = 1; dv = 0; }
    const len = Math.hypot(du, dv);
    const nu = -dv / len;
    const nv = du / len;
    const bridgeRow = r0.bridge || r1.bridge;
    const style = bridgeRow ? BRIDGE_EDGE_STYLE[e] : r1.style;
    const quad = [];
    for (const [row, p, q] of [[r0, a, b], [r1, c, d]]) {
      for (const pt of [p, q]) {
        vals.position[0] = row.x + row.rx * pt[0] * HALF;
        vals.position[1] = pt[1];
        vals.position[2] = row.z + row.rz * pt[0] * HALF;
        vals.normal[0] = nu * row.rx;
        vals.normal[1] = nv;
        vals.normal[2] = nu * row.rz;
        vals.aRoad[0] = pt[0] * HALF;
        vals.aRoad[1] = row.s;
        vals.aRoad[2] = row.t;
        vals.aStyle = style;
        quad.push(w.vertex(vals));
      }
    }
    // quad = [r0.p, r0.q, r1.p, r1.q]; with forward = row direction and edge direction p->q
    // the outward winding is (A, C, B), (B, C, D) (forward x edge = outward normal).
    w.tri(quad[0], quad[2], quad[1]);
    w.tri(quad[1], quad[2], quad[3]);
  }
}

/** Axis-aligned (yawed) stone box with 5 visible faces, appended to the road writer. */
function emitBox(w, center, yaw, half, style) {
  const [cx, cy, cz] = center;
  const [hx, hy, hz] = half;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  // Local axes: right (cos, -sin), forward (sin, cos) in x/z.
  const faces = [
    { n: [0, 1, 0], c: [[-hx, hy, -hz], [hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz]] }, // top
    { n: [0, 0, 1], c: [[-hx, -hy, hz], [hx, -hy, hz], [-hx, hy, hz], [hx, hy, hz]] }, // front (+z local)
    { n: [0, 0, -1], c: [[hx, -hy, -hz], [-hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz]] },
    { n: [1, 0, 0], c: [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, hz], [hx, hy, -hz]] },
    { n: [-1, 0, 0], c: [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, -hz], [-hx, hy, hz]] },
  ];
  for (const face of faces) {
    const ids = [];
    // Flip winding when the authored corner order faces inward.
    const [c0, c1, c2] = face.c;
    const e1 = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]];
    const e2 = [c2[0] - c0[0], c2[1] - c0[1], c2[2] - c0[2]];
    const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const flip = cross[0] * face.n[0] + cross[1] * face.n[1] + cross[2] * face.n[2] < 0;
    for (const [lx, ly, lz] of face.c) {
      vals.position[0] = cx + lx * cos + lz * sin;
      vals.position[1] = cy + ly;
      vals.position[2] = cz - lx * sin + lz * cos;
      vals.normal[0] = face.n[0] * cos + face.n[2] * sin;
      vals.normal[1] = face.n[1];
      vals.normal[2] = -face.n[0] * sin + face.n[2] * cos;
      vals.aRoad[0] = lx;
      vals.aRoad[1] = lz + ly;
      vals.aRoad[2] = 0;
      vals.aStyle = style;
      ids.push(w.vertex(vals));
    }
    if (flip) {
      w.tri(ids[0], ids[2], ids[1]);
      w.tri(ids[1], ids[2], ids[3]);
    } else {
      w.tri(ids[0], ids[1], ids[2]);
      w.tri(ids[1], ids[3], ids[2]);
    }
  }
}

/**
 * Stone portal (arch block, dark opening, lantern) at arc-length s. `dir` is +1
 * where the road enters the ground (the opening faces back along the road) and
 * -1 where it emerges. The gate stands against the front face of a hill
 * (emitHill), so the dark mouth reads as a tunnel into the mound.
 */
function emitPortal(w, road, s, dir) {
  sampleRoad(road, s, false, SAMPLE);
  const fx = -SAMPLE.tx * dir; // direction the opening faces (toward open air)
  const fz = -SAMPLE.tz * dir;
  const yaw = Math.atan2(fx, fz);
  const px = SAMPLE.x;
  const pz = SAMPLE.z;
  const base = 0.1;
  const k = PORTAL_SCALE;
  const rx = -fz; // right of the facing direction (x/z)
  const rz = fx;
  // Gate: two stone pillars, a lintel and a recessed dark mouth between them.
  for (const side of [-1, 1]) {
    emitBox(w, [px - fx * 0.2 * k + rx * side * 0.37 * k, base + 0.34 * k, pz - fz * 0.2 * k + rz * side * 0.37 * k], yaw, [0.15 * k, 0.34 * k, 0.26 * k], STYLE.BLOCK);
    emitBox(w, [px - fx * 0.2 * k + rx * side * 0.37 * k, base + 0.74 * k, pz - fz * 0.2 * k + rz * side * 0.37 * k], yaw, [0.1 * k, 0.06 * k, 0.1 * k], STYLE.LANTERN);
  }
  emitBox(w, [px - fx * 0.2 * k, base + 0.76 * k, pz - fz * 0.2 * k], yaw, [0.52 * k, 0.1 * k, 0.28 * k], STYLE.BLOCK);
  emitBox(w, [px - fx * 0.2 * k, base + 0.33 * k, pz - fz * 0.3 * k], yaw, [0.23 * k, 0.33 * k, 0.04 * k], STYLE.DARK);
}

/** Portal gates are a touch bigger than a fort door so the dark mouth reads from the default camera. */
const PORTAL_SCALE = 1.3;
const HILL_BASE = 0.07; // buried foot of the hill (the grass top is 0.13)
const HILL_COLS = 9;
const HILL_ROW = 0.14;
const HILL_HALF = 1.0;
/** The gate stands this far in front of the hill face (its pillars are embedded in the face). */
const GATE_INSET = 0.2;

/** Hill half-width at (x,z): never swallows another road or a third fort. */
function hillWidth(road, others, forts, x, z, want) {
  let w = want;
  for (const o of others) {
    if (o === road) continue;
    for (let i = 0; i <= o.n; i++) {
      const d = Math.hypot(o.px[i] - x, o.pz[i] - z);
      if (d - 0.38 < w) w = Math.max(0.58, d - 0.38);
    }
  }
  for (const f of forts) {
    if (f.id === road.lo || f.id === road.hi) continue;
    const d = Math.hypot(f.x - x, f.z - z);
    if (d - 1.15 < w) w = Math.max(0.58, d - 1.15);
  }
  return w;
}

/** Push one hill vertex (position + analytic section normal). */
function hillVertex(w, x, y, z, nx, ny, nz, s, u) {
  vals.position[0] = x; vals.position[1] = y; vals.position[2] = z;
  vals.normal[0] = nx; vals.normal[1] = ny; vals.normal[2] = nz;
  vals.aRoad[0] = u * HALF; vals.aRoad[1] = s; vals.aRoad[2] = 0;
  vals.aStyle = STYLE.MOUND;
  return w.vertex(vals);
}

/**
 * A soft grassy hill swept along road [s0, s1]: rounded cross-section, gently
 * taller in the middle of long spans, flat vertical faces at the ends (where the
 * portal gates stand). `capStart` / `capEnd` close those faces.
 */
function emitHill(w, road, s0, s1, shape, others, forts) {
  if (s1 - s0 < 0.2) return;
  const rows = Math.max(2, Math.ceil((s1 - s0) / HILL_ROW) + 1);
  const grid = [];
  for (let k = 0; k < rows; k++) {
    const t = k / (rows - 1);
    const s = s0 + (s1 - s0) * t;
    sampleRoad(road, s, false, SAMPLE);
    const rx = SAMPLE.tz;
    const rz = -SAMPLE.tx;
    const half = hillWidth(road, others, forts, SAMPLE.x, SAMPLE.z, shape.half);
    const h = shape.height * (1 + shape.swell * Math.sin(Math.PI * t));
    const row = [];
    for (let c = 0; c < HILL_COLS; c++) {
      const u = -1 + (2 * c) / (HILL_COLS - 1);
      const q = Math.max(0, 1 - u * u);
      const y = HILL_BASE + h * Math.pow(q, 0.62);
      // d(height)/d(lateral) -> outward normal in the section plane.
      const slope = q > 1e-4 ? (h * 0.62 * Math.pow(q, -0.38) * -2 * u) / half : (u < 0 ? 1 : -1) * 40;
      const nl = Math.hypot(slope, 1);
      const nu = -slope / nl;
      row.push(hillVertex(w, SAMPLE.x + rx * u * half, y, SAMPLE.z + rz * u * half, nu * rx, 1 / nl, nu * rz, s, u));
    }
    grid.push({ row, x: SAMPLE.x, z: SAMPLE.z, tx: SAMPLE.tx, tz: SAMPLE.tz, s });
  }
  for (let k = 0; k < rows - 1; k++) {
    for (let c = 0; c < HILL_COLS - 1; c++) {
      const a = grid[k].row[c];
      const b = grid[k].row[c + 1];
      const d = grid[k + 1].row[c];
      const e = grid[k + 1].row[c + 1];
      w.tri(a, d, b);
      w.tri(b, d, e);
    }
  }
  const cap = (g, facing) => {
    // Fan from a centre vertex low in the section, normal = facing direction (x/z).
    const nx = g.tx * facing;
    const nz = g.tz * facing;
    const first = g.row[0];
    const centre = hillVertex(w, w.arrays.position[first * 3] * 0.5 + w.arrays.position[g.row[HILL_COLS - 1] * 3] * 0.5, HILL_BASE, w.arrays.position[first * 3 + 2] * 0.5 + w.arrays.position[g.row[HILL_COLS - 1] * 3 + 2] * 0.5, nx, 0, nz, g.s, 0);
    const ids = g.row.map((v) => {
      const o = v * 3;
      return hillVertex(w, w.arrays.position[o], w.arrays.position[o + 1], w.arrays.position[o + 2], nx, 0, nz, g.s, 0);
    });
    for (let c = 0; c < HILL_COLS - 1; c++) {
      const tri = [centre, ids[c], ids[c + 1]];
      const p = (i) => [w.arrays.position[i * 3], w.arrays.position[i * 3 + 1], w.arrays.position[i * 3 + 2]];
      const p0 = p(tri[0]); const p1 = p(tri[1]); const p2 = p(tri[2]);
      const cx = (p1[1] - p0[1]) * (p2[2] - p0[2]) - (p1[2] - p0[2]) * (p2[1] - p0[1]);
      const cz = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
      if (cx * nx + cz * nz >= 0) w.tri(tri[0], tri[1], tri[2]); else w.tri(tri[0], tri[2], tri[1]);
    }
  };
  if (shape.capStart) cap(grid[0], -1);
  if (shape.capEnd) cap(grid[rows - 1], 1);
}

/** Hills for every hidden span of a road: one long hill per secret tunnel, short buttresses for dips. */
function emitHills(w, road, spans, others, forts) {
  for (const span of spans) {
    const len = span.s1 - span.s0;
    if (span.kind === 'link') {
      emitHill(w, road, span.s0 + GATE_INSET, span.s1 - GATE_INSET, { half: HILL_HALF, height: 1.0, swell: len > 2.2 ? 0.3 : 0.08, capStart: true, capEnd: true }, others, forts);
    } else {
      // The road above crosses mid-span: only short mounds against each gate.
      const l = Math.max(0.25, Math.min(0.7, (len - 0.95) / 2));
      const shape = { half: 0.8, height: 0.7, swell: 0, capStart: true, capEnd: true };
      emitHill(w, road, span.s0 + GATE_INSET, span.s0 + GATE_INSET + l, shape, others, forts);
      emitHill(w, road, span.s1 - GATE_INSET - l, span.s1 - GATE_INSET, shape, others, forts);
    }
  }
}

/**
 * Build all road geometry.
 *   roads    Map(key -> RoadCurve)
 *   forts    [{ id, x, z }]
 *   options  { biomeId, seed }
 * Returns { road, strips, recs } where recs[i] = { key, road, vStart, vCount, fwd: {start,count}, rev: {start,count} }.
 */
export function buildRoadMeshData(roads, forts, options = {}) {
  const roadWriter = new Writer({ position: 3, normal: 3, aRoad: 3, aStyle: 1, aDyn: 4 });
  const stripWriter = new Writer({ position: 3, aStrip: 2, aDyn: 4 }, 1024, 3072);
  const list = [...roads.values()].sort((p, q) => (p.key < q.key ? -1 : 1));
  const recs = [];
  const scratch = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
  list.forEach((road, rank) => {
    const info = {
      bias: (rank % 3) * BIAS_STEP,
      hasBridge: road.features.some((f) => f.type === 'bridge'),
      sections: decorativeSections(road, options.biomeId, options.seed || 0),
    };
    const rec = { key: road.key, lo: road.lo, hi: road.hi, road, vStart: roadWriter.vcount, vCount: 0, fwd: null, rev: null, bias: info.bias };
    vals.aDyn = IDLE;
    for (const [sa, sb] of visibleIntervals(road, forts, ROAD_ENDPOINT_TUCK, ROAD_THIRD_ZONE, scratch)) emitRibbon(roadWriter, road, sa, sb, info);
    const spans = hiddenSpans(road);
    for (const span of spans) {
      emitPortal(roadWriter, road, span.s0, 1);
      emitPortal(roadWriter, road, span.s1, -1);
    }
    emitHills(roadWriter, road, spans, list, forts);
    rec.vCount = roadWriter.vcount - rec.vStart;
    const overlay = visibleIntervals(road, forts, OVERLAY_ENDPOINT_INSET, OVERLAY_THIRD_ZONE, scratch);
    rec.fwd = emitStrip(stripWriter, road, overlay, info.bias, false);
    rec.rev = emitStrip(stripWriter, road, overlay, info.bias, true);
    recs.push(rec);
  });
  return { road: roadWriter.finish(), strips: stripWriter.finish(), recs };
}

/** Overlay ribbon (flat, top-only) for one stream direction; `reverse` flips the chevron flow. */
function emitStrip(w, road, intervals, bias, reverse) {
  const start = w.vcount;
  for (const [sa, sb] of intervals) {
    const rows = Math.max(2, Math.ceil((sb - sa) / STRIP_STEP) + 1);
    let prev = null;
    for (let k = 0; k < rows; k++) {
      const s = sa + ((sb - sa) * k) / (rows - 1);
      sampleRoad(road, s, false, SAMPLE);
      const y = ROAD_TOP + SAMPLE.y + bias + STRIP_LIFT;
      const rx = SAMPLE.tz;
      const rz = -SAMPLE.tx;
      const along = reverse ? road.length - s : s;
      const ids = [];
      for (const u of [-1, 1]) {
        ids.push(w.vertex({
          position: [SAMPLE.x + rx * u * STRIP_HALF, y, SAMPLE.z + rz * u * STRIP_HALF],
          aStrip: [u, along],
          aDyn: [1, 1, 1, 0],
        }));
      }
      if (prev) {
        w.tri(prev[0], ids[0], prev[1]);
        w.tri(prev[1], ids[0], ids[1]);
      }
      prev = ids;
    }
  }
  return { start, count: w.vcount - start };
}
