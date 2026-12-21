// SPDX-License-Identifier: MIT
/**
 * @file Pure flight-curve maths for hot-air-balloon air routes (no three.js).
 *
 * An "air" group (Balloon Treehouse -> any fort) used to float along the straight
 * chord. It now rides a balloon along a smooth arc that:
 *   - starts at the treehouse basket height above the source fort and ends just
 *     above the target fort's platform (so the balloon visibly lifts off / lands),
 *   - climbs to an apex that scales gently with the distance (long hops fly higher),
 *   - advances horizontally with a mild ease (never reverses: derivative > 0),
 *   - sways a little sideways and bobs vertically (zero at both ends).
 * Timing is driven purely by the simulation progress `t` (0..1); nothing here
 * touches src/core.
 */

/** Basket height above the source fort base when a balloon lifts off (treehouse platform). */
export const LIFTOFF_Y = 1.5;
/** Basket height above the target fort base when a balloon lands. */
export const LANDING_Y = 0.85;
/** Apex altitude above the straight chord (world units). */
const APEX_MIN = 2.6;
const APEX_MAX = 5.4;
const APEX_PER_LENGTH = 0.17;
const SWAY_AMPLITUDE = 0.32;
const BOB_AMPLITUDE = 0.07;
/** Ease strength of the horizontal progress (0 = linear). Keep < 1/(2*PI) for monotonic flight. */
const EASE = 0.055;

const TWO_PI = Math.PI * 2;

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Apex altitude (above the chord) for a flight of horizontal length `length`. */
export function airApex(length) {
  const h = APEX_MIN + length * APEX_PER_LENGTH;
  return h > APEX_MAX ? APEX_MAX : h;
}

/** Horizontal progress with a gentle slow-fast-slow ease; strictly increasing on [0,1]. */
export function airEase(t) {
  const c = clamp01(t);
  return c - EASE * Math.sin(TWO_PI * c);
}

/**
 * Envelope inflation / deflation scale: pops up at lift-off, relaxes into the landing.
 * Never reaches 0 so a landing balloon is still seen touching down.
 */
export function airBalloonScale(t) {
  const c = clamp01(t);
  const up = c < 0.14 ? c / 0.14 : 1;
  const down = c > 0.86 ? 1 - (c - 0.86) / 0.14 : 1;
  const k = Math.min(up, down);
  const eased = k * k * (3 - 2 * k);
  return 0.42 + 0.58 * eased;
}

/**
 * Sample the flight at progress `t`. Writes into `out` (no allocation):
 *   x,y,z       world position of the BASKET centre,
 *   gx,gy,gz    ground point directly below (for the shadow; gy = chord ground height),
 *   altitude    height above the ground point's chord (>= 0, 0 at both ends),
 *   tx,tz       horizontal tangent (unit; 0,1 if degenerate),
 *   roll        suggested sideways tilt (radians) from sway,
 *   s           eased horizontal progress.
 *
 * @param {{x:number,y?:number,z:number}} a source fort position
 * @param {{x:number,y?:number,z:number}} b target fort position
 * @param {number} t simulation progress 0..1
 * @param {object} out reused sample record
 * @param {number} [phase] per-balloon phase for sway/bob
 * @param {number} [time] seconds (0 freezes sway/bob: reduced motion)
 */
export function sampleAirFlight(a, b, t, out, phase = 0, time = 0) {
  const ay = a.y || 0;
  const by = b.y || 0;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L = Math.hypot(dx, dz) || 1e-6;
  const ux = dx / L;
  const uz = dz / L;
  const c = clamp01(t);
  const s = airEase(c);
  const env = Math.sin(Math.PI * s); // 0 at both ends
  const apex = airApex(L);
  const baseY = (ay + LIFTOFF_Y) + ((by + LANDING_Y) - (ay + LIFTOFF_Y)) * s;
  const sway = Math.sin(time * 1.15 + phase) * SWAY_AMPLITUDE * env;
  const bob = Math.sin(time * 2.3 + phase * 1.7) * BOB_AMPLITUDE * env;
  out.s = s;
  out.altitude = apex * env;
  out.gx = a.x + dx * s + uz * sway;
  out.gz = a.z + dz * s - ux * sway;
  out.gy = ay + (by - ay) * s;
  out.x = out.gx;
  out.z = out.gz;
  out.y = baseY + out.altitude + bob;
  // Tangent of the horizontal motion (ds/dt > 0 so direction == chord direction).
  out.tx = ux;
  out.tz = uz;
  out.roll = Math.cos(time * 1.15 + phase) * 0.12 * env;
  return out;
}

/** Shadow radius multiplier (1 on the ground, shrinking with altitude). */
export function shadowScale(altitude) {
  return 1 / (1 + altitude * 0.22);
}

/** Shadow strength 0..1 (fades with altitude). */
export function shadowStrength(altitude) {
  const k = 1 - altitude / 7;
  return k < 0.18 ? 0.18 : k;
}
