// SPDX-License-Identifier: MIT
/**
 * CANONICAL readability metrics for the articulated-cadet production envelope,
 * plus an explicit attribution of absolute-number differences.
 *
 * Methodology identical to tests/cadet-clearance-sweep.test.js (clipping-fix
 * owner): levels x both BoardScene aspects (landscape 13x10.5, portrait
 * 10.5x14.5) x links x all five cadet variants x progress steps; short links
 * L<2.6, long links L>=3.2; scale from CadetBatch.computePoses.
 *
 * Every run records TWO identity hashes so absolute numbers are never compared
 * across different inputs silently:
 *   - datasetHash: levels (id/towers/links) + aspects + sample selection.
 *   - bandsHash:   the exact registered clearance bands of that config
 *                  (for 'production' this equals envelopeDataHash() input).
 *
 * Attribution runs (why absolute numbers moved):
 *   - levelDataset:  same sample selection on original-40 (tests/reference/
 *                    original-levels.json), current ids 1..40, and current 120
 *                    -> isolates LEVEL/DATASET changes.
 *   - sampleSelection: same dataset (current 120), different grids (full 11
 *                    steps vs mid-link only vs 12 shortest links)
 *                    -> isolates SAMPLE-SELECTION effects.
 *
 * Output: console tables + docs/reference/animation-envelope-metrics.json.
 * Usage: node tools/animation-envelope-metrics.mjs [--out <path>]
 */

import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { CadetBatch } from '../src/render/animals/CadetBatch.js';
import { LEVELS } from '../src/levels/index.js';
import { ANIMAL_VARIANTS, createCadetGeometries } from '../src/render/animals/animal-variants.js';
import { buildSpeciesRig } from '../src/render/animals/animal-rig.js';
import { VARIANT_TO_SPECIES } from '../src/render/animals/animal-rig-data.js';
import {
  cadetBands,
  registerCadetBands,
  resetClearanceRegistry,
} from '../src/render/animals/cadet-spatial.js';
import {
  registerProductionEnvelope,
  envelopeDataHash,
  hashString,
} from '../src/render/animals/animal-envelope.js';

const ASPECTS = [
  ['landscape', 13, 10.5],
  ['portrait', 10.5, 14.5],
];
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ORIGINAL40 = JSON.parse(readFileSync(`${ROOT}/tests/reference/original-levels.json`, 'utf8'));

const COLORS = {};
for (const v of ANIMAL_VARIANTS) COLORS[VARIANT_TO_SPECIES[v.id]] = v.colors;

const DATASETS = {
  'current-120': LEVELS,
  'current-1to40': LEVELS.filter((l) => l.id <= 40),
  'original-40': ORIGINAL40,
};

const SELECTIONS = {
  full: { steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], linkFilter: null },
  mid: { steps: [5], linkFilter: null },
  shortest12: { steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], linkFilter: 'shortest12' },
};

function positionsFor(level, w, d) {
  const positions = new Map();
  for (const t of level.towers) {
    positions.set(t.id, new THREE.Vector3((t.x - 0.5) * w, 0.2, (t.y - 0.5) * d));
  }
  return positions;
}

function datasetHash(datasetName, selectionName) {
  const levels = DATASETS[datasetName].map((l) => ({ id: l.id, towers: l.towers, links: l.links }));
  return hashString(JSON.stringify({
    levels,
    aspects: ASPECTS,
    selection: SELECTIONS[selectionName],
  }));
}

function scaledBands(geometries, scale) {
  const clones = geometries.map((g) => g.clone());
  for (const g of clones) g.scale(scale, 1, scale);
  const bands = cadetBands(clones);
  for (const g of clones) g.dispose();
  return bands;
}

function registerRest(scale) {
  for (const v of ANIMAL_VARIANTS) {
    const { body, accent } = createCadetGeometries(v.id);
    registerCadetBands(v.id, scaledBands([body, accent], scale));
    body.dispose();
    accent.dispose();
  }
}

const CONFIGS = {
  'rest-1.0': () => {}, // no override: CadetBatch derives bands from its own geometry
  'rest-1.15': () => registerRest(1.15),
  'rest-1.3': () => registerRest(1.3),
  'rest-1.5': () => registerRest(1.5),
  'rig-1.5': () => {
    for (const v of ANIMAL_VARIANTS) {
      const rig = buildSpeciesRig(VARIANT_TO_SPECIES[v.id], COLORS[VARIANT_TO_SPECIES[v.id]]);
      registerCadetBands(v.id, scaledBands([rig.body, rig.accent], 1.5));
      rig.body.dispose();
      rig.accent.dispose();
    }
  },
  production: () => registerProductionEnvelope(), // == ArticulatedCadetBatch default (guarded by test)
};

function linkLength(A, B) {
  return Math.hypot(B.x - A.x, B.z - A.z);
}

/** Link list for one level+aspect under a selection, with lengths. */
function selectedLinks(level, positions, selectionName) {
  const sel = SELECTIONS[selectionName];
  const links = level.links.map(([a, b]) => {
    const A = positions.get(a);
    const B = positions.get(b);
    return { a, b, L: linkLength(A, B) };
  });
  if (sel.linkFilter === 'shortest12') {
    return links.sort((x, y) => x.L - y.L).slice(0, 12);
  }
  return links;
}

function census(datasetName) {
  const out = {};
  for (const [aspect, w, d] of ASPECTS) {
    let short = 0, long = 0, total = 0;
    const lengths = [];
    for (const level of DATASETS[datasetName]) {
      const positions = positionsFor(level, w, d);
      for (const [a, b] of level.links) {
        const L = linkLength(positions.get(a), positions.get(b));
        lengths.push(L);
        total++;
        if (L < 2.6) short++;
        if (L >= 3.2) long++;
      }
    }
    lengths.sort((x, y) => x - y);
    out[aspect] = {
      links: total,
      short: short,
      long: long,
      minL: +lengths[0].toFixed(3),
      medianL: +lengths[Math.floor(lengths.length / 2)].toFixed(3),
    };
  }
  return out;
}

function runConfig(configName, datasetName, selectionName, { perVariant = false } = {}) {
  resetClearanceRegistry();
  CONFIGS[configName]();
  const batch = new CadetBatch(new THREE.Group(), 4);
  batch.reducedMotion = true;
  const bandsHash = hashString(JSON.stringify(batch.variants.map((v) => v.bands)));
  const steps = SELECTIONS[selectionName].steps;
  const stats = {
    config: configName,
    dataset: datasetName,
    selection: selectionName,
    datasetHash: datasetHash(datasetName, selectionName),
    bandsHash,
    poses: 0,
    hidden: 0,
    ge05: 0,
    full: 0,
    shortLinks: { links: 0, samples: 0, hidden: 0, ge05: 0 },
    longLinks: { links: 0, samples: 0, hidden: 0, ge05: 0 },
    perVariant: perVariant ? ANIMAL_VARIANTS.map((v) => ({ id: v.id, samples: 0, full: 0, hidden: 0 })) : null,
  };
  for (const [aspect, w, d] of ASPECTS) {
    for (const level of DATASETS[datasetName]) {
      const positions = positionsFor(level, w, d);
      for (const { a, b, L } of selectedLinks(level, positions, selectionName)) {
        const bucket = L >= 3.2 ? stats.longLinks : L < 2.6 ? stats.shortLinks : null;
        if (bucket) bucket.links++;
        for (let vi = 0; vi < ANIMAL_VARIANTS.length; vi++) {
          const group = { from: a, to: b, owner: 'player', count: 1, progress: 0, variant: ANIMAL_VARIANTS[vi].id };
          const st = stats.perVariant ? stats.perVariant[vi] : null;
          for (const step of steps) {
            group.progress = step / 10;
            batch.computePoses([group], positions, 0);
            stats.poses++;
            if (st) st.samples++;
            if (bucket) bucket.samples++;
            if (batch.poseCount === 0) {
              stats.hidden++;
              if (st) st.hidden++;
              if (bucket) bucket.hidden++;
              continue;
            }
            const s = batch.poses[0].scale;
            if (s >= 0.5) { stats.ge05++; if (bucket) bucket.ge05++; }
            if (s > 0.999) { stats.full++; if (st) st.full++; }
          }
        }
      }
    }
  }
  batch.dispose();
  resetClearanceRegistry();
  const pct = (n, d) => (d === 0 ? 0 : +(100 * n / d).toFixed(2));
  stats.summary = {
    hiddenPct: pct(stats.hidden, stats.poses),
    ge05Pct: pct(stats.ge05, stats.poses),
    fullPct: pct(stats.full, stats.poses),
    shortHiddenPct: pct(stats.shortLinks.hidden, stats.shortLinks.samples),
    shortGe05Pct: pct(stats.shortLinks.ge05, stats.shortLinks.samples),
    shortSamples: stats.shortLinks.samples,
    shortLinks: stats.shortLinks.links,
    longGe05Pct: pct(stats.longLinks.ge05, stats.longLinks.samples),
    longLinks: stats.longLinks.links,
  };
  if (perVariant) {
    stats.perVariant = stats.perVariant.map((v) => ({
      id: v.id,
      fullPct: pct(v.full, v.samples),
      hiddenPct: pct(v.hidden, v.samples),
    }));
  } else {
    delete stats.perVariant;
  }
  delete stats.shortLinks.samples;
  delete stats.longLinks.samples;
  return stats;
}

const pct1 = (n) => +n.toFixed(1);
console.log('=== CANONICAL: dataset=current-120, selection=full (11 steps) ===');
const canonical = [];
for (const name of Object.keys(CONFIGS)) {
  const r = runConfig(name, 'current-120', 'full', { perVariant: true });
  canonical.push(r);
  const s = r.summary;
  console.log(
    `${name.padEnd(10)} poses=${String(r.poses).padStart(6)} bands=${r.bandsHash} hidden=${String(s.hiddenPct).padStart(5)}%  ` +
    `ge05=${String(pct1(s.ge05Pct)).padStart(5)}%  full=${String(pct1(s.fullPct)).padStart(5)}%  ` +
    `short(L<2.6, n=${s.shortLinks}): hidden=${s.shortHiddenPct}% ge05=${pct1(s.shortGe05Pct)}%  long ge05=${pct1(s.longGe05Pct)}%`,
  );
}

console.log('\n=== ATTRIBUTION A: level/dataset changes (selection=full, same grid) ===');
const attributionDatasets = [];
for (const datasetName of ['original-40', 'current-1to40', 'current-120']) {
  const entry = { dataset: datasetName, census: census(datasetName), results: {} };
  for (const configName of ['rest-1.0', 'rig-1.5', 'production']) {
    const r = runConfig(configName, datasetName, 'full');
    entry.results[configName] = { summary: r.summary, datasetHash: r.datasetHash, bandsHash: r.bandsHash };
  }
  attributionDatasets.push(entry);
  const c = entry.census;
  console.log(`${datasetName}: short links landscape=${c.landscape.short} portrait=${c.portrait.short} | ` +
    `rest-1.0 short ge05=${pct1(entry.results['rest-1.0'].summary.shortGe05Pct)}% | ` +
    `rig-1.5=${pct1(entry.results['rig-1.5'].summary.shortGe05Pct)}% | ` +
    `production=${pct1(entry.results.production.summary.shortGe05Pct)}%`);
}

console.log('\n=== ATTRIBUTION B: sample selection (dataset=current-120, same levels) ===');
const attributionSelections = [];
for (const selectionName of ['full', 'mid', 'shortest12']) {
  const entry = { selection: selectionName, results: {} };
  for (const configName of ['rest-1.0', 'production']) {
    const r = runConfig(configName, 'current-120', selectionName);
    entry.results[configName] = { summary: r.summary, datasetHash: r.datasetHash, bandsHash: r.bandsHash };
  }
  attributionSelections.push(entry);
  console.log(`${selectionName}: rest-1.0 short ge05=${pct1(entry.results['rest-1.0'].summary.shortGe05Pct)}% ` +
    `(n=${entry.results['rest-1.0'].summary.shortSamples}) | production short ge05=${pct1(entry.results.production.summary.shortGe05Pct)}% ` +
    `(n=${entry.results.production.summary.shortSamples})`);
}

const out = {
  canonical: {
    dataset: 'current-120',
    selection: 'full',
    datasetHash: datasetHash('current-120', 'full'),
    envelopeDataHash: envelopeDataHash(),
    methodology: 'Identical to tests/cadet-clearance-sweep.test.js: levels x 2 aspects x links x 5 variants x 11 progress steps; short L<2.6, long L>=3.2; scale from CadetBatch.computePoses. production == ArticulatedCadetBatch default registration (guarded by tests/animal-envelope.test.js).',
    results: canonical,
  },
  attribution: {
    levelDataset: {
      note: 'Same sample selection (full grid) on three level datasets. Differences between original-40 / current-1to40 / current-120 are LEVEL/DATASET changes, not sample selection. original-40 = tests/reference/original-levels.json; current-1to40 verifies the original 40 are verbatim inside current LEVELS.',
      runs: attributionDatasets,
    },
    sampleSelection: {
      note: 'Same dataset (current-120), different sample grids. Differences between full / mid / shortest12 are SAMPLE-SELECTION effects, not level changes.',
      runs: attributionSelections,
    },
  },
  generatedAt: new Date().toISOString(),
};
const outPath = process.argv.includes('--out')
  ? process.argv[process.argv.indexOf('--out') + 1]
  : fileURLToPath(new URL('../docs/reference/animation-envelope-metrics.json', import.meta.url));
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`\nwrote ${outPath}`);
console.log(`canonical datasetHash=${out.canonical.datasetHash} envelopeDataHash=${out.canonical.envelopeDataHash}`);
