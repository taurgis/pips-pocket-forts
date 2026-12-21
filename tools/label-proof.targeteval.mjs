// SPDX-License-Identifier: MIT
// Target-size evaluation on one immutable dist: forces LabelBatch.targetDigitPx
// to candidate values (e.g. 28 for small screens, 48 = 200% large-number mode)
// and measures whether the STRICT placement route stays honest (no hidden
// labels, no weakened checks). This is evaluation evidence, not a feature claim.
//   AGENT_BROWSER_SESSION=label-a3 LABEL_PROOF_URL=http://127.0.0.1:8236/tools/label-proof.html \
//   LABEL_PROOF_MANIFEST=965d9ca4… LABEL_PROOF_OUT=docs/reference/label-target-eval.json \
//   node tools/label-proof.targeteval.mjs
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const session = process.env.AGENT_BROWSER_SESSION;
if (!session) throw new Error('Set AGENT_BROWSER_SESSION');
const url = process.env.LABEL_PROOF_URL;
const expectedManifest = process.env.LABEL_PROOF_MANIFEST || null;
const outPath = resolve(process.env.LABEL_PROOF_OUT || 'docs/reference/label-target-eval.json');
const targets = (process.env.LABEL_PROOF_TARGETS || '28,48').split(',').map(Number);
const levels = (process.env.LABEL_PROOF_LEVELS || '7,12,30,100,120').split(',').map(Number);
const viewports = (process.env.LABEL_PROOF_VIEWPORTS || '390x844,1280x800').split(',').map((v) => {
  const [w, h] = v.split('x').map(Number);
  return { w, h };
});
const actions = (process.env.LABEL_PROOF_ACTIONS || 'default,zoom-out,pan').split(',');

function run(args, input = null) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('agent-browser', ['--session', session, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolvePromise({ stdout, stderr }) : reject(new Error(`${args.join(' ')} exited ${code}: ${stderr || stdout}`)));
    if (input == null) child.stdin.end(); else child.stdin.end(input);
  });
}
async function evaluate(source) {
  const { stdout } = await run(['eval', '--stdin'], source);
  return JSON.parse(stdout);
}

const output = { mode: 'immutable-production-target-eval', url, session, targets, levels, viewports, actions, manifestHash: expectedManifest, environment: null, runs: [] };
await run(['open', url]);
await evaluate('(async () => { await window.__PROOF__.ready; return true; })()');

for (const targetPx of targets) {
  for (const vp of viewports) {
    for (const level of levels) {
      for (const action of actions) {
        const source = `(async () => {
          await window.__PROOF__.ready;
          const P = window.__PROOF__;
          P.build({ w: ${vp.w}, h: ${vp.h}, tier: 'medium', level: ${level}, mode: 'atlas', zoom: 1, placement: 'screen', dynamicViewport: true });
          const board = P.getBoard();
          const batch = P.getLabelBatch();
          batch.targetDigitPx = ${targetPx}; // forced evaluation target
          batch._screenCache = null;
          if (${JSON.stringify(action)} === 'zoom-out') board.zoomBy(0.275);
          else if (${JSON.stringify(action)} === 'pan') { board.panByScreen(${vp.w} * 0.42, ${vp.h} * 0.36); board.rotateBy(-0.9, 0.28); }
          else if (${JSON.stringify(action)} === 'zoom-orbit') { board.zoomBy(2); board.rotateBy(0.65, 0.18); }
          for (let i = 0; i < 3; i += 1) board.update(1 / 60, 700 + i / 60, P.getGame(), {});
          P.render();
          const m = P.measureCurrent({ readability: true });
          const s = m.summary;
          return {
            targetPx: ${targetPx}, viewport: { w: ${vp.w}, h: ${vp.h} }, level: ${level}, action: ${JSON.stringify(action)},
            resolvedTarget: s.readability?.targetDigitPx, fitClamped: s.readability?.fitClamped,
            digitCapPxMin: s.readability?.digitCapPxMin, digitPxMeasuredMin: s.digitPxMeasuredMin,
            strictUnresolved: s.strictAABB.unresolved, outsideViewport: s.outsideViewport.length, outsideSafe: s.outsideSafeViewport.length,
            leaderLabel: s.leaders.labelConflictCount, leaderCrossFort: s.leaders.crossFortConflictCount,
            leaderTerminal: s.leaders.terminalConflictCount, leaderLeader: s.leaders.leaderLeaderCrossingCount,
            productUnresolved: s.labelBatch?.collision?.unresolved, productLeaderUnresolved: s.labelBatch?.collision?.leaderUnresolved,
            labelCount: s.labelCount, expectedLabels: undefined,
            contrastWarmMin: s.readability?.contrastInkVsWarmMin, plateBandMin: s.readability?.plateBandCoverageMin,
            draws: s.draws.calls, labelCalls: s.draws.labelCalls,
            environment: P.environment(),
          };
        })()`;
        const result = await evaluate(source);
        const hash = result.environment?.build?.hash;
        if (expectedManifest && hash !== expectedManifest) throw new Error(`manifest changed: ${hash}`);
        output.environment = result.environment;
        delete result.environment;
        output.runs.push(result);
        console.log(JSON.stringify({ targetPx, vp: vp.w, level, action, cap: result.digitCapPxMin, strict: result.strictUnresolved, leader: result.leaderLabel + result.leaderCrossFort + result.leaderTerminal + result.leaderLeader, outside: result.outsideViewport, clamped: result.fitClamped }));
      }
    }
  }
}
await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(JSON.stringify({ outPath, runs: output.runs.length, done: true }));
