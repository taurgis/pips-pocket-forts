#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/* Measure the live ParticleBudget integration in an immutable production dist. */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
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
if (!distOption || !outOption) {
  throw new Error('Usage: --dist <immutable-dist> --out <metrics.json> --label <before|after> [--expect-low 24/12]');
}
const dist = path.resolve(distOption);
const out = path.resolve(outOption);
const label = option('label', 'run');
const width = Number(option('width', '390'));
const height = Number(option('height', '844'));
const scale = Number(option('scale', '1'));
const screenshotDir = option('screenshot-dir');
const sessionBase = option('session', `particle-ab-${process.pid}`);
const tierNames = option('tiers', 'low,medium,high').split(',').filter(Boolean);
const transitions = args.includes('--no-transitions') ? [] : ['balanced', 'high', 'battery'];
const expectLowRaw = option('expect-low');
const expectLow = expectLowRaw ? expectLowRaw.match(/^(\d+)\/(\d+)$/) : null;
if (expectLowRaw && !expectLow) throw new Error('--expect-low must look like 24/12');
if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(scale)) {
  throw new Error('Viewport values must be finite');
}

const tierModes = { low: 'battery', medium: 'balanced', high: 'high' };
const modeTiers = { battery: 'low', balanced: 'medium', high: 'high' };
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
      if (code !== 0 && !allowFailure) reject(new Error(`${command} ${commandArgs.join(' ')} exited ${code}\n${stdout}\n${stderr}`));
      else resolve(result);
    });
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

async function hashDist(directory) {
  const files = {};
  async function visit(current, relative = '') {
    const info = await stat(current);
    if (info.mode & 0o222) throw new Error(`Dist snapshot is writable: ${current}`);
    if (info.isDirectory()) {
      for (const entry of await readdir(current)) await visit(path.join(current, entry), path.join(relative, entry));
      return;
    }
    files[relative.split(path.sep).join('/')] = createHash('sha256').update(await readFile(current)).digest('hex');
  }
  await visit(directory);
  return {
    path: directory,
    combinedSha256: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
    files,
  };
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
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

function delta(before, after) {
  return {
    requested: after.effects.requested - before.effects.requested,
    spawned: after.effects.spawned - before.effects.spawned,
    dropped: after.effects.dropped - before.effects.dropped,
    retired: after.effects.retired - before.effects.retired,
    activeBefore: before.effects.active,
    activeAfter: after.effects.active,
    limitBefore: before.effects.limit,
    limitAfter: after.effects.limit,
    weatherBefore: before.weather,
    weatherAfter: after.weather,
  };
}

const validationErrors = [];
function expect(condition, message) {
  if (!condition) validationErrors.push(message);
}
function validateSnapshot(snapshot, context) {
  const prefix = `${context}/${snapshot.tier}`;
  expect(snapshot.budget.total === snapshot.preset.particles, `${prefix}: budget.total != preset.particles`);
  expect(snapshot.budget.weather + snapshot.budget.effects === snapshot.budget.total, `${prefix}: allocations do not sum to total`);
  expect(snapshot.budget.minEffects === snapshot.preset.minEffectParticles, `${prefix}: minEffects mismatch`);
  expect(snapshot.budget.maxWeather === snapshot.preset.weatherParticles, `${prefix}: maxWeather mismatch`);
  expect(snapshot.weather === snapshot.budget.weather, `${prefix}: weather mesh != budget.weather`);
  expect(snapshot.weatherStateCount === snapshot.budget.weather, `${prefix}: weather state != budget.weather`);
  expect(snapshot.weatherRequested - snapshot.weather === snapshot.budget.weatherDropped, `${prefix}: weatherDropped mismatch`);
  expect(snapshot.effects.limit === snapshot.budget.effects, `${prefix}: effects.limit != budget.effects`);
  expect(snapshot.effects.active <= snapshot.effects.limit, `${prefix}: active effects exceed limit`);
  expect(snapshot.combinedLimit === snapshot.preset.particles, `${prefix}: combinedLimit != preset.particles`);
  expect(snapshot.combinedActive <= snapshot.preset.particles, `${prefix}: combinedActive exceeds preset`);
  expect(snapshot.withinPreset === true, `${prefix}: withinPreset is false`);
  expect(snapshot.sharedBudget === true, `${prefix}: Effects and BoardScene do not share one budget`);
  expect(snapshot.explicitWeatherMesh === true, `${prefix}: explicit weather mesh is not wired`);
  expect(snapshot.weather <= snapshot.weatherCapacity, `${prefix}: weather exceeds preallocated capacity`);
  if (snapshot.tier === 'low' && expectLow) {
    expect(snapshot.preset.particles === 36, `${prefix}: low total changed from 36`);
    expect(snapshot.preset.weatherParticles === Number(expectLow[1]), `${prefix}: unexpected low weatherParticles`);
    expect(snapshot.preset.minEffectParticles === Number(expectLow[2]), `${prefix}: unexpected low minEffectParticles`);
  }
}
function validateSequence(sequence, context) {
  const { before, after, delta: change } = sequence;
  validateSnapshot(before, `${context}/before`);
  validateSnapshot(after, `${context}/after`);
  if (!after.reducedMotion) {
    expect(change.requested === 364, `${context}: expected 364 capture+celebrate requests, got ${change.requested}`);
    expect(after.effects.active === after.effects.limit, `${context}: active ${after.effects.active} != limit ${after.effects.limit}`);
    expect(change.spawned === 3 * after.effects.limit, `${context}: spawned delta does not equal 3 * limit`);
    expect(change.dropped === 364 - 3 * after.effects.limit, `${context}: dropped delta mismatch`);
  } else {
    const expectedActive = Math.min(44, after.preset.particles);
    expect(change.requested === 44, `${context}: reduced-motion capture should request only 44`);
    expect(after.weather === 0, `${context}: rain was not removed under reduced motion`);
    expect(after.effects.active === expectedActive, `${context}: reduced active ${after.effects.active} != ${expectedActive}`);
    expect(change.spawned === expectedActive, `${context}: reduced spawned delta mismatch`);
    expect(change.dropped === 44 - expectedActive, `${context}: reduced dropped delta mismatch`);
  }
}
function validateRestored(sequence, context) {
  const { before, after, delta: change } = sequence;
  validateSnapshot(after, context);
  expect(change.requested === 0, `${context}: restore should not request new effects`);
  expect(after.reducedMotion === false, `${context}: reduced motion did not switch off`);
  expect(after.effects.active === after.effects.limit, `${context}: restored active != limit`);
  expect(after.combinedActive === after.preset.particles, `${context}: restored rain+effects does not fill but not exceed total`);
  expect(change.retired === Math.max(0, before.effects.active - after.effects.limit), `${context}: retired delta mismatch`);
}
function validateLowRain(snapshot, context) {
  if (snapshot.tier !== 'low' || !expectLow) return;
  expect(snapshot.weather === Number(expectLow[1]), `${context}: low rain allocation is ${snapshot.weather}, expected ${expectLow[1]}`);
  expect(snapshot.effects.active === Number(expectLow[2]), `${context}: low active effects ${snapshot.effects.active}, expected ${expectLow[2]}`);
  expect(snapshot.budget.weatherDropped === 32 - Number(expectLow[1]), `${context}: low weatherDropped mismatch`);
}

const distHashes = await hashDist(dist);
const probe = await readFile(path.join(root, 'tools/particle-budget-probe.js'), 'utf8');
const temporary = await mkdtemp(path.join(os.tmpdir(), 'particle-budget-ab-'));
const { server, origin } = await serveDist(dist);
const result = {
  schema: 'particle-budget-ab-v1',
  label,
  createdAt: new Date().toISOString(),
  dist: distHashes,
  agentBrowserVersion: execFileSync('agent-browser', ['--version'], { encoding: 'utf8' }).trim(),
  system: {
    platform: process.platform,
    release: os.release(),
    version: os.version(),
    macOSProductVersion: process.platform === 'darwin' ? execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim() : null,
    cpu: os.cpus()[0]?.model || null,
  },
  configuration: {
    level: 3,
    biome: 'rain',
    viewport: { width, height, scale },
    tiers: tierNames,
    transitions: transitions,
    expectLow: expectLow ? { weather: Number(expectLow[1]), effects: Number(expectLow[2]), total: 36 } : null,
    requestContract: { captureCelebrate: 364, reducedMotionCapture: 44 },
    frameTimeMeasured: false,
  },
  runs: [],
  validation: { passed: false, errors: validationErrors },
};

async function runTier(tier) {
  const mode = tierModes[tier];
  if (!mode) throw new Error(`Unknown tier: ${tier}`);
  const session = `${sessionBase}-${tier}`;
  const browser = (commandArgs, options) => run('agent-browser', ['--session', session, ...commandArgs], options);
  async function evaluate(script) {
    const response = await browser(['eval', '--stdin'], { input: script });
    try {
      return JSON.parse(response.stdout.trim());
    } catch (error) {
      throw new Error(`Could not parse eval output for ${tier}: ${response.stdout}\n${response.stderr}`, { cause: error });
    }
  }
  async function waitFor(script, label) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(script)) return;
      await sleep(100);
    }
    throw new Error(`Timed out waiting for ${label} (${tier})`);
  }
  const runResult = { tier, mode, screenshots: {}, transitions: [] };
  try {
    const initPath = path.join(temporary, `${tier}-init.js`);
    await writeFile(initPath, `localStorage.setItem('pip-pocket-forts.v2', ${JSON.stringify(JSON.stringify({
      unlocked: 120, qualityMode: mode, locale: 'en', reducedMotion: false,
    }))});\n`);
    await browser(['set', 'viewport', String(width), String(height), String(scale)]);
    await browser(['--init-script', initPath, 'open', `${origin}/?pip-proof=1`]);
    await waitFor("Boolean(window.__PIP__) && window.__PIP__.mode === 'proof' && document.querySelector('#loading')?.classList.contains('done')", 'boot (?pip-proof=1 proof mode)');
    await waitFor("document.querySelector('#loading')?.classList.contains('is-hidden')", 'loading overlay hidden');
    if (tier === 'high') await waitFor('Boolean(window.__PIP__.getBoard().engine.postFX)', 'PostFX');
    await evaluate(`(() => {
      window.__PIP__.startLevel(2);
      const board = window.__PIP__.getBoard();
      board.setReducedMotion(false);
      board.engine.onFrame = () => {};
      return true;
    })()`);
    await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    await waitFor('!window.__PIP__.getBoard().chromeRefitScheduled', 'chrome refit');
    await evaluate(`(() => {
      const board = window.__PIP__.getBoard();
      board.resetCamera();
      board.update(0, 8, window.__PIP__.getGame(), {});
      return true;
    })()`);
    await waitFor('!window.__PIP__.getBoard().chromeRefitScheduled', 'final chrome refit');
    await evaluate(`${probe}\n;true`);
    await evaluate('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    runResult.metadata = await evaluate('window.__PARTICLE_AB__.metadata()');

    async function screenshot(scenario) {
      if (!screenshotDir) return;
      const filename = `performance-allocation-${label}-${tier}-${scenario}-${width}x${height}.png`;
      const destination = path.resolve(root, screenshotDir, filename);
      await mkdir(path.dirname(destination), { recursive: true });
      await browser(['screenshot', destination]);
      runResult.screenshots[scenario] = path.relative(root, destination);
    }
    async function sequence(context) {
      const pair = await evaluate('window.__PARTICLE_AB__.captureCelebrate()');
      const sequenced = { ...pair, delta: delta(pair.before, pair.after) };
      validateSequence(sequenced, context);
      return sequenced;
    }

    runResult.rain = await evaluate('window.__PARTICLE_AB__.snapshot()');
    validateSnapshot(runResult.rain, `${label}/${tier}/rain`);
    await screenshot('rain');
    runResult.captureCelebrate = await sequence(`${label}/${tier}/capture-celebrate`);
    validateLowRain(runResult.captureCelebrate.after, `${label}/${tier}/capture-celebrate`);
    await screenshot('capture-celebrate');

    runResult.reducedSetup = await evaluate('window.__PARTICLE_AB__.setReducedMotion(true)');
    validateSnapshot(runResult.reducedSetup, `${label}/${tier}/reduced-setup`);
    runResult.reducedCapture = await sequence(`${label}/${tier}/reduced-capture`);
    runResult.restoredSetup = await evaluate('window.__PARTICLE_AB__.setReducedMotion(false)');
    validateSnapshot(runResult.restoredSetup, `${label}/${tier}/restored-setup`);
    const restored = await evaluate('window.__PARTICLE_AB__.update()');
    runResult.restored = {
      before: runResult.reducedCapture.after,
      after: restored,
      delta: delta(runResult.reducedCapture.after, restored),
    };
    validateRestored(runResult.restored, `${label}/${tier}/restored`);
    validateLowRain(restored, `${label}/${tier}/restored`);

    if (tier === 'low') {
      let previousSnapshot = runResult.restored.after;
      for (const nextMode of transitions) {
        const setup = await evaluate(`window.__PARTICLE_AB__.setQualityMode(${JSON.stringify(nextMode)})`);
        const setupDelta = delta(previousSnapshot, setup);
        const expectedTier = modeTiers[nextMode];
        expect(setup.tier === expectedTier, `${label}/transition/${nextMode}: tier did not change`);
        expect(setupDelta.requested === 0, `${label}/transition/${nextMode}: quality switch requested effects`);
        validateSnapshot(setup, `${label}/transition/${nextMode}/setup`);
        const sequenced = await sequence(`${label}/transition/${nextMode}`);
        validateLowRain(sequenced.after, `${label}/transition/${nextMode}`);
        runResult.transitions.push({ mode: nextMode, setup, setupDelta, sequence: sequenced });
        previousSnapshot = sequenced.after;
      }
    }
    runResult.consoleErrors = (await browser(['errors'], { allowFailure: true })).stdout.trim();
    expect(runResult.consoleErrors === '', `${label}/${tier}: browser errors: ${runResult.consoleErrors}`);
    return runResult;
  } finally {
    await browser(['close'], { allowFailure: true }).catch(() => {});
  }
}

try {
  for (const tier of tierNames) result.runs.push(await runTier(tier));
} finally {
  await new Promise((resolve) => server.close(resolve));
  await rm(temporary, { recursive: true, force: true });
}
result.validation.passed = validationErrors.length === 0;
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({
  out,
  distSha256: distHashes.combinedSha256,
  validation: result.validation,
  runs: result.runs.map((run) => ({
    tier: run.tier,
    metadata: run.metadata,
    rain: {
      weather: run.rain.weather,
      weatherRequested: run.rain.weatherRequested,
      effectsLimit: run.rain.effects.limit,
      combinedLimit: run.rain.combinedLimit,
    },
    captureCelebrate: {
      weather: run.captureCelebrate.after.weather,
      weatherDropped: run.captureCelebrate.after.budget.weatherDropped,
      effectsLimit: run.captureCelebrate.after.effects.limit,
      effectsActive: run.captureCelebrate.after.effects.active,
      requested: run.captureCelebrate.after.effects.requested,
      spawned: run.captureCelebrate.after.effects.spawned,
      dropped: run.captureCelebrate.after.effects.dropped,
      combinedActive: run.captureCelebrate.after.combinedActive,
      delta: run.captureCelebrate.delta,
    },
    reducedActive: run.reducedCapture.after.effects.active,
    restored: {
      weather: run.restored.after.weather,
      active: run.restored.after.effects.active,
      combinedActive: run.restored.after.combinedActive,
    },
    transitions: run.transitions.map((transition) => ({
      mode: transition.mode,
      weather: transition.sequence.after.weather,
      active: transition.sequence.after.effects.active,
      combinedActive: transition.sequence.after.combinedActive,
      setupDelta: transition.setupDelta,
      delta: transition.sequence.delta,
    })),
    screenshots: run.screenshots,
  })),
}, null, 2));
if (!result.validation.passed) process.exitCode = 1;
