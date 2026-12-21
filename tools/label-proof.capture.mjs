// SPDX-License-Identifier: MIT
// Real before/after PNG + numeric evidence from one immutable production build.
// The browser and static server are task-owned prerequisites; this script never
// rebuilds. Only the proof HUD is hidden for capture, never game label objects.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const session = process.env.AGENT_BROWSER_SESSION;
if (!session) throw new Error('Set AGENT_BROWSER_SESSION to the task-owned agent-browser session');
const url = process.env.LABEL_PROOF_URL || 'http://127.0.0.1:8131/tools/label-proof.html';
const expectedManifest = process.env.LABEL_PROOF_MANIFEST;
const outPath = resolve(process.env.LABEL_PROOF_OUT || 'docs/reference/label-leader-screenshots.json');
const standardCases = [
  { name: 'l7-390', level: 7, w: 390, h: 844, action: 'default', arms: ['sprites', 'independent', 'after'] },
  { name: 'l30-390', level: 30, w: 390, h: 844, action: 'default', arms: ['sprites', 'independent', 'after'] },
  { name: 'l7-desktop', level: 7, w: 1440, h: 900, action: 'default', arms: ['independent', 'after'] },
  { name: 'l12-desktop', level: 12, w: 1440, h: 900, action: 'default', arms: ['independent', 'after'] },
  { name: 'l120-desktop', level: 120, w: 1440, h: 900, action: 'default', arms: ['independent', 'after'] },
  { name: 'l12-390-zoom-orbit', level: 12, w: 390, h: 844, action: 'zoom-orbit', arms: ['independent', 'after'] },
  { name: 'l12-390-pan', level: 12, w: 390, h: 844, action: 'pan', arms: ['independent', 'after'] },
  { name: 'l100-390-pan', level: 100, w: 390, h: 844, action: 'pan', arms: ['independent', 'after'] },
];
const preciseCases = [
  { name: 'l7-desktop', level: 7, w: 1440, h: 900, action: 'default', arms: ['standard', 'precise'] },
  { name: 'l12-desktop', level: 12, w: 1440, h: 900, action: 'default', arms: ['standard', 'precise'] },
  { name: 'l120-desktop', level: 120, w: 1440, h: 900, action: 'default', arms: ['standard', 'precise'] },
  { name: 'l12-390-pan', level: 12, w: 390, h: 844, action: 'pan', arms: ['standard', 'precise'] },
  { name: 'l100-390-pan', level: 100, w: 390, h: 844, action: 'pan', arms: ['standard', 'precise'] },
];
const suite = process.env.LABEL_PROOF_CAPTURE_SUITE || 'standard';
const cases = (suite === 'precise' ? preciseCases : standardCases)
  .filter((item) => !process.env.LABEL_PROOF_CAPTURE_CASES || process.env.LABEL_PROOF_CAPTURE_CASES.split(',').includes(item.name));

function run(args, input = null) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('agent-browser', ['--session', session, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolvePromise({ stdout, stderr }) : reject(new Error(`${args.join(' ')} exited ${code}: ${stderr || stdout}`)));
    if (input == null) child.stdin.end(); else child.stdin.end(input);
  });
}

async function evaluate(source) {
  const { stdout } = await run(['eval', '--stdin'], source);
  return JSON.parse(stdout);
}

const output = { mode: 'immutable-production-before-after-capture', suite, url, session, manifestHash: expectedManifest || null, environment: null, records: [], comparisons: [] };
async function save() { await mkdir(dirname(outPath), { recursive: true }); await writeFile(outPath, `${JSON.stringify(output, null, 2)}\n`); }

// Open once before the loop so every chunk uses the same documented page.
await run(['open', url]);
for (const item of cases) {
  await run(['set', 'viewport', String(item.w), String(item.h)]);
  for (const arm of item.arms) {
    const config = { level: item.level, w: item.w, h: item.h, action: item.action, arm };
    const source = `(async () => {
      await window.__PROOF__.ready;
      const proof = window.__PROOF__;
      const cfg = ${JSON.stringify(config)};
      proof.build({ w: cfg.w, h: cfg.h, tier: 'medium', level: cfg.level, mode: cfg.arm === 'sprites' ? 'sprites' : 'atlas', placement: cfg.arm === 'sprites' ? 'legacy' : 'screen', zoom: 1, cameraHook: true, dynamicViewport: true });
      const board = proof.getBoard();
      const game = proof.getGame();
      const batch = proof.getLabelBatch();
      if (cfg.arm === 'precise') proof.setPreciseAnchorProvider(true);
      if (cfg.arm === 'independent' && batch) {
        batch.leaderOptimizationPasses = 0;
        batch.leaderRepairPasses = 0;
        batch.maxAnchorCandidates = 0;
        batch._screenCache = null;
      }
      for (let k = 0; k < 2; k += 1) {
        board.fitCamera();
        for (let i = 0; i < 3; i += 1) board.update(1 / 60, 30 + k + i / 60, game, {});
      }
      let elapsed = 100;
      const advance = () => { for (let i = 0; i < 3; i += 1) board.update(1 / 60, elapsed += 1 / 60, game, {}); };
      if (cfg.action !== 'default') { board.zoomBy(2); board.rotateBy(0.65, 0.18); advance(); }
      if (cfg.action === 'zoom-out' || cfg.action === 'pan') { board.zoomBy(0.275); advance(); }
      if (cfg.action === 'pan') { board.panByScreen(cfg.w * 0.42, cfg.h * 0.36); board.rotateBy(-0.9, 0.28); advance(); }
      const detail = proof.measureCurrent({ leaderEvidence: true });
      proof.render();
      document.getElementById('hud').style.display = 'none';
      document.getElementById('err').textContent = '';
      return { environment: proof.environment(), config: cfg, detail };
    })()`;
    const result = await evaluate(source);
    const hash = result.environment.build?.hash || null;
    if (result.environment.mode !== 'production') throw new Error('Capture is not production');
    if (expectedManifest && hash !== expectedManifest) throw new Error(`Manifest mismatch ${expectedManifest} != ${hash}`);
    if (output.manifestHash && hash !== output.manifestHash) throw new Error('Manifest changed during capture');
    output.manifestHash = hash;
    output.environment = result.environment;
    const pngPath = resolve(`docs/reference/label-leader-${item.name}-${arm}.png`);
    await run(['screenshot', pngPath]);
    const png = await readFile(pngPath);
    const record = {
      case: item.name, arm, action: item.action, level: item.level, viewport: { w: item.w, h: item.h },
      path: pngPath, sha256: createHash('sha256').update(png).digest('hex'), bytes: png.length,
      summary: result.detail.summary,
      labels: result.detail.labels,
      occlusion: result.detail.occlusion,
      pixels: result.detail.pixels,
      anchorDots: result.detail.anchorDots,
      leaders: result.detail.leaders,
      hudHidden: true,
      gameLabelsHidden: false,
    };
    output.records.push(record);
    const pair = output.comparisons.find((entry) => entry.case === item.name) || { case: item.name, arms: {} };
    pair.arms[arm] = {
      digitPxMeasuredMin: record.summary.digitPxMeasuredMin,
      strictAABB: record.summary.strictAABB,
      draws: record.summary.draws,
      leaders: record.summary.leaders,
      anchorDots: record.summary.anchorDots,
      outsideViewport: record.summary.outsideViewport,
      outsideSafeViewport: record.summary.outsideSafeViewport,
    };
    if (!output.comparisons.includes(pair)) output.comparisons.push(pair);
    await save();
    console.log(JSON.stringify({ case: item.name, arm, pngPath, issues: record.summary.leaders, digit: record.summary.digitPxMeasuredMin, calls: record.summary.draws.calls }));
  }
}
await save();
console.log(JSON.stringify({ outPath, records: output.records.length, manifestHash: output.manifestHash }, null, 2));
