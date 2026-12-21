// SPDX-License-Identifier: MIT
// Readability before/after driver for the immutable label proof (P0: troop-number
// readability, acceptance baseline docs/research/readable-numbers.md).
// Prerequisite: one verified production dist served statically and an
// agent-browser session owned by this task. This script never rebuilds.
//   AGENT_BROWSER_SESSION=label-readability \
//   LABEL_PROOF_URL=http://127.0.0.1:8231/tools/label-proof.html \
//   LABEL_PROOF_MANIFEST=6f81dc6c… \
//   LABEL_PROOF_ARM=before \
//   LABEL_PROOF_OUT=docs/reference/label-readability-before.json \
//   node tools/label-proof.readability.mjs
// Phases (comma-separated LABEL_PROOF_PHASES, default all):
//   meta     environment + font metrics + locale atlas hashes
//   matrix   chunked runLeaderMatrix with readability measurement
//   gallery  synthetic owner x {1,2,MAX} gallery through the real sync path + PNGs
//   shots    real-level screenshots (light/dark biomes, mobile/desktop)
//   workload CPU sync cost + draw calls (workload) and FPS reported separately
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const session = process.env.AGENT_BROWSER_SESSION;
if (!session) throw new Error('Set AGENT_BROWSER_SESSION to the task-owned agent-browser session');
const url = process.env.LABEL_PROOF_URL || 'http://127.0.0.1:8231/tools/label-proof.html';
const arm = process.env.LABEL_PROOF_ARM || 'before';
const outPath = resolve(process.env.LABEL_PROOF_OUT || `docs/reference/label-readability-${arm}.json`);
const shotsDir = resolve(process.env.LABEL_PROOF_SHOTS_DIR || 'docs/reference');
const expectedManifest = process.env.LABEL_PROOF_MANIFEST || null;
const phases = (process.env.LABEL_PROOF_PHASES || 'meta,matrix,gallery,shots,workload').split(',');
const levels = (process.env.LABEL_PROOF_LEVELS || '1,5,7,12,30,100,120').split(',').map(Number);
const viewports = (process.env.LABEL_PROOF_VIEWPORTS || '390x844,1280x800').split(',').map((value) => {
  const [w, h] = value.split('x').map(Number);
  return { w, h };
});
const tiers = (process.env.LABEL_PROOF_TIERS || 'high,medium,low').split(',');
const actions = (process.env.LABEL_PROOF_ACTIONS || 'default,zoom-orbit,zoom-out,pan').split(',');
const chunkSize = Math.max(1, Number(process.env.LABEL_PROOF_CHUNK || 2));
const readabilityTargetPx = Number(process.env.LABEL_PROOF_TARGET_PX || 24);
const mobileDevice = process.env.LABEL_PROOF_MOBILE_DEVICE || 'iPhone 12';

function run(args, input = null) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('agent-browser', ['--session', session, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`${args.join(' ')} exited ${code}: ${stderr || stdout}`));
      resolvePromise({ stdout, stderr });
    });
    if (input == null) child.stdin.end(); else child.stdin.end(input);
  });
}

async function evaluate(source) {
  const { stdout } = await run(['eval', '--stdin'], source);
  return JSON.parse(stdout);
}

const output = {
  mode: 'immutable-production-readability',
  arm,
  url,
  session,
  options: { levels, viewports, tiers, actions, chunkSize, readabilityTargetPx, mobileDevice, phases },
  manifestHash: expectedManifest,
  environment: null,
  meta: null,
  matrix: { frames: [], errors: [], chunks: [] },
  gallery: [],
  shots: [],
  workload: [],
};

async function save() {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(output, null, 2)}\n`);
}

function checkManifest(env, label) {
  if (env?.mode !== 'production') throw new Error(`${label}: not production`);
  const hash = env?.build?.hash || null;
  if (expectedManifest && hash !== expectedManifest) throw new Error(`${label}: manifest changed: expected ${expectedManifest}, got ${hash}`);
  if (output.manifestHash && hash !== output.manifestHash) throw new Error(`${label}: manifest changed during run`);
  output.manifestHash = hash;
  output.environment = env;
}

// Open once; every phase reuses this page.
const browserMode = process.env.LABEL_PROOF_BROWSER || ''; // 'mobile' | 'desktop' | ''
if (browserMode === 'mobile') {
  await run(['set', 'device', mobileDevice]);
} else if (browserMode === 'desktop') {
  const [bw, bh] = (process.env.LABEL_PROOF_BROWSER_VIEWPORT || '1280x800').split('x').map(Number);
  await run(['set', 'viewport', String(bw), String(bh)]);
}
await run(['open', url]);
await evaluate('(async () => { await window.__PROOF__.ready; return true; })()');

if (phases.includes('meta')) {
  const meta = await evaluate(`(async () => {
    await window.__PROOF__.ready;
    return {
      environment: window.__PROOF__.environment(),
      fontMetrics: window.__PROOF__.measureFontMetrics(),
      atlasChipHashes: await window.__PROOF__.measureAtlasChipHashes(),
      localeAtlasHashes: await window.__PROOF__.runLocaleAtlasHashes(),
    };
  })()`);
  checkManifest(meta.environment, 'meta');
  output.meta = meta;
  await save();
  console.log(JSON.stringify({ phase: 'meta', manifest: output.manifestHash, localesIdentical: meta.localeAtlasHashes.identicalAcrossLocales, fontLoaded: meta.fontMetrics.fontLoaded }));
}

if (phases.includes('matrix')) {
  for (let start = 0; start < levels.length; start += chunkSize) {
    const chunkLevels = levels.slice(start, start + chunkSize);
    const source = `(async () => { await window.__PROOF__.ready; return await window.__PROOF__.runLeaderMatrix(${JSON.stringify({
      levels: chunkLevels, viewports, tiers, actions, readability: true, readabilityTargetPx, evidenceIssues: true,
    })}); })()`;
    const chunk = await evaluate(source);
    checkManifest(chunk.environment, `matrix chunk ${start}`);
    output.matrix.frames.push(...chunk.frames);
    output.matrix.errors.push(...chunk.errors);
    output.matrix.chunks.push({ levels: chunkLevels, frames: chunk.frames.length, errors: chunk.errors.length });
    await save();
    const issueFrames = output.matrix.frames.filter((f) => f.issues.length > 0).length;
    console.log(JSON.stringify({ phase: 'matrix', chunk: output.matrix.chunks.length, levels: chunkLevels, frames: output.matrix.frames.length, errors: output.matrix.errors.length, issueFrames }));
  }
}

// Gallery: every owner x {1-digit, 2-digit, MAX} through the real LabelBatch.sync,
// on a light and a dark biome, at both viewports. Screenshots for human review.
if (phases.includes('gallery')) {
  const galleryCases = [
    { name: 'light-meadow', level: 1 },
    { name: 'dark-night', level: 5 },
  ];
  for (const vp of viewports) {
    const mobile = vp.w === 390 && vp.h === 844;
    if (mobile) await run(['set', 'device', mobileDevice]);
    else await run(['set', 'viewport', String(vp.w), String(vp.h)]);
    await run(['open', url]);
    await evaluate('(async () => { await window.__PROOF__.ready; return true; })()');
    for (const gc of galleryCases) {
      const config = { w: vp.w, h: vp.h, tier: 'medium', level: gc.level, mode: 'atlas', zoom: 1, placement: 'screen', dynamicViewport: true, hideHud: true };
      const result = await evaluate(`(async () => { await window.__PROOF__.ready; return window.__PROOF__.runReadabilityGallery(${JSON.stringify({ config })}); })()`);
      const env = await evaluate('window.__PROOF__.environment()');
      checkManifest(env, `gallery ${gc.name} ${vp.w}`);
      const shotPath = resolve(shotsDir, `label-readability-${arm}-gallery-${gc.name}-${vp.w}x${vp.h}.png`);
      await run(['screenshot', shotPath]);
      output.gallery.push({ case: gc.name, viewport: vp, environment: env, result: { ...result, labels: undefined }, screenshot: shotPath });
      await save();
      console.log(JSON.stringify({ phase: 'gallery', case: gc.name, viewport: vp, digitCapPxMin: result.readability?.summary?.digitCapPxMin, contrastMin: result.readability?.summary?.contrastInkVsWarmMin, shot: shotPath }));
    }
  }
}

// Real-level screenshots: light + dark biomes, mobile + desktop, default camera.
if (phases.includes('shots')) {
  const shotCases = [
    { name: 'l7-boss-dark', level: 7 },
    { name: 'l100-winter-light', level: 100 },
    { name: 'l120-crystal-dark-zoomout', level: 120, action: 'zoom-out' },
  ];
  for (const vp of viewports) {
    const mobile = vp.w === 390 && vp.h === 844;
    if (mobile) await run(['set', 'device', mobileDevice]);
    else await run(['set', 'viewport', String(vp.w), String(vp.h)]);
    await run(['open', url]);
    await evaluate('(async () => { await window.__PROOF__.ready; return true; })()');
    for (const sc of shotCases) {
      const config = { w: vp.w, h: vp.h, tier: 'medium', level: sc.level, mode: 'atlas', zoom: 1, placement: 'screen', dynamicViewport: true, hideHud: true };
      const summary = await evaluate(`(async () => {
        await window.__PROOF__.ready;
        const s = window.__PROOF__.show(${JSON.stringify(config)});
        const board = window.__PROOF__.getBoard();
        ${sc.action === 'zoom-out' ? 'board.zoomBy(0.275);' : ''}
        for (let i = 0; i < 3; i += 1) board.update(1 / 60, 500 + i / 60, window.__PROOF__.getGame(), {});
        window.__PROOF__.render();
        return window.__PROOF__.measureCurrent({ readability: true }).summary;
      })()`);
      const env = await evaluate('window.__PROOF__.environment()');
      checkManifest(env, `shots ${sc.name} ${vp.w}`);
      const shotPath = resolve(shotsDir, `label-readability-${arm}-${sc.name}-${vp.w}x${vp.h}.png`);
      await run(['screenshot', shotPath]);
      output.shots.push({ case: sc.name, viewport: vp, environment: env, summary: { digitPxMeasuredMin: summary.digitPxMeasuredMin, readability: summary.readability, strictAABB: summary.strictAABB, draws: summary.draws, labelCount: summary.labelCount }, screenshot: shotPath });
      await save();
      console.log(JSON.stringify({ phase: 'shots', case: sc.name, viewport: vp, digitCapPxMin: summary.readability?.digitCapPxMin, shot: shotPath }));
    }
  }
}

if (phases.includes('workload')) {
  for (const vp of viewports) {
    for (const level of [12, 120]) {
      const config = { w: vp.w, h: vp.h, tier: 'medium', level, mode: 'atlas', zoom: 1, placement: 'screen', dynamicViewport: true };
      const result = await evaluate(`(async () => {
        await window.__PROOF__.ready;
        window.__PROOF__.build(${JSON.stringify(config)});
        const workload = window.__PROOF__.measureWorkload({ iterations: 30 });
        const fps = await window.__PROOF__.measureFps({ frames: 60 });
        return { workload, fps, environment: window.__PROOF__.environment() };
      })()`);
      checkManifest(result.environment, `workload L${level} ${vp.w}`);
      output.workload.push({ viewport: vp, level, ...result });
      await save();
      console.log(JSON.stringify({ phase: 'workload', viewport: vp, level, warmLabelSyncMsMean: result.workload.warmLabelSyncMsMean, coldLabelSyncMs: result.workload.coldLabelSyncMs, draws: result.workload.draws?.calls, fps: result.fps.fps }));
    }
  }
}

await save();
console.log(JSON.stringify({ outPath, manifestHash: output.manifestHash, done: true }));
