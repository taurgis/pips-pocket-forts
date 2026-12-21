// SPDX-License-Identifier: MIT
/**
 * CANONICAL cadet-clearance sweep — single reproducible implementation shared by
 * tests/cadet-clearance-sweep.test.js (assertions) and this CLI (metrics file).
 *
 * Usage: node tools/cadet-clearance-sweep.mjs [--out <path>]
 *   Default output: docs/reference/cadet-clearance-metrics.json
 *   Exit code 1 when any no-clip / foot-lift violation is found.
 *
 * Reproducibility contract:
 *   - Fixed sample selection (SWEEP_CONFIG): 120 levels x 2 aspects x every link
 *     x 5 variants x 11 progress steps (0..1 inclusive), owner 'player'.
 *   - Fixed envelope configs (ENVELOPE_CONFIGS): 'swept' is the LIVE production
 *     default of ArticulatedCadetBatch (vertex-swept bands from
 *     src/render/animals/animal-envelope-data.js, registered through registerCadetBands);
 *     'scale-1.5' is the explicit A/B comparison (options.envelope='scale').
 *   - The bands under test are READ BACK from the clearance registry
 *     (cadetBandOverride) after constructing the real ArticulatedCadetBatch —
 *     never re-derived here — so the sweep always measures what production
 *     actually registered. Coordination with the animation agent happens only
 *     through these registry/data interfaces; no animal-motion/rig file is
 *     modified by this tool.
 *   - Output JSON contains no timestamps or wall-clock values: re-running on
 *     unchanged inputs yields byte-identical output. dataset.dataHash pins the
 *     level data; results[].bandsHash pins the registered clearance bands.
 */

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { ArticulatedCadetBatch } from '../src/render/animals/ArticulatedCadetBatch.js';
import { LEVELS } from '../src/levels/index.js';
import { ANIMAL_VARIANTS } from '../src/render/animals/animal-variants.js';
import { ENVELOPE_DATA } from '../src/render/animals/animal-envelope-data.js';
import { VARIANT_TO_SPECIES } from '../src/render/animals/animal-rig-data.js';
import {
  CADET_ORIGIN_Y,
  CADET_BOB_MAX,
  CLEARANCE_MARGIN,
  FURNITURE_TOP_Y,
  cadetBandOverride,
  resetClearanceRegistry,
} from '../src/render/animals/cadet-spatial.js';

export const SWEEP_CONFIG = Object.freeze({
  aspects: Object.freeze([Object.freeze(['landscape', 13, 10.5]), Object.freeze(['portrait', 10.5, 14.5])]),
  progressSteps: 11, // progress = step / (progressSteps - 1), 0..1 inclusive
  shortLinkMax: 2.6, // short link: L < 2.6
  longLinkMin: 3.2, // long link: L >= 3.2
  owner: 'player',
  count: 1,
  reducedMotion: true,
  maxCadets: 160,
});

/** Envelope configs under test. 'swept' = live production default; 'scale-1.5' = explicit A/B. */
export const ENVELOPE_CONFIGS = Object.freeze({
  swept: Object.freeze({}),
  'scale-1.5': Object.freeze({ envelope: 'scale', motionEnvelopeScale: 1.5 }),
});

const METHODOLOGY =
  '120 levels x 2 aspects (landscape 13x10.5, portrait 10.5x14.5) x every link x 5 variants x 11 progress steps; ' +
  'short links L<2.6, long links L>=3.2; scale from CadetBatch.computePoses (clearance cap); ' +
  'bands read back from the clearance registry after constructing the real ArticulatedCadetBatch.';

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** Dataset identity: hash of the exact level data the sweep runs on. */
export function datasetInfo() {
  let linkCount = 0;
  let towerCount = 0;
  for (const level of LEVELS) {
    linkCount += level.links.length;
    towerCount += level.towers.length;
  }
  return {
    dataHash: sha256(JSON.stringify(LEVELS)),
    levelCount: LEVELS.length,
    linkCount,
    towerCount,
  };
}

function positionsFor(level, w, d) {
  const positions = new Map();
  for (const t of level.towers) {
    positions.set(t.id, new THREE.Vector3((t.x - 0.5) * w, 0.2, (t.y - 0.5) * d));
  }
  return positions;
}

const pct = (part, whole) => (whole === 0 ? 0 : Math.round((1000 * part) / whole) / 10);

/**
 * Run one envelope config over the full canonical sample selection.
 * `batch` is the legacy CadetBatch inside the constructed ArticulatedCadetBatch
 * (the production pose source); `registeredBands[vi]` are the bands read back
 * from the registry for variant vi. Returns metrics + oracle violations.
 */
function sweepOneConfig(batch, registeredBands) {
  const minH0 = registeredBands.map((bands) => Math.min(...bands.map((b) => b.h0)));
  const stats = {
    poses: 0,
    hidden: 0,
    full: 0,
    ge05: 0,
    perAspect: {},
    short: { samples: 0, hidden: 0, ge05: 0, links: 0 },
    long: { samples: 0, hidden: 0, ge05: 0, links: 0 },
    perVariant: ANIMAL_VARIANTS.map(() => ({ samples: 0, hidden: 0, full: 0, ge05: 0 })),
  };
  const violations = { count: 0, samples: [] };
  const fullyHiddenLinks = [];
  let maxHiddenLinkLength = 0;
  const linkSeen = new Set();

  const recordViolation = (message) => {
    violations.count++;
    if (violations.samples.length < 20) violations.samples.push(message);
  };

  for (const [aspect, w, d] of SWEEP_CONFIG.aspects) {
    const aspectStats = { poses: 0, hidden: 0 };
    stats.perAspect[aspect] = aspectStats;
    for (const level of LEVELS) {
      const positions = positionsFor(level, w, d);
      for (const [a, b] of level.links) {
        const A = positions.get(a);
        const B = positions.get(b);
        if (!A || !B) continue;
        const L = Math.hypot(B.x - A.x, B.z - A.z);
        const isShort = L < SWEEP_CONFIG.shortLinkMax;
        const isLong = L >= SWEEP_CONFIG.longLinkMin;
        const linkKey = `${aspect} L${level.id} ${a}->${b}`;
        if (!linkSeen.has(linkKey)) {
          linkSeen.add(linkKey);
          if (isShort) stats.short.links++;
          if (isLong) stats.long.links++;
        }
        let linkHidden = 0;
        let linkSamples = 0;
        for (let vi = 0; vi < ANIMAL_VARIANTS.length; vi++) {
          const group = {
            from: a,
            to: b,
            owner: SWEEP_CONFIG.owner,
            count: SWEEP_CONFIG.count,
            progress: 0,
            variant: ANIMAL_VARIANTS[vi].id,
          };
          const bands = registeredBands[vi];
          const st = stats.perVariant[vi];
          for (let step = 0; step < SWEEP_CONFIG.progressSteps; step++) {
            group.progress = step / (SWEEP_CONFIG.progressSteps - 1);
            batch.computePoses([group], positions, 0);
            stats.poses++;
            aspectStats.poses++;
            st.samples++;
            linkSamples++;
            if (isShort) stats.short.samples++;
            if (isLong) stats.long.samples++;
            if (batch.poseCount === 0) {
              stats.hidden++;
              aspectStats.hidden++;
              st.hidden++;
              linkHidden++;
              if (isShort) stats.short.hidden++;
              if (isLong) stats.long.hidden++;
              continue;
            }
            const pose = batch.poses[0];
            const s = pose.scale;
            if (s >= 0.999) {
              stats.full++;
              st.full++;
            }
            if (s >= 0.5) {
              stats.ge05++;
              st.ge05++;
              if (isShort) stats.short.ge05++;
              if (isLong) stats.long.ge05++;
            }
            // Foot-lift invariant: with the consumer applying pose.footOffsetY,
            // the lowest band vertex stays at/above groundY, which itself is
            // above the furniture ceiling (road/overlay/arrow tops).
            const lowest = pose.groundY + s * (pose.footOffsetY + minH0[vi]);
            if (lowest < pose.groundY - 1e-9 || pose.groundY <= FURNITURE_TOP_Y) {
              recordViolation(
                `${linkKey} ${ANIMAL_VARIANTS[vi].id} p=${group.progress}: foot-lift lowest ${lowest.toFixed(4)} ` +
                  `(groundY ${pose.groundY}, footOffsetY ${pose.footOffsetY}, minH0 ${minH0[vi].toFixed(4)})`,
              );
            }
            // Band-level no-clip oracle against the REGISTERED bands, recomputed
            // independently from the pose for every fort circle.
            for (let f = 0; f < batch.fortCount; f++) {
              const circles = batch.fortCirclesList[f];
              for (const circle of circles) {
                const dist = Math.hypot(pose.x - (batch.fortX[f] + circle.ox), pose.z - (batch.fortZ[f] + circle.oz));
                for (const band of bands) {
                  const lo = CADET_ORIGIN_Y + s * band.h0;
                  const hi = CADET_ORIGIN_Y + CADET_BOB_MAX + s * band.h1;
                  if (lo > circle.y1 || circle.y0 > hi) continue;
                  const gap = dist - circle.r - s * band.r;
                  if (gap < CLEARANCE_MARGIN - 1e-9) {
                    recordViolation(
                      `${linkKey} ${ANIMAL_VARIANTS[vi].id} p=${group.progress}: fort ${f} gap ${gap.toFixed(4)} < margin`,
                    );
                  }
                }
              }
            }
          }
        }
        if (linkHidden > 0 && L > maxHiddenLinkLength) maxHiddenLinkLength = L;
        if (linkHidden === linkSamples && linkSamples > 0) {
          fullyHiddenLinks.push(`${linkKey} len=${L.toFixed(2)}`);
        }
      }
    }
  }

  return {
    samples: {
      poses: stats.poses,
      perAspect: Object.fromEntries(
        Object.entries(stats.perAspect).map(([k, v]) => [k, { poses: v.poses, hidden: v.hidden }]),
      ),
      shortLinks: stats.short.links,
      longLinks: stats.long.links,
    },
    metrics: {
      hiddenPct: pct(stats.hidden, stats.poses),
      ge05Pct: pct(stats.ge05, stats.poses),
      fullPct: pct(stats.full, stats.poses),
      shortHiddenPct: pct(stats.short.hidden, stats.short.samples),
      shortGe05Pct: pct(stats.short.ge05, stats.short.samples),
      longHiddenPct: pct(stats.long.hidden, stats.long.samples),
      longGe05Pct: pct(stats.long.ge05, stats.long.samples),
      maxHiddenLinkLength: Math.round(maxHiddenLinkLength * 100) / 100,
    },
    perVariant: ANIMAL_VARIANTS.map((v, vi) => ({
      id: v.id,
      samples: stats.perVariant[vi].samples,
      hiddenPct: pct(stats.perVariant[vi].hidden, stats.perVariant[vi].samples),
      fullPct: pct(stats.perVariant[vi].full, stats.perVariant[vi].samples),
      ge05Pct: pct(stats.perVariant[vi].ge05, stats.perVariant[vi].samples),
    })),
    fullyHiddenLinks,
    violations,
  };
}

/**
 * Run the canonical sweep over the given envelope configs. Constructs the real
 * ArticulatedCadetBatch per config (live registration path), reads the bands
 * back from the registry, and sweeps. Always leaves the registry reset.
 */
export function runClearanceSweep({ configs = Object.keys(ENVELOPE_CONFIGS) } = {}) {
  const results = [];
  try {
    for (const configId of configs) {
      const options = ENVELOPE_CONFIGS[configId];
      if (!options) throw new Error(`unknown envelope config "${configId}"`);
      resetClearanceRegistry();
      const art = new ArticulatedCadetBatch(new THREE.Group(), SWEEP_CONFIG.maxCadets, options);
      try {
        const batch = art.legacy;
        batch.reducedMotion = SWEEP_CONFIG.reducedMotion;
        // Read back the ACTUALLY registered production bands via the registry.
        const registeredBands = ANIMAL_VARIANTS.map((v) => cadetBandOverride(v.id));
        const missing = ANIMAL_VARIANTS.filter((v, vi) => !registeredBands[vi]).map((v) => v.id);
        if (missing.length > 0) throw new Error(`config "${configId}": no registered bands for ${missing.join(', ')}`);
        // Data-interface pin: the live default must register exactly the
        // generated vertex-swept bands for each variant's species.
        const matchesEnvelopeData = ANIMAL_VARIANTS.every((v, vi) => {
          const expected = ENVELOPE_DATA[VARIANT_TO_SPECIES[v.id]];
          return expected && JSON.stringify(registeredBands[vi]) === JSON.stringify(expected.bands);
        });
        const swept = sweepOneConfig(batch, registeredBands);
        results.push({
          config: configId,
          options,
          bandsHash: sha256(JSON.stringify(registeredBands)),
          registeredBandsMatchEnvelopeData: matchesEnvelopeData,
          ...swept,
        });
      } finally {
        art.dispose();
      }
    }
  } finally {
    resetClearanceRegistry();
  }
  return {
    methodology: METHODOLOGY,
    reproduce: 'node tools/cadet-clearance-sweep.mjs',
    dataset: datasetInfo(),
    config: SWEEP_CONFIG,
    results,
  };
}

// CLI entry point (only when run directly, not when imported by the test).
if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(`file://${process.argv[1]}`)) {
  const outIndex = process.argv.indexOf('--out');
  const outPath = outIndex >= 0
    ? process.argv[outIndex + 1]
    : fileURLToPath(new URL('../docs/reference/cadet-clearance-metrics.json', import.meta.url));
  const report = runClearanceSweep();
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`dataset ${report.dataset.dataHash.slice(0, 12)}…  levels ${report.dataset.levelCount}  links ${report.dataset.linkCount}`);
  let failed = false;
  for (const r of report.results) {
    const m = r.metrics;
    console.log(
      `${r.config.padEnd(10)} poses ${r.samples.poses}  hidden ${m.hiddenPct}%  >=0.5 ${m.ge05Pct}%  full ${m.fullPct}%  ` +
        `short>=0.5 ${m.shortGe05Pct}%  long>=0.5 ${m.longGe05Pct}%  violations ${r.violations.count}` +
        (r.config === 'swept' ? `  matchesEnvelopeData ${r.registeredBandsMatchEnvelopeData}` : ''),
    );
    if (r.violations.count > 0) {
      failed = true;
      for (const sample of r.violations.samples) console.log(`  VIOLATION ${sample}`);
    }
    for (const link of r.fullyHiddenLinks) console.log(`  fully hidden: ${link}`);
  }
  console.log(`wrote ${outPath}`);
  if (failed) process.exitCode = 1;
}
