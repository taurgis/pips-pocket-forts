#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Drive the real Chromium proportion probe through named gait blends and save
 * JSON + PNG + a compact manifest. Rejects invalid visibility/scale/phase/blend
 * evidence instead of silently accepting renderer.info as proof.
 *
 * node tools/proportion-browser-run.mjs --label before --viewport desktop
 * node tools/proportion-browser-run.mjs --label after --viewport mobile
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const value = (name, fallback = null) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
};
const label = value('--label');
const viewportArg = value('--viewport', 'both');
const speciesFilter = value('--species');
const session = value('--session', 'animal-evidence-4ced0035f14d');
const baseUrl = value('--base', 'http://127.0.0.1:8123');
const metricsPath = value('--metrics', `docs/reference/animal-proportion-${label}.json`);
const outDir = resolve(value('--out', `docs/reference/animal-proportion-${label}-browser`));
if (!label || !['before', 'after'].includes(label)) throw new Error('--label before|after is required');
const metrics = JSON.parse(readFileSync(metricsPath, 'utf8'));
mkdirSync(outDir, { recursive: true });

const SCENARIOS = [
  { species: 'squirrel', gait: 'walk', index: 0, worldSpeed: 0.2 },
  { species: 'squirrel', gait: 'bound', index: 1, worldSpeed: 0.9 },
  { species: 'hedgehog', gait: 'toddle', index: 0, worldSpeed: 0.4 },
  { species: 'hedgehog', gait: 'burst', index: 1, worldSpeed: 1.4 },
  { species: 'fox', gait: 'walk', index: 0, worldSpeed: 0.2 },
  { species: 'fox', gait: 'trot', index: 1, worldSpeed: 0.9 },
  { species: 'fox', gait: 'gallop', index: 2, worldSpeed: 2.4 },
  { species: 'rabbit', gait: 'hop', index: 0, worldSpeed: 0.8 },
  { species: 'owl', gait: 'walk', index: 0, worldSpeed: 0.5 },
  { species: 'owl', gait: 'glide', index: 1, worldSpeed: 2.3 },
].filter((scenario) => !speciesFilter || scenario.species === speciesFilter);
const VIEWPORTS = {
  desktop: { width: 1280, height: 800, dpr: 1, preset: 'desktop', samples: 8 },
  mobile: { width: 390, height: 844, dpr: 2, preset: 'mobile', samples: 4 },
};
const viewports = viewportArg === 'both' ? ['desktop', 'mobile'] : [viewportArg];
for (const name of viewports) if (!VIEWPORTS[name]) throw new Error(`Unknown viewport ${name}`);
const VIEWS = ['side', 'front', 'rear', 'top', 'game'];
const WARMUP = 0.5;

function command(commandArgs, { json = false } = {}) {
  const result = spawnSync('agent-browser', ['--session', session, ...commandArgs], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`agent-browser ${commandArgs.join(' ')}\n${result.stdout}\n${result.stderr}`);
  return json ? JSON.parse(result.stdout) : result.stdout;
}
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const circularGap = (values) => {
  const sorted = [...new Set(values.map((value) => value.toFixed(6)))].map(Number).sort((a, b) => a - b);
  if (sorted.length <= 1) return 1;
  let maxGap = 0;
  for (let i = 0; i < sorted.length; i++) {
    const next = i === sorted.length - 1 ? sorted[0] + 1 : sorted[i + 1];
    maxGap = Math.max(maxGap, next - sorted[i]);
  }
  return maxGap;
};

const manifestPath = join(outDir, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {
  label, metricsPath, metricsSourceHashes: metrics.sourceHashes,
  warmupSeconds: WARMUP, views: VIEWS, scenarios: {}, failures: [],
};
if (manifest.label !== label) throw new Error(`Manifest label ${manifest.label} != ${label}`);
manifest.metricsPath = metricsPath;
manifest.metricsSourceHashes = metrics.sourceHashes;
const selectedKeys = new Set(viewports.flatMap((viewport) => SCENARIOS.map((scenario) => `${viewport}-${scenario.species}-${scenario.gait}`)));
manifest.failures = (manifest.failures || []).filter((failure) => !selectedKeys.has(failure.key));

for (const viewportName of viewports) {
  const viewport = VIEWPORTS[viewportName];
  command(['set', 'viewport', String(viewport.width), String(viewport.height), String(viewport.dpr)]);
  for (const scenario of SCENARIOS) {
    const key = `${viewportName}-${scenario.species}-${scenario.gait}`;
    try {
      const virtual = metrics.virtualMid[scenario.species];
      if (!virtual || virtual.hidden || virtual.scale !== 1) throw new Error(`No scale=1 virtual midpoint for ${scenario.species}`);
      const strideRef = metrics.geometry[scenario.species].strideRef;
      const cycle = strideRef / scenario.worldSpeed;
      const linkSpeed = scenario.worldSpeed / virtual.segmentLength;
      const start = 0.5 - scenario.worldSpeed * (WARMUP + cycle) / (2 * virtual.segmentLength);
      const times = Array.from({ length: viewport.samples }, (_, index) => WARMUP + index * cycle / viewport.samples);
      const end = start + linkSpeed * times[times.length - 1];
      if (start < 0 || end > 1) throw new Error(`Scenario leaves link: start=${start}, end=${end}`);
      const query = new URLSearchParams({ preset: viewport.preset, species: scenario.species,
        w: String(viewport.width), h: String(viewport.height), dpr: String(viewport.dpr),
        views: VIEWS.join(','), times: times.map((time) => time.toFixed(6)).join(','),
        start: start.toFixed(8), speed: linkSpeed.toFixed(8) });
      const url = `${baseUrl}/tools/proportion-probe.html?${query}`;
      command(['open', url]);
      command(['wait', '--fn', 'window.__PROPORTION_DONE__ === true', '--timeout', '120000']);
      const wrapper = command(['eval', '--json', 'window.__PROPORTION_RESULT__'], { json: true });
      if (!wrapper.success) throw new Error(JSON.stringify(wrapper.error || wrapper));
      const result = wrapper.data.result;
      const jsonPath = join(outDir, `${key}.json`);
      const pngPath = join(outDir, `${key}.png`);
      writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`);
      command(['screenshot', pngPath]);
      const errors = [];
      if (result.mode === 'proportion-error' || result.errors.length) errors.push(`probe errors: ${result.errors.join('; ')}`);
      if (result.cells.length !== VIEWS.length * viewport.samples) errors.push(`cell count ${result.cells.length}`);
      for (const path of Object.keys(metrics.sourceHashes)) {
        const browserPath = path.startsWith('/') ? path : `/${path}`;
        if (result.sourceSha256[browserPath] && result.sourceSha256[browserPath] !== metrics.sourceHashes[path]) {
          errors.push(`source changed during run: ${path}`);
        }
      }
      const scales = result.cells.map((cell) => cell.pose.scale);
      const marchWeights = result.cells.map((cell) => cell.motion?.marchW ?? 0);
      const targetWeights = result.cells.map((cell) => cell.motion?.gaitWeights?.[scenario.index] ?? 0);
      const speedRatios = result.cells.map((cell) => cell.motion?.speed / scenario.worldSpeed);
      const phases = [...new Map(result.cells.map((cell) => [cell.t, cell.motion?.gaitPhase])).values()];
      const maxPhaseGap = circularGap(phases);
      const minScale = Math.min(...scales), maxScale = Math.max(...scales);
      const minMarchW = Math.min(...marchWeights), minTargetWeight = Math.min(...targetWeights);
      if (result.cells.some((cell) => cell.glError !== 0)) errors.push('nonzero glError');
      if (minScale !== 1 || maxScale !== 1) errors.push(`virtual scale is not exactly 1: ${minScale}..${maxScale}`);
      if (minMarchW < 0.95) errors.push(`marchW not settled: ${minMarchW}`);
      if (minTargetWeight < 0.8) errors.push(`named gait weight not reached: ${minTargetWeight}`);
      if (speedRatios.some((ratio) => ratio < 0.85 || ratio > 1.15)) errors.push(`speed EMA out of range: ${Math.min(...speedRatios)}..${Math.max(...speedRatios)}`);
      if (phases.length < viewport.samples - 1 || maxPhaseGap > (viewport.samples === 8 ? 0.5 : 0.75)) {
        errors.push(`insufficient phase coverage: unique=${phases.length}, maxGap=${maxPhaseGap}`);
      }
      const record = { key, url, jsonPath, pngPath, jsonSha256: sha256(jsonPath), pngSha256: sha256(pngPath),
        viewport: result.environment, worldSpeed: scenario.worldSpeed, linkSpeed, strideRef, cycle,
        start, end, times, expectedGaitIndex: scenario.index,
        minScale, maxScale, minMarchW, minTargetWeight,
        speedRatioMin: Math.min(...speedRatios), speedRatioMax: Math.max(...speedRatios),
        uniquePhases: phases.length, maxPhaseGap, errors,
        cells: result.cells.map((cell) => ({ view: cell.view, t: cell.t, u: cell.motion?.gaitPhase,
          scale: cell.pose.scale, speed: cell.pose.speed, motionSpeed: cell.motion?.speed,
          gaitWeights: cell.motion?.gaitWeights, marchW: cell.motion?.marchW,
          center: cell.anatomy.summary.footCenterSurfaceVisibleCount,
          anyTriangle: cell.anatomy.summary.anyFootSurfaceSampleVisibleCount,
          distinct2px: cell.anatomy.summary.distinctFootCentersAt2pxCount,
          projectedBounds: cell.anatomy.summary.projectedRigBoundsPx,
          feet: cell.anatomy.feet.map((foot) => ({ leg: foot.leg, centerVisible: foot.visibleFootCenter,
            anyTriangle: foot.anyFootSurfaceSampleVisible,
            visibleTriangles: foot.triangleSamples.visibleSameTriangleInFrame,
            totalTriangles: foot.triangleSamples.total, fullPx: foot.fullPx })) })) };
      manifest.scenarios[key] = record;
      if (errors.length) manifest.failures.push({ key, errors });
      console.log(JSON.stringify({ key, cells: result.cells.length, minScale, minMarchW,
        minTargetWeight, uniquePhases: phases.length, maxPhaseGap, errors }));
    } catch (error) {
      manifest.failures.push({ key, errors: [String(error.stack || error)] });
      console.error(`FAIL ${key}: ${error.stack || error}`);
    }
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
if (manifest.failures.length) {
  console.error(`${manifest.failures.length} failed scenario(s); see ${manifestPath}`);
  process.exitCode = 1;
} else {
  console.log(`PASS ${Object.keys(manifest.scenarios).length} scenarios; see ${manifestPath}`);
}
