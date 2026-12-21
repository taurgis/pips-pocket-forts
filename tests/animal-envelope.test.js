// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ENVELOPE_DATA } from '../src/render/animals/animal-envelope-data.js';
import {
  sweepSpecies,
  bandsFromAccumulator,
  forEachPosedVertex,
  DEFAULT_SWEEP_SPEEDS,
  registerProductionEnvelope,
  envelopeDataHash,
  hashString,
} from '../src/render/animals/animal-envelope.js';
import { buildSpeciesRig } from '../src/render/animals/animal-rig.js';
import { ANIMAL_VARIANTS } from '../src/render/animals/animal-variants.js';
import { VARIANT_TO_SPECIES, SPECIES_IDS, RIG_SPECS, CADET_SCALE } from '../src/render/animals/animal-rig-data.js';
import { cadetBands, bandsMaxRadius, resetClearanceRegistry } from '../src/render/animals/cadet-spatial.js';
import { GAITS } from '../src/render/animals/animal-motion.js';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { ArticulatedCadetBatch } from '../src/render/animals/ArticulatedCadetBatch.js';

const COLORS = {};
for (const v of ANIMAL_VARIANTS) COLORS[VARIANT_TO_SPECIES[v.id]] = v.colors;

// Coarse but deterministic SUBSET of the generation scenarios: speeds are a
// subset of DEFAULT_SWEEP_SPEEDS and shorter idle/transition windows are
// prefixes of the same deterministic trajectories, so every coarse vertex must
// be covered by the generated static bands. If anyone edits GAITS or rig
// geometry without regenerating, this coverage check fails (stale data guard).
const COARSE = {
  speeds: [0.3, 1.0, 2.4],
  marchSeconds: 1.2,
  idleSeconds: 6,
  transitionSeconds: 0.8,
  reduced: true,
};

const GROUND_Y = 0.34; // mirrors the synthetic poses in sweepSpecies

function assertCovered(species, data, x, y, z) {
  for (const b of data.bands) {
    if (y >= b.h0 - 1e-9 && y <= b.h1 + 1e-9 && Math.hypot(x, z) <= b.r + 1e-9) return;
  }
  assert.fail(`${species}: posed vertex (${x.toFixed(4)}, ${y.toFixed(4)}, ${z.toFixed(4)}) outside swept bands`);
}

test('envelope data: all species present, bands sorted, lift matches CadetBatch derivation', () => {
  for (const species of SPECIES_IDS) {
    const data = ENVELOPE_DATA[species];
    assert.ok(data, `${species}: missing envelope data`);
    assert.ok(data.samples > 1000, `${species}: suspiciously few sweep samples (${data.samples})`);
    assert.ok(data.bands.length >= 3, `${species}: too few bands`);
    let minH0 = Infinity;
    let maxR = 0;
    for (let i = 0; i < data.bands.length; i++) {
      const b = data.bands[i];
      if (i > 0) assert.ok(b.h0 >= data.bands[i - 1].h0 - 1e-12, `${species}: bands not sorted`);
      if (b.h0 < minH0) minH0 = b.h0;
      if (b.r > maxR) maxR = b.r;
      assert.ok(b.h1 > b.h0, `${species}: degenerate band`);
      assert.ok(b.r > 0, `${species}: zero-radius band`);
    }
    // CadetBatch derives footOffsetY = -min(h0) from the registered bands; the
    // generated lift must match exactly so tests/tools apply the same root lift.
    assert.ok(Math.abs(data.lift - Math.max(0, -minH0)) < 1e-9, `${species}: lift != -min(h0)`);
    assert.ok(Math.abs(data.maxRadius - maxR) < 1e-9, `${species}: maxRadius != max(band.r)`);
    assert.ok(data.lift > 0, `${species}: rig dips below its origin, lift must be positive`);
  }
});

test('static swept bands cover a fresh deterministic sweep (no clipping, stale-data guard)', () => {
  for (const species of SPECIES_IDS) {
    const data = ENVELOPE_DATA[species];
    let checked = 0;
    sweepSpecies(species, {
      ...COARSE,
      onSample: (sp, outRoot, outParts, rig) => {
        for (const g of [rig.body, rig.accent]) {
          forEachPosedVertex(g, outParts, (x, y, z) => {
            assertCovered(species, data, x, y, z);
            checked++;
          });
        }
      },
    });
    assert.ok(checked > 10000, `${species}: only ${checked} vertices checked`);
  }
});

test('root lift keeps every posed vertex at/above groundY (anti-sink, rule 3)', () => {
  // End-to-end through the real root computation: pose.footOffsetY = the
  // generated lift, outRoot.y = groundY + lift*scale + bob (animal-motion.js).
  // World vertex y = outRoot.y + scale * localY must stay >= groundY for every
  // posed vertex, at full and reduced clearance scale. The pre-fix root
  // (groundY + bob, no lift) fails this for every species.
  for (const species of SPECIES_IDS) {
    const data = ENVELOPE_DATA[species];
    for (const scale of [1, 0.5]) {
      let minWorldY = Infinity;
      sweepSpecies(species, {
        ...COARSE,
        footOffsetY: data.lift,
        scale,
        onSample: (sp, outRoot, outParts, rig) => {
          for (const g of [rig.body, rig.accent]) {
            forEachPosedVertex(g, outParts, (x, y, z) => {
              const worldY = outRoot.y + outRoot.scale * y;
              if (worldY < minWorldY) minWorldY = worldY;
            });
          }
        },
      });
      assert.ok(minWorldY >= GROUND_Y - 1e-9,
        `${species} scale ${scale}: lowest world vertex ${minWorldY.toFixed(5)} below groundY ${GROUND_Y}`);
      assert.ok(minWorldY > 0.315, `${species}: vertex reaches road top (0.315)`);
    }
  }
});

test('swept envelope is horizontally tighter than the old blind 1.5x registration', () => {
  console.log('    species   maxR(swept)  maxR(1.5x)  lift(swept)  lift(1.5x)');
  for (const species of SPECIES_IDS) {
    const data = ENVELOPE_DATA[species];
    const rig = buildSpeciesRig(species, COLORS[species]);
    const body = rig.body.clone();
    const accent = rig.accent.clone();
    body.scale(1.5, 1, 1.5);
    accent.scale(1.5, 1, 1.5);
    const oldBands = cadetBands([body, accent]);
    const oldMaxR = bandsMaxRadius(oldBands);
    let oldMinH0 = Infinity;
    for (const b of oldBands) if (b.h0 < oldMinH0) oldMinH0 = b.h0;
    const oldLift = Math.max(0, -oldMinH0);
    body.dispose();
    accent.dispose();
    rig.body.dispose();
    rig.accent.dispose();
    console.log(`    ${species.padEnd(9)} ${data.maxRadius.toFixed(4).padStart(10)}  ${oldMaxR.toFixed(4).padStart(10)}  ${data.lift.toFixed(4).padStart(11)}  ${oldLift.toFixed(4).padStart(10)}`);
    // Owl wings flare wider than the 1.5x rest silhouette of the slimmer v2 wings, so allow 5% slack.
    assert.ok(data.maxRadius < oldMaxR * 1.05,
      `${species}: swept radius ${data.maxRadius.toFixed(4)} not tighter than 1.5x ${oldMaxR.toFixed(4)}`);
    // The old registration under-covered the vertical motion (rotating feet dip
    // below the rest pose): the swept lift must be >= the old one, otherwise
    // feet would sink even with the root lift applied.
    assert.ok(data.lift >= oldLift - 1e-9,
      `${species}: swept lift ${data.lift.toFixed(4)} under-covers vs old ${oldLift.toFixed(4)}`);
  }
});

test('rest pose is covered by the swept bands', () => {
  for (const species of SPECIES_IDS) {
    const data = ENVELOPE_DATA[species];
    const rig = buildSpeciesRig(species, COLORS[species]);
    // Rest part transforms: pivot = rest pivot, identity quat, unit scale.
    const outParts = new Float32Array(rig.partCount * 9);
    for (let i = 0; i < rig.partCount; i++) {
      outParts[i * 9] = rig.restPivotsWorld[i * 3];
      outParts[i * 9 + 1] = rig.restPivotsWorld[i * 3 + 1];
      outParts[i * 9 + 2] = rig.restPivotsWorld[i * 3 + 2];
      outParts[i * 9 + 6] = 1; // quat w
      outParts[i * 9 + 7] = 1; // scaleY
      outParts[i * 9 + 8] = 1; // scaleXZ
    }
    for (const g of [rig.body, rig.accent]) {
      forEachPosedVertex(g, outParts, (x, y, z) => assertCovered(species, data, x, y, z));
    }
    rig.body.dispose();
    rig.accent.dispose();
  }
});

test('sweep is deterministic: identical scenarios produce identical bands', () => {
  for (const species of SPECIES_IDS) {
    const a = bandsFromAccumulator(sweepSpecies(species, COARSE));
    const b = bandsFromAccumulator(sweepSpecies(species, COARSE));
    assert.equal(JSON.stringify(a.bands), JSON.stringify(b.bands), `${species}: non-deterministic sweep`);
    assert.equal(a.lift, b.lift);
  }
});

test('production registration helper matches the ArticulatedCadetBatch default', () => {
  // The clipping-fix owner's canonical sweep registers the production envelope
  // via registerProductionEnvelope(); the game registers it via the batch
  // constructor. This test locks the two together so absolute sweep numbers
  // always describe what players actually see.
  resetClearanceRegistry();
  try {
    const hash = registerProductionEnvelope();
    assert.equal(hash, envelopeDataHash(), 'helper returns the envelope data hash');
    assert.match(hash, /^[0-9a-f]{8}$/, 'hash is 8 hex chars');
    const legacyOnly = new CadetBatch(new THREE.Group(), 4);
    const helperBands = legacyOnly.variants.map((v) => JSON.stringify(v.bands));
    legacyOnly.dispose();

    resetClearanceRegistry();
    const batch = new ArticulatedCadetBatch(new THREE.Group(), 8);
    const batchBands = batch.legacy.variants.map((v) => JSON.stringify(v.bands));
    batch.dispose();

    assert.deepEqual(helperBands, batchBands, 'helper registration drifted from the batch default');
    ANIMAL_VARIANTS.forEach((v, vi) => {
      const species = VARIANT_TO_SPECIES[v.id];
      assert.equal(batchBands[vi], JSON.stringify(ENVELOPE_DATA[species].bands),
        `${v.id}: batch bands != generated envelope data`);
    });
  } finally {
    resetClearanceRegistry();
  }
});

test('hashString is deterministic and well-formed', () => {
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
  assert.match(hashString(''), /^[0-9a-f]{8}$/);
  assert.match(envelopeDataHash(), /^[0-9a-f]{8}$/);
});

test('default sweep speeds cover every gait blend range with headroom', () => {
  // Guards the scenario design: if a blend range extends beyond the sweep
  // speeds, high-speed gait poses would be missing from the envelope.
  for (const species of SPECIES_IDS) {
    const G = GAITS[species];
    const maxSpeed = Math.max(...DEFAULT_SWEEP_SPEEDS);
    for (const blend of G.blends) {
      assert.ok(blend.range[1] <= maxSpeed,
        `${species}: blend range ${blend.range} exceeds sweep speeds (max ${maxSpeed})`);
    }
  }
});
