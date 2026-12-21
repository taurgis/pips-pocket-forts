// Balloon Treehouse markers: the "this fort can FLY" look.
//
// A balloon fort keeps its normal animal habitat (FortBatch) and gets a small,
// readable add-on that is the same on every island:
//   * a big striped hot-air balloon floating beside the fort, tethered with two
//     ropes to mooring posts on the fort platform (wicker basket underneath),
//   * a tall mast with a red/white windsock on the opposite side.
// Owner colour lives in the balloon's alternating gores (cream gores stay
// cream), so the marker reads as neutral sand-coloured stripes or as the owner's
// colour. Toon materials (global toon lighting) + thin ink outline hulls on the
// tiers that have outlines.
//
// Cost: three InstancedMesh (ground kit, balloon cream parts, balloon owner
// gores) shared by every balloon fort of the level, plus one outline hull each on
// medium/high. The balloon bobs by rewriting two instance matrices per fort per
// frame (no allocations); the ground kit is static.

import * as THREE from 'three';
import { createOutlineHull, createOutlineMaterial } from '../materials.js';
import { ownerInfo } from '../palette.js';

/** Mooring posts on the platform rim (fort-local x/z). */
const POSTS = [[0.52, -0.74], [0.9, -0.34]];
const CREAM = new THREE.Color('#fff1d2');
const ROPE = new THREE.Color('#6b4e31');
const WOOD = new THREE.Color('#b57b47');
const WOOD_DARK = new THREE.Color('#7a4d29');
const SOCK_RED = new THREE.Color('#ff6f61');
const SOCK_WHITE = new THREE.Color('#fff8ea');
const NEUTRAL_STRIPE = '#f0b24f';

/** Balloon centre relative to the fort, and its size. */
const BALLOON_LAYOUT = Object.freeze({
  cx: 1.0, cy: 2.75, cz: -0.8, radius: 0.72, gores: 8,
});
const NECK_Y = BALLOON_LAYOUT.cy + BALLOON_LAYOUT.radius * 1.18 * Math.cos(Math.PI * 0.94);
const BASKET_Y = NECK_Y - 0.62;

const SHADOW_Y_OFFSET = 0.015;
const SHADOW_BASE_DIAMETER = BALLOON_LAYOUT.radius * 2.2;

function createShadowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uInk: { value: new THREE.Color('#173f45') } },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uInk;
      varying vec2 vUv;
      void main() {
        float d = length( vUv - 0.5 ) * 2.0;
        float a = ( 1.0 - smoothstep( 0.25, 1.0, d ) ) * 0.28;
        gl_FragColor = vec4( uInk, a );
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

class Geo {
  constructor() { this.pos = []; this.nrm = []; this.col = []; this.idx = []; }

  vert(p, n, c) {
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0] / l, n[1] / l, n[2] / l);
    this.col.push(c.r, c.g, c.b);
    return this.pos.length / 3 - 1;
  }

  tri(a, b, c) { this.idx.push(a, b, c); }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingBox();
    return g;
  }
}

/** Smooth-shaded tapered tube from a to b (radial normals, no caps unless `cap`). */
function tube(geo, a, b, r0, r1, seg, color, cap = false) {
  const ax = b[0] - a[0]; const ay = b[1] - a[1]; const az = b[2] - a[2];
  const len = Math.hypot(ax, ay, az) || 1;
  const dx = ax / len; const dy = ay / len; const dz = az / len;
  // Any vector not parallel to the axis -> orthonormal frame.
  const hx = Math.abs(dy) > 0.9 ? 1 : 0; const hy = hx ? 0 : 1;
  let ux = dy * 0 - dz * hy; let uy = dz * hx - dx * 0; let uz = dx * hy - dy * hx;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = dy * uz - dz * uy; const vy = dz * ux - dx * uz; const vz = dx * uy - dy * ux;
  const ring = (p, r) => {
    const ids = [];
    for (let k = 0; k < seg; k++) {
      const t = (k / seg) * Math.PI * 2;
      const c = Math.cos(t); const s = Math.sin(t);
      const nx = ux * c + vx * s; const ny = uy * c + vy * s; const nz = uz * c + vz * s;
      ids.push(geo.vert([p[0] + nx * r, p[1] + ny * r, p[2] + nz * r], [nx, ny, nz], color));
    }
    return ids;
  };
  const r0ids = ring(a, r0);
  const r1ids = ring(b, r1);
  for (let k = 0; k < seg; k++) {
    const n = (k + 1) % seg;
    geo.tri(r0ids[k], r0ids[n], r1ids[k]);
    geo.tri(r0ids[n], r1ids[n], r1ids[k]);
  }
  if (cap) {
    for (const [p, ids, sign] of [[a, r0ids, -1], [b, r1ids, 1]]) {
      const centre = geo.vert(p, [dx * sign, dy * sign, dz * sign], color);
      const rim = ids.map((id) => geo.vert([geo.pos[id * 3], geo.pos[id * 3 + 1], geo.pos[id * 3 + 2]], [dx * sign, dy * sign, dz * sign], color));
      for (let k = 0; k < seg; k++) {
        const n = (k + 1) % seg;
        if (sign > 0) geo.tri(centre, rim[k], rim[n]); else geo.tri(centre, rim[n], rim[k]);
      }
    }
  }
}

/** Balloon envelope: `gores` panels; `which` picks the even or odd ones. */
function envelope(geo, which, color) {
  const { cx, cy, cz, radius: R, gores } = BALLOON_LAYOUT;
  const rows = 9;
  const profile = (phi) => {
    // phi 0 (top) .. PI (neck): fat teardrop, narrowing to the collar.
    const squash = phi > Math.PI / 2 ? 1 - 0.58 * Math.pow((phi - Math.PI / 2) / (Math.PI / 2), 1.6) : 1;
    return { r: R * Math.sin(phi) * squash, y: cy + R * 1.18 * Math.cos(phi) };
  };
  for (let g = which; g < gores; g += 2) {
    const t0 = (g / gores) * Math.PI * 2;
    const t1 = ((g + 1) / gores) * Math.PI * 2;
    const grid = [];
    for (let i = 0; i <= rows; i++) {
      const phi = (i / rows) * Math.PI * 0.94;
      const p = profile(phi);
      const row = [];
      for (const t of [t0, (t0 + t1) / 2, t1]) {
        const x = Math.cos(t) * p.r;
        const z = Math.sin(t) * p.r;
        // Gore panels bulge slightly in the middle so the stripes read as sewn panels.
        const bulge = t === (t0 + t1) / 2 ? 1.035 : 1;
        // Ellipsoid-ish smooth normal (shared along the seam -> the ink hull has no cracks).
        const nx = Math.cos(t) * Math.sin(phi);
        const nz = Math.sin(t) * Math.sin(phi);
        const ny = Math.cos(phi) * 0.85;
        row.push(geo.vert([cx + x * bulge, p.y, cz + z * bulge], [nx, ny, nz], color));
      }
      grid.push(row);
    }
    for (let i = 0; i < rows; i++) {
      for (let k = 0; k < 2; k++) {
        const a = grid[i][k]; const b = grid[i][k + 1]; const c = grid[i + 1][k]; const d = grid[i + 1][k + 1];
        geo.tri(a, b, c);
        geo.tri(b, d, c);
      }
    }
  }
}

/** Static kit that stays on the ground: moorings, mast, windsock. */
function buildGroundGeometry() {
  const geo = new Geo();
  // Two mooring posts on the platform rim, under the balloon.
  for (const [px, pz] of POSTS) {
    tube(geo, [px, 0.22, pz], [px, 0.62, pz], 0.06, 0.05, 7, WOOD, true);
    tube(geo, [px, 0.55, pz], [px, 0.63, pz], 0.085, 0.085, 7, WOOD_DARK, true); // cap ring
  }
  // Windsock mast on the opposite side + a banded, slightly drooping sock.
  const mx = -0.86;
  const mz = -0.46;
  tube(geo, [mx, 0.22, mz], [mx, 1.72, mz], 0.045, 0.03, 7, new THREE.Color('#e8dcc4'), true);
  tube(geo, [mx, 1.7, mz], [mx, 1.78, mz], 0.06, 0.06, 7, WOOD_DARK, true);
  const bands = 4;
  const len = 0.62;
  let from = [mx, 1.62, mz];
  for (let i = 0; i < bands; i++) {
    const t = (i + 1) / bands;
    const to = [mx - len * t, 1.62 - 0.1 * t * t, mz + 0.0];
    const r0 = 0.15 * (1 - 0.62 * (i / bands));
    const r1 = 0.15 * (1 - 0.62 * t);
    tube(geo, from, to, r0, r1, 8, i % 2 === 0 ? SOCK_RED : SOCK_WHITE, false);
    from = to;
  }
  return geo.build();
}

/** Cream parts of the balloon (odd gores, collar, basket, suspension ropes). */
function buildAirCreamGeometry() {
  const geo = new Geo();
  const { cx, cz, radius: R } = BALLOON_LAYOUT;
  envelope(geo, 1, CREAM);
  const neckY = NECK_Y;
  const collarR = R * 0.3;
  tube(geo, [cx, neckY - 0.04, cz], [cx, neckY + 0.06, cz], collarR, collarR, 10, WOOD_DARK, true);
  const basketY = BASKET_Y;
  // Wicker basket: wide-rimmed tapered tube + rim ring.
  tube(geo, [cx, basketY, cz], [cx, basketY + 0.26, cz], 0.17, 0.21, 10, WOOD, true);
  tube(geo, [cx, basketY + 0.24, cz], [cx, basketY + 0.3, cz], 0.225, 0.225, 10, WOOD_DARK, true);
  // Four suspension ropes basket rim -> collar.
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    tube(geo, [cx + Math.cos(a) * 0.2, basketY + 0.28, cz + Math.sin(a) * 0.2], [cx + Math.cos(a) * collarR * 0.8, neckY - 0.02, cz + Math.sin(a) * collarR * 0.8], 0.012, 0.012, 4, ROPE, false);
  }
  return geo.build();
}

/** Unit-length tether rope along +Y from 0 to 1 (radius 0.013, color ROPE). */
function buildTetherGeometry() {
  const geo = new Geo();
  tube(geo, [0, 0, 0], [0, 1, 0], 0.013, 0.013, 4, ROPE, false);
  return geo.build();
}

function buildAirOwnerGeometry() {
  const geo = new Geo();
  envelope(geo, 0, new THREE.Color('#ffffff'));
  return geo.build();
}

/** Owner tint of the balloon gores (neutral = warm sand, so it never looks "off"). */
function balloonTint(owner) {
  return owner && owner !== 'neutral' ? ownerInfo(owner).color : NEUTRAL_STRIPE;
}

/**
 * Instanced balloon-fort markers for a level.
 * Public: load(ids, positions), sync(towers, elapsed), setQuality(preset), setReducedMotion, dispose.
 */
export class BalloonFortBatch {
  constructor(parent, maxForts = 4) {
    this.group = new THREE.Group();
    this.group.name = 'Balloon fort markers';
    parent.add(this.group);
    this.maxForts = maxForts;
    this.ids = [];
    this.positions = null;
    this.owners = [];
    this.reducedMotion = false;
    this.showContactShadow = true;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.phase = [];
    this._up = new THREE.Vector3(0, 1, 0);
    this._from = new THREE.Vector3();
    this._to = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._scale = new THREE.Vector3(1, 1, 1);
    this._tetherMat = new THREE.Matrix4();
    const standard = (extra = {}) => new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, vertexColors: true, ...extra });
    this.materials = {
      ground: standard(),
      cream: standard(),
      owner: standard(),
      outline: createOutlineMaterial({ thickness: 0.02 }),
      shadow: createShadowMaterial(),
    };
    const mk = (geometry, material, name, tinted = false, capacity = maxForts) => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.count = 0;
      if (tinted) for (let i = 0; i < capacity; i++) mesh.setColorAt(i, this.color.set(NEUTRAL_STRIPE));
      this.group.add(mesh);
      return mesh;
    };
    this.ground = mk(buildGroundGeometry(), this.materials.ground, 'Balloon fort mooring + windsock');
    this.cream = mk(buildAirCreamGeometry(), this.materials.cream, 'Balloon cream panels + basket');
    this.tint = mk(buildAirOwnerGeometry(), this.materials.owner, 'Balloon owner panels', true);
    this.tethers = mk(buildTetherGeometry(), this.materials.cream, 'Balloon tethers', false, maxForts * POSTS.length);
    this.hulls = [this.ground, this.cream, this.tint].map((mesh) => {
      const hull = createOutlineHull(mesh, this.materials.outline);
      hull.castShadow = false;
      hull.receiveShadow = false;
      this.group.add(hull);
      return hull;
    });
    const shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadow = mk(shadowGeometry, this.materials.shadow, 'Balloon fort contact shadows');
    this.shadow.visible = false;
    this.shadow.renderOrder = 2;
    this.meshes = [this.ground, this.cream, this.tint];
  }

  /** Place one marker per balloon fort id. */
  load(ids, positions) {
    this.ids = ids.filter((id) => positions.has(id)).slice(0, this.maxForts);
    this.positions = positions;
    this.owners = this.ids.map(() => null);
    this.phase = this.ids.map((id) => {
      const p = positions.get(id);
      return p.x * 0.7 + p.z * 0.5;
    });
    for (const mesh of this.meshes) mesh.count = this.ids.length;
    this.shadow.count = this.ids.length;
    this.shadow.visible = this.showContactShadow && this.ids.length > 0;
    this.tethers.count = this.ids.length * POSTS.length;
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(1, 1, 1);
    for (let i = 0; i < this.ids.length; i++) {
      const p = positions.get(this.ids[i]);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.updateMatrix();
      this.ground.setMatrixAt(i, this.dummy.matrix);
    }
    this.ground.instanceMatrix.needsUpdate = true;
    this.writeBalloons(0);
  }

  setPositions(positions) {
    if (this.ids.length) this.load(this.ids, positions);
  }

  setQuality(preset) {
    const outlines = preset?.outlines !== 'none';
    const shadows = Boolean(preset?.shadows && preset?.tier !== 'low');
    for (const hull of this.hulls) {
      hull.visible = outlines;
      hull.castShadow = false;
    }
    for (const mesh of this.meshes) {
      mesh.castShadow = shadows;
      mesh.receiveShadow = false;
    }
    this.showContactShadow = preset?.tier !== 'low';
    this.shadow.visible = this.showContactShadow && this.ids.length > 0;
    this.shadow.castShadow = false;
    this.shadow.receiveShadow = false;
  }

  setReducedMotion(reduced) { this.reducedMotion = reduced; }

  writeBalloons(elapsed) {
    const d = this.dummy;
    const { cx, cz } = BALLOON_LAYOUT;
    for (let i = 0; i < this.ids.length; i++) {
      const p = this.positions.get(this.ids[i]);
      const ph = this.phase[i];
      const bob = this.reducedMotion ? 0 : Math.sin(elapsed * 1.7 + ph) * 0.09;
      const sway = this.reducedMotion ? 0 : Math.sin(elapsed * 0.8 + ph) * 0.02;
      // Rotate around the tether anchor line: the balloon leans a little in the breeze.
      d.position.set(p.x, p.y + bob, p.z);
      d.rotation.set(0, 0, sway);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      this.cream.setMatrixAt(i, d.matrix);
      this.tint.setMatrixAt(i, d.matrix);
      for (let j = 0; j < POSTS.length; j++) {
        const [px, pz] = POSTS[j];
        this._from.set(p.x + px, p.y + 0.6, p.z + pz);
        this._to.set(cx + (px - cx) * 0.25, BASKET_Y + 0.05, cz + (pz - cz) * 0.25).applyMatrix4(d.matrix);
        this._dir.subVectors(this._to, this._from);
        const len = this._dir.length();
        if (len > 1e-6) {
          this._dir.divideScalar(len);
          this._quat.setFromUnitVectors(this._up, this._dir);
        } else {
          this._quat.identity();
        }
        this._scale.set(1, len, 1);
        this._tetherMat.compose(this._from, this._quat, this._scale);
        this.tethers.setMatrixAt(i * POSTS.length + j, this._tetherMat);
      }
      // Ground contact shadow disc under the floating balloon envelope.
      const shadowScale = SHADOW_BASE_DIAMETER * (1 - bob * 0.45);
      d.position.set(p.x + cx, p.y + SHADOW_Y_OFFSET, p.z + cz);
      d.rotation.set(0, 0, 0);
      d.scale.set(shadowScale, 1, shadowScale);
      d.updateMatrix();
      this.shadow.setMatrixAt(i, d.matrix);
    }
    this.cream.instanceMatrix.needsUpdate = true;
    this.tint.instanceMatrix.needsUpdate = true;
    this.tethers.instanceMatrix.needsUpdate = true;
    this.shadow.instanceMatrix.needsUpdate = true;
  }

  sync(towers, elapsed) {
    if (!this.ids.length) return;
    this.writeBalloons(elapsed);
    for (let i = 0; i < this.ids.length; i++) {
      let owner = 'neutral';
      for (let k = 0; k < towers.length; k++) if (towers[k].id === this.ids[i]) { owner = towers[k].owner; break; }
      if (owner === this.owners[i]) continue;
      this.owners[i] = owner;
      this.tint.setColorAt(i, this.color.set(balloonTint(owner)));
      this.tint.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const mesh of this.meshes) { mesh.geometry.dispose(); mesh.dispose(); }
    this.shadow.geometry.dispose();
    this.shadow.dispose();
    this.tethers.geometry.dispose();
    this.tethers.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.group.removeFromParent();
  }
}
