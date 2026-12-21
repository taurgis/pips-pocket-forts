// SPDX-License-Identifier: MIT
/**
 * Generates src/render/animals/animal-envelope-data.js (static, deterministic) by running
 * the vertex sweep in src/render/animals/animal-envelope.js over every species, and prints
 * a comparison against the ORIGINAL registration (rest rig scaled 1.5x
 * horizontally through cadetBands, incl. its march-rock tilt allowance).
 *
 * Usage: node tools/animation-envelope-sweep.mjs [--out <path>]
 * Re-run after ANY change to animal-motion.js GAITS or animal-rig.js geometry:
 * tests/animal-envelope.test.js fails on stale data (coverage check).
 */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SPECIES_IDS, VARIANT_TO_SPECIES } from '../src/render/animals/animal-rig-data.js';
import { ANIMAL_VARIANTS } from '../src/render/animals/animal-variants.js';
import { buildSpeciesRig } from '../src/render/animals/animal-rig.js';
import { sweepSpecies, bandsFromAccumulator } from '../src/render/animals/animal-envelope.js';
import { cadetBands, bandsMaxRadius } from '../src/render/animals/cadet-spatial.js';

const COLORS_BY_SPECIES = {};
for (const v of ANIMAL_VARIANTS) COLORS_BY_SPECIES[VARIANT_TO_SPECIES[v.id]] = v.colors;

const outPath = process.argv.includes('--out')
  ? process.argv[process.argv.indexOf('--out') + 1]
  : fileURLToPath(new URL('../src/render/animals/animal-envelope-data.js', import.meta.url));

const data = {};
console.log('species   samples  minY     maxY     maxR(swept)  maxR(1.5x)  lift(swept)  lift(1.5x)');
for (const species of SPECIES_IDS) {
  const acc = sweepSpecies(species);
  const result = bandsFromAccumulator(acc);
  data[species] = result;

  // Original registration for comparison: rest rig scaled 1.5x horizontally.
  const rig = buildSpeciesRig(species, COLORS_BY_SPECIES[species]);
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

  data[species].oldMaxRadius1_5 = oldMaxR;
  data[species].oldLift1_5 = oldLift;
  console.log(
    `${species.padEnd(9)} ${String(result.samples).padStart(7)}  ` +
    `${result.minY.toFixed(4)}  ${result.maxY.toFixed(4)}  ` +
    `${result.maxRadius.toFixed(4).padStart(10)}  ${oldMaxR.toFixed(4).padStart(10)}  ` +
    `${result.lift.toFixed(4).padStart(11)}  ${oldLift.toFixed(4).padStart(10)}`,
  );
}

const header = `// GENERATED FILE — do not edit by hand.
// Regenerate with: node tools/animation-envelope-sweep.mjs
// Vertex-swept motion envelopes per species (see src/render/animals/animal-envelope.js).
// bands are registration-ready for registerCadetBands(variantId, bands):
// margins included, every h1 extended by lift (clearance-model top conservativeness
// under the footOffsetY root lift). lift === the footOffsetY CadetBatch derives.
// oldMaxRadius1_5 / oldLift1_5 describe the previous blind 1.5x registration.
`;
const body = `const RAW = ${JSON.stringify(data, null, 2)};

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

export const ENVELOPE_DATA = deepFreeze(RAW);
`;
writeFileSync(outPath, header + body);
console.log(`\nwrote ${outPath}`);
