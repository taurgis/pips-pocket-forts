#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Real browser audio proof for Pip's Pocket Forts, following the repo's
// browser-proof pattern (tests/helpers/pwa-offline-smoke.mjs):
//   1. npm run build (unless --no-build)
//   2. copy dist/ to an IMMUTABLE snapshot dir (+ sha256 manifest)
//   3. serve the snapshot with tools/audio-proof/serve.py (accepts PUT uploads)
//   4. drive a real Chrome via agent-browser: open the production page with
//      ?audio-proof=1&pip-proof=1 (?audio-proof=1 exposes window.__PIP_AUDIO__ /
//      __PIP_AUDIO_LIB__; ?pip-proof=1 opts in to the mutable window.__PIP__
//      proof API — getAudioStats/recordAudio), perform a trusted mouse gesture
//      (autoplay policy),
//      inject tools/audio-proof/proof.js via `agent-browser eval --json --stdin`
//   5. write the JSON summary + list uploaded artifacts (WAV/WebM) for the
//      ffmpeg ebur128 measurement step.
//
// Usage:
//   node tools/audio-proof/run.mjs              # build + full proof
//   node tools/audio-proof/run.mjs --no-build   # reuse the current dist/
// Env: AUDIO_PROOF_PORT (8137), AUDIO_PROOF_WORK (/tmp/pip-audio-proof),
//      AUDIO_PROOF_OUTPUT (<work>/proof-result.json)
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const port = Number(process.env.AUDIO_PROOF_PORT || 8137);
const work = process.env.AUDIO_PROOF_WORK || join(tmpdir(), 'pip-audio-proof');
const output = process.env.AUDIO_PROOF_OUTPUT || join(work, 'proof-result.json');
const skipBuild = process.argv.includes('--no-build');
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server;
let serverLogs = '';
let session;

function run(command, args, options = {}) {
  return execFileSync(command, args, { cwd: root, encoding: 'utf8', ...options });
}

function ab(args, options = {}) {
  if (!session) throw new Error('browser session must be created before browser commands');
  return run('agent-browser', ['--session', session, ...args], options);
}

function abEval(source) {
  const envelope = JSON.parse(ab(['eval', '--json', '--stdin'], { input: source }));
  if (!envelope.success) throw new Error(`agent-browser eval failed: ${JSON.stringify(envelope.error)}`);
  return envelope.data?.result ?? envelope.data;
}

function abData(args) {
  const envelope = JSON.parse(ab([...args, '--json']));
  if (!envelope.success) throw new Error(`agent-browser ${args[0]} failed: ${JSON.stringify(envelope.error)}`);
  return envelope.data;
}

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`server exited early:\n${serverLogs}`);
    try {
      const response = await fetch(`${base}/dist/index.html`);
      if (response.ok) return;
    } catch { /* still starting */ }
    await sleep(100);
  }
  throw new Error(`server did not become ready:\n${serverLogs}`);
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const exited = once(server, 'exit');
  try {
    if (process.platform === 'win32') server.kill('SIGTERM');
    else process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
  await Promise.race([exited, sleep(2000)]);
}

function sha256Manifest(dir) {
  const lines = [];
  const walk = (current) => {
    for (const entry of readdirSync(current).sort()) {
      const full = join(current, entry);
      if (statSync(full).isDirectory()) walk(full);
      else {
        const hash = createHash('sha256').update(readFileSync(full)).digest('hex');
        lines.push(`${hash}  ${full.slice(dir.length + 1)}`);
      }
    }
  };
  walk(dir);
  return lines.join('\n') + '\n';
}

async function main() {
  const startedAt = new Date().toISOString();
  if (!skipBuild) run('npm', ['run', 'build'], { stdio: 'inherit' });
  if (!existsSync(join(root, 'dist/index.html'))) throw new Error('dist/index.html missing — run npm run build first');

  // Immutable production-dist snapshot + manifest.
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, 'artifacts'), { recursive: true });
  cpSync(join(root, 'dist'), join(work, 'dist'), { recursive: true });
  const manifest = sha256Manifest(join(work, 'dist'));
  writeFileSync(join(work, 'dist-sha256.txt'), manifest);

  server = spawn('python3', [
    join(root, 'tools/audio-proof/serve.py'),
    '--root', work, '--port', String(port), '--upload-dir', join(work, 'artifacts'),
  ], { cwd: root, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (chunk) => { serverLogs += chunk; });
  server.stderr.on('data', (chunk) => { serverLogs += chunk; });
  await waitForServer();

  session = run('agent-browser', ['session', 'id', '--scope', 'worktree', '--prefix', `audio-proof-${process.pid}`]).trim();
  const cliVersion = run('agent-browser', ['--version']).trim();
  ab(['open', `${base}/dist/index.html?audio-proof=1&pip-proof=1`]);
  ab(['wait', '--fn', "Boolean(window.__PIP__ && window.__PIP__.mode === 'proof' && window.__PIP_AUDIO__)", '--timeout', '30000']);

  // Trusted user gesture (autoplay policy): click the first button in the
  // snapshot; fall back to a raw mouse click at the viewport centre.
  let gesture = 'none';
  try {
    const snapshotText = ab(['snapshot', '-i']);
    const match = snapshotText.match(/@(e\d+) \[button\]/);
    if (match) {
      ab(['click', `@${match[1]}`]);
      gesture = `click @${match[1]}`;
    } else {
      ab(['mouse', 'move', '400', '300']);
      ab(['mouse', 'down', 'left']);
      ab(['mouse', 'up', 'left']);
      gesture = 'mouse 400,300';
    }
  } catch (error) {
    gesture = `failed: ${error.message}`;
  }
  try {
    ab(['wait', '--fn', "window.__PIP__.getAudioStats().state === 'running'", '--timeout', '10000']);
  } catch { /* headless audio may stay suspended; the proof records the state */ }

  const proofSource = readFileSync(join(root, 'tools/audio-proof/proof.js'), 'utf8');
  const result = abEval(proofSource);
  const artifacts = readdirSync(join(work, 'artifacts')).sort().map((name) => ({
    name,
    bytes: statSync(join(work, 'artifacts', name)).size,
  }));
  const report = {
    startedAt,
    finishedAt: new Date().toISOString(),
    agentBrowser: cliVersion,
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    port,
    work,
    distSha256Manifest: join(work, 'dist-sha256.txt'),
    gesture,
    artifacts,
    result,
  };
  writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, artifacts, errors: result?.errors ?? null, env: result?.env ?? null }, null, 2));

  try { ab(['close']); } catch { /* session may already be gone */ }
  await stopServer();
}

main().catch(async (error) => {
  console.error(error);
  try { if (session) ab(['close']); } catch { /* ignore */ }
  await stopServer();
  process.exitCode = 1;
});
