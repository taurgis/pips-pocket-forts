/**
 * @file Hot-air-balloon renderer for "air" connections (Balloon Treehouse -> any fort).
 *
 * Replaces the old "cadets float over the ground" look. Each air group is shown as
 * ONE small balloon (owner-coloured striped envelope + wicker basket with animal
 * heads peeking out) that lifts off from the treehouse, flies the arc from
 * balloon-flight.js, and lands with a puff. Timing comes straight from the
 * simulation progress (resolveRenderProgress), so src/core is untouched.
 *
 * Draw calls (all instanced, no per-frame allocation):
 *   envelope (+1 ink hull on `high`), cargo (basket/ropes/heads), ground blob shadow,
 *   dashed sky trail (medium/high only; also draws the drag-planned route).
 * i.e. low = 3, medium = 4, high = 5 (4 + the outline hull).
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ownerInfo } from '../palette.js';
import { createOutlineHull, createOutlineMaterial } from '../materials.js';
import { collectRenderGroups, resolveRenderProgress } from '../render-interpolation.js';
import { airBalloonScale, sampleAirFlight, shadowScale, shadowStrength } from './balloon-flight.js';

/** Max simultaneously drawn balloons per quality tier. */
export const BALLOON_CAPACITY = Object.freeze({ low: 8, medium: 12, high: 20 });
/** Instance capacity of the dashed sky trail (streams + planned route). */
export const TRAIL_CAPACITY = 140;
const PLAN_DASHES = 22;
const MAX_DASHES_PER_STREAM = 20;
const DASH_SPACING = 0.78;
const SHADOW_Y = 0.19;

const ENVELOPE_PROFILE = [
  [0.17, 0.0], [0.27, 0.16], [0.4, 0.36], [0.5, 0.58], [0.51, 0.76],
  [0.42, 0.97], [0.24, 1.13], [0.0, 1.2],
];
const ENVELOPE_LIFT = 0.55; // envelope mouth height above the basket rim

const GORE_TIERS = {
  low: { segments: 8, gores: 4, heads: 1 },
  medium: { segments: 12, gores: 6, heads: 2 },
  high: { segments: 18, gores: 6, heads: 2 },
};

function paint(geometry, hex) {
  const color = new THREE.Color(hex);
  const n = geometry.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; }
  geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geometry;
}

/** Striped teardrop envelope. Instance colour = owner colour; alternate gores are darker. */
export function buildEnvelopeGeometry(tier = 'medium') {
  const cfg = GORE_TIERS[tier] || GORE_TIERS.medium;
  const points = ENVELOPE_PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const geometry = new THREE.LatheGeometry(points, cfg.segments);
  geometry.translate(0, ENVELOPE_LIFT, 0);
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const angle = Math.atan2(pos.getZ(i), pos.getX(i)) + Math.PI;
    const gore = Math.floor((angle / (Math.PI * 2)) * cfg.gores * 2 + 1e-4) % 2;
    const v = gore === 0 ? 1 : 0.5;
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = v;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Basket + ropes + animal heads in one vertex-coloured geometry (origin = basket rim centre). */
export function buildCargoGeometry(tier = 'medium') {
  const cfg = GORE_TIERS[tier] || GORE_TIERS.medium;
  const seg = tier === 'low' ? 6 : 10;
  const parts = [];
  const basket = new THREE.BoxGeometry(0.36, 0.26, 0.36);
  basket.translate(0, -0.13, 0);
  parts.push(paint(basket, '#b57b47'));
  const rim = new THREE.BoxGeometry(0.4, 0.05, 0.4);
  rim.translate(0, -0.02, 0);
  parts.push(paint(rim, '#8a5a30'));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const h = ENVELOPE_LIFT;
      const rope = new THREE.CylinderGeometry(0.012, 0.012, h, 4);
      rope.translate(0, h / 2, 0);
      // Lean from the basket corner to the (narrower) envelope mouth.
      const lean = Math.atan2(0.15, h);
      rope.rotateZ(-sx * lean);
      rope.rotateX(sz * lean);
      rope.translate(sx * 0.17, 0, sz * 0.17);
      parts.push(paint(rope, '#5b4026'));
    }
  }
  const furs = ['#f4e3c8', '#e9b98c'];
  for (let k = 0; k < cfg.heads; k++) {
    const x = cfg.heads === 1 ? 0 : (k === 0 ? -0.075 : 0.075);
    const head = new THREE.SphereGeometry(0.105, seg, Math.max(4, seg - 2));
    head.translate(x, 0.03, 0.02);
    parts.push(paint(head, furs[k % 2]));
    for (const ex of [-0.065, 0.065]) {
      const ear = new THREE.SphereGeometry(0.04, 5, 4);
      ear.translate(x + ex, 0.14, 0.02);
      parts.push(paint(ear, furs[k % 2]));
    }
    if (tier !== 'low') {
      for (const ex of [-0.04, 0.04]) {
        const eye = new THREE.SphereGeometry(0.016, 4, 3);
        eye.translate(x + ex, 0.05, 0.115);
        parts.push(paint(eye, '#173f45'));
      }
    }
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

function createShadowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uInk: { value: new THREE.Color('#173f45') } },
    vertexShader: /* glsl */`
      attribute float aFade;
      varying float vFade;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vFade = aFade;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uInk;
      varying float vFade;
      varying vec2 vUv;
      void main() {
        float d = length( vUv - 0.5 ) * 2.0;
        float a = ( 1.0 - smoothstep( 0.25, 1.0, d ) ) * vFade * 0.5;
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

export class BalloonFlightBatch {
  /**
   * @param {THREE.Object3D} parent
   * @param {{ tier?: string, effects?: object|null }} [options]
   */
  constructor(parent, { tier = 'medium', effects = null } = {}) {
    this.tier = tier;
    this.effects = effects;
    this.reducedMotion = false;
    this.group = new THREE.Group();
    this.group.name = 'Balloon flights';
    parent.add(this.group);

    this.renderList = [];
    this.sample = {};
    this.sampleB = {};
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.puffPos = new THREE.Vector3();
    this.puffed = new WeakMap(); // group -> bit0 liftoff puff, bit1 landing puff
    this.plan = { active: false, a: null, b: { x: 0, y: 0, z: 0 }, ax: 0, ay: 0, az: 0 };
    this.planA = { x: 0, y: 0, z: 0 };
    this.count = 0;
    this.trailCount = 0;

    const cap = BALLOON_CAPACITY.high;
    this.envelopeMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    this.cargoMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    this.envelope = new THREE.InstancedMesh(buildEnvelopeGeometry(tier), this.envelopeMaterial, cap);
    this.cargo = new THREE.InstancedMesh(buildCargoGeometry(tier), this.cargoMaterial, cap);
    this.envelope.name = 'Balloon envelopes';
    this.cargo.name = 'Balloon baskets';
    for (const mesh of [this.envelope, this.cargo]) { mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 6; }
    this.envelope.setColorAt(0, this.color.set('#ffffff')); // allocate instanceColor
    this.outlineMaterial = createOutlineMaterial({ thickness: 0.016 });
    this.hull = createOutlineHull(this.envelope, this.outlineMaterial);
    this.hull.visible = false;

    this.shadowFade = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    this.shadowFade.setUsage(THREE.DynamicDrawUsage);
    const shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    shadowGeometry.setAttribute('aFade', this.shadowFade);
    this.shadow = new THREE.InstancedMesh(shadowGeometry, createShadowMaterial(), cap);
    this.shadow.count = 0;
    this.shadow.frustumCulled = false;
    this.shadow.renderOrder = 2;

    const dashGeometry = new THREE.SphereGeometry(0.085, 6, 4);
    this.trailMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false });
    this.trail = new THREE.InstancedMesh(dashGeometry, this.trailMaterial, TRAIL_CAPACITY);
    this.trail.count = 0;
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 5;
    this.trail.setColorAt(0, this.color.set('#ffffff'));

    this.group.add(this.shadow, this.trail, this.envelope, this.hull, this.cargo);
    this.setQuality({ tier });
  }

  setOutlineColor(color) {
    if (color && this.outlineMaterial?.uniforms?.uInk) {
      this.outlineMaterial.uniforms.uInk.value.set(color);
    }
  }

  /** Tier gating: geometry detail, outline hull, trail. */
  setQuality(preset) {
    const tier = preset?.tier || 'medium';
    if (tier !== this.geometryTier) {
      this.geometryTier = tier;
      const oldE = this.envelope.geometry;
      const oldC = this.cargo.geometry;
      this.envelope.geometry = buildEnvelopeGeometry(tier);
      this.cargo.geometry = buildCargoGeometry(tier);
      this.hull.geometry = this.envelope.geometry;
      oldE.dispose();
      oldC.dispose();
    }
    this.tier = tier;
    this.capacity = BALLOON_CAPACITY[tier] || BALLOON_CAPACITY.medium;
    this.hull.visible = preset?.outlines === 'all';
    this.trail.visible = tier !== 'low';
  }

  /** Show / move the planned air route while dragging from a balloon fort. */
  setPlan(fromPos, toPoint) {
    if (!fromPos || !toPoint || !this.trail.visible) { this.plan.active = false; return; }
    const a = this.planA;
    a.x = fromPos.x; a.y = fromPos.y || 0; a.z = fromPos.z;
    const b = this.plan.b;
    b.x = toPoint.x; b.y = toPoint.y || 0; b.z = toPoint.z;
    this.plan.a = a;
    this.plan.active = true;
  }

  clearPlan() { this.plan.active = false; }

  /**
   * @param {object[]} groups game.groups
   * @param {Map<string, {x:number,y:number,z:number}>} positions
   * @param {number} elapsed
   * @param {object|null} view render-interpolation view
   * @param {object[]|null} streams game.streams (for the dashed sky trails)
   */
  sync(groups, positions, elapsed, view = null, streams = null) {
    const time = this.reducedMotion ? 0 : elapsed;
    const list = collectRenderGroups(view, groups, this.renderList);
    const sample = this.sample;
    const dummy = this.dummy;
    const fade = this.shadowFade.array;
    let n = 0;
    for (let i = 0; i < list.length && n < this.capacity; i++) {
      const group = list[i];
      if (group.kind !== 'air') continue;
      const a = positions.get(group.from);
      const b = positions.get(group.to);
      if (!a || !b) continue;
      const t = resolveRenderProgress(view, group);
      const phase = (a.x * 0.7 + b.z * 0.5 + i * 0.37) % 6.283;
      sampleAirFlight(a, b, t, sample, phase, time);
      const k = airBalloonScale(t);
      const yaw = Math.atan2(sample.tx, sample.tz);
      dummy.position.set(sample.x, sample.y, sample.z);
      dummy.rotation.set(0, yaw, sample.roll);
      dummy.scale.setScalar(k);
      dummy.updateMatrix();
      this.envelope.setMatrixAt(n, dummy.matrix);
      this.cargo.setMatrixAt(n, dummy.matrix);
      this.envelope.setColorAt(n, this.color.set(ownerInfo(group.owner).color));
      // Ground blob: shrinks and fades with altitude, slides under the balloon.
      const sh = 0.55 * shadowScale(sample.altitude) * (0.7 + 0.3 * k);
      dummy.position.set(sample.gx, sample.gy + SHADOW_Y, sample.gz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sh * 2.2, 1, sh * 2.2);
      dummy.updateMatrix();
      this.shadow.setMatrixAt(n, dummy.matrix);
      fade[n] = shadowStrength(sample.altitude);
      if (this.effects) this.puffs(group, t, a, b);
      n++;
    }
    this.count = n;
    for (const mesh of [this.envelope, this.cargo, this.shadow]) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.envelope.instanceColor.needsUpdate = true;
    this.shadowFade.needsUpdate = true;
    this.updateTrail(streams, positions, elapsed);
  }

  puffs(group, t, a, b) {
    const state = this.puffed.get(group) || 0;
    if (t > 0.9 && !(state & 2)) {
      this.puffed.set(group, state | 2);
      this.emitPuff(b.x, (b.y || 0) + 0.7, b.z);
    } else if (t > 0.02 && t < 0.5 && !(state & 1)) {
      this.puffed.set(group, state | 1);
      this.emitPuff(a.x, (a.y || 0) + 1.2, a.z);
    }
  }

  emitPuff(x, y, z) {
    this.puffPos.set(x, y, z);
    for (let i = 0; i < 5; i++) {
      this.effects.spawn(this.puffPos, '#fffaf0', { speed: 1.1, upward: 0.9, life: 0.75, gravity: 0.6, size: 1.35 });
    }
  }

  /** Dashed arcs: one per active air stream (owner colour) + the drag plan (warm yellow). */
  updateTrail(streams, positions, elapsed) {
    const mesh = this.trail;
    if (!mesh.visible) { mesh.count = 0; return; }
    let n = 0;
    const flow = this.reducedMotion ? 0 : (elapsed * 0.35) % 1;
    if (streams) {
      for (let s = 0; s < streams.length && n < TRAIL_CAPACITY - PLAN_DASHES; s++) {
        const stream = streams[s];
        if (stream.kind !== 'air') continue;
        const a = positions.get(stream.from);
        const b = positions.get(stream.to);
        if (!a || !b) continue;
        this.color.set(ownerInfo(stream.owner).light);
        n = this.writeDashes(a, b, flow, n, TRAIL_CAPACITY - PLAN_DASHES, 1.35);
      }
    }
    if (this.plan.active) {
      this.color.set('#fff3a6');
      n = this.writeDashes(this.plan.a, this.plan.b, flow, n, TRAIL_CAPACITY, 1.25);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }

  writeDashes(a, b, flow, start, limit, sizeBoost) {
    const mesh = this.trail;
    const p = this.sample;
    const q = this.sampleB;
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const dashes = Math.min(MAX_DASHES_PER_STREAM, Math.max(5, Math.round(length / DASH_SPACING)));
    const arr = mesh.instanceMatrix.array;
    let n = start;
    for (let i = 0; i < dashes && n < limit; i++) {
      const t = ((i + flow) / dashes) % 1;
      sampleAirFlight(a, b, t, p, 0, 0);
      sampleAirFlight(a, b, Math.min(1, t + 0.012), q, 0, 0);
      let fx = q.x - p.x;
      let fy = q.y - p.y;
      let fz = q.z - p.z;
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      // x = normalize(up x f), y = f x x  (basis written straight into the matrix).
      let rx = fz;
      let rz = -fx;
      const rl = Math.hypot(rx, rz) || 1;
      rx /= rl; rz /= rl;
      const ux = fy * rz;
      const uy = fz * rx - fx * rz;
      const uz = -fy * rx;
      const taper = (0.45 + 0.55 * Math.sin(Math.PI * t)) * sizeBoost;
      const sx = taper;
      const sz = taper * 2.3;
      const o = n * 16;
      arr[o] = rx * sx; arr[o + 1] = 0; arr[o + 2] = rz * sx; arr[o + 3] = 0;
      arr[o + 4] = ux * sx; arr[o + 5] = uy * sx; arr[o + 6] = uz * sx; arr[o + 7] = 0;
      arr[o + 8] = fx * sz; arr[o + 9] = fy * sz; arr[o + 10] = fz * sz; arr[o + 11] = 0;
      arr[o + 12] = p.x; arr[o + 13] = p.y; arr[o + 14] = p.z; arr[o + 15] = 1;
      mesh.setColorAt(n, this.color);
      n++;
    }
    return n;
  }

  dispose() {
    this.group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) object.material.dispose();
    });
    this.group.removeFromParent();
  }
}
