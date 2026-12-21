// Pip's Pocket Forts — creek, spring pond, waterfall, mist and rainbow meshes.
//
// Turns the pure river plan (river.js) into cheap, toon-shaded water:
//   * ONE merged mesh holds the creek ribbon (with soft banks), the spring pond
//     and the waterfall sheet on every tier -> a single extra draw call
//     (the old decorative bridge strip cost ~10 meshes on bridge levels).
//   * Medium/high add a billboarded mist mesh at the foot of the fall and, on
//     ~35% of day-lit islands, a soft rainbow arc (one more draw call each).
// Everything animates in the vertex/fragment shader from one `uTime` uniform
// (UV scroll for the flow, rising puffs for the mist): nothing is allocated or
// uploaded per frame.

import * as THREE from 'three';
import { RIVER_BANK, RIVER_HALF_WIDTH } from './river.js';

/** Where the water edge sits inside the ribbon (half-width / (half-width + bank)). */
const WATER_EDGE = RIVER_HALF_WIDTH / (RIVER_HALF_WIDTH + RIVER_BANK);
const LIFT = 0.03;
const FALL_LENGTH = 2.7;

const PALETTES = {
  default: { deep: '#2f9bd1', shallow: '#86e1ee', foam: '#ffffff' },
  winter: { deep: '#6fb2e6', shallow: '#d3efff', foam: '#ffffff' },
  candy: { deep: '#7ab8ff', shallow: '#ffd3ee', foam: '#ffffff' },
  desert: { deep: '#33a3b5', shallow: '#9ee9de', foam: '#fff7e0' },
  forest: { deep: '#27829c', shallow: '#74cdc0', foam: '#f0fff4' },
  rain: { deep: '#3b88b8', shallow: '#98d4e2', foam: '#f4fbff' },
  night: { deep: '#2a6fc0', shallow: '#78e6ff', foam: '#e8fbff' },
  neon: { deep: '#2a6fc0', shallow: '#78e6ff', foam: '#e8fbff' },
  crystal: { deep: '#5a7be0', shallow: '#b8d0ff', foam: '#f4f0ff' },
};

class Buf {
  constructor() { this.pos = []; this.attr = []; this.idx = []; }

  v(x, y, z, a, b, c, d) {
    this.pos.push(x, y, z);
    this.attr.push(a, b, c, d);
    return this.pos.length / 3 - 1;
  }

  tri(a, b, c) { this.idx.push(a, b, c); }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aWater', new THREE.Float32BufferAttribute(this.attr, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const smooth = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function waterMaterial(palette, bankColor, uniforms, tier = 'high') {
  const low = tier === 'low';
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: uniforms.uTime,
      uDeep: { value: new THREE.Color(palette.deep) },
      uShallow: { value: new THREE.Color(palette.shallow) },
      uFoam: { value: new THREE.Color(palette.foam) },
      uBank: { value: new THREE.Color(bankColor) },
    },
    ...(low ? { defines: { LOW_TIER: 1 } } : {}),
    vertexShader: /* glsl */`
      attribute vec4 aWater;
      varying vec4 vW;
      void main() {
        vW = aWater;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uFoam;
      uniform vec3 uBank;
      varying vec4 vW;
      const float EDGE = ${WATER_EDGE.toFixed(4)};
      #ifdef LOW_TIER
      void main() {
        float a = abs(vW.x);
        float kind = vW.z;
        vec3 col;
        float alpha;
        if (kind < 1.5) {
          // Creek / pond: static depth tint with linear edge fade.
          float depth = clamp(a / EDGE, 0.0, 1.0);
          float water = clamp((EDGE + 0.035 - a) / 0.07, 0.0, 1.0);
          vec3 w = mix(uDeep, uShallow, depth);
          float bankMask = clamp((1.0 - a) / (1.0 - EDGE), 0.0, 1.0) * 0.88;
          col = mix(uBank, w, water);
          alpha = max(water, bankMask) * vW.w;
        } else {
          // Waterfall sheet: static vertical tint with linear side/bottom fade.
          float t = vW.y;
          col = mix(uShallow, uDeep, clamp(0.35 + 0.25 * t, 0.0, 1.0));
          float side = clamp((1.0 - a) / 0.2, 0.0, 1.0);
          float bottom = clamp((1.0 - t) / 0.38, 0.0, 1.0);
          alpha = side * bottom * 0.97;
        }
        gl_FragColor = vec4(col, alpha);
      }
      #else
      void main() {
        float a = abs(vW.x);
        float kind = vW.z;
        vec3 col;
        float alpha;
        if (kind < 1.5) {
          // Creek / pond: flat toon water with drifting foam streaks, soft wet banks.
          float water = 1.0 - smoothstep(EDGE - 0.035, EDGE + 0.035, a);
          float depth = smoothstep(0.0, EDGE, a);
          vec3 w = mix(uDeep, uShallow, floor(depth * 3.0 + 0.5) / 3.0 * 0.6 + depth * 0.4);
          float flow = vW.y * 3.4 - uTime * 0.85 + sin(vW.x * 5.0 + vW.y * 1.1) * 1.4;
          float streak = smoothstep(0.62, 0.7, sin(flow) * 0.5 + 0.5) * (0.35 + 0.65 * depth);
          float ripple = kind > 0.5 ? smoothstep(0.7, 0.78, sin(a * 11.0 - uTime * 0.9) * 0.5 + 0.5) * 0.35 : 0.0;
          w = mix(w, uFoam, max(streak * 0.5, ripple));
          float rim = smoothstep(EDGE - 0.17, EDGE - 0.03, a);
          w = mix(w, uFoam, rim * 0.8);
          float bankMask = (1.0 - smoothstep(EDGE + 0.03, 1.0, a)) * 0.88;
          col = mix(uBank, w, water);
          alpha = max(water, bankMask) * vW.w;
        } else {
          // Waterfall sheet: bright top lip, falling streaks, fades into the mist below.
          float t = vW.y;
          float streaks = smoothstep(0.35, 0.8, sin(vW.x * 17.0 + sin(t * 6.0) * 0.6) * 0.5 + 0.5);
          float fall = fract(t * 2.2 - uTime * 0.9 + vW.x * 0.37);
          float band = smoothstep(0.0, 0.18, fall) * smoothstep(0.65, 0.3, fall);
          vec3 body = mix(uShallow, uDeep, 0.35 + 0.25 * smoothstep(0.0, 0.8, t));
          col = mix(body, uFoam, clamp(streaks * 0.38 + band * 0.42 + (1.0 - smoothstep(0.0, 0.12, t)) * 0.7, 0.0, 1.0));
          float side = 1.0 - smoothstep(0.8, 1.0, a);
          alpha = side * (1.0 - smoothstep(0.62, 1.0, t)) * 0.97;
        }
        gl_FragColor = vec4(col, alpha);
      }
      #endif
    `,
    transparent: true,
    depthWrite: false,
    side: low ? THREE.FrontSide : THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** Billboarded soft puffs: the shader expands quads in view space and animates them from uTime. */
function mistMaterial(uniforms, color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */`
      attribute vec4 aPuff; // xy corner, z phase, w size
      attribute vec2 aDrift; // xz drift
      uniform float uTime;
      varying vec2 vC;
      varying float vA;
      void main() {
        float life = fract(uTime * 0.16 + aPuff.z);
        vec3 p = position + vec3(aDrift.x * life, life * 0.9, aDrift.y * life);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float size = aPuff.w * (0.55 + life * 1.1);
        mv.xy += aPuff.xy * size;
        vC = aPuff.xy;
        vA = smoothstep(0.0, 0.2, life) * (1.0 - smoothstep(0.5, 1.0, life)) * 0.4;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      varying vec2 vC;
      varying float vA;
      void main() {
        float d = length(vC);
        float soft = 1.0 - smoothstep(0.55, 1.0, d);
        gl_FragColor = vec4(uColor, soft * vA);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

function rainbowMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime },
    vertexShader: /* glsl */`
      attribute vec2 aBow; // x band 0..1 (outer->inner), y arc 0..1
      varying vec2 vB;
      void main() {
        vB = aBow;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      varying vec2 vB;
      void main() {
        float b = clamp(vB.x, 0.0, 0.999) * 6.0;
        float i = floor(b);
        vec3 c = i < 0.5 ? vec3(1.0, 0.42, 0.42)
          : i < 1.5 ? vec3(1.0, 0.68, 0.36)
          : i < 2.5 ? vec3(1.0, 0.92, 0.45)
          : i < 3.5 ? vec3(0.55, 0.9, 0.55)
          : i < 4.5 ? vec3(0.46, 0.72, 1.0)
          : vec3(0.7, 0.58, 1.0);
        float edge = smoothstep(0.0, 0.12, fract(b)) * smoothstep(1.0, 0.88, fract(b));
        float ends = smoothstep(0.0, 0.14, vB.y) * smoothstep(1.0, 0.86, vB.y);
        float shimmer = 0.92 + 0.08 * sin(uTime * 0.8 + vB.y * 6.0);
        gl_FragColor = vec4(c, (0.4 + 0.25 * edge) * ends * shimmer);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/** Terrain-draped ribbon, pond disc and fall sheet merged into one buffer. */
function buildWaterGeometry(island, river, tier) {
  const buf = new Buf();
  const lift = tier === 'low' ? LIFT + 0.02 : LIFT;
  const stride = tier === 'low' ? 2 : 1;
  const { xs, zs, cum, count } = river;
  // --- ribbon rows (normal = left/right of the flow direction) ---
  const full = RIVER_HALF_WIDTH + RIVER_BANK;
  let prev = null;
  const lastIndex = count - 1;
  for (let i = 0; i < count; i += stride) {
    const idx = Math.min(i, lastIndex);
    const i0 = Math.max(0, idx - 1);
    const i1 = Math.min(lastIndex, idx + 1);
    let tx = xs[i1] - xs[i0];
    let tz = zs[i1] - zs[i0];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const nx = -tz;
    const nz = tx;
    const taper = 0.5 + 0.5 * smooth(cum[idx], 0.2, 1.8);
    const half = full * taper;
    const ids = [];
    for (const side of [-1, 1]) {
      const x = xs[idx] + nx * side * half;
      const z = zs[idx] + nz * side * half;
      ids.push(buf.v(x, island.heightAt(x, z) + lift, z, side, cum[idx], 0, 1));
    }
    if (prev) {
      buf.tri(prev[0], prev[1], ids[0]);
      buf.tri(prev[1], ids[1], ids[0]);
    }
    prev = ids;
  }
  // --- spring pond (disc with a wobbling rim) ---
  const pond = river.pond;
  const rim = pond.r / WATER_EDGE;
  const ringN = 14;
  const cy = island.heightAt(pond.x, pond.z) + lift;
  const centre = buf.v(pond.x, cy, pond.z, 0, 0, 1, 1);
  const ring = [];
  for (let k = 0; k < ringN; k++) {
    const a = (k / ringN) * Math.PI * 2;
    const wob = 1 + 0.08 * Math.sin(a * 3 + river.seed) + 0.05 * Math.sin(a * 5 + 1.3);
    const x = pond.x + Math.cos(a) * rim * wob;
    const z = pond.z + Math.sin(a) * rim * wob;
    ring.push(buf.v(x, island.heightAt(x, z) + lift, z, 1, 0, 1, 1));
  }
  for (let k = 0; k < ringN; k++) buf.tri(centre, ring[(k + 1) % ringN], ring[k]);
  // --- waterfall sheet over the cliff ---
  const m = river.mouth;
  const my = island.heightAt(m.x, m.z) + lift;
  const px = -m.nz;
  const pz = m.nx;
  const rows = tier === 'low' ? 6 : 10;
  let last = null;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const y = my - FALL_LENGTH * t;
    const out = 0.08 + 0.42 * t + 0.55 * t * t;
    const w = RIVER_HALF_WIDTH * (1 + 0.45 * t);
    const cx = m.x + m.nx * out;
    const cz = m.z + m.nz * out;
    const ids = [];
    for (const side of [-1, 1]) ids.push(buf.v(cx + px * side * w, y, cz + pz * side * w, side, t, 2, 1));
    if (last) {
      buf.tri(last[0], last[1], ids[0]);
      buf.tri(last[1], ids[1], ids[0]);
    }
    last = ids;
  }
  return { geometry: buf.geometry(), mouthY: my };
}

function buildMist(river, mouthY, count, rand) {
  const pos = [];
  const puff = [];
  const drift = [];
  const idx = [];
  const m = river.mouth;
  for (let k = 0; k < count; k++) {
    const jitter = (rand() - 0.5) * 1.1;
    const out = 0.9 + rand() * 0.8;
    const bx = m.x + m.nx * out - m.nz * jitter;
    const bz = m.z + m.nz * out + m.nx * jitter;
    const by = mouthY - FALL_LENGTH + 0.1 + rand() * 0.5;
    const phase = rand();
    const size = 0.5 + rand() * 0.55;
    const dx = m.nx * (0.35 + rand() * 0.5) + (rand() - 0.5) * 0.4;
    const dz = m.nz * (0.35 + rand() * 0.5) + (rand() - 0.5) * 0.4;
    const base = pos.length / 3;
    for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      pos.push(bx, by, bz);
      puff.push(cx, cy, phase, size);
      drift.push(dx, dz);
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPuff', new THREE.Float32BufferAttribute(puff, 4));
  g.setAttribute('aDrift', new THREE.Float32BufferAttribute(drift, 2));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(m.x, mouthY - FALL_LENGTH * 0.5, m.z), 5);
  return g;
}

function buildRainbow(river, mouthY) {
  const m = river.mouth;
  const yaw = ((river.seed * 37) % 100) / 100 * 0.5 - 0.25;
  const ax = Math.cos(yaw);
  const az = Math.sin(yaw);
  const R = 1.75;
  const W = 0.5;
  const cx = m.x + m.nx * 1.15;
  const cz = m.z + m.nz * 1.15;
  const cy = mouthY - FALL_LENGTH * 0.52;
  const seg = 28;
  const pos = [];
  const bow = [];
  const idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    for (const [band, r] of [[0, R], [1, R - W]]) {
      pos.push(cx + ax * Math.cos(a) * r, cy + Math.sin(a) * r, cz + az * Math.cos(a) * r);
      bow.push(band, i / seg);
    }
    if (i > 0) {
      const b = i * 2;
      idx.push(b - 2, b - 1, b, b - 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aBow', new THREE.Float32BufferAttribute(bow, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Bank colour: wet earth/sand between the grass and the water. */
function bankColor(biome) {
  const c = new THREE.Color(biome?.terrain?.top || biome?.grass || '#83cfa0');
  c.lerp(new THREE.Color(biome?.earth || '#d9b98a'), 0.55).multiplyScalar(0.92);
  return c;
}

/**
 * Build the water group for an island with a creek.
 * @returns {{ group: THREE.Group, update(elapsed: number, reduced: boolean): void, draws: number }}
 */
export function buildWaterSystem(island, river, biome, tier, random) {
  const palette = PALETTES[biome?.id] || PALETTES.default;
  const group = new THREE.Group();
  group.name = 'Creek, waterfall and mist';
  const uniforms = { uTime: { value: 0 } };
  const { geometry, mouthY } = buildWaterGeometry(island, river, tier);
  const material = waterMaterial(palette, bankColor(biome), uniforms, tier);
  const water = new THREE.Mesh(geometry, material);
  water.name = 'Creek';
  water.frustumCulled = false;
  water.renderOrder = 3;
  group.add(water);
  let draws = 1;
  if (tier !== 'low') {
    const mist = new THREE.Mesh(buildMist(river, mouthY, tier === 'high' ? 9 : 6, random), mistMaterial(uniforms, '#ffffff'));
    mist.name = 'Waterfall mist';
    mist.frustumCulled = false;
    mist.renderOrder = 6;
    group.add(mist);
    draws++;
    if (river.rainbow) {
      const bow = new THREE.Mesh(buildRainbow(river, mouthY), rainbowMaterial(uniforms));
      bow.name = 'Rainbow';
      bow.frustumCulled = false;
      bow.renderOrder = 5;
      group.add(bow);
      draws++;
    }
  }
  return {
    group,
    draws,
    update(elapsed, reduced) { uniforms.uTime.value = reduced ? 0.7 : elapsed; },
  };
}
