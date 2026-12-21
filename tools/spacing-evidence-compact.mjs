// SPDX-License-Identifier: MIT
/** Compact read-only spacing evidence; no game/level files are changed. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REF = join(ROOT, 'docs/reference');
const TMP = process.env.ANIMAL_EVIDENCE_TMP || '/tmp';
const readTmp = (name) => JSON.parse(readFileSync(join(TMP, name), 'utf8'));
const writeJson = (name, value, compact = false) => writeFileSync(join(REF, name),
  `${JSON.stringify(value, null, compact ? 0 : 2)}\n`);
const fileMeta = (path) => ({ bytes: readFileSync(path).length, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') });
const tmpMeta = (name) => ({ path: join(TMP, name), ...fileMeta(join(TMP, name)) });
const refMeta = (name) => ({ path: `docs/reference/${name}`, ...fileMeta(join(REF, name)) });
const countBy = (rows, key) => rows.reduce((out, row) => {
  const k = key(row); out[k] = (out[k] || 0) + 1; return out;
}, {});
const linkKey = (r) => [r.levelId, r.aspect, r.from, r.to].join('|');
const runKey = (r) => [r.levelId, r.aspect, r.from, r.to, r.species, r.reducedMotion].join('|');

const full = readTmp('animal-fullscale-layout-metrics-v4.json');
const dynamic = readTmp('animal-spacing-metrics-final-v2.json');
const balance = readTmp('animal-spacing-balance-alternatives-final-v3.json');

function slimRecord(r, includeClearIntervals = false) {
  if (includeClearIntervals) return r;
  const { clearIntervals, ...rest } = r;
  return rest;
}

const targetedLink = (r) =>
  (r.levelId === 103 && r.aspect === 'mobile-390x844' && [[r.from, r.to]].some(([a, b]) => (a === 'q' && b === 'e1') || (a === 'e1' && b === 'q'))) ||
  (r.levelId === 107 && r.aspect === 'mobile-390x844' && ((r.from === 'n1' && r.to === 'n5') || (r.from === 'n5' && r.to === 'n1'))) ||
  (r.levelId === 108 && r.aspect === 'desktop-1280x800' && ((r.from === 'q' && r.to === 'e3') || (r.from === 'e3' && r.to === 'q')));

const recordsByLink = new Map();
for (const r of full.records) {
  const key = linkKey(r);
  if (!recordsByLink.has(key)) recordsByLink.set(key, []);
  recordsByLink.get(key).push(r);
}

const levelAspectGroups = new Map();
for (const r of full.records) {
  const key = `${r.levelId}|${r.aspect}`;
  if (!levelAspectGroups.has(key)) levelAspectGroups.set(key, []);
  levelAspectGroups.get(key).push(r);
}
const levelAspectSummary = [...levelAspectGroups.entries()].map(([key, rows]) => {
  const [levelId, aspect] = key.split('|');
  const links = new Map();
  for (const r of rows) {
    const k = linkKey(r);
    if (!links.has(k)) links.set(k, []);
    links.get(k).push(r);
  }
  let allSpeciesNoCenterPointDirectedLinks = 0;
  let anySpeciesNoCenterPointDirectedLinks = 0;
  for (const linkRows of links.values()) {
    const none = linkRows.filter((r) => !r.longestInterval).length;
    if (none > 0) anySpeciesNoCenterPointDirectedLinks++;
    if (none === linkRows.length) allSpeciesNoCenterPointDirectedLinks++;
  }
  const worst = [...rows].sort((a, b) => b.fullScaleDeficit - a.fullScaleDeficit)[0];
  return {
    levelId: Number(levelId), aspect,
    records: rows.length,
    directedLinks: links.size,
    fullScaleCurrentConvoyFeasibleRecords: rows.filter((r) => r.fullScaleCurrentConvoyFeasible).length,
    currentGeometricFullScaleAndLengthSufficientRecords: rows.filter((r) => r.current.geometricFullScaleAndLengthSufficient).length,
    currentProductionSampledFullScaleAndLengthSufficientRecords: rows.filter((r) => r.current.productionSampledFullScaleAndLengthSufficient).length,
    midpointHiddenRecords: rows.filter((r) => r.current.midpointHidden).length,
    layoutClasses: countBy(rows, (r) => r.layoutClass),
    allSpeciesNoCenterPointDirectedLinks,
    anySpeciesNoCenterPointDirectedLinks,
    endpointCandidateRecords: rows.filter((r) => r.endpointSeparationCandidate).length,
    endpointCandidatesWithinZeroOne: rows.filter((r) => r.endpointSeparationCandidate?.withinZeroOne).length,
    endpointCandidatesOutsideZeroOne: rows.filter((r) => r.endpointSeparationCandidate && !r.endpointSeparationCandidate.withinZeroOne).length,
    worstDeficit: worst ? {
      from: worst.from, to: worst.to, species: worst.species,
      fullScaleDeficit: worst.fullScaleDeficit,
      requiredSegmentCurrentRules: worst.requiredSegmentCurrentRules,
      longestFullScaleClearSegment: worst.longestFullScaleClearSegment,
    } : null,
  };
}).sort((a, b) => a.levelId - b.levelId || a.aspect.localeCompare(b.aspect));

const noCenterPointLinks = [...recordsByLink.entries()]
  .filter(([, rows]) => rows.every((r) => !r.longestInterval))
  .map(([key, rows]) => ({
    key,
    levelId: rows[0].levelId, aspect: rows[0].aspect, from: rows[0].from, to: rows[0].to,
    selectionBucket: rows[0].selectionBucket,
    species: rows.map((r) => slimRecord(r)),
  }))
  .sort((a, b) => a.levelId - b.levelId || a.aspect.localeCompare(b.aspect) || a.from.localeCompare(b.from));

const endpointRows = full.records.filter((r) => r.endpointSeparationCandidate);
const endpointCandidateSummary = {};
for (const aspect of [...new Set(endpointRows.map((r) => r.aspect))]) {
  for (const species of [...new Set(endpointRows.map((r) => r.species))]) {
    const rows = endpointRows.filter((r) => r.aspect === aspect && r.species === species);
    endpointCandidateSummary[`${aspect}|${species}`] = {
      records: rows.length,
      withinZeroOne: rows.filter((r) => r.endpointSeparationCandidate.withinZeroOne).length,
      outsideZeroOne: rows.filter((r) => !r.endpointSeparationCandidate.withinZeroOne).length,
      affectedLevelIds: [...new Set(rows.map((r) => r.levelId))].sort((a, b) => a - b),
      maxWorldDistance: Math.max(...rows.map((r) => r.endpointSeparationCandidate.worldDistance)),
      caveat: 'local estimate only; incident links, all other forts, graph identity and full layout/oracle sweeps must be re-run before any coordinate edit',
    };
  }
}

const slimRoute = (r) => ({
  levelId: r.levelId, aspect: r.aspect, selectionBucket: r.selectionBucket,
  from: r.from, to: r.to, species: r.species,
  requiredSegmentCurrentRules: r.requiredSegmentCurrentRules,
  longestFullScaleClearSegment: r.longestFullScaleClearSegment,
  found: r.result.found, reason: r.result.reason,
  length: r.result.length, shortestPathLength: r.result.shortestPathLength,
  lengthSufficientForCurrentRules: r.result.lengthSufficientForCurrentRules,
  selectedPath: r.result.selectedPath, detourRatio: r.result.detourRatio,
  shortestPathDetourRatio: r.result.shortestPathDetourRatio,
  safeSpecies: r.result.safeSpecies, allSpeciesSafe: r.result.allSpeciesSafe,
  allPointsWithinWorldBounds: r.result.allPointsWithinWorldBounds,
});

const fullscaleEvidence = {
  measuredAt: full.measuredAt,
  datasetHash: full.datasetHash,
  envelopeDataHash: full.envelopeDataHash,
  bandsHash: full.bandsHash,
  methodology: full.methodology,
  summary: full.summary,
  routeSummary: full.routeSummary,
  allSpeciesRouteSummary: full.allSpeciesRouteSummary,
  levelAspectSummary,
  coverage: {
    records: full.records.length,
    midpointHiddenRecords: full.records.filter((r) => r.current.midpointHidden).length,
    directedLinks: recordsByLink.size,
    levelAspectRows: levelAspectSummary.length,
    anySpeciesNoCenterPointDirectedLinks: [...recordsByLink.values()].filter((rows) => rows.some((r) => !r.longestInterval)).length,
    allSpeciesNoCenterPointDirectedLinks: noCenterPointLinks.length,
    allSpeciesNoCenterPointLevelIds: [...new Set(noCenterPointLinks.map((r) => r.levelId))].sort((a, b) => a - b),
    speciesRoutingAttempts: full.routing.length,
    allSpeciesRoutingAttempts: full.allSpeciesRouting.length,
    endpointCandidateRecords: endpointRows.length,
    endpointCandidatesWithinZeroOne: endpointRows.filter((r) => r.endpointSeparationCandidate.withinZeroOne).length,
    endpointCandidatesOutsideZeroOne: endpointRows.filter((r) => !r.endpointSeparationCandidate.withinZeroOne).length,
  },
  noCenterPointLinks,
  targetedRecords: full.records.filter(targetedLink).map((r) => slimRecord(r, true)),
  worstDeficitRecords: [...full.records].sort((a, b) => b.fullScaleDeficit - a.fullScaleDeficit || a.levelId - b.levelId).slice(0, 80).map((r) => slimRecord(r)),
  worstOutsideEndpointCandidates: [...endpointRows].filter((r) => !r.endpointSeparationCandidate.withinZeroOne)
    .sort((a, b) => b.fullScaleDeficit - a.fullScaleDeficit).slice(0, 80).map((r) => slimRecord(r)),
  endpointCandidateSummary,
  speciesRouting: full.routing.map(slimRoute),
  allSpeciesRouting: full.allSpeciesRouting,
  methodCorrections: [
    'Route endpoints and edge checks now use the same inflated margin; the earlier boundary/margin mismatch invalidated the old no-path counts.',
    'A shortest path that is too short is not impossibility evidence. The current bounded search adds simple one/two-waypoint candidates; failure remains non-exhaustive.',
    'Current-segment geometric sufficiency uses exact clear-interval containment; production-sampled sufficiency separately reports the 11-point clearanceAt scan and boundary 0.98/1.0 differences.',
    'All-species routing uses the exact concentric union of all five species obstacles and the strictest required segment, then re-checks every species.',
    'Every waypoint must be inside aspect world bounds. Eight all-species outside-world candidates in the superseded v3 run are not valid solutions.',
    'Full-scale overlap is a conservative swept-envelope requirement on one directed link/species stream, not triangle intersection or exhaustive cross-link traffic proof.',
  ],
  limitations: [
    'No level coordinates, graph topology, tower/link identity, engine rules or production roads were changed.',
    'Found routes are candidates only. Shared roads, other links, simultaneous cross-link traffic, road meshes, overlays and production integration require a full sweep and human design review.',
    'No path at finite 12/24 angular samples or in the bounded one/two-waypoint search is NOT proof of geometric impossibility.',
    'EndpointSeparationCandidate is a local estimate, not an approved coordinate patch. Moving endpoints can affect every incident link and other fort habitats.',
    'Full-scale geometry feasible does not mean the current trimmed production segment is full-scale or long enough; both are reported separately.',
  ],
};
writeJson('animal-spacing-fullscale-layout.json', fullscaleEvidence, true);

const targetedRuns = dynamic.dynamic.runs.filter(targetedLink);
const baselineRows = dynamic.dynamic.runs.filter((r) => !r.reducedMotion).map((r) => ({
  run: r, base: r.candidates.find((c) => c.amplitude === 0),
}));
const worstKeys = new Set([...baselineRows].sort((a, b) => a.base.pair.minGapRatio - b.base.pair.minGapRatio)
  .slice(0, 30).map((x) => runKey(x.run)));
const worstRuns = dynamic.dynamic.runs.filter((r) => worstKeys.has(runKey(r)) && !targetedRuns.includes(r));
const { dynamic: dynamicRaw, staticFormationSweep, ...dynamicMetadata } = dynamic;
const fallbackSummary = (rows) => {
  const candidates = rows.map((r) => r.candidates.find((c) => c.amplitude === 0));
  return {
    runs: rows.length,
    poseSamples: candidates.reduce((n, c) => n + c.poseSamples, 0),
    baseHiddenPoses: candidates.reduce((n, c) => n + c.baseHiddenPoses, 0),
    belowVisibilityFloorSamples: candidates.reduce((n, c) => n + c.belowVisibilityFloorSamples, 0),
    minBaseScale: Math.min(...candidates.map((c) => c.minBaseScale ?? Infinity)),
  };
};
const dynamicEvidence = {
  ...dynamicMetadata,
  baselineProductionFallback: {
    allLabels: fallbackSummary(dynamicRaw.runs),
    uniqueNormalLabelScenarios: fallbackSummary(dynamicRaw.runs.filter((r) => !r.reducedMotion)),
    visibilityFloor: dynamic.visibilityFloor,
    minVisibleScale: dynamic.minVisibleScale,
    meaning: 'Existing fallback is measured, not accepted as a solution. Zero hidden poses does not erase below-VISIBILITY_FLOOR scales; no scale-to-zero, hiding or weaker floor is permitted as a fix.',
  },
  summary: dynamicRaw.summary,
  byBucket: dynamicRaw.byBucket,
  coverage: dynamicRaw.coverage,
  selection: 'Shortest 12 + middle 12 + longest 12 undirected links per aspect; both directions; five species; normal/reduced labels; 180 frames at 1/60. Static formation sweep covers every level/aspect/directed link/species at 11 progress steps and lanes -1/+1.',
  targetedRuns,
  worstRuns,
  staticFormationSweep,
  limitations: [
    'Dynamic pair checks are within one directed link/species stream; they are not an exhaustive simultaneous cross-link/cross-species traffic simulation.',
    'All 720 normal/reduced candidate pairs are identical because both labels use the same production poses and registered normal+reduced superset envelope. uniqueScenario* fields count 720 unique scenarios, not 1440 independent motion-mode simulations.',
    'Potential overlap means conservative registered swept bounding-envelope overlap, not visible triangle intersection.',
    'The lateral formation was measured only; it was not implemented. Additional shrink or below-floor samples make a candidate unsafe rather than permission to shrink.',
    'Static road/overlay evidence is a vertical envelope margin check, not a complete road-mesh/shared-road/cross-link clearance proof.',
  ],
};
writeJson('animal-spacing-metrics.json', dynamicEvidence, true);
writeJson('animal-spacing-balance-alternatives.json', balance, false);

const manifest = {
  date: '2026-12-20',
  generatedAt: new Date().toISOString(),
  hashRelationship: {
    dynamicStaticBalanceDatasetHash: dynamic.datasetHash,
    fullscaleLayoutDatasetHash: full.datasetHash,
    envelopeDataHashDynamic: dynamic.envelopeDataHash,
    envelopeDataHashFullscale: full.envelopeDataHash,
    bandsHashDynamic: dynamic.bandsHash,
    bandsHashFullscale: full.bandsHash,
    meaning: 'Dynamic/static/balance share one dataset hash. Full-scale/layout is a different method-4 dataset and therefore has its own hash. Envelope and bands hashes are identical. Never compare absolute counts without these labels.',
  },
  superseded: {
    fullscaleDatasetHashes: ['a4dfc1f4', 'd8228c06', '1bca48ca'],
    dynamicDatasetHashes: ['834e6dc0', 'a78cdbe1'],
    reason: 'Routing margin/length/world-bounds methodology corrections and explicit normal/reduced double-count labeling. Current files supersede those absolute routing/count results.',
  },
  rawInputs: {
    fullscale: tmpMeta('animal-fullscale-layout-metrics-v4.json'),
    dynamic: tmpMeta('animal-spacing-metrics-final-v2.json'),
    balance: tmpMeta('animal-spacing-balance-alternatives-final-v3.json'),
  },
  outputs: [
    refMeta('animal-spacing-fullscale-layout.json'),
    refMeta('animal-spacing-metrics.json'),
    refMeta('animal-spacing-balance-alternatives.json'),
  ],
  reproduction: [
    'node tools/spacing-fullscale-layout.mjs --out /tmp/animal-fullscale-layout-metrics-v4.json',
    'node tools/spacing-metrics.mjs --out /tmp/animal-spacing-metrics-final-v2.json',
    'node tools/spacing-balance-alternatives.mjs --input /tmp/animal-spacing-metrics-final-v2.json --out /tmp/animal-spacing-balance-alternatives-final-v3.json',
    'node tools/spacing-evidence-compact.mjs',
  ],
  authorization: 'Read-only measurement. No engine, GROUP_SPEED, STREAM_INTERVAL, level coordinates, graph topology, production roads or balance rules changed. Layout/routing/rule changes require explicit parent authorization and full layout + oracle + balance runs.',
};
writeJson('animal-spacing-evidence-manifest.json', manifest, false);
console.log(`Wrote spacing evidence: ${full.records.length} full-scale records compacted, ${noCenterPointLinks.length} all-species no-center links, ${targetedRuns.length} targeted dynamic runs`);
