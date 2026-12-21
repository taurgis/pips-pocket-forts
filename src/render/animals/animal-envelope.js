// SPDX-License-Identifier: MIT
/**
 * Vertex-sweep motion envelopes for the articulated cadet rigs.
 *
 * The clearance model (cadet-spatial.js) covers a cadet with height-banded
 * bounding circles { h0, h1, r } registered per variant via
 * registerCadetBands(). The original ArticulatedCadetBatch registration simply
 * scaled the REST geometry 1.5x horizontally — conservative but blind: it
 * inflated every band radius (and the derived footOffsetY lift) regardless of
 * how far any part actually moves, which measurably shrank cadets on short
 * links (see docs/reference/animation-envelope-metrics.json).
 *
 * This module replaces that guess with a MEASUREMENT: it drives the real
 * AnimalMotion through deterministic scenarios (every gait blend speed, idle
 * events, land/stop transitions, reduced motion), transforms EVERY rig vertex
 * with the exact CPU mirror of the articulated vertex shader, and bins the
 * posed vertices into height bands. The resulting bands are the true motion
 * envelope — tight by construction, not by hope.
 *
 * Registration contract (handled by bandsFromAccumulator + ArticulatedCadetBatch):
 *   - h0/h1/r carry small margins (unsampled-pose coverage; CLEARANCE_MARGIN
 *     0.08 is added separately inside every clearance sum).
 *   - CadetBatch derives pose.footOffsetY = -min(h0) from the registered bands
 *     and rig agents MUST lift the root by footOffsetY * scale (coupling rule
 *     3). The clearance model evaluates band world heights as
 *     [CADET_ORIGIN_Y + s*h0, CADET_ORIGIN_Y + CADET_BOB_MAX + s*h1] — it does
 *     NOT know about that lift. The low end stays conservative (model low is
 *     below the lifted actual low), but the high end would UNDERESTIMATE the
 *     actual top by up to footOffsetY*s. bandsFromAccumulator therefore extends
 *     every band's h1 by the derived lift, restoring exact conservativeness at
 *     the top: model hi = ORIGIN + BOB_MAX + s*(h1+lift) >= actual hi =
 *     ORIGIN + lift*s + bob + s*h1 for all bob in [0, BOB_MAX].
 *   - No march-rock tilt allowance is added: the articulated root is yaw-only
 *     (legacy rock belongs to the legacy writer, which never renders these
 *     meshes); torso pitch/roll are part-level and already inside the sweep.
 *
 * Pure deterministic: no Math.random, no wall-clock. Node + browser safe.
 */

import { ANIMAL_VARIANTS } from './animal-variants.js';
import { VARIANT_TO_SPECIES, SPECIES_IDS } from './animal-rig-data.js';
import { buildSpeciesRig } from './animal-rig.js';
import { AnimalMotion, GAITS, quatRotateVec } from './animal-motion.js';
import { CADET_BOB_MAX, registerCadetBands } from './cadet-spatial.js';
import { ENVELOPE_DATA } from './animal-envelope-data.js';

export const ENVELOPE_BAND_HEIGHT = 0.1; // matches cadetBands() default
export const DEFAULT_MARGIN_R = 0.02; // wu, horizontal unsampled-pose margin
export const DEFAULT_MARGIN_Y = 0.01; // wu, vertical unsampled-pose margin

const COLORS_BY_SPECIES = {};
for (const variant of ANIMAL_VARIANTS) {
  COLORS_BY_SPECIES[VARIANT_TO_SPECIES[variant.id]] = variant.colors;
}

/** Default march speeds: cover every species' gait blend ranges + headroom. */
export const DEFAULT_SWEEP_SPEEDS = Object.freeze([
  0.1, 0.3, 0.5, 0.7, 0.9, 1.1, 1.3, 1.5, 1.8, 2.1, 2.4, 2.8,
]);

/** Fresh root-local bounds accumulator (height-banded). */
export function createBoundsAccumulator(bandHeight = ENVELOPE_BAND_HEIGHT) {
  return {
    bandHeight,
    minY: Infinity,
    maxY: -Infinity,
    maxR: 0,
    samples: 0,
    bins: new Map(), // bin index -> { h0, h1, r }
  };
}

/**
 * Transform every vertex of one part-tagged geometry by the flattened part
 * transforms in outParts — the exact CPU mirror of the vertex shader:
 *   artLocal = (v - pivot) * (scaleXZ, scaleY, scaleXZ)
 *   v' = quatRotate(artLocal, quat) + pivot
 * and call cb(x, y, z, partIndex) per posed vertex (root-local space; root yaw
 * preserves hypot(x,z) and root scale is applied uniformly afterwards).
 */
export function forEachPosedVertex(geometry, outParts, cb, scratch) {
  const pos = geometry.attributes.position.array;
  const partAttr = geometry.attributes.aPart.array;
  const v = scratch || new Float32Array(3);
  const n = partAttr.length;
  for (let i = 0; i < n; i++) {
    const part = partAttr[i];
    const o = part * 9;
    const px = outParts[o], py = outParts[o + 1], pz = outParts[o + 2];
    const sy = outParts[o + 7], sxz = outParts[o + 8];
    const j = i * 3;
    v[0] = (pos[j] - px) * sxz;
    v[1] = (pos[j + 1] - py) * sy;
    v[2] = (pos[j + 2] - pz) * sxz;
    quatRotateVec(outParts, o + 3, v, 0, v, 0);
    cb(v[0] + px, v[1] + py, v[2] + pz, part);
  }
}

/** Accumulate root-local height-banded bounds over one geometry (see above). */
export function accumulateVertexBounds(geometry, outParts, acc, scratch) {
  forEachPosedVertex(geometry, outParts, (x, y, z) => {
    if (y < acc.minY) acc.minY = y;
    if (y > acc.maxY) acc.maxY = y;
    const r = Math.hypot(x, z);
    if (r > acc.maxR) acc.maxR = r;
    const key = Math.floor(y / acc.bandHeight);
    let band = acc.bins.get(key);
    if (!band) {
      band = { h0: Infinity, h1: -Infinity, r: 0 };
      acc.bins.set(key, band);
    }
    if (y < band.h0) band.h0 = y;
    if (y > band.h1) band.h1 = y;
    if (r > band.r) band.r = r;
  }, scratch);
  acc.samples++;
}

/**
 * Drive the real motion engine through deterministic scenarios for one species
 * and accumulate posed-vertex bounds. Scenario set (all deterministic):
 *   - march at every sweep speed long enough to cover >= 1.5 full stride cycles
 *     (phase is distance-based, so time alone would under-cover slow speeds);
 *   - idle with events (tail flick / sniff / tail sway / ear twitch / owl scan)
 *     for idleSeconds;
 *   - land (progress -> 1) and stop (march -> idle) transitions;
 *   - the same again with reducedMotion = true (shorter stride, smaller amps).
 */
export function sweepSpecies(species, options = {}) {
  const {
    speeds = DEFAULT_SWEEP_SPEEDS,
    marchSeconds = 2.5,
    idleSeconds = 16,
    transitionSeconds = 1.5,
    reduced = true,
    dt = 1 / 60,
    bandHeight = ENVELOPE_BAND_HEIGHT,
    // MUST match production (ArticulatedCadetBatch sets motion.maxBob =
    // CADET_BOB_MAX): stance foot targets reach y = -bob, so an unclamped bob
    // would sweep vertices lower than any production pose and inflate the lift.
    maxBob = CADET_BOB_MAX,
    // Pose fields applied to every synthetic pose; tests use these to apply the
    // derived root lift (footOffsetY) and clearance scale while sweeping.
    footOffsetY = 0,
    scale = 1,
    onSample = null, // optional (species, outRoot, outParts, rig, pose) hook for tests
  } = options;
  const G = GAITS[species];
  if (!G) throw new Error(`animal-envelope: unknown species "${species}"`);
  const rig = buildSpeciesRig(species, COLORS_BY_SPECIES[species]);
  const acc = createBoundsAccumulator(bandHeight);
  const motion = new AnimalMotion(8);
  motion.maxBob = maxBob;
  const outRoot = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const outParts = new Float32Array(rig.partCount * 9);
  const scratch = new Float32Array(3);
  const geometries = [rig.body, rig.accent];
  const LINK = 10; // synthetic link length; keeps progress < 1 during marches

  const sample = (key, pose) => {
    motion.update(key, species, pose, outRoot, outParts);
    for (const g of geometries) accumulateVertexBounds(g, outParts, acc, scratch);
    if (onSample) onSample(species, outRoot, outParts, rig, pose);
  };

  const runPass = (reducedMotion) => {
    motion.reset();
    motion.reducedMotion = reducedMotion;
    const m = reducedMotion ? G.reducedScale : 1;
    const stride = G.strideRef * (0.35 + 0.65 * m);
    // March at every speed, long enough to cover >= 1.5 stride cycles.
    for (const speed of speeds) {
      const seconds = Math.max(marchSeconds, (1.5 * stride) / speed);
      const frames = Math.ceil(seconds / dt);
      const key = `sweep:${species}:${reducedMotion ? 'reduced' : 'normal'}:march:${speed}`;
      let distance = 0;
      for (let f = 0; f < frames; f++) {
        motion.beginFrame(dt);
        distance += speed * dt;
        sample(key, {
          progress: distance / LINK, distance, speed,
          x: distance, z: 0, groundY: 0.34, heading: 0, scale, footOffsetY,
        });
      }
    }
    // Idle with events (deterministic schedule; owl scans included).
    {
      const key = `sweep:${species}:${reducedMotion ? 'reduced' : 'normal'}:idle`;
      const frames = Math.ceil(idleSeconds / dt);
      for (let f = 0; f < frames; f++) {
        motion.beginFrame(dt);
        sample(key, {
          progress: 0.5, distance: 5, speed: 0,
          x: 5, z: 0, groundY: 0.34, heading: 0, scale, footOffsetY,
        });
      }
    }
    // Land transition (progress -> 1) then stop transition (march -> idle).
    for (const mode of ['land', 'stop']) {
      const key = `sweep:${species}:${reducedMotion ? 'reduced' : 'normal'}:${mode}`;
      let distance = 0;
      const marchFrames = Math.ceil(1 / dt);
      for (let f = 0; f < marchFrames; f++) {
        motion.beginFrame(dt);
        distance += 1.0 * dt;
        sample(key, {
          progress: distance / LINK, distance, speed: 1.0,
          x: distance, z: 0, groundY: 0.34, heading: 0, scale, footOffsetY,
        });
      }
      const frames = Math.ceil(transitionSeconds / dt);
      for (let f = 0; f < frames; f++) {
        motion.beginFrame(dt);
        sample(key, {
          progress: mode === 'land' ? 1 : distance / LINK,
          distance, speed: 0,
          x: distance, z: 0, groundY: 0.34, heading: 0, scale, footOffsetY,
        });
      }
    }
  };

  runPass(false);
  if (reduced) runPass(true);
  rig.body.dispose();
  rig.accent.dispose();
  return acc;
}

/**
 * Finalize an accumulator into registration-ready bands.
 * Returns { bands, lift, minY, maxY, maxRadius, samples } where:
 *   - bands: sorted [{ h0, h1, r }] with margins; every h1 extended by `lift`
 *     (see module doc — keeps the clearance model conservative at the top once
 *     the rig applies the footOffsetY root lift);
 *   - lift: exactly the footOffsetY CadetBatch will derive from these bands
 *     (-min h0), so tests and tools can apply the same root lift.
 */
export function bandsFromAccumulator(acc, options = {}) {
  const { marginR = DEFAULT_MARGIN_R, marginY = DEFAULT_MARGIN_Y } = options;
  const bins = [...acc.bins.values()].sort((a, b) => a.h0 - b.h0);
  if (bins.length === 0) throw new Error('animal-envelope: empty sweep accumulator');
  let minH0 = Infinity;
  let maxRadius = 0;
  for (const b of bins) {
    if (b.h0 < minH0) minH0 = b.h0;
    if (b.r > maxRadius) maxRadius = b.r;
  }
  const lift = Math.max(0, -minH0 + marginY);
  const bands = bins.map((b) => ({
    h0: b.h0 - marginY,
    h1: b.h1 + marginY + lift,
    r: b.r + marginR,
  }));
  return {
    bands,
    lift,
    minY: acc.minY,
    maxY: acc.maxY,
    maxRadius: maxRadius + marginR,
    samples: acc.samples,
  };
}

/** Convenience: full sweep + bands for one species. */
export function sweepSpeciesEnvelope(species, options = {}) {
  return bandsFromAccumulator(sweepSpecies(species, options), options);
}

// ---------------------------------------------------------------------------
// Production registration + dataset identity (for the canonical clearance sweep)
// ---------------------------------------------------------------------------

/** Deterministic FNV-1a 32-bit hash of a string, as 8 hex chars. No randomness. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Identity hash of the generated production envelope data. Canonical sweeps
 * must record this next to their dataset hash so absolute readability numbers
 * are always comparable (same levels + same sample grid + same envelope).
 */
export function envelopeDataHash() {
  return hashString(JSON.stringify(ENVELOPE_DATA));
}

/**
 * Register the PRODUCTION motion-envelope bands for all five variants — exactly
 * what ArticulatedCadetBatch does by default (options.envelope === 'swept').
 * The clipping-fix owner's canonical clearance sweep can call this one function
 * instead of constructing the render batch; tests/animal-envelope.test.js
 * guards that the two registrations never drift apart.
 * @returns {string} the envelope data hash (record it in sweep outputs)
 */
export function registerProductionEnvelope() {
  for (const variant of ANIMAL_VARIANTS) {
    const data = ENVELOPE_DATA[VARIANT_TO_SPECIES[variant.id]];
    if (!data) throw new Error(`animal-envelope: no production envelope for variant "${variant.id}"`);
    registerCadetBands(variant.id, data.bands);
  }
  return envelopeDataHash();
}

export { SPECIES_IDS };
