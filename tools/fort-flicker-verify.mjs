#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/* Verify the final FortBatch A/B evidence without changing any scenario. */
import { createHash } from 'node:crypto';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
};
const manifestPath = path.resolve(option('manifest', '/tmp/pip-fort-flicker/dist-hashes.json'));
const out = path.resolve(option('out', path.join(root, 'docs/reference/fort-flicker')));
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const sha = (data) => createHash('sha256').update(data).digest('hex');

async function hashDist(directory) {
  const files = {};
  let readonly = true;
  async function visit(current, relative = '') {
    const info = await stat(current);
    if (info.mode & 0o222) readonly = false;
    if (info.isDirectory()) {
      for (const entry of (await readdir(current)).sort()) await visit(path.join(current, entry), path.join(relative, entry));
    } else files[relative.split(path.sep).join('/')] = sha(await readFile(current));
  }
  await visit(directory);
  return { readonly, files, combinedSha256: sha(JSON.stringify(files)) };
}

const dists = {};
for (const arm of ['before', 'after']) {
  const actual = await hashDist(manifest[arm].dir);
  dists[arm] = {
    readonly: actual.readonly,
    combinedSha256: actual.combinedSha256,
    expectedSha256: manifest[arm].combinedSha256,
    filesMatch: JSON.stringify(actual.files) === JSON.stringify(manifest[arm].files),
  };
}

const conditions = {};
const scenarios = [];
for (const entry of (await readdir(out)).sort()) {
  const resultPath = path.join(out, entry, 'result.json');
  let result;
  try { result = JSON.parse(await readFile(resultPath, 'utf8')); } catch { continue; }
  conditions[entry] = result.scenarios.length;
  for (const scenario of result.scenarios) scenarios.push({ condition: entry, result, scenario });
}

const failures = [];
const check = (name, ok, detail = null) => {
  if (!ok) failures.push({ name, detail });
  return ok;
};
for (const arm of ['before', 'after']) {
  check(`${arm} dist readonly`, dists[arm].readonly);
  check(`${arm} dist combined hash`, dists[arm].combinedSha256 === dists[arm].expectedSha256, dists[arm]);
  check(`${arm} dist files hash`, dists[arm].filesMatch);
}

let pairs = 0;
let drawCallDeltaMax = 0;
let triangleDeltaMin = 0;
let triangleDeltaMax = 0;
let overlayColorEndMin = Infinity;
let overlayGeometryEndMin = Infinity;
let roadGeometryEndMin = Infinity;
let geometryMaxAbsDeviation = 0;
let geometryUnassignedTotal = 0;
let geometryMissingTotal = 0;
let geometryFrameRecords = 0;
let measuredViewportRecords = 0;
let legacyViewportRecords = 0;
let movingSamples = 0;
const viewportCoverage = new Map();
const rawViewports = new Set();
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const minFinite = (current, value) => finite(value) ? Math.min(current, value) : current;

for (const { condition, result, scenario: s } of scenarios) {
  const label = `${condition}/${s.arm}/L${s.levelId}/${s.mode}`;
  check(`${label} scenario dist`, s.distSha256 === manifest[s.arm].combinedSha256);
  check(`${label} env dist`, result.environment[s.arm]?.dist.combinedSha256 === manifest[s.arm].combinedSha256);
  check(`${label} readPixels`, !s.readPixelsError, s.readPixelsError);
  check(`${label} active stream`, Array.isArray(s.streams) && s.streams.length > 0);
  check(`${label} screenshots`, await Promise.all((s.screenshots || []).map(async (file) => {
    try { return (await stat(path.join(out, condition, file))).isFile(); } catch { return false; }
  })).then((items) => items.every(Boolean)));
  rawViewports.add(JSON.stringify(s.probeViewport));

  if (s.pageViewport && s.rawBuffer) {
    measuredViewportRecords += 1;
    const page = s.pageViewport;
    const raw = s.rawBuffer;
    check(`${label} requested/measured CSS width`, s.viewport.w === page.innerWidth, { requested: s.viewport, page });
    check(`${label} requested/measured CSS height`, s.viewport.h === page.innerHeight, { requested: s.viewport, page });
    check(`${label} requested/measured DPR`, s.viewport.scale === page.devicePixelRatio, { requested: s.viewport, page });
    check(`${label} raw/probe width`, raw.width === s.probeViewport.bufferW);
    check(`${label} raw/probe height`, raw.height === s.probeViewport.bufferH);
    check(`${label} raw/probe ratio`, raw.rendererPixelRatio === s.probeViewport.pixelRatio);
    check(`${label} raw width from CSS`, Math.abs(raw.width - page.innerWidth * raw.rendererPixelRatio) <= 1, { page, raw });
    check(`${label} raw height from CSS`, Math.abs(raw.height - page.innerHeight * raw.rendererPixelRatio) <= 1, { page, raw });
    const key = JSON.stringify({ requested: s.viewport, page, raw });
    const entry = viewportCoverage.get(key) || { requested: s.viewport, page, raw, scenarios: 0, conditions: new Set() };
    entry.scenarios += 1;
    entry.conditions.add(condition);
    viewportCoverage.set(key, entry);
  } else legacyViewportRecords += 1;

  if (s.mode === 'static') check(`${label} static camera`, JSON.stringify(s.rig.start) === JSON.stringify(s.rig.end));
  else movingSamples += s.metrics.sampleCount || 0;
  if (s.arm === 'after') {
    check(`${label} visible matte flag`, s.fort.flag.visible && s.fort.flag.material.depthWrite === true
      && s.fort.flag.castShadow === false && s.fort.flag.receiveShadow === false
      && s.fort.flag.material.roughness === 0.88 && s.fort.flag.material.metalness === 0);
    check(`${label} static selection`, s.fort.selection.geometry === 'RingGeometry'
      && s.fort.selection.material.depthWrite === false && s.fort.selection.material.polygonOffset === true
      && s.fort.selection.material.polygonOffsetFactor === -0.5 && s.fort.selection.material.polygonOffsetUnits === -0.5
      && (s.fort.selection.count === 0 || Math.abs(s.fort.selection.firstPosition[1] - 0.135) < 1e-5)
      && s.fort.selection.firstScale.every((value) => Math.abs(value - 1) < 1e-5));
    for (const evidence of [s.geometryFirst, s.geometryLast]) {
      for (const end of evidence?.overlayEnd || []) overlayColorEndMin = minFinite(overlayColorEndMin, end.endDistFromTarget);
    }
  }

  // Direct instance-matrix contract evidence. Color-classified endpoints above
  // are deliberately NOT used for this pass/fail check. The probe compares instances
  // in PathBatch's link/sub-segment order, so crossings cannot hide a missing link.
  for (const evidence of [s.instanceGeometryFirst, s.instanceGeometryLast]) {
    if (!evidence) continue;
    geometryFrameRecords += 1;
    for (const kind of ['road', 'overlay']) {
      const group = evidence[kind];
      const inputCount = kind === 'road' ? s.levelInfo.links : s.streams.length;
      check(`${label} ${kind} input link count`, group.items.length === inputCount, { actual: group.items.length, inputCount });
      check(`${label} ${kind} expected instance count`, group.expectedInstanceCount >= inputCount, { actual: group.expectedInstanceCount, inputCount });
      check(`${label} ${kind} exact instance count`, group.instanceCount === group.expectedInstanceCount, { actual: group.instanceCount, expected: group.expectedInstanceCount });
      check(`${label} ${kind} assigned instance count`, group.assignedCount === group.expectedInstanceCount, { actual: group.assignedCount, expected: group.expectedInstanceCount });
      check(`${label} ${kind} unassigned`, group.unassigned === 0, group.unassigned);
      geometryUnassignedTotal += group.unassigned;
      for (const item of group.items) {
        const itemLabel = `${label} ${kind} ${item.idA}->${item.idB}`;
        check(`${itemLabel} has expected geometry`, item.expectedSegments > 0, item);
        check(`${itemLabel} segment count`, item.segments === item.expectedSegments, item);
        check(`${itemLabel} missing segments`, item.missingSegments === 0, item);
        geometryMissingTotal += Math.max(0, item.missingSegments || 0);
        check(`${itemLabel} matrix endpoints finite`, finite(item.maxDeviation), item);
        if (finite(item.maxDeviation)) {
          geometryMaxAbsDeviation = Math.max(geometryMaxAbsDeviation, item.maxDeviation);
          check(`${itemLabel} matrix endpoint deviation`, item.maxDeviation <= 0.0001, item);
        }
        if (!item.expectedSegments) continue;
        for (const end of ['A', 'B']) {
          const actual = item[`endDist${end}`];
          const expected = item[`expectedEnd${end}`];
          check(`${itemLabel} endpoint ${end} finite`, finite(actual) && finite(expected), item);
          if (!finite(actual) || !finite(expected)) continue;
          const deviation = Math.abs(actual - expected);
          geometryMaxAbsDeviation = Math.max(geometryMaxAbsDeviation, deviation);
          check(`${itemLabel} endpoint ${end} contract`, deviation <= 0.0001, { actual, expected, deviation });
          if (kind === 'overlay') overlayGeometryEndMin = Math.min(overlayGeometryEndMin, actual);
          else roadGeometryEndMin = Math.min(roadGeometryEndMin, actual);
        }
      }
    }
  }

  if (s.arm !== 'before') continue;
  const after = result.scenarios.find((candidate) => candidate.arm === 'after'
    && candidate.levelId === s.levelId && candidate.mode === s.mode);
  check(`${condition}/L${s.levelId}/${s.mode} after pair`, Boolean(after));
  if (!after) continue;
  pairs += 1;
  check(`${condition}/L${s.levelId}/${s.mode} paired streams`, JSON.stringify(s.streams) === JSON.stringify(after.streams));
  check(`${condition}/L${s.levelId}/${s.mode} paired sampling`, JSON.stringify(s.sampling) === JSON.stringify(after.sampling));
  check(`${condition}/L${s.levelId}/${s.mode} PathBatch geometry`, JSON.stringify(s.geometry) === JSON.stringify(after.geometry));
  if (s.mode === 'static') {
    check(`${condition}/L${s.levelId}/${s.mode} mask sizes`, JSON.stringify(s.metrics.maskSizes) === JSON.stringify(after.metrics.maskSizes));
  } else check(`${condition}/L${s.levelId}/${s.mode} moving samples`, s.metrics.sampleCount === after.metrics.sampleCount);
  const delta = after.fort.render.calls - s.fort.render.calls;
  drawCallDeltaMax = Math.max(drawCallDeltaMax, Math.abs(delta));
  check(`${condition}/L${s.levelId}/${s.mode} draw calls`, delta === 0, { before: s.fort.render.calls, after: after.fort.render.calls });
  const triangles = after.fort.render.triangles - s.fort.render.triangles;
  triangleDeltaMin = Math.min(triangleDeltaMin, triangles);
  triangleDeltaMax = Math.max(triangleDeltaMax, triangles);
}

check('direct geometry evidence present', geometryFrameRecords > 0);
check('geometry supplement present', scenarios.some(({ condition, scenario }) => condition.startsWith('geometry-contract-') && scenario.instanceGeometryLast));
check('geometry unassigned total', geometryUnassignedTotal === 0, geometryUnassignedTotal);
check('geometry missing segment total', geometryMissingTotal === 0, geometryMissingTotal);
check('geometry max deviation', geometryMaxAbsDeviation <= 0.0001, geometryMaxAbsDeviation);
const coverage = [...viewportCoverage.values()].map((entry) => ({
  requested: entry.requested,
  page: entry.page,
  rawBuffer: entry.raw,
  scenarios: entry.scenarios,
  conditions: [...entry.conditions].sort(),
}));
check('measured desktop 1280x800 coverage', coverage.some((entry) => entry.page.innerWidth === 1280 && entry.page.innerHeight === 800
  && entry.page.devicePixelRatio === 1 && entry.rawBuffer.width === 1600 && entry.rawBuffer.height === 1000 && entry.rawBuffer.rendererPixelRatio === 1.25));
check('measured mobile 390x844 coverage', coverage.some((entry) => entry.page.innerWidth === 390 && entry.page.innerHeight === 844
  && entry.page.devicePixelRatio === 2 && entry.rawBuffer.width === 780 && entry.rawBuffer.height === 1688 && entry.rawBuffer.rendererPixelRatio === 2));
check('high-all-on 1152x720 record unambiguous', scenarios.some(({ condition, scenario: s }) => condition === 'high-all-on' && s.levelId === 37
  && s.pageViewport?.innerWidth === 1152 && s.pageViewport?.innerHeight === 720 && s.pageViewport?.devicePixelRatio === 1
  && s.rawBuffer?.width === 1440 && s.rawBuffer?.height === 900 && s.rawBuffer?.rendererPixelRatio === 1.25));

const report = {
  schema: 'fort-flicker-integrity-v3',
  status: failures.length ? 'fail' : 'pass',
  manifest: manifestPath,
  sourceSnapshotSha256: manifest.sourceSnapshot.combinedSha256,
  dists,
  conditions,
  scenarioCount: scenarios.length,
  pairedArmCount: pairs,
  movingSamples,
  drawCallDeltaMax,
  triangleDeltaMin,
  triangleDeltaMax,
  measuredViewportRecords,
  legacyViewportRecords,
  viewportCoverage: coverage.sort((a, b) => a.page.innerWidth - b.page.innerWidth || a.page.innerHeight - b.page.innerHeight || a.rawBuffer.width - b.rawBuffer.width),
  rawViewports: [...rawViewports].map((value) => JSON.parse(value)).sort((a, b) => a.bufferW - b.bufferW || a.bufferH - b.bufferH),
  geometryFrameRecords,
  geometryUnassignedTotal,
  geometryMissingTotal,
  geometryMaxAbsDeviation,
  roadGeometryEndMin: Number.isFinite(roadGeometryEndMin) ? roadGeometryEndMin : null,
  overlayGeometryEndMin: Number.isFinite(overlayGeometryEndMin) ? overlayGeometryEndMin : null,
  overlayColorEndMinDiagnosticOnly: Number.isFinite(overlayColorEndMin) ? overlayColorEndMin : null,
  failures,
  notes: [
    'viewport is requested CSS; pageViewport is measured inner/outer/screen + devicePixelRatio; rawBuffer/probeViewport is the actual drawing buffer. Older records without pageViewport are requested-only and are not used for measured viewport coverage.',
    'Direct instanceMatrix endpoints determine the geometry contract in link/sub-segment order; every expected segment and both world-space endpoints are checked. overlayColorEndMinDiagnosticOnly is a color/occlusion classifier diagnostic, not geometric proof.',
    'Real Chromium/host GPU; mobile viewports are emulated, not physical phones.',
    'readPixels stalls the GPU pipeline; this report contains no FPS or real-device performance claim.',
    'Weather-out conditions are attribution ablations only; production does not hide weather, roads, flags, characters or selection.',
  ],
};
await writeFile(path.join(out, 'integrity.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
if (failures.length) process.exitCode = 1;
