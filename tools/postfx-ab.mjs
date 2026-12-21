#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/*
 * Repeatable, dependency-free A/B runner for an immutable Vite dist snapshot.
 * Requires the agent-browser CLI and uses a fresh, isolated browser session.
 *
 * Example:
 *   node tools/postfx-ab.mjs --dist /tmp/pip-postfx-baseline/dist \
 *     --out /tmp/pip-postfx-baseline/ab --level 6 --frames 90 \
 *     --modes baseline,bypass,retuned,documented,direct \
 *     --screenshot-dir docs/reference --screenshot-prefix performance-ab-neon
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function option(name, fallback = null) {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  if (index + 1 >= args.length) throw new Error(`Missing value for --${name}`);
  return args[index + 1];
}
const distOption = option('dist');
const outOption = option('out');
if (!distOption || !outOption) throw new Error('Usage: --dist <immutable-dist> --out <result-dir> [options]');
const dist = path.resolve(distOption);
const out = path.resolve(outOption);
const level = Number(option('level', '6'));
const frames = Number(option('frames', '90'));
const effects = Number(option('effects', '0'));
const reducedMotion = option('reduced-motion', 'true') !== 'false';
const quality = option('quality', 'high');
const width = Number(option('width', '390'));
const height = Number(option('height', '844'));
const scale = Number(option('scale', '1'));
const modes = option('modes', 'baseline,bypass,retuned,documented,direct').split(',').filter(Boolean);
const session = option('session', `postfx-ab-${process.pid}`);
const screenshotDir = option('screenshot-dir');
const screenshotPrefix = option('screenshot-prefix', `performance-level-${level}`);
if (!Number.isInteger(level) || level < 1 || !Number.isInteger(frames) || frames < 10
  || !Number.isFinite(effects) || effects < 0 || !['high', 'balanced', 'battery'].includes(quality)) {
  throw new Error('Invalid level/frames/effects, or quality must be high, balanced, or battery');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function run(command, commandArgs, { input, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      const result = { code, stdout, stderr };
      if (code !== 0 && !allowFailure) {
        reject(new Error(`${command} ${commandArgs.join(' ')} exited ${code}\n${stdout}\n${stderr}`));
      } else resolve(result);
    });
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}
const browser = (commandArgs, options) => run('agent-browser', ['--session', session, ...commandArgs], options);
async function evaluate(script) {
  const result = await browser(['eval', '--stdin'], { input: script });
  try {
    return JSON.parse(result.stdout.trim());
  } catch (error) {
    throw new Error(`Could not parse agent-browser eval output: ${result.stdout}\n${result.stderr}`, { cause: error });
  }
}
async function waitFor(script, label, attempts = 100) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (await evaluate(script)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function hashDist(directory) {
  const manifest = {};
  async function visit(current, relative = '') {
    const info = await stat(current);
    if (info.mode & 0o222) throw new Error(`Dist snapshot is writable: ${current}; chmod -R a-w it before A/B`);
    if (info.isDirectory()) {
      for (const entry of await readdir(current)) await visit(path.join(current, entry), path.join(relative, entry));
      return;
    }
    const hash = createHash('sha256').update(await readFile(current)).digest('hex');
    manifest[relative.split(path.sep).join('/')] = hash;
  }
  await visit(directory);
  const combinedSha256 = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  return { combinedSha256, files: manifest };
}

function contentType(file) {
  const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.map': 'application/json',
    '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon',
  };
  return types[path.extname(file)] || 'application/octet-stream';
}
async function serveDist(directory) {
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^\/+/, '');
      const file = path.resolve(directory, relative);
      if (file !== directory && !file.startsWith(`${directory}${path.sep}`)) {
        response.writeHead(403).end('Forbidden');
        return;
      }
      const info = await stat(file);
      if (!info.isFile()) throw new Error('Not a file');
      response.writeHead(200, {
        'Content-Type': contentType(file),
        'Content-Length': info.size,
        'Cache-Control': 'no-store',
      });
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

await mkdir(out, { recursive: true });
if (screenshotDir) await mkdir(path.resolve(root, screenshotDir), { recursive: true });
const distHashes = await hashDist(dist);
const { server, origin } = await serveDist(dist);
const initPath = path.join(out, 'init.js');
await writeFile(initPath, `localStorage.setItem('pip-pocket-forts.v2', ${JSON.stringify(JSON.stringify({
  unlocked: 120,
  qualityMode: quality,
  locale: 'en',
  reducedMotion: false,
}))});\n`);
const probe = await readFile(path.join(root, 'tools/postfx-probe.js'), 'utf8');
const result = {
  schema: 'postfx-ab-v1',
  createdAt: new Date().toISOString(),
  dist: { path: dist, ...distHashes },
  browserSession: session,
  agentBrowserVersion: execFileSync('agent-browser', ['--version'], { encoding: 'utf8' }).trim(),
  system: {
    platform: process.platform,
    release: os.release(),
    version: os.version(),
    macOSProductVersion: process.platform === 'darwin' ? execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim() : null,
    cpu: os.cpus()[0]?.model || null,
  },
  configuration: { level, frames, effects, reducedMotion, quality, viewport: { width, height, scale }, modes },
  captures: {},
  frameSamples: [],
};

try {
  await browser(['set', 'viewport', String(width), String(height), String(scale)]);
  await browser(['--init-script', initPath, 'open', `${origin}/?pip-proof=1`]);
  await waitFor("Boolean(window.__PIP__) && window.__PIP__.mode === 'proof' && document.querySelector('#loading')?.classList.contains('done')", 'application boot (?pip-proof=1 proof mode)');
  if (quality === 'high') {
    await waitFor('Boolean(window.__PIP__.getBoard().engine.postFX)', 'high-tier PostFX');
  }
  await evaluate(`(() => {
    window.__PIP__.startLevel(${level - 1});
    const board = window.__PIP__.getBoard();
    board.setReducedMotion(${reducedMotion});
    // Freeze game/scene updates immediately; BoardScene's own chrome-refit rAF
    // is allowed to finish below before we pin the default camera.
    board.engine.onFrame = () => {};
    return { level: board.level.id, biome: board.biome.id };
  })()`);
  await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  await waitFor('!window.__PIP__.getBoard().chromeRefitScheduled', 'BoardScene chrome refit');
  await evaluate(`(() => {
    const board = window.__PIP__.getBoard();
    board.resetCamera();
    board.update(0, 8, window.__PIP__.getGame(), {});
    return { chromeRefitScheduled: board.chromeRefitScheduled };
  })()`);
  await waitFor('!window.__PIP__.getBoard().chromeRefitScheduled', 'final BoardScene chrome refit');
  await evaluate(`${probe}\n;true`);
  await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  result.metadata = await evaluate('window.__POSTFX_AB__.metadata()');
  if (effects > 0) {
    result.effectsRequest = await evaluate(`(() => {
      const effects = window.__PIP__.getBoard().effects;
      effects.confetti({ x: 0, y: 0, z: 0 }, ${effects});
      effects.update(0);
      return effects.getStats?.() || { active: effects.mesh.count, limit: effects.limit };
    })()`);
  }

  for (const mode of modes) {
    const capture = await evaluate(`window.__POSTFX_AB__.capture(${JSON.stringify(mode)})`);
    result.captures[mode] = capture;
    if (screenshotDir) {
      const filename = `${screenshotPrefix}-${mode}-${width}x${height}.png`;
      const destination = path.resolve(root, screenshotDir, filename);
      await browser(['screenshot', destination]);
      result.captures[mode].screenshot = path.relative(root, destination);
    }
  }

  // Two sequential passes in opposite order reduce (but do not eliminate)
  // thermal/scheduler drift. These are samples, not a universal FPS claim.
  const sampleOrder = [...modes, ...[...modes].reverse()];
  for (let index = 0; index < sampleOrder.length; index++) {
    const mode = sampleOrder[index];
    const sample = await evaluate(`window.__POSTFX_AB__.sample(${JSON.stringify(mode)}, ${frames}, 10)`);
    result.frameSamples.push({ pass: index < modes.length ? 1 : 2, mode, ...sample });
  }
  result.consoleErrors = (await browser(['errors'], { allowFailure: true })).stdout.trim();
  await writeFile(path.join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({
    result: path.join(out, 'result.json'),
    distSha256: distHashes.combinedSha256,
    metadata: result.metadata,
    captures: Object.fromEntries(Object.entries(result.captures).map(([mode, capture]) => [mode, {
      calls: capture.render.calls,
      triangles: capture.render.triangles,
      pixelSha256: capture.pixelSha256,
      pixelDiffFromBaseline: capture.pixelDiffFromBaseline,
      particles: capture.particles,
    }])),
    frameSamples: result.frameSamples.map((sample) => ({
      pass: sample.pass, mode: sample.mode, samples: sample.samples,
      medianMs: sample.medianMs, p95Ms: sample.p95Ms, meanMs: sample.meanMs,
    })),
  }, null, 2));
} finally {
  await browser(['close'], { allowFailure: true }).catch(() => {});
  await new Promise((resolve) => server.close(resolve));
}
