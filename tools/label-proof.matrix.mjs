// SPDX-License-Identifier: MIT
// Chunked, resumable-output driver for the immutable browser proof.
// Prerequisite: serve one verified production dist and open its proof page in
// an agent-browser session owned by this task. Example:
//   AGENT_BROWSER_SESSION=label-leader-final-4ced0035f14d \
//   LABEL_PROOF_URL=http://127.0.0.1:8131/tools/label-proof.html \
//   LABEL_PROOF_MANIFEST=0cf14ed5… \
//   LABEL_PROOF_OUT=docs/reference/label-leader-matrix.json \
//   node tools/label-proof.matrix.mjs
// No dev server, rebuild, browser claim or hidden retry is performed here.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const session = process.env.AGENT_BROWSER_SESSION;
if (!session) throw new Error('Set AGENT_BROWSER_SESSION to the task-owned agent-browser session');
const url = process.env.LABEL_PROOF_URL || 'http://127.0.0.1:8131/tools/label-proof.html';
const outPath = resolve(process.env.LABEL_PROOF_OUT || 'docs/reference/label-leader-matrix.json');
const levels = (process.env.LABEL_PROOF_LEVELS || 'all') === 'all'
  ? Array.from({ length: 120 }, (_, index) => index + 1)
  : process.env.LABEL_PROOF_LEVELS.split(',').map(Number);
const viewports = (process.env.LABEL_PROOF_VIEWPORTS || '390x844,1440x900').split(',').map((value) => {
  const [w, h] = value.split('x').map(Number);
  return { w, h };
});
const tiers = (process.env.LABEL_PROOF_TIERS || 'medium').split(',');
const actions = (process.env.LABEL_PROOF_ACTIONS || 'default,zoom-orbit,zoom-out,pan').split(',');
const chunkSize = Math.max(1, Number(process.env.LABEL_PROOF_CHUNK || 5));
const postfx = process.env.LABEL_PROOF_POSTFX === '1';
const preciseAnchors = process.env.LABEL_PROOF_PRECISE === '1';
const includeLabels = process.env.LABEL_PROOF_INCLUDE_LABELS === '1';
const readability = process.env.LABEL_PROOF_READABILITY === '1';
const readabilityTargetPx = process.env.LABEL_PROOF_TARGET_PX ? Number(process.env.LABEL_PROOF_TARGET_PX) : null;
const fortPreciseAnchors = process.env.LABEL_PROOF_FORT_PRECISE !== '0';
const expectedManifest = process.env.LABEL_PROOF_MANIFEST || null;

function evaluate(source) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('agent-browser', ['--session', session, 'eval', '--stdin'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`agent-browser exited ${code}: ${stderr || stdout}`));
      try { resolvePromise(JSON.parse(stdout)); }
      catch (error) { reject(new Error(`Invalid agent-browser JSON: ${error.message}\n${stdout.slice(0, 1000)}\n${stderr}`)); }
    });
    child.stdin.end(source);
  });
}

const output = {
  mode: 'immutable-production-browser-matrix',
  url,
  session,
  options: { levels, viewports, tiers, actions, postfx, preciseAnchors, fortPreciseAnchors, includeLabels, readability, readabilityTargetPx, chunkSize },
  manifestHash: expectedManifest,
  environment: null,
  chunks: [],
  frames: [],
  errors: [],
  aggregate: null,
};

async function save() {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(output, null, 2)}\n`);
}

function summarize() {
  const frames = output.frames;
  const sum = (read) => frames.reduce((total, frame) => total + (Number(read(frame)) || 0), 0);
  const max = (read) => frames.length ? Math.max(...frames.map((frame) => Number(read(frame)) || 0)) : null;
  const min = (read) => frames.length ? Math.min(...frames.map((frame) => Number(read(frame)))) : null;
  const issueCounts = {};
  for (const frame of frames) for (const issue of frame.issues) issueCounts[issue] = (issueCounts[issue] || 0) + 1;
  const coverage = [];
  for (const tier of tiers) for (const viewport of viewports) for (const action of actions) {
    const expected = levels.length;
    const matching = frames.filter((frame) => frame.tier === tier && frame.action === action
      && frame.viewport.w === viewport.w && frame.viewport.h === viewport.h && frame.postfx === postfx);
    coverage.push({
      tier, viewport, action, postfx,
      expectedFrames: expected,
      actualFrames: matching.length,
      complete: matching.length === expected && new Set(matching.map((frame) => frame.level)).size === expected,
    });
  }
  output.aggregate = {
    frames: frames.length,
    errors: output.errors.length,
    issueFrames: frames.filter((frame) => frame.issues.length > 0).length,
    warningFrames: frames.filter((frame) => frame.warnings.length > 0).length,
    green: output.errors.length === 0 && frames.every((frame) => frame.issues.length === 0),
    issueCounts,
    minDigitPx: min((frame) => frame.summary.digitPxMeasuredMin),
    maxDrawCalls: max((frame) => frame.summary.draws.calls),
    maxTriangles: max((frame) => frame.summary.draws.triangles),
    maxLabelCalls: max((frame) => frame.summary.draws.labelCalls),
    maxAtlasQuads: max((frame) => frame.summary.labelBatch?.quads),
    maxLeaderSegments: max((frame) => frame.summary.labelBatch?.collision?.leaderMaxSegments),
    maxOffscreenAnchors: max((frame) => frame.summary.offscreenAnchors.length),
    maxRouteEvaluations: max((frame) => frame.summary.labelBatch?.leaderOptimization?.routeEvaluations),
    maxLeaderRepairPasses: max((frame) => frame.summary.labelBatch?.leaderOptimization?.repairPasses),
    leaderRepairChanges: sum((frame) => frame.summary.labelBatch?.leaderOptimization?.repairChanges),
    strictLabelUnresolved: sum((frame) => frame.summary.strictAABB.unresolved),
    labelsOutsideViewport: sum((frame) => frame.summary.outsideViewport.length),
    labelsOutsideSafeArea: sum((frame) => frame.summary.outsideSafeViewport.length),
    leaderLabelConflicts: sum((frame) => frame.summary.leaders.labelConflictCount),
    leaderCrossFortConflicts: sum((frame) => frame.summary.leaders.crossFortConflictCount),
    leaderTerminalConflicts: sum((frame) => frame.summary.leaders.terminalConflictCount),
    leaderLeaderCrossings: sum((frame) => frame.summary.leaders.leaderLeaderCrossingCount),
    leadersOutsideViewport: sum((frame) => frame.summary.leaders.outsideViewport.length),
    leadersOutsidePlacementBounds: sum((frame) => frame.summary.leaders.outsidePlacementBounds.length),
    alternateAnchors: sum((frame) => frame.summary.leaders.alternateAnchorCount),
    meshHullAnchors: sum((frame) => frame.summary.leaders.meshHullAnchorCount),
    unionEdgeAnchors: sum((frame) => frame.summary.leaders.unionEdgeAnchorCount),
    coarseAnchors: sum((frame) => frame.summary.leaders.coarseAnchorCount),
    safeBoundsAnchors: sum((frame) => frame.summary.leaders.safeBoundsAnchorCount),
    leaderCount: sum((frame) => frame.summary.leaders.leaderCount),
    leaderLengthPxTotal: sum((frame) => frame.summary.leaders.leaderLengthPxTotal),
    maxLeaderLengthPx: max((frame) => frame.summary.leaders.leaderLengthPxMax),
    meanLeaderLengthPx: (() => {
      const count = sum((frame) => frame.summary.leaders.leaderCount);
      const total = sum((frame) => frame.summary.leaders.leaderLengthPxTotal);
      return count ? total / count : null;
    })(),
    maxAlternateAnchorDistancePx: max((frame) => frame.summary.leaders.alternateAnchorDistancePxMax),
    dotQuads: sum((frame) => frame.summary.leaders.dotQuadCount),
    dotPixelsExpected: sum((frame) => frame.summary.anchorDots.expected),
    dotPixelsMeasured: sum((frame) => frame.summary.anchorDots.measured),
    maxDotCenterDeltaPx: max((frame) => frame.summary.anchorDots.maxCenterDeltaPx),
    offscreenIndicators: sum((frame) => frame.summary.leaders.offscreenIndicatorCount),
    offscreenIndicatorMismatches: sum((frame) => frame.summary.leaders.offscreenIndicatorMismatch.length),
    productProofMismatchFrames: frames.filter((frame) => Object.values(frame.summary.leaders.mismatch || {}).some((value) => value !== 0)).length,
    baselineLeaderLeaderCrossings: sum((frame) => frame.summary.labelBatch?.leaderOptimization?.baseline?.crossings),
    baselineObstacleConflicts: sum((frame) => frame.summary.labelBatch?.leaderOptimization?.baseline?.obstacle),
    selectedLeaderLeaderCrossings: sum((frame) => frame.summary.labelBatch?.leaderOptimization?.selected?.crossings),
    selectedObstacleConflicts: sum((frame) => frame.summary.labelBatch?.leaderOptimization?.selected?.obstacle),
    coverage,
  };
}

for (let start = 0; start < levels.length; start += chunkSize) {
  const chunkLevels = levels.slice(start, start + chunkSize);
  const source = `(async () => { await window.__PROOF__.ready; return await window.__PROOF__.runLeaderMatrix(${JSON.stringify({ levels: chunkLevels, viewports, tiers, actions, postfx, preciseAnchors, fortPreciseAnchors, includeLabels, readability, readabilityTargetPx, evidenceIssues: true })}); })()`;
  const chunk = await evaluate(source);
  const hash = chunk.environment?.build?.hash || null;
  if (chunk.environment?.mode !== 'production') throw new Error(`Chunk ${start + 1} was not production`);
  if (expectedManifest && hash !== expectedManifest) throw new Error(`Manifest changed: expected ${expectedManifest}, got ${hash}`);
  if (output.manifestHash && hash !== output.manifestHash) throw new Error(`Manifest changed during run: ${output.manifestHash} -> ${hash}`);
  output.manifestHash = hash;
  output.environment = chunk.environment;
  output.frames.push(...chunk.frames);
  output.errors.push(...chunk.errors);
  output.chunks.push({ levels: chunkLevels, frames: chunk.frames.length, errors: chunk.errors.length, manifestHash: hash });
  summarize();
  await save();
  console.log(JSON.stringify({ chunk: output.chunks.length, levels: chunkLevels, frames: output.frames.length, errors: output.errors.length, issueFrames: output.aggregate.issueFrames, green: output.aggregate.green }));
}
summarize();
await save();
console.log(JSON.stringify({ outPath, manifestHash: output.manifestHash, aggregate: output.aggregate }, null, 2));
