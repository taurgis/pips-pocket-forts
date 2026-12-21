import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Procedural modelling kit for animal v2 (animal-models.js).
 *
 * Everything here is plain three.js geometry — no textures, no glTF. Shapes are
 * deformed spheres / lathes / swept tubes with SMOOTH normals (vertices merged
 * before computeVertexNormals), then "painted" with per-vertex colour:
 * a height + normal gradient (cheap ambient-occlusion look: dark underbellies,
 * light tops) plus optional masks for cream chests, blush cheeks, dark socks,
 * white tail tips... so no extra geometry or texture is needed for markings.
 *
 * Quality tiers only change tessellation (see detailFor): every tier shares the
 * same silhouette extents, so the clearance envelope is tier independent.
 *
 * All sizes are in rig DESIGN units (pre CADET_SCALE), character faces +Z.
 */

/** Tier name -> level index (0 low, 1 medium, 2 high). */
const TIER_LEVEL = Object.freeze({ low: 0, medium: 1, high: 2 });

/**
 * Tessellation table for one quality tier. `pick(a, b, c)` selects by tier;
 * the named presets cover the recurring primitive sizes.
 * @param {string} tier 'low' | 'medium' | 'high'
 */
export function detailFor(tier) {
  const level = TIER_LEVEL[tier];
  if (level === undefined) throw new Error(`animal-geo: unknown quality tier "${tier}"`);
  const pick = (a, b, c) => [a, b, c][level];
  return {
    tier,
    level,
    pick,
    big: pick([8, 5], [11, 7], [16, 10]), // torso / head blobs
    mid: pick([5, 3], [7, 4], [10, 6]), // muzzle, ears, wings
    small: pick([5, 3], [6, 4], [8, 5]), // feet, cheeks, nose
    tiny: pick([4, 3], [5, 3], [6, 4]), // eyes, highlights
    radial: pick(4, 5, 6), // limbs / cones
    tubeRing: pick(5, 6, 8), // tail cross-section
    tubeSteps: pick(5, 8, 12), // tail length steps
  };
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Smooth 0..1 ramp between edge0 and edge1 (either order). */
export function ramp(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-9));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Smooth normals + painting
// ---------------------------------------------------------------------------

/** Merge coincident vertices and recompute smooth normals (drops uv/normal). */
function smooth(geometry) {
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  for (const name of Object.keys(geometry.attributes)) {
    if (name !== 'position') geometry.deleteAttribute(name);
  }
  const merged = mergeVertices(geometry, 1e-4);
  merged.computeVertexNormals();
  if (merged !== geometry) geometry.dispose();
  return merged;
}

const _a = new THREE.Color();
const _b = new THREE.Color();

/**
 * Paint a smoothed geometry.
 * @param {THREE.BufferGeometry} g indexed geometry with position + normal
 * @param {string|Function|{dark:string, light:string, masks?:Array, gradient?:number}} spec
 *   - string: solid colour
 *   - function (x,y,z,nx,ny,nz,out): writes out (THREE.Color)
 *   - object: fur shading. Colour = lerp(dark, light, t) where t blends height
 *     (bottom dark) and normal-up (undersides dark), then each mask
 *     { color, w(x,y,z,nx,ny,nz) -> 0..1 } is lerped on top.
 */
function paint(g, spec) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const count = pos.count;
  const array = new Float32Array(count * 3);
  let fn;
  if (typeof spec === 'string') {
    _a.set(spec);
    fn = (x, y, z, nx, ny, nz, out) => out.copy(_a);
  } else if (typeof spec === 'function') {
    fn = spec;
  } else {
    g.computeBoundingBox();
    const minY = g.boundingBox.min.y;
    const span = Math.max(1e-5, g.boundingBox.max.y - minY);
    const dark = new THREE.Color(spec.dark);
    const light = new THREE.Color(spec.light);
    const gradient = spec.gradient ?? 0.55;
    const masks = (spec.masks || []).map((m) => ({ color: new THREE.Color(m.color), w: m.w }));
    fn = (x, y, z, nx, ny, nz, out) => {
      const t = clamp01(gradient * ((y - minY) / span) + (1 - gradient) * (ny * 0.5 + 0.5));
      out.copy(dark).lerp(light, t);
      for (const m of masks) {
        const w = m.w(x, y, z, nx, ny, nz);
        if (w > 0) out.lerp(m.color, w > 1 ? 1 : w);
      }
    };
  }
  for (let i = 0; i < count; i++) {
    fn(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i), _b);
    array[i * 3] = _b.r; array[i * 3 + 1] = _b.g; array[i * 3 + 2] = _b.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(array, 3));
  return g;
}

const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
function place(g, c, rot) {
  if (rot) g.applyMatrix4(_m.makeRotationFromEuler(_e.set(rot[0], rot[1], rot[2])));
  if (c) g.translate(c[0], c[1], c[2]);
  return g;
}

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/**
 * Deformable ellipsoid. `shape(v, u)` may bend the scaled point v given the
 * unit-sphere point u (u.y = -1 bottom .. +1 top, u.z = +1 front).
 * Order: unit sphere -> radii -> shape -> rotate -> translate -> smooth -> paint.
 */
export function blob({ c = [0, 0, 0], r, seg, shape = null, rot = null }, color) {
  const g = new THREE.SphereGeometry(1, seg[0], seg[1]);
  const pos = g.attributes.position;
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    u.fromBufferAttribute(pos, i);
    v.set(u.x * r[0], u.y * r[1], u.z * r[2]);
    if (shape) shape(v, u);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  place(g, c, rot);
  return paint(smooth(g), color);
}

/**
 * Tapered limb along Y from yTop (hidden/open or round) down to yBot with a
 * rounded bottom, built as a lathe so legs join smoothly at knees.
 */
export function limb({ x = 0, z = 0, yTop, yBot, rTop, rBot, radial, round = 1, roundTop = false }, color) {
  const pts = [];
  // bottom cap (from the very bottom up)
  if (round > 0) {
    pts.push(new THREE.Vector2(0.0005, yBot));
    for (let i = 1; i <= round; i++) {
      const a = (i / round) * (Math.PI / 2);
      pts.push(new THREE.Vector2(rBot * Math.sin(a), yBot + rBot * (1 - Math.cos(a))));
    }
  } else {
    pts.push(new THREE.Vector2(rBot, yBot)); // open tube (low tier)
  }
  pts.push(new THREE.Vector2(rTop, yTop));
  if (roundTop && round > 0) {
    for (let i = 1; i <= round; i++) {
      const a = (i / round) * (Math.PI / 2);
      pts.push(new THREE.Vector2(rTop * Math.cos(a), yTop + rTop * Math.sin(a)));
    }
  }
  const g = new THREE.LatheGeometry(pts, radial);
  g.translate(x, 0, z);
  return paint(smooth(g), color);
}

/**
 * Swept tube along a Catmull-Rom path with per-t radius and colour (tails,
 * spines, bushy tips). The first ring is capped (hidden inside the body) and
 * the last ring is closed to a point.
 * @param {{path:number[][], steps:number, ring:number, radius:(t:number)=>number,
 *   color:(t:number, theta:number, out:THREE.Color)=>void, wobble?:(t:number,theta:number)=>number}} o
 */
export function tube({ path, steps, ring: sides, radius, color, wobble = null }) {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const frames = curve.computeFrenetFrames(steps, false);
  const positions = [];
  const colors = [];
  const index = [];
  const p = new THREE.Vector3();
  const out = new THREE.Color();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    curve.getPoint(t, p);
    const n = frames.normals[i];
    const b = frames.binormals[i];
    for (let j = 0; j < sides; j++) {
      const th = (j / sides) * Math.PI * 2;
      const rr = radius(t) * (wobble ? 1 + wobble(t, th) : 1);
      positions.push(
        p.x + (n.x * Math.cos(th) + b.x * Math.sin(th)) * rr,
        p.y + (n.y * Math.cos(th) + b.y * Math.sin(th)) * rr,
        p.z + (n.z * Math.cos(th) + b.z * Math.sin(th)) * rr,
      );
      color(t, th, out);
      colors.push(out.r, out.g, out.b);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const b2 = i * sides + ((j + 1) % sides);
      const c2 = (i + 1) * sides + j;
      const d = (i + 1) * sides + ((j + 1) % sides);
      index.push(a, b2, c2, b2, d, c2); // counter-clockwise seen from outside
    }
  }
  // closing fans: start cap and tip, both facing away from the tube
  const startCenter = positions.length / 3;
  curve.getPoint(0, p);
  positions.push(p.x, p.y, p.z);
  color(0, 0, out); colors.push(out.r, out.g, out.b);
  for (let j = 0; j < sides; j++) index.push(startCenter, (j + 1) % sides, j);
  const tipCenter = positions.length / 3;
  curve.getPoint(1, p);
  positions.push(p.x, p.y, p.z);
  color(1, 0, out); colors.push(out.r, out.g, out.b);
  const last = steps * sides;
  for (let j = 0; j < sides; j++) index.push(tipCenter, last + j, last + ((j + 1) % sides));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Cone/spike along +Y from base centre (origin) rotated to `dir`, placed at `at`. */
export function spike({ at, dir, length, radius, radial, base, tip }) {
  const g = new THREE.ConeGeometry(radius, length, radial, 1, true);
  g.translate(0, length / 2, 0);
  const sm = smooth(g);
  paint(sm, { dark: base, light: tip, gradient: 1 });
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize());
  sm.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), q, new THREE.Vector3(1, 1, 1)));
  return sm;
}

/** Smooth ring (collar/scarf/headband) built from a torus. */
export function ring({ c, radius, tube: thickness, rot = null, seg, color, squash = null }) {
  const g = new THREE.TorusGeometry(radius, thickness, seg[0], seg[1]);
  if (squash) g.scale(squash[0], squash[1], squash[2]);
  place(g, c, rot);
  return paint(smooth(g), color);
}

/** z on an ellipsoid surface at (x, y) — handy for glueing eyes to heads. */
export function surfaceZ({ c, r }, x, y, inset = 0) {
  const k = 1 - ((x - c[0]) / r[0]) ** 2 - ((y - c[1]) / r[1]) ** 2;
  return c[2] + r[2] * Math.sqrt(Math.max(0, k)) - inset;
}
