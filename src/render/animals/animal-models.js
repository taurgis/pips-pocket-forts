// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { INK } from './animal-variants.js';
import { blob, limb, tube, spike, ring, surfaceZ, ramp, detailFor } from './animal-geo.js';

/**
 * Animal v2 species models (procedural, soft-toy proportions).
 *
 * Same part hierarchy / pivots as animal-rig-data.js (torso, head?, ears?, tail?,
 * wings?, thigh/shin chains) — only the geometry attached to each part changed,
 * so the motion engine, envelope sweep and clearance code keep working.
 *
 * Each builder returns { body: [{partIndex, geos}], accent: [{partIndex, geos}] }
 * where geos are indexed, smooth-normal, vertex-coloured geometries (accent is
 * painted white: the owner colour rides via instanceColor).
 *
 * Look: chibi proportions (head ~ body size), tiny muzzles, big glossy eyes with
 * a catch-light, inner-ear colour, cheeks, species markings painted into vertex
 * colours (cream chests, dark socks, white tail tips). Quality tiers only change
 * tessellation (animal-geo detailFor) so the silhouette — and the motion
 * envelope — is the same on every tier.
 */

const WHITE = '#ffffff';

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

/** Pear-shaped torso: wider at the belly, softer shoulders. */
const pear = (v, u) => {
  const w = 1 + 0.1 * -u.y;
  v.x *= w; v.z *= w;
  if (u.y < 0) v.z += 0.018 * -u.y * Math.max(0, u.z);
};

/** Head with puffy cheeks and a slightly flat top. */
const roundHead = (v, u) => {
  const low = Math.max(0, -u.y);
  const cheek = 1 + 0.1 * Math.sin(Math.min(1, low * 1.6) * Math.PI * 0.8) * Math.abs(u.x);
  v.x *= cheek;
  if (u.y > 0.6) v.y -= (u.y - 0.6) * 0.02;
  if (u.y < -0.55) { const k = 1 - 0.1 * (-u.y - 0.55); v.x *= k; v.z *= k; }
};

const mirror = (fn) => [fn(1), fn(-1)];

/** Two big glossy eyes glued to the head surface (+ catch-lights). */
function eyes(D, head, { x = 0.066, y = 0.625, w = 0.03, h = 0.037, depth = 0.015, pupil = INK }) {
  const out = [];
  for (const s of [1, -1]) {
    const ex = x * s;
    const ez = surfaceZ(head, ex, y, depth);
    const yaw = s * Math.asin(Math.min(0.9, Math.abs(ex - head.c[0]) / head.r[0])) * 0.8;
    out.push(blob({ c: [ex, y, ez], r: [w, h, 0.018], seg: D.pick([4, 3], [6, 4], [9, 6]), rot: [0, yaw, 0] }, pupil));
    out.push(blob({ c: [ex + 0.008, y + 0.014, ez + 0.012], r: [0.0115, 0.0125, 0.006], seg: D.pick([4, 3], [4, 3], [5, 3]), rot: [0, yaw, 0] }, WHITE));
    if (D.level >= 2) {
      out.push(blob({ c: [ex - 0.009, y - 0.016, ez + 0.011], r: [0.005, 0.005, 0.004], seg: [4, 3], rot: [0, yaw, 0] }, WHITE));
    }
  }
  return out;
}

/** Soft cheek blush discs on the head surface. */
function blush(D, head, color, { x = 0.108, y = 0.565 } = {}) {
  return mirror((s) => {
    const bx = x * s;
    const bz = surfaceZ(head, bx, y, 0.004);
    return blob({ c: [bx, y, bz], r: [0.03, 0.02, 0.012], seg: D.tiny, rot: [0, s * 0.85, 0] }, color);
  });
}

function nose(D, c, r = [0.02, 0.016, 0.016], color = INK) {
  return blob({ c, r, seg: D.small, shape: (v, u) => { if (u.y > 0.3) v.x *= 0.85; } }, color);
}

/**
 * Leg chains (thigh + shin + paw). Bind pose is straight down; the foot bottom
 * sits exactly at the chain bottom (hip - L1 - L2), the same invariant the IK
 * and tests rely on.
 */
function legGeometries(D, spec, idx, o) {
  const {
    thighColor, shinColor, footColor, thighR = [0.034, 0.027], shinR = [0.025, 0.02],
    foot = { w: 0.034, h: 0.024, l: 0.052 }, toes = 0, toeColor = footColor,
  } = o;
  const out = [];
  for (const p of spec.parts) {
    if (p.role === 'thigh') {
      const hip = p.pivot;
      out.push({
        partIndex: idx.get(p.name),
        geos: [limb({
          x: hip[0], z: hip[2], yTop: hip[1], yBot: hip[1] - p.L1, rTop: thighR[0], rBot: thighR[1],
          radial: D.radial, round: D.pick(0, 1, 1),
        }, { dark: thighColor.dark, light: thighColor.light, gradient: 0.7 })],
      });
    } else if (p.role === 'shin') {
      const thigh = spec.parts[idx.get(p.parent)];
      const hip = thigh.pivot;
      const knee = hip[1] - thigh.L1;
      const bottom = knee - p.L2;
      const ankle = bottom + foot.h * 1.7;
      const geos = [
        limb({
          x: hip[0], z: hip[2], yTop: knee, yBot: ankle, rTop: shinR[0], rBot: shinR[1],
          radial: D.radial, round: D.pick(0, 1, 1), roundTop: true,
        }, { dark: shinColor, light: shinColor, gradient: 0 }),
        blob({
          c: [hip[0], bottom + foot.h * 0.8, hip[2] + foot.l * 0.42], r: [foot.w, foot.h, foot.l], seg: D.small,
          shape: (v) => { if (v.y < -foot.h * 0.8) v.y = -foot.h * 0.8; },
        }, { dark: footColor, light: footColor, gradient: 0 }),
      ];
      for (let i = 0; i < toes; i++) {
        const a = toes === 1 ? 0 : (i / (toes - 1) - 0.5) * 0.95;
        geos.push(blob({
          c: [hip[0] + Math.sin(a) * foot.l * 0.7, bottom + foot.h * 0.6, hip[2] + foot.l * 0.42 + Math.cos(a) * foot.l * 0.62],
          r: [foot.w * 0.32, foot.h * 0.6, foot.l * 0.55], seg: D.tiny, rot: [0, a, 0],
        }, toeColor));
      }
      out.push({ partIndex: idx.get(p.name), geos });
    }
  }
  return out;
}


/** Owner-coloured scarf (collar + trailing tail). Painted white. */
function scarf(D, { y = 0.455, radius = 0.13, tubeR = 0.026, z = 0.02, tail = true, squash = [1, 1, 0.92] } = {}) {
  const out = [ring({
    c: [0, y, z], radius, tube: tubeR, rot: [Math.PI / 2 + 0.22, 0, 0],
    seg: [D.pick(4, 5, 7), D.pick(8, 12, 18)], color: WHITE, squash,
  })];
  if (tail) {
    out.push(blob({
      c: [0.055, y - 0.045, z - radius * 0.92], r: [0.036, 0.075, 0.013], seg: D.pick([4, 3], [6, 4], [8, 5]),
      rot: [0.55, 0, 0.3], shape: (v, u) => { if (u.y < 0) v.x *= 1 + 0.5 * -u.y; },
    }, WHITE));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Squirrel — russet, huge curled tail, tufted ears, acorn hat
// ---------------------------------------------------------------------------

function buildSquirrel(spec, idx, v, D) {
  const torso = idx.get('torso');
  const tail = idx.get('tail');
  const head = { c: [0, 0.6, 0.03], r: [0.172, 0.15, 0.158] };
  const bodyB = { c: [0, 0.3, -0.005], r: [0.162, 0.172, 0.155] };
  const bellyW = (x, y, z, nx, ny, nz) => {
    const d = Math.hypot(x / 0.1, (y - 0.28) / 0.125);
    return ramp(1.05, 0.7, d) * ramp(0.05, 0.45, nz);
  };
  const faceW = (x, y, z, nx, ny, nz) => {
    const d = Math.hypot(x / 0.115, (y - 0.555) / 0.075);
    return ramp(1.0, 0.65, d) * ramp(0.2, 0.6, nz);
  };
  const ear = (s) => {
    const ec = [0.098 * s, 0.735, 0.0];
    const shape = (vv, u) => {
      const k = Math.max(0, u.y);
      const t = 1 - 0.7 * Math.pow(k, 0.9);
      vv.x *= t; vv.z *= 1 - 0.45 * k;
    };
    const geos = [blob({ c: ec, r: [0.046, 0.066, 0.03], seg: D.mid, shape, rot: [0, 0, -0.28 * s] }, {
      dark: v.furDark, light: v.fur, gradient: 0.8,
    })];
    geos.push(blob({ c: [ec[0] + 0.002 * s, ec[1] - 0.006, 0.014], r: [0.025, 0.04, 0.012], seg: D.tiny, shape, rot: [0, 0, -0.28 * s] }, v.blush));
    if (D.level >= 1) {
      geos.push(spike({
        at: [ec[0] + 0.03 * s, ec[1] + 0.06, 0.0], dir: [0.4 * s, 1, 0], length: 0.05, radius: 0.012,
        radial: D.pick(3, 3, 4), base: v.furDark, tip: INK,
      }));
    }
    return geos;
  };
  const tailPath = [[0, 0.33, -0.12], [0, 0.3, -0.21], [0, 0.41, -0.3], [0, 0.57, -0.31], [0, 0.69, -0.24], [0, 0.72, -0.17]];
  const tailGeo = tube({
    path: tailPath, steps: D.tubeSteps, ring: D.tubeRing,
    radius: (t) => 0.034 + 0.06 * Math.sin(Math.PI * Math.min(1, t * 0.96)),
    wobble: D.level >= 2 ? (t, th) => 0.05 * Math.sin(t * 24 + th * 2) : null,
    color: (t, th, out) => {
      out.set(v.furDark).lerp(new THREE.Color(v.fur), ramp(0.0, 0.55, t));
      out.lerp(new THREE.Color(v.cream), ramp(0.72, 0.92, t) * 0.75);
      out.multiplyScalar(0.88 + 0.12 * Math.cos(th)); // darker underside
    },
  });
  return {
    body: [
      { partIndex: torso, geos: [
        blob({ ...bodyB, seg: D.big, shape: pear }, { dark: v.furDark, light: v.fur, masks: [{ color: v.cream, w: bellyW }] }),
        blob({ c: head.c, r: head.r, seg: D.big, shape: roundHead }, { dark: v.furDark, light: v.fur, gradient: 0.6, masks: [{ color: v.cream, w: faceW }] }),
        blob({ c: [0, 0.563, 0.168], r: [0.06, 0.048, 0.05], seg: D.mid }, v.cream),
        nose(D, [0, 0.58, 0.213]),
        ...eyes(D, head, {}),
        ...blush(D, head, v.blush),
        ...ear(1), ...ear(-1),
        // little hands tucked on the chest
        ...(D.level >= 1 ? mirror((s) => blob({ c: [0.062 * s, 0.37, 0.122], r: [0.03, 0.024, 0.026], seg: D.small }, v.fur)) : []),
      ] },
      { partIndex: tail, geos: [tailGeo] },
      ...legGeometries(D, spec, idx, {
        thighColor: { dark: v.furDark, light: v.fur }, shinColor: v.furDark, footColor: '#5e3a20',
        foot: { w: 0.034, h: 0.024, l: 0.056 }, toeColor: '#4d2f19',
      }),
    ],
    accent: [
      { partIndex: torso, geos: [
        ...scarf(D),
        // acorn-cap hat between the ears
        blob({ c: [0, 0.755, 0.025], r: [0.088, 0.055, 0.088], seg: D.mid, shape: (vv, u) => { if (u.y < 0) vv.y *= 0.35; } }, WHITE),
        blob({ c: [0, 0.812, 0.025], r: [0.014, 0.026, 0.014], seg: D.tiny }, WHITE),
      ] },
    ],
  };
}

// ---------------------------------------------------------------------------
// Hedgehog — spiky dome of cones, pointy snout, round ears
// ---------------------------------------------------------------------------

function buildHedgehog(spec, idx, v, D) {
  const torso = idx.get('torso');
  const head = { c: [0, 0.575, 0.06], r: [0.148, 0.132, 0.158] };
  const bodyB = { c: [0, 0.3, -0.01], r: [0.168, 0.168, 0.162] };
  const faceW = (x, y, z, nx, ny, nz) => ramp(0.5, 0.9, nz) * ramp(0.69, 0.6, y) + ramp(0.95, 0.75, Math.hypot(x / 0.11, (y - 0.56) / 0.07)) * ramp(0.1, 0.5, nz);
  const bellyW = (x, y, z, nx, ny, nz) => ramp(1.0, 0.7, Math.hypot(x / 0.11, (y - 0.27) / 0.13)) * ramp(0.05, 0.4, nz);

  // spine dome: golden-spiral directions over the back/top, tilted backwards
  const spikes = [];
  const wanted = D.pick(14, 24, 40);
  const base = '#4a2d18';
  const domeC = [0, 0.325, -0.04];
  const domeR = [0.178, 0.178, 0.172];
  const total = Math.ceil(wanted * 2.3);
  let kept = 0;
  for (let i = 0; i < total && kept < wanted; i++) {
    const yy = 1 - (2 * (i + 0.5)) / total;
    const rr = Math.sqrt(1 - yy * yy);
    const ph = i * 2.399963;
    const d = [Math.cos(ph) * rr, yy, Math.sin(ph) * rr];
    if (d[1] < -0.12 || d[2] > 0.42 - 0.35 * Math.max(0, d[1])) continue;
    kept++;
    const dir = [d[0], d[1] * 0.9 + 0.2, d[2] - 0.55];
    const len = 0.1 + 0.025 * ((i * 7) % 3) / 2;
    spikes.push(spike({
      at: [domeC[0] + d[0] * domeR[0] * 0.92, domeC[1] + d[1] * domeR[1] * 0.92, domeC[2] + d[2] * domeR[2] * 0.92],
      dir, length: len, radius: D.pick(0.03, 0.027, 0.024), radial: D.pick(3, 4, 4),
      base: i % 2 ? '#5b3a20' : base, tip: i % 3 ? '#b58a58' : '#d3b27c',
    }));
  }
  // forehead fringe of short spikes
  for (let i = 0; i < D.pick(4, 7, 9); i++) {
    const a = (i / (D.pick(4, 7, 9) - 1) - 0.5) * 2.1;
    spikes.push(spike({
      at: [Math.sin(a) * 0.12, 0.655 + Math.cos(a) * 0.035, 0.0 + Math.cos(a) * 0.04],
      dir: [Math.sin(a) * 0.9, 0.55, -0.55], length: 0.07, radius: D.pick(0.026, 0.022, 0.02), radial: D.pick(3, 4, 4),
      base: '#5b3a20', tip: '#c9a06c',
    }));
  }

  return {
    body: [
      { partIndex: torso, geos: [
        blob({ ...bodyB, seg: D.big, shape: pear }, { dark: '#8a5c38', light: v.fur, masks: [{ color: v.cream, w: bellyW }] }),
        blob({ c: domeC, r: domeR, seg: D.mid, shape: (vv, u) => { if (u.y < -0.2) vv.y = -0.2 * domeR[1] + (vv.y + 0.2 * domeR[1]) * 0.4; } }, { dark: '#3d2514', light: '#6e4626', gradient: 0.8 }),
        blob({ c: head.c, r: head.r, seg: D.big, shape: roundHead }, { dark: '#8a5c38', light: v.fur, gradient: 0.55, masks: [{ color: v.cream, w: faceW }] }),
        // pointy snout + nose
        blob({ c: [0, 0.548, 0.2], r: [0.055, 0.048, 0.082], seg: D.mid, shape: (vv, u) => { const k = Math.max(0, u.z); vv.x *= 1 - 0.4 * k; vv.y *= 1 - 0.35 * k; } }, { dark: '#d9b384', light: v.cream, gradient: 0.5 }),
        nose(D, [0, 0.55, 0.282], [0.024, 0.02, 0.02]),
        ...eyes(D, head, { x: 0.07, y: 0.595, w: 0.028, h: 0.034 }),
        ...blush(D, head, v.blush, { x: 0.1, y: 0.535 }),
        ...mirror((s) => blob({ c: [0.105 * s, 0.685, 0.03], r: [0.034, 0.034, 0.02], seg: D.mid, rot: [0.3, 0, -0.35 * s] }, { dark: '#7a4d2c', light: v.fur, gradient: 0.7 })),
        ...mirror((s) => blob({ c: [0.105 * s, 0.685, 0.043], r: [0.02, 0.02, 0.01], seg: D.tiny, rot: [0.3, 0, -0.35 * s] }, v.blush)),
        ...mirror((s) => blob({ c: [0.062 * s, 0.36, 0.14], r: [0.028, 0.022, 0.024], seg: D.small }, '#d9b384')),
        ...spikes,
      ] },
      ...legGeometries(D, spec, idx, {
        thighColor: { dark: '#8a5c38', light: v.fur }, shinColor: '#d9b384', footColor: '#c99a6c',
        thighR: [0.036, 0.029], shinR: [0.027, 0.022],
        foot: { w: 0.033, h: 0.022, l: 0.05 }, toeColor: '#a97a50',
      }),
    ],
    accent: [
      { partIndex: torso, geos: [
        ...scarf(D, { y: 0.45, radius: 0.132 }),
        // headband across the brow
        ring({ c: [0, 0.635, 0.05], radius: 0.136, tube: 0.017, rot: [Math.PI / 2 + 0.12, 0, 0], seg: [D.pick(3, 4, 5), D.pick(9, 12, 18)], color: WHITE, squash: [1, 1, 0.95] }),
      ] },
    ],
  };
}

// ---------------------------------------------------------------------------
// Fox — pointed ears with dark tips, cheek ruffs, white-tipped brush, black socks
// ---------------------------------------------------------------------------

function buildFox(spec, idx, v, D) {
  const torso = idx.get('torso');
  const tail = idx.get('tail');
  const head = { c: [0, 0.6, 0.03], r: [0.17, 0.142, 0.15] };
  const bodyB = { c: [0, 0.3, -0.005], r: [0.15, 0.178, 0.148] };
  const sock = '#3b2417';
  const bellyW = (x, y, z, nx, ny, nz) => ramp(1.05, 0.7, Math.hypot(x / 0.085, (y - 0.29) / 0.14)) * ramp(0.05, 0.45, nz);
  const faceW = (x, y, z, nx, ny, nz) => {
    // white cheeks + muzzle sweep: lower half of the face, widening to the sides
    const low = ramp(0.6, 0.545, y);
    const side = ramp(0.04, 0.1, Math.abs(x)) * ramp(0.62, 0.55, y);
    return Math.max(low * ramp(0.1, 0.5, nz), side * ramp(-0.1, 0.4, nz));
  };
  const earShape = (vv, u) => {
    const k = Math.max(0, u.y);
    vv.x *= 1 - 0.82 * Math.pow(k, 0.85);
    vv.z *= 1 - 0.55 * k;
  };
  const ear = (s) => {
    const ec = [0.096 * s, 0.775, 0.0];
    const rot = [-0.12, 0, -0.24 * s];
    const tipY = ec[1] + 0.07;
    return [
      blob({ c: ec, r: [0.058, 0.1, 0.027], seg: D.mid, shape: earShape, rot }, {
        dark: v.furDark, light: v.fur, gradient: 0.5,
        masks: [{ color: INK, w: (x, y) => ramp(tipY - 0.03, tipY + 0.025, y) }],
      }),
      blob({ c: [ec[0] + 0.001 * s, ec[1] - 0.012, 0.016], r: [0.032, 0.066, 0.014], seg: D.tiny, shape: earShape, rot }, v.cream),
    ];
  };
  const brushPath = [[0, 0.38, -0.14], [0, 0.37, -0.24], [0, 0.43, -0.33], [0, 0.52, -0.39], [0, 0.59, -0.45]];
  const brush = tube({
    path: brushPath, steps: D.tubeSteps, ring: D.tubeRing,
    radius: (t) => 0.032 + 0.058 * Math.sin(Math.PI * Math.pow(Math.min(1, t * 0.98), 0.8)),
    wobble: D.level >= 2 ? (t, th) => 0.04 * Math.sin(t * 20 + th * 3) : null,
    color: (t, th, out) => {
      out.set(v.furDark).lerp(new THREE.Color(v.fur), ramp(0.0, 0.4, t));
      out.lerp(new THREE.Color(v.cream), ramp(0.68, 0.8, t));
      out.multiplyScalar(0.9 + 0.1 * Math.cos(th));
    },
  });
  return {
    body: [
      { partIndex: torso, geos: [
        blob({ ...bodyB, seg: D.big, shape: pear }, { dark: v.furDark, light: v.fur, masks: [{ color: v.cream, w: bellyW }] }),
        blob({ c: head.c, r: head.r, seg: D.big, shape: (vv, u) => { roundHead(vv, u); if (u.y < -0.1) { const k = 1 + 0.06 * Math.abs(u.x); vv.x *= k; } } }, {
          dark: v.furDark, light: v.fur, gradient: 0.55, masks: [{ color: v.cream, w: faceW }],
        }),
        // snout: long and tapered, cream underside
        blob({ c: [0, 0.572, 0.19], r: [0.05, 0.043, 0.088], seg: D.mid, shape: (vv, u) => { const k = Math.max(0, u.z); vv.x *= 1 - 0.45 * k; vv.y *= 1 - 0.4 * k; } }, {
          dark: v.cream, light: v.fur, gradient: 0.35,
          masks: [{ color: v.cream, w: (x, y, z, nx, ny) => ramp(0.2, -0.3, ny) }],
        }),
        nose(D, [0, 0.58, 0.272], [0.024, 0.02, 0.02]),
        ...eyes(D, head, { x: 0.066, y: 0.628, w: 0.028, h: 0.036 }),
        ...blush(D, head, v.blush, { x: 0.112, y: 0.57 }),
        ...ear(1), ...ear(-1),
        ...(D.level >= 1 ? mirror((s) => spike({
          at: [0.15 * s, 0.57, 0.035], dir: [1.1 * s, -0.25, 0.35], length: 0.065, radius: 0.026, radial: D.pick(3, 4, 4), base: v.cream, tip: v.cream,
        })) : []),
        ...mirror((s) => blob({ c: [0.06 * s, 0.37, 0.124], r: [0.028, 0.022, 0.024], seg: D.small }, v.fur)),
      ] },
      { partIndex: tail, geos: [brush] },
      ...legGeometries(D, spec, idx, {
        thighColor: { dark: v.furDark, light: v.fur }, shinColor: sock, footColor: sock,
        thighR: [0.033, 0.026], shinR: [0.023, 0.018],
        foot: { w: 0.03, h: 0.022, l: 0.05 }, toeColor: '#2b190f',
      }),
    ],
    accent: [
      { partIndex: torso, geos: [
        ...scarf(D),
        // party-hat cone with a pompom
        limb({ x: 0, z: 0.075, yTop: 0.855, yBot: 0.77, rTop: 0.004, rBot: 0.062, radial: D.pick(5, 7, 10), round: 1 }, WHITE),
        blob({ c: [0, 0.862, 0.075], r: [0.02, 0.02, 0.02], seg: D.tiny }, WHITE),
      ] },
    ],
  };
}

// ---------------------------------------------------------------------------
// Rabbit — lavender, tall inner-pink ears, buck teeth, cotton tail, big feet
// ---------------------------------------------------------------------------

function buildRabbit(spec, idx, v, D) {
  const torso = idx.get('torso');
  const headP = idx.get('head');
  const earL = idx.get('earL');
  const earR = idx.get('earR');
  const head = { c: [0, 0.6, 0.03], r: [0.17, 0.15, 0.158] };
  const bodyB = { c: [0, 0.3, -0.005], r: [0.158, 0.172, 0.155] };
  const bellyW = (x, y, z, nx, ny, nz) => ramp(1.05, 0.7, Math.hypot(x / 0.1, (y - 0.28) / 0.125)) * ramp(0.05, 0.45, nz);
  const faceW = (x, y, z, nx, ny, nz) => ramp(1.0, 0.6, Math.hypot(x / 0.1, (y - 0.565) / 0.065)) * ramp(0.2, 0.6, nz);
  const earBend = (vv, u) => {
    const k = Math.max(0, u.y);
    vv.x *= 1 - 0.38 * Math.pow(k, 1.4);
    vv.z -= 0.06 * k * k;
    if (u.y < 0) vv.x *= 1 - 0.25 * u.y * u.y;
  };
  const ear = (s) => {
    const ec = [0.075 * s, 0.885, 0.0];
    const rot = [0.08, 0, -0.1 * s];
    return [
      blob({ c: ec, r: [0.043, 0.135, 0.023], seg: D.mid, shape: earBend, rot }, {
        dark: v.furDark, light: v.fur, gradient: 0.8,
      }),
      blob({ c: [ec[0], ec[1] - 0.008, 0.012], r: [0.026, 0.1, 0.013], seg: D.tiny, shape: earBend, rot }, v.blush),
    ];
  };
  return {
    body: [
      { partIndex: torso, geos: [
        blob({ ...bodyB, seg: D.big, shape: pear }, { dark: v.furDark, light: v.fur, masks: [{ color: v.cream, w: bellyW }] }),
        // cotton tail
        blob({ c: [0, 0.27, -0.165], r: [0.065, 0.065, 0.06], seg: D.mid }, v.cream),
        ...mirror((s) => blob({ c: [0.058 * s, 0.37, 0.12], r: [0.028, 0.022, 0.024], seg: D.small }, v.fur)),
      ] },
      { partIndex: headP, geos: [
        blob({ c: head.c, r: head.r, seg: D.big, shape: roundHead }, { dark: v.furDark, light: v.fur, gradient: 0.55, masks: [{ color: v.cream, w: faceW }] }),
        blob({ c: [0, 0.557, 0.158], r: [0.062, 0.045, 0.048], seg: D.mid }, v.cream),
        nose(D, [0, 0.575, 0.2], [0.018, 0.014, 0.014], v.blush),
        ...(D.level >= 1 ? mirror((s) => blob({ c: [0.011 * s, 0.527, 0.185], r: [0.011, 0.016, 0.006], seg: [4, 3] }, WHITE)) : []),
        ...eyes(D, head, { x: 0.07, y: 0.628, w: 0.03, h: 0.038 }),
        ...blush(D, head, v.blush, { x: 0.112, y: 0.57 }),
      ] },
      { partIndex: earL, geos: ear(1) },
      { partIndex: earR, geos: ear(-1) },
      ...legGeometries(D, spec, idx, {
        thighColor: { dark: v.furDark, light: v.fur }, shinColor: v.fur, footColor: v.cream,
        thighR: [0.036, 0.028], shinR: [0.026, 0.021],
        foot: { w: 0.036, h: 0.024, l: 0.07 }, toeColor: v.cream,
      }),
    ],
    accent: [
      { partIndex: torso, geos: scarf(D) },
      { partIndex: headP, geos: [
        ring({ c: [0, 0.665, 0.03], radius: 0.146, tube: 0.017, rot: [Math.PI / 2 + 0.06, 0, 0], seg: [D.pick(3, 4, 5), D.pick(9, 12, 18)], color: WHITE, squash: [1, 1, 0.98] }),
      ] },
    ],
  };
}

// ---------------------------------------------------------------------------
// Owl — big round body, facial discs, ear tufts, hooked beak, feathered wings
// ---------------------------------------------------------------------------

function buildOwl(spec, idx, v, D) {
  const torso = idx.get('torso');
  const headP = idx.get('head');
  const wingL = idx.get('wingL');
  const wingR = idx.get('wingR');
  const head = { c: [0, 0.465, 0.02], r: [0.172, 0.15, 0.158] };
  const bodyB = { c: [0, 0.28, -0.005], r: [0.225, 0.245, 0.205] };
  const chestW = (x, y, z, nx, ny, nz) => ramp(1.0, 0.6, Math.hypot(x / 0.145, (y - 0.25) / 0.17)) * ramp(0.1, 0.5, nz);
  const featherW = (x, y, z, nx, ny, nz) => {
    // soft chevron barring on the chest
    const row = Math.sin((y - 0.1) * 60);
    const col = Math.cos(x * 70 + (row > 0 ? 0 : Math.PI));
    return 0.28 * ramp(-0.2, 0.6, row * col) * ramp(0.0, 0.4, nz) * ramp(1.2, 0.8, Math.hypot(x / 0.16, (y - 0.25) / 0.18));
  };
  const discShape = (vv, u) => { vv.z *= 1 - 0.1 * (u.x * u.x + u.y * u.y); };
  const tuft = (s) => blob({
    c: [0.118 * s, 0.608, 0.0], r: [0.04, 0.062, 0.026], seg: D.mid,
    shape: (vv, u) => { const k = Math.max(0, u.y); vv.x *= 1 - 0.75 * k; vv.z *= 1 - 0.4 * k; },
    rot: [0, 0, -0.5 * s],
  }, { dark: v.furDark, light: '#2e3a52', gradient: 0.4 });
  const wing = (s) => {
    const base = [0.222 * s, 0.255, -0.015];
    const shape = (vv, u) => {
      const k = Math.max(0, -u.y); // bottom half tapers into feather tips
      vv.z *= 1 - 0.35 * k;
      vv.x *= 1 - 0.2 * k * k;
    };
    const geos = [blob({ c: base, r: [0.04, 0.125, 0.085], seg: D.mid, shape, rot: [0.05, 0, 0.14 * s] }, {
      dark: '#2d3a54', light: v.furDark, gradient: 0.7,
    })];
    if (D.level >= 1) {
      const n = D.pick(0, 3, 4);
      for (let i = 0; i < n; i++) {
        const z = -0.05 + (i / (n - 1)) * 0.095;
        geos.push(blob({
          c: [base[0] + 0.01 * s, 0.135, base[2] + z], r: [0.022, 0.05, 0.02], seg: D.tiny,
          shape: (vv, u) => { if (u.y < 0) vv.x *= 1 + u.y * 0.5; }, rot: [0.15, 0, 0.14 * s],
        }, '#232e46'));
      }
    }
    return geos;
  };
  const eyeDisc = (s) => {
    const ex = 0.082 * s;
    const ez = surfaceZ(head, ex, 0.47, 0.01);
    const rot = [0, s * 0.45, 0];
    const geos = [
      blob({ c: [ex, 0.47, ez], r: [0.082, 0.082, 0.03], seg: D.mid, shape: discShape, rot }, { dark: '#efe2c6', light: v.cream, gradient: 0.5 }),
      // golden iris ring + pupil + catch-light
      blob({ c: [ex, 0.472, ez + 0.017], r: [0.05, 0.05, 0.016], seg: D.small, rot }, v.detail),
      blob({ c: [ex, 0.472, ez + 0.026], r: [0.03, 0.032, 0.012], seg: D.tiny, rot }, INK),
      blob({ c: [ex + 0.012, 0.487, ez + 0.036], r: [0.011, 0.012, 0.006], seg: D.tiny, rot }, WHITE),
    ];
    if (D.level >= 1) geos.push(blob({ c: [ex - 0.01, 0.457, ez + 0.035], r: [0.005, 0.005, 0.004], seg: [4, 3], rot }, WHITE));
    return geos;
  };
  const toesFor = D.pick(0, 3, 3);
  return {
    body: [
      { partIndex: torso, geos: [
        blob({ ...bodyB, seg: D.big, shape: pear }, {
          dark: v.furDark, light: v.fur,
          masks: [{ color: v.cream, w: chestW }, { color: '#9aa7bd', w: featherW }],
        }),
        // tail feathers
        ...(D.level >= 1 ? [-1, 0, 1].map((i) => blob({
          c: [i * 0.045, 0.1, -0.175], r: [0.026, 0.05, 0.016], seg: D.tiny, rot: [1.15, 0, i * -0.18],
        }, v.furDark)) : []),
      ] },
      { partIndex: headP, geos: [
        blob({ c: head.c, r: head.r, seg: D.big, shape: roundHead }, {
          dark: v.furDark, light: v.fur, gradient: 0.6,
          masks: [{ color: '#2e3a52', w: (x, y, z, nx, ny, nz) => ramp(0.53, 0.575, y) * ramp(0.2, 0.6, nz) * 0.7 }],
        }),
        ...eyeDisc(1), ...eyeDisc(-1),
        // hooked beak
        blob({ c: [0, 0.425, surfaceZ(head, 0, 0.425, -0.012) ], r: [0.026, 0.036, 0.03], seg: D.small, shape: (vv, u) => { if (u.y < 0) { vv.z += 0.025 * -u.y; vv.x *= 1 + 0.2 * u.y; } else vv.y *= 0.8; } }, '#f2a62b'),
        blob({ c: [0, 0.405, surfaceZ(head, 0, 0.425, -0.012) + 0.012], r: [0.011, 0.013, 0.012], seg: D.tiny }, '#d98a15'),
        ...blush(D, head, v.blush, { x: 0.125, y: 0.405 }),
        tuft(1), tuft(-1),
      ] },
      { partIndex: wingL, geos: wing(1) },
      { partIndex: wingR, geos: wing(-1) },
      ...legGeometries(D, spec, idx, {
        thighColor: { dark: v.furDark, light: v.furDark }, shinColor: v.detail, footColor: v.detail,
        thighR: [0.026, 0.02], shinR: [0.014, 0.012], foot: { w: 0.022, h: 0.016, l: 0.034 },
        toes: toesFor, toeColor: v.detail,
      }),
    ],
    accent: [
      { partIndex: torso, geos: scarf(D, { y: 0.35, radius: 0.205, tubeR: 0.03, z: 0.0, tail: false, squash: [1, 1, 0.9] }) },
      { partIndex: headP, geos: [
        blob({ c: [0, 0.572, 0.0], r: [0.1, 0.05, 0.1], seg: D.mid, shape: (vv, u) => { if (u.y < 0) vv.y *= 0.3; } }, WHITE),
      ] },
    ],
  };
}

export const MODEL_BUILDERS = Object.freeze({
  squirrel: buildSquirrel,
  hedgehog: buildHedgehog,
  fox: buildFox,
  rabbit: buildRabbit,
  owl: buildOwl,
});

/** Build the part-tagged geometry lists for one species at a quality tier. */
export function buildSpeciesModel(species, spec, idx, colors, tier) {
  const builder = MODEL_BUILDERS[species];
  if (!builder) throw new Error(`animal-models: unknown species "${species}"`);
  return builder(spec, idx, colors, detailFor(tier));
}
