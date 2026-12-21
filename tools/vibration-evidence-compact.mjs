// SPDX-License-Identifier: MIT
/**
 * Compact the measured vibration evidence without changing its meaning.
 * Reads the immutable before/convoy-fix/after outputs in /tmp and writes
 * docs/reference metrics plus reasonably sized, categorized trace evidence.
 * No application/source files are modified.
 */
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REF = join(ROOT, 'docs/reference');
const TMP = process.env.ANIMAL_EVIDENCE_TMP || '/tmp';
const readTmp = (name) => JSON.parse(readFileSync(join(TMP, name), 'utf8'));
const readRef = (name) => JSON.parse(readFileSync(join(REF, name), 'utf8'));
const writeJson = (name, value) => writeFileSync(join(REF, name), `${JSON.stringify(value, null, 2)}\n`);
const writeCompactJson = (name, value) => writeFileSync(join(REF, name), `${JSON.stringify(value)}\n`);
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const copy = (source, target) => copyFileSync(join(TMP, source), join(REF, target));
const runKey = (r) => [r.scenario, r.species, r.dtRender ?? r.hz, r.reduced ?? r.reducedMotion ?? false].join('|');
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const max = (values) => values.length ? Math.max(...values) : null;

const beforeDesktop = readTmp('vibration-before-desktop-final.json');
const convoyDesktop = readTmp('vibration-convoyfix-prehighrefresh-desktop.json');
const afterDesktop = readTmp('vibration-after-desktop-final.json');
const beforeMobile = readTmp('vibration-before-mobile-390x844.json');
const afterMobile = readTmp('vibration-after-mobile-390x844.json');
const highBefore = readTmp('browser-high-refresh-before-fox-trace.json');
const highAfter = readTmp('browser-high-refresh-after-fox-trace.json');
const openBefore = readTmp('animal-open-points-before-metrics.json');
const openAfter = readTmp('animal-open-points-after-metrics.json');
const tracesBefore = readTmp('animal-open-points-before-traces.json');
const tracesAfter = readTmp('animal-open-points-after-traces.json');

const AGGREGATE_FIELDS = [
  'maxJointAngleDeg', 'meanJointAngleDeg', 'maxRootYDelta', 'maxRootYDelta2',
  'maxPivotDelta', 'maxRootScaleDelta', 'scaleDirectionChanges',
  'transitionMaxJointAngleDeg', 'transitionMaxRootYDelta', 'transitions',
];
const aggregate = (r) => Object.fromEntries(AGGREGATE_FIELDS.map((k) => [k, r.aggregate[k]]));

function compareRuns(before, after) {
  const afterByKey = new Map(after.runs.map((r) => [runKey(r), r]));
  const details = [];
  const byHz = {}, byScenario = {};
  let maxAbsAggregateDifference = 0;
  for (const a of before.runs) {
    const b = afterByKey.get(runKey(a));
    if (!b) throw new Error(`Missing after run ${runKey(a)}`);
    let difference = 0;
    for (const field of AGGREGATE_FIELDS) {
      difference = Math.max(difference, Math.abs((a.aggregate[field] || 0) - (b.aggregate[field] || 0)));
    }
    maxAbsAggregateDifference = Math.max(maxAbsAggregateDifference, difference);
    if (difference <= 1e-9) continue;
    const hz = String(a.dtRender), scenario = a.scenario;
    byHz[hz] = (byHz[hz] || 0) + 1;
    byScenario[scenario] = (byScenario[scenario] || 0) + 1;
    details.push({ key: runKey(a), scenario, species: a.species, dtRender: a.dtRender,
      maxAbsAggregateDifference: difference, before: aggregate(a), after: aggregate(b) });
  }
  return {
    runs: before.runs.length,
    changedRuns: details.length,
    unchangedRuns: before.runs.length - details.length,
    changedByHz: byHz,
    changedByScenario: byScenario,
    maxAbsAggregateDifference,
    comparisonFields: AGGREGATE_FIELDS,
    details,
  };
}

function scenarioControls(before, after) {
  const comparison = compareRuns(before, after);
  const changed = new Map(comparison.details.map((d) => [d.key, d]));
  const result = {};
  for (const r of before.runs) {
    const key = runKey(r);
    const row = result[r.scenario] || (result[r.scenario] = { runs: 0, changedRuns: 0, maxAbsAggregateDifference: 0 });
    row.runs++;
    const d = changed.get(key);
    if (d) {
      row.changedRuns++;
      row.maxAbsAggregateDifference = Math.max(row.maxAbsAggregateDifference, d.maxAbsAggregateDifference);
    }
  }
  return result;
}

function scaleObservation(value) {
  let scaleDirectionChanges = 0, maxRootScaleDelta = 0;
  const nearFort = [];
  for (const r of value.runs) {
    scaleDirectionChanges += r.aggregate.scaleDirectionChanges;
    maxRootScaleDelta = Math.max(maxRootScaleDelta, r.aggregate.maxRootScaleDelta);
    if (r.scenario === 'near-fort') nearFort.push({ species: r.species, dtRender: r.dtRender,
      maxRootScaleDelta: r.aggregate.maxRootScaleDelta, scaleDirectionChanges: r.aggregate.scaleDirectionChanges });
  }
  return { runs: value.runs.length, scaleDirectionChanges, maxRootScaleDelta, nearFort,
    meaning: 'A 0.02 scale step is the cadet-spatial scan grid; zero direction changes means no scale oscillation in these scenarios, not proof for every level/path.' };
}

function foxTrace(value) {
  const r = value.runs[0];
  const tickCounts = {};
  for (const f of r.frameRoutes) tickCounts[f.simTicks] = (tickCounts[f.simTicks] || 0) + 1;
  const samples = r.framePoses
    .filter((f) => f.simTicks === 0 && f.frame >= 60)
    .flatMap((f) => f.poses.filter((p) => p.pid === 0 && p.hasPrevious));
  const meanJoint = samples.map((p) => p.meanJointAngleDeg);
  const maxJoint = samples.map((p) => p.maxJointAngleDeg);
  return {
    measuredAt: value.environment.measuredAt,
    environment: value.environment,
    errors: value.errors,
    scenario: r.scenario,
    species: r.species,
    dtRender: r.dtRender,
    route: {
      renderFrames: r.frames,
      tickCounts,
      recordedPoseFrames: r.framePoses.length,
      note: '480 render routes; poses exist until solo arrival at frame 284. Exact 120Hz route is 0/1 sim ticks, never 0/2 in this run.',
    },
    steadyZeroTick: {
      filter: 'simTicks=0, frame>=60, pid=0, hasPrevious=true',
      samples: samples.length,
      meanOfPerFrameMeanJointAngleDeg: mean(meanJoint),
      maxOfPerFrameMeanJointAngleDeg: max(meanJoint),
      meanOfPerFrameMaxJointAngleDeg: mean(maxJoint),
      maxOfPerFrameMaxJointAngleDeg: max(maxJoint),
    },
    aggregateAllFrames: r.aggregate,
    aggregateCaveat: 'Tick-frame gait motion is intentional. Aggregate mean can rise after removing zero-tick oscillation and is not a valid standalone improvement criterion.',
  };
}

const foxBefore = foxTrace(highBefore);
const foxAfter = foxTrace(highAfter);

function slimOpenRun(r) {
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    if (k === 'appearances' || k === 'removals') continue;
    out[k] = v;
  }
  out.appearanceCount = r.appearances.length;
  out.removalCount = r.removals.length;
  out.firstAppearance = r.appearances[0] || null;
  out.lastAppearance = r.appearances.at(-1) || null;
  out.firstRemoval = r.removals[0] || null;
  out.lastRemoval = r.removals.at(-1) || null;
  return out;
}

function compareOpenRuns(before, after) {
  const afterByKey = new Map(after.runs.map((r) => [runKey(r), r]));
  const changed = [];
  const byHz = {};
  let byteIdenticalRuns = 0;
  for (const a of before.runs) {
    const b = afterByKey.get(runKey(a));
    if (!b) throw new Error(`Missing open-point after run ${runKey(a)}`);
    if (JSON.stringify(a) === JSON.stringify(b)) { byteIdenticalRuns++; continue; }
    byHz[a.hz] = (byHz[a.hz] || 0) + 1;
    changed.push({ key: runKey(a), before: slimOpenRun(a), after: slimOpenRun(b) });
  }
  return {
    runs: before.runs.length,
    byteIdenticalRuns,
    changedRuns: changed.length,
    changedByHz: byHz,
    comparison: 'complete run JSON, including same-pid metrics and lifecycle records',
    changed,
  };
}

const openComparison = compareOpenRuns(openBefore, openAfter);

function traceInventory(t) {
  const indices = t.frames.map((f) => f.index);
  const tickCounts = {};
  for (const f of t.frames) tickCounts[f.simTicks] = (tickCounts[f.simTicks] || 0) + 1;
  const contiguous = indices.every((v, i) => i === 0 || v === indices[i - 1] + 1);
  return {
    scenario: t.scenario, species: t.species, hz: t.hz, reduced: t.reduced,
    duration: t.duration, linkLength: t.linkLength,
    frameCount: t.frames.length,
    firstIndex: indices[0] ?? null, lastIndex: indices.at(-1) ?? null,
    contiguous, tickCounts,
  };
}

function slimTracePose(p) {
  return {
    pid: p.pid, age: p.age, spawn: p.spawn, reappearAfterHidden: p.reappearAfterHidden,
    root: p.root, rootDelta: p.rootDelta, pose: p.pose, motion: p.motion,
    maxJointDeg: p.maxJointDeg, meanJointDeg: p.meanJointDeg, maxPivotDelta: p.maxPivotDelta,
  };
}

function compactTrace(t) {
  return {
    ...traceInventory(t),
    frames: t.frames.map((f) => {
      const lifecycle = (f.added?.length || f.removed?.length || f.hidden?.length ||
        f.poses?.some((p) => p.spawn || p.reappearAfterHidden));
      const periodicZeroTick = f.simTicks === 0 && f.index % 12 === 0;
      return {
        index: f.index, elapsed: f.elapsed, simTime: f.simTime, simTicks: f.simTicks,
        accumulatorAfter: f.accumulatorAfter, added: f.added, removed: f.removed,
        progress: f.progress, hidden: f.hidden,
        poses: lifecycle || periodicZeroTick ? f.poses.map(slimTracePose) : undefined,
      };
    }),
  };
}

const traceEvidence = {
  policy: {
    included: 'Every retained tick/progress route frame; all lifecycle frames; every 12th zero-sim-tick frame with root/pose/motion/joint summaries.',
    omitted: 'Full per-part quaternion/pivot arrays and non-sampled per-frame pose details. Aggregate metrics for all 100 runs are preserved separately.',
    comparability: 'Before traces are full windows from an earlier tool revision; after traces are sparse lifecycle/parts windows from the current tool. Do not frame-align them. Only full run metrics and the explicit browser fox trace are direct before/after comparisons.',
    reproduction: 'node tools/animation-open-points.mjs --label high-refresh-speed-fix --out /tmp/animal-open-points-after-metrics.json --traces-out /tmp/animal-open-points-after-traces.json',
    selectedTraceCounts: { before: tracesBefore.traces.length, after: tracesAfter.traces.length, totalRuns: openBefore.runs.length },
  },
  before: { label: tracesBefore.label, measuredAt: tracesBefore.measuredAt, traces: tracesBefore.traces.map(compactTrace) },
  after: { label: tracesAfter.label, measuredAt: tracesAfter.measuredAt, traces: tracesAfter.traces.map(compactTrace) },
};

const openMetricsEvidence = {
  label: 'before/after high-refresh speed-fix comparison',
  before: { label: openBefore.label, measuredAt: openBefore.measuredAt },
  after: { label: openAfter.label, measuredAt: openAfter.measuredAt },
  route: openAfter.route,
  fixedDt: openAfter.fixedDt,
  groupSpeed: openAfter.groupSpeed,
  streamInterval: openAfter.streamInterval,
  importantCorrection: openAfter.importantCorrection,
  pipeline: openAfter.pipeline,
  comparison: {
    runs: openComparison.runs,
    byteIdenticalRuns: openComparison.byteIdenticalRuns,
    changedRuns: openComparison.changedRuns,
    changedByHz: openComparison.changedByHz,
    meaning: '86/100 complete run records are byte-identical; all 14 changes are at 120Hz. No 30/60Hz run changed.',
  },
  runs: openBefore.runs.map((r) => {
    const after = openAfter.runs.find((x) => runKey(x) === runKey(r));
    return { key: runKey(r), before: slimOpenRun(r), after: slimOpenRun(after) };
  }),
  lifecycleCaveat: 'Appearance and removal are different group identities, not same-instance joint deltas. Same-pid continuity metrics cannot prove that the visible spawn/arrival lifecycle has no pop.',
};

// Copy the full run records and the small, directly comparable browser traces.
const copied = [];
function copyEvidence(source, target) { copy(source, target); copied.push(target); }
copyEvidence('vibration-before-desktop-final.json', 'vibration-before-desktop-1280x800.json');
copyEvidence('vibration-convoyfix-prehighrefresh-desktop.json', 'vibration-convoyfix-desktop-1280x800.json');
copyEvidence('vibration-after-desktop-final.json', 'vibration-after-desktop-1280x800.json');
copyEvidence('vibration-before-mobile-390x844.json', 'vibration-before-mobile-390x844.json');
copyEvidence('vibration-after-mobile-390x844.json', 'vibration-after-mobile-390x844.json');
copyEvidence('browser-high-refresh-before-fox-trace.json', 'browser-high-refresh-before-fox-trace.json');
copyEvidence('browser-high-refresh-after-fox-trace.json', 'browser-high-refresh-after-fox-trace.json');
copyEvidence('animal-open-points-before-metrics.json', 'animal-open-points-before-metrics.json');
copyEvidence('animal-open-points-after-metrics.json', 'animal-open-points-after-metrics.json');
for (const name of [
  'vibration-120hz-sequence-before-fox.png', 'vibration-120hz-sequence-after-fox.png',
  'vibration-120hz-sequence-before-mobile-390x844.png', 'vibration-120hz-sequence-after-mobile-390x844.png',
  'vibration-respawn-before-fox.png', 'vibration-respawn-after-fox.png',
  'vibration-convoy-before-mobile-390x844.png', 'vibration-convoy-after-mobile-390x844.png',
  'vibration-convoy-after-mobile-reduced-390x844.png',
  'vibration-game-before-desktop-final.png', 'vibration-game-after-desktop-final.png',
  'vibration-game-before-mobile-390x844.png', 'vibration-game-after-mobile-390x844.png',
  'vibration-game-before-desktop-final.json', 'vibration-game-after-desktop-final.json',
  'vibration-game-before-mobile-390x844.json', 'vibration-game-after-mobile-390x844.json',
]) copyEvidence(name, name);

const legacyMobile = readRef('vibration-before-mobile.json');
const legacyDesktop = readRef('vibration-before-desktop.json');
const productionDesktop = readTmp('vibration-game-after-desktop-final.json');
const productionMobile = readTmp('vibration-game-after-mobile-390x844.json');
const productionDesktopAgent = readTmp('vibration-game-after-desktop-final.agent.json');
const productionMobileAgent = readTmp('vibration-game-after-mobile-390x844.agent.json');
const productionSmoke = (value, agent, scope) => ({
  measuredAt: value.measuredAt, url: value.url, window: value.window,
  visualViewport: value.visualViewport, screen: value.screen, canvas: value.canvas,
  agentError: agent.error, rendererInfo: 'not captured', scope,
});

const respawnCases = openBefore.runs.filter((r) => r.scenario === 'respawn').map((r) => {
  const after = openAfter.runs.find((x) => runKey(x) === runKey(r));
  return { key: runKey(r), before: r.allConsecutive, after: after.allConsecutive,
    appearances: r.appearances.length, removals: r.removals.length,
    hiddenPosesBefore: r.hiddenPoses, hiddenPosesAfter: after.hiddenPoses };
});

const metrics = {
  report: 'articulated cadet vibration — two measured root causes, fixes and before/after evidence',
  date: '2026-12-20',
  generatedAt: new Date().toISOString(),
  evidenceCutoff: '2026-12-20T20:20:26.806Z',
  rootCauses: [
    {
      id: 'convoy-shared-state',
      confirmed: true,
      cause: 'AnimalMotion used from→to#owner#variantId as state identity. Distinct simultaneous engine group objects on the same directed link/owner/variant therefore shared prevDistance, phase, speed EMA and idle/land state. update() ran once per group per sync, advancing the shared state multiple times per frame.',
      fix: 'Live state identity is the group object in a WeakMap. The string key only seeds deterministic per-instance offsets; later instances use a deterministic spawn salt. Signed distance delta is clamped to >=0 for phase advance. WeakMap entries disappear with arrived group objects; pruneStale still bounds synthetic fallback states.',
    },
    {
      id: 'high-refresh-speed-sample-oscillation',
      confirmed: true,
      cause: 'At exact 120 render Hz with a 60Hz fixed simulation, the accumulator route is 0/1 sim ticks (not 0/2). CadetBatch.pose.speed nevertheless alternated 0/2x. Feeding those samples to the unchanged speed EMA moved fox/owl across gait blend thresholds on zero-tick frames.',
      fix: 'animal-motion.js adds FIXED_SIM_DT and a 2.5-tick stop debounce. For dt<1/60 only, zero-distance frames hold the last valid speed and a new moving sample is measured over time since the previous moving sample. A real stop decays after the debounce. The 30/60Hz EMA expression and 0.125s time constant are unchanged; this is sample correction, not stronger smoothing.',
    },
  ],
  filesChanged: [
    'src/render/animals/animal-motion.js', 'src/render/animals/ArticulatedCadetBatch.js (identity comment/full texture upload comment)',
    'tests/animal-motion.test.js', 'tests/articulated-cadet-batch.test.js', 'tests/animal-anatomy.test.js',
    'tools/vibration-probe.html', 'tools/animation-open-points.mjs', 'tools/vibration-evidence-compact.mjs',
  ],
  snapshotLabels: {
    before: 'original shared-string AnimalMotion state',
    convoyFix: 'group-object WeakMap identity fix, before high-refresh sampling fix',
    after: 'convoy identity fix plus high-refresh speed-sample fix',
    mobileComparison: 'before→after combines both fixes; no separate true-390x844 convoyFix-only full matrix was captured',
  },
  environments: {
    desktop: afterDesktop.environment,
    mobile390x844: afterMobile.environment,
    mobileNote: 'Valid CDP CSS-viewport emulation: innerWidth/innerHeight=390/844, visualViewport=390x844, DPR=2, canvas/drawing buffer=780x1688. outerWidth/outerHeight=500/987 and host screen=800x600 are not the CSS viewport. This is not a physical iPhone.',
    gpuNote: 'HeadlessChrome 159 with real ANGLE Metal Apple M4 Pro GPU; numeric simulation traces are deterministic, rendering uses the real GPU.',
  },
  supersededEvidence: {
    previousTopLevelDate: '2025-12-20 (incorrect)',
    legacyDesktopViewport: legacyDesktop.environment.viewport,
    legacyMobileViewport: legacyMobile.environment.viewport,
    usage: 'The old 1280x713 and 500x757 runs are legacy only. The 500x757 run was falsely labeled 390x844 and is not used as mobile proof here.',
  },
  convoyIdentityFix: {
    desktopBeforeToConvoyFix: compareRuns(beforeDesktop, convoyDesktop),
    desktopControls: scenarioControls(beforeDesktop, convoyDesktop),
    mobileCombinedBeforeToAfter: compareRuns(beforeMobile, afterMobile),
    criterion: 'Changed runs are expected for convoy/convoy-mixed and key-colliding turn/respawn cases. Solo-walk, idle, near-fort and capture controls must remain unchanged by the identity fix.',
  },
  highRefreshSpeedFix: {
    desktopConvoyFixToAfter: compareRuns(convoyDesktop, afterDesktop),
    mobileBeforeToAfterCombined: compareRuns(beforeMobile, afterMobile),
    nodeOpenPoints: {
      runs: openComparison.runs,
      byteIdenticalRuns: openComparison.byteIdenticalRuns,
      changedRuns: openComparison.changedRuns,
      changedByHz: openComparison.changedByHz,
      changed: openComparison.changed,
    },
    browserFoxZeroTick: { before: foxBefore, after: foxAfter },
  },
  clearanceScaleObservation: {
    desktop: scaleObservation(afterDesktop),
    mobile390x844: scaleObservation(afterMobile),
    rootHeightContract: 'root.y = pose.groundY + pose.footOffsetY * pose.scale + clamped bob remains intact; these scenarios do not isolate root-lift oscillation as the vibration cause',
  },
  respawn: {
    samePidCases: respawnCases,
    interpretation: 'No same-instance joint pop was isolated that justified another respawn code change. Appearance/removal uses different pids and is excluded from same-pid deltas; a visible lifecycle pop remains an open integration/visual question, not a proven fix.',
    fox60ScreenshotSha256: {
      before: sha256(join(TMP, 'vibration-respawn-before-fox.png')),
      after: sha256(join(TMP, 'vibration-respawn-after-fox.png')),
      byteIdentical: sha256(join(TMP, 'vibration-respawn-before-fox.png')) === sha256(join(TMP, 'vibration-respawn-after-fox.png')),
    },
  },
  productionDistSmoke: {
    desktop: productionSmoke(productionDesktop, productionDesktopAgent, 'immutable production dist menu/demo with visible animals; NOT live BoardScene integration evidence'),
    mobile390x844: productionSmoke(productionMobile, productionMobileAgent, 'immutable production dist menu/demo with visible animals; NOT live BoardScene integration evidence'),
  },
  renderInterpolation: {
    phase1: 'implemented in src/render/render-interpolation.js; 25/25 tests pass',
    phase2: 'live main.js/BoardScene/CadetBatch/ArticulatedCadetBatch integration pending and owned separately',
    evidence: 'docs/reference/render-interpolation-measurements.md',
    currentLimitation: 'The speed-sample oscillation is fixed, but fixed-tick presentation quantization remains until phase 2 is integrated and measured live.',
  },
  openPoints: [
    'Render interpolation phase 1 is implemented and 25/25 tested; phase 2 live integration/parity is pending. Do not report it as merely an open research decision or as live-fixed.',
    'Respawn/arrival appearance and removal remain a visual lifecycle review item. Same-pid metrics do not prove absence of a visible pop; no scale-to-zero or hiding was introduced.',
    'No realtime video was captured. Temporal evidence consists of consecutive-frame sheets and numeric per-frame traces.',
    'Physical 120/144Hz devices and a physical iPhone were not tested. Current mobile evidence is CDP 390x844 CSS emulation on desktop Chromium/GPU.',
    'Production dist smoke covers menu/demo only. Live BoardScene road/overlay/convoy integration and default-camera readability still require browser/playtest evidence.',
  ],
  claimsNotMade: [
    'No FPS, perceptual-quality or child-friendliness claim.',
    'No claim that all vibration or every visible spawn/arrival pop is eliminated.',
    'No live BoardScene integration claim from menu/demo screenshots.',
    'No exact visible-foot count from connected components; components can merge adjacent legs.',
  ],
  evidenceFiles: copied,
};

writeJson('animal-vibration-metrics.json', metrics);
writeJson('animal-open-points-metrics.json', openMetricsEvidence);
writeCompactJson('animal-open-points-traces.json', traceEvidence);
console.log(`Wrote compact vibration evidence: ${copied.length} copied files; open-point traces ${tracesBefore.traces.length}/${tracesAfter.traces.length}`);
