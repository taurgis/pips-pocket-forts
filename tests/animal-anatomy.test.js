import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RIG_SPECS, SPECIES_IDS, CADET_SCALE } from '../src/game/animal-rig-data.js';
import { buildSpeciesRig } from '../src/game/animal-rig.js';
import { ANIMAL_VARIANTS } from '../src/game/animal-variants.js';
import { VARIANT_TO_SPECIES } from '../src/game/animal-rig-data.js';

/**
 * Anatomy regression: "does the fox have four feet?" — yes, and this test
 * locks it at two levels:
 *   1. RIG_SPECS: exact leg chains per species (unique FL/FR/HL/HR ids,
 *      thigh->shin parenting, left/right and fore/aft pivot placement).
 *   2. REAL MERGED GEOMETRY: every thigh part contains exactly one cylinder
 *      and every shin part exactly one cylinder + ONE foot sphere, verified by
 *      exact non-indexed vertex counts (radius-independent) plus the foot
 *      bottom sitting exactly at the chain bottom. Duplicate or missing foot
 *      primitives change these counts and fail the test.
 *
 * The animal is officially a FOX (variant fox-den), not a wolf; side views
 * naturally show mainly the two near-side legs (far-side occlusion is normal
 * quadruped anatomy) — multi-angle browser evidence lives in
 * docs/reference/anatomy-*.png (tools/vibration-probe.html?mode=anatomy).
 */

const COLORS = {};
for (const v of ANIMAL_VARIANTS) COLORS[VARIANT_TO_SPECIES[v.id]] = v.colors;

const EXPECTED_LEGS = {
  squirrel: ['FL', 'FR', 'HL', 'HR'],
  hedgehog: ['FL', 'FR', 'HL', 'HR'],
  fox: ['FL', 'FR', 'HL', 'HR'],
  rabbit: ['FL', 'FR', 'HL', 'HR'],
  owl: ['L', 'R'],
};

// Vertex counts are independent of radii/lengths for fixed segment counts.
const CYL = new THREE.CylinderGeometry(1, 1, 1, 4, 1, true).toNonIndexed().attributes.position.count;
const FOOT = new THREE.SphereGeometry(1, 4, 3).toNonIndexed().attributes.position.count;

function partVertices(geometry, partIndex) {
  const pos = geometry.attributes.position.array;
  const parts = geometry.attributes.aPart.array;
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== partIndex) continue;
    out.push([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]);
  }
  return out;
}

test('leg chains per species: exact count, unique ids, correct parenting and placement', () => {
  for (const species of SPECIES_IDS) {
    const spec = RIG_SPECS[species];
    const expected = EXPECTED_LEGS[species];
    const thighs = spec.parts.filter((p) => p.role === 'thigh');
    const shins = spec.parts.filter((p) => p.role === 'shin');
    assert.equal(thighs.length, expected.length, `${species}: thigh count`);
    assert.equal(shins.length, expected.length, `${species}: shin count`);
    assert.deepEqual(thighs.map((p) => p.leg).sort(), [...expected].sort(), `${species}: thigh leg ids`);
    assert.deepEqual(shins.map((p) => p.leg).sort(), [...expected].sort(), `${species}: shin leg ids`);
    assert.equal(new Set(thighs.map((p) => p.name)).size, thighs.length, `${species}: unique thigh names`);
    assert.equal(new Set(shins.map((p) => p.name)).size, shins.length, `${species}: unique shin names`);
    for (const shin of shins) {
      const thigh = thighs.find((t) => t.leg === shin.leg);
      assert.ok(thigh, `${species}: shin ${shin.name} has a matching thigh`);
      assert.equal(shin.parent, thigh.name, `${species}: ${shin.name} parent`);
      // shin pivot sits exactly at the knee (hip minus thigh length)
      assert.ok(Math.abs(shin.pivot[1] - (thigh.pivot[1] - thigh.L1)) < 1e-12, `${species}: knee pivot`);
      assert.equal(shin.pivot[0], thigh.pivot[0], `${species}: knee x`);
      assert.equal(shin.pivot[2], thigh.pivot[2], `${species}: knee z`);
    }
    for (const thigh of thighs) {
      const [x, , z] = thigh.pivot;
      if (thigh.leg.endsWith('L')) assert.ok(x > 0, `${species}: ${thigh.leg} is left (x>0)`);
      if (thigh.leg.endsWith('R')) assert.ok(x < 0, `${species}: ${thigh.leg} is right (x<0)`);
      if (thigh.leg.startsWith('F')) assert.ok(z > 0, `${species}: ${thigh.leg} is fore (z>0)`);
      if (thigh.leg.startsWith('H')) assert.ok(z < 0, `${species}: ${thigh.leg} is hind (z<0)`);
      const shin = shins.find((s) => s.leg === thigh.leg);
      assert.ok(thigh.L1 > 0 && shin?.L2 > 0, `${species}: bone lengths positive`);
    }
    // left/right pairs are symmetric in |x|
    for (const leg of expected) {
      if (!leg.endsWith('L')) continue;
      const l = thighs.find((t) => t.leg === leg);
      const r = thighs.find((t) => t.leg === leg.replace(/L$/, 'R'));
      assert.ok(r, `${species}: matching right leg for ${leg}`);
      assert.ok(Math.abs(Math.abs(l.pivot[0]) - Math.abs(r.pivot[0])) < 1e-12, `${species}: symmetric stance`);
    }
  }
});

test('real geometry: every leg chain has exactly one thigh cylinder and one shin cylinder + ONE foot sphere', () => {
  for (const species of SPECIES_IDS) {
    const spec = RIG_SPECS[species];
    const rig = buildSpeciesRig(species, COLORS[species]);
    const idx = new Map(spec.parts.map((p, i) => [p.name, i]));
    for (const part of spec.parts) {
      if (part.role !== 'thigh' && part.role !== 'shin') continue;
      const verts = partVertices(rig.body, idx.get(part.name));
      if (part.role === 'thigh') {
        assert.equal(verts.length, CYL, `${species}/${part.name}: exactly one thigh cylinder (got ${verts.length}, want ${CYL})`);
      } else {
        assert.equal(verts.length, CYL + FOOT,
          `${species}/${part.name}: exactly one shin cylinder + ONE foot sphere (got ${verts.length}, want ${CYL}+${FOOT})`);
        // foot bottom sits exactly at the chain bottom (hip - L1 - L2), scaled
        const thigh = spec.parts.find((p) => p.name === part.parent);
        const expectedBottom = (thigh.pivot[1] - thigh.L1 - part.L2) * CADET_SCALE;
        const minY = Math.min(...verts.map((v) => v[1]));
        assert.ok(Math.abs(minY - expectedBottom) < 1e-6,
          `${species}/${part.name}: foot bottom ${minY} != chain bottom ${expectedBottom}`);
        // the foot reaches forward of the shin cylinder (visible toe)
        const maxZ = Math.max(...verts.map((v) => v[2]));
        assert.ok(maxZ > part.pivot[2] * CADET_SCALE, `${species}/${part.name}: foot toe reaches forward`);
      }
    }
    rig.body.dispose();
    rig.accent.dispose();
  }
});

test('accent geometry contains no leg/foot primitives (owner color never paints feet)', () => {
  for (const species of SPECIES_IDS) {
    const spec = RIG_SPECS[species];
    const rig = buildSpeciesRig(species, COLORS[species]);
    const idx = new Map(spec.parts.map((p, i) => [p.name, i]));
    const legPartIndices = new Set(
      spec.parts.map((p, i) => (p.role === 'thigh' || p.role === 'shin' ? i : -1)).filter((i) => i >= 0),
    );
    const parts = rig.accent.attributes.aPart.array;
    for (let i = 0; i < parts.length; i++) {
      assert.ok(!legPartIndices.has(parts[i]), `${species}: accent vertex tagged as leg part ${parts[i]}`);
    }
    assert.ok(idx.size > 0);
    rig.body.dispose();
    rig.accent.dispose();
  }
});
