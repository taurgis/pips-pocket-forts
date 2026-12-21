#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Real production PWA smoke test. Requires the agent-browser CLI and Chrome.
//   node tests/helpers/pwa-offline-smoke.mjs           # build + preview + offline reload
//   node tests/helpers/pwa-offline-smoke.mjs --no-build # reuse the current dist/
// Optional: C4_SMOKE_PORT=5182 C4_SMOKE_OUTPUT=/tmp/pwa-smoke.json
// Raw duplicate URL+revision entries fail before deduplication. Browser console
// messages and page errors are recorded separately for online and offline loads.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const port = Number(process.env.C4_SMOKE_PORT || 5182);
const base = `http://localhost:${port}/`;
const output = process.env.C4_SMOKE_OUTPUT;
const skipBuild = process.argv.includes('--no-build');
const legacy = [
  'src/game/render.js', 'src/game/ai.js', 'src/game/audio.js',
  'src/game/input.js', 'src/game/board.js', 'src/game/motion.js',
];
const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
let preview;
let previewLogs = '';
let session;
let initPath;

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: root, encoding: 'utf8', ...options,
  });
}

function ab(args, options = {}) {
  assert.ok(session, 'browser session must be created before browser commands');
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

function consoleMessages() {
  const data = abData(['console']);
  return (data.messages || []).map(({ type, text }) => ({ type, text }));
}

function browserErrors() {
  return abData(['errors']).errors || [];
}

function assertCleanConsole(messages, label) {
  const errors = messages.filter(({ type }) => type === 'error' || type === 'assert');
  assert.deepEqual(errors, [], `${label}: browser console errors`);
}

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (preview.exitCode !== null) throw new Error(`preview exited early:\n${previewLogs}`);
    try {
      const response = await fetch(base);
      if (response.ok) return;
    } catch { /* server is still starting */ }
    await sleep(100);
  }
  throw new Error(`preview did not become ready:\n${previewLogs}`);
}

async function stopPreview() {
  if (!preview || preview.exitCode !== null) return;
  const exited = once(preview, 'exit');
  try {
    if (process.platform === 'win32') preview.kill('SIGTERM');
    else process.kill(-preview.pid, 'SIGTERM');
  } catch {
    preview.kill('SIGTERM');
  }
  await Promise.race([exited, sleep(2000)]);
}

// Parse every raw entry before any Map/deduplication can hide duplicates.
export function parseWorkboxManifest(source, baseUrl) {
  const entries = [];
  for (const match of source.matchAll(/\{url:"([^"]+)",revision:(?:"([^"]*)"|(null))\}/g)) {
    const url = new URL(match[1], baseUrl);
    const revision = match[2] ?? null;
    const cacheUrl = new URL(url.href);
    if (revision !== null) cacheUrl.searchParams.set('__WB_REVISION__', revision);
    entries.push({ path: match[1], url: url.href, revision, cacheUrl: cacheUrl.href });
  }
  return entries;
}

export function findDuplicateWorkboxEntries(entries) {
  const groups = new Map();
  entries.forEach((entry, index) => {
    // URL alone is insufficient: a different revision is a different cache entry.
    const key = JSON.stringify([entry.url, entry.revision]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ entry, index });
  });
  return [...groups.values()].filter((group) => group.length > 1).map((group) => ({
    path: group[0].entry.path,
    url: group[0].entry.url,
    revision: group[0].entry.revision,
    count: group.length,
    indices: group.map(({ index }) => index),
  }));
}

export function uniqueWorkboxEntries(entries) {
  const unique = new Map();
  for (const entry of entries) {
    if (!unique.has(entry.cacheUrl)) unique.set(entry.cacheUrl, entry);
  }
  return [...unique.values()];
}

async function cacheSnapshot() {
  return abEval(`(async () => {
    const result = {};
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      result[key] = (await cache.keys()).map((request) => request.url);
    }
    return result;
  })()`);
}

async function main() {
  let result;
  let manifestReport;
  const cleanupWarnings = [];
  try {
    if (!skipBuild) run('npm', ['run', 'build'], { stdio: 'inherit' });
    assert.ok(existsSync(join(root, 'dist/sw.js')), 'dist/sw.js must exist before the smoke test');

    preview = spawn('npm', ['run', 'preview', '--', '--port', String(port), '--strictPort', '--bypass-lock'], {
      cwd: root,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    preview.stdout.on('data', (chunk) => { previewLogs += chunk; });
    preview.stderr.on('data', (chunk) => { previewLogs += chunk; });
    await waitForServer();

    session = run('agent-browser', ['session', 'id', '--scope', 'worktree', '--prefix', `c4-offline-${process.pid}`]).trim();
    initPath = join(tmpdir(), `c4-offline-${process.pid}.js`);
    writeFileSync(initPath, `
      window.__c4Smoke = { errors: [], rejections: [] };
      window.addEventListener('error', (event) => {
        window.__c4Smoke.errors.push({
          message: event.message || event.target?.src || event.target?.href || 'resource error',
        });
      }, true);
      window.addEventListener('unhandledrejection', (event) => {
        window.__c4Smoke.rejections.push(String(event.reason));
      });
    `);

    ab(['--init-script', initPath, 'open', base]);
    ab(['wait', '--fn', 'Boolean(window.__PIP__)', '--timeout', '30000']);
    ab(['wait', '--fn', 'window.__PIP__.getRenderInfo().calls > 0', '--timeout', '30000']);

    const first = abEval(`(async () => {
      const ready = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => setTimeout(() => resolve(null), 10000)),
      ]);
      const registrations = await navigator.serviceWorker.getRegistrations();
      return {
        readyScript: ready?.active?.scriptURL || null,
        registrations: registrations.map((registration) => ({
          scope: registration.scope,
          active: registration.active?.scriptURL || null,
        })),
        state: window.__PIP__.getState(),
        render: window.__PIP__.getRenderInfo(),
        errors: window.__c4Smoke,
      };
    })()`);
    assert.ok(first.readyScript, 'no active service worker after first load');
    assert.ok(first.readyScript.endsWith('/sw.js'), `unexpected production worker: ${first.readyScript}`);
    assert.equal(first.errors.errors.length, 0, 'page errors during first load');
    assert.equal(first.errors.rejections.length, 0, 'unhandled rejections during first load');

    const workerResponse = await fetch(new URL('sw.js', base));
    const workerSource = await workerResponse.text();
    assert.ok(workerResponse.ok, 'production worker must be served');
    assert.ok(workerSource.includes('precacheAndRoute'), 'production worker must be generated by Workbox');
    for (const file of legacy) assert.ok(!workerSource.includes(file), `legacy reference in worker: ${file}`);
    const rawManifest = parseWorkboxManifest(workerSource, base);
    const duplicateEntries = findDuplicateWorkboxEntries(rawManifest);
    const manifest = uniqueWorkboxEntries(rawManifest);
    manifestReport = {
      rawEntryCount: rawManifest.length,
      uniqueResources: manifest.length,
      duplicateEntries,
    };
    assert.ok(rawManifest.length > 0, 'no Workbox manifest entries parsed');
    assert.deepEqual(duplicateEntries, [], 'exact duplicate Workbox URL+revision entries');

    const onlineResources = await Promise.all(manifest.map(async (entry) => {
      try {
        const response = await fetch(entry.cacheUrl, { cache: 'no-store' });
        const bytes = (await response.arrayBuffer()).byteLength;
        return { ...entry, status: response.status, bytes, ok: response.ok && bytes > 0 };
      } catch (error) {
        return { ...entry, status: 0, bytes: 0, ok: false, error: String(error) };
      }
    }));
    const onlineFailures = onlineResources.filter((entry) => !entry.ok);
    assert.deepEqual(onlineFailures, [], 'missing or empty online precache resources');

    let caches;
    let cachedUrls;
    let missingFromCache = [];
    for (let attempt = 0; attempt < 80; attempt++) {
      caches = await cacheSnapshot();
      cachedUrls = new Set(Object.values(caches).flat());
      missingFromCache = manifest.filter((entry) => !cachedUrls.has(entry.cacheUrl));
      if (missingFromCache.length === 0) break;
      await sleep(250);
    }
    assert.deepEqual(missingFromCache, [], 'manifest resources missing from Cache Storage');

    const firstConsole = consoleMessages();
    const firstBrowserErrors = browserErrors();
    assertCleanConsole(firstConsole, 'first load');
    assert.deepEqual(firstBrowserErrors, [], 'browser page errors during first load');
    ab(['console', '--clear']);
    ab(['errors', '--clear']);

    ab(['set', 'offline', 'on']);
    ab(['reload']);
    ab(['wait', '--fn', 'Boolean(window.__PIP__)', '--timeout', '30000']);
    ab(['wait', '--fn', 'window.__PIP__.getRenderInfo().calls > 0', '--timeout', '30000']);

    const offline = abEval(`(async () => {
      const registrations = await navigator.serviceWorker.getRegistrations();
      return {
        onLine: navigator.onLine,
        state: window.__PIP__.getState(),
        render: window.__PIP__.getRenderInfo(),
        errors: window.__c4Smoke,
        badResources: performance.getEntriesByType('resource')
          .filter((entry) => entry.name.startsWith(location.origin)
            && (entry.responseStatus === 0 || entry.responseStatus >= 400))
          .map((entry) => ({ name: entry.name, status: entry.responseStatus })),
        registrations: registrations.map((registration) => ({
          scope: registration.scope,
          active: registration.active?.scriptURL || null,
        })),
      };
    })()`);
    assert.equal(offline.onLine, false, 'browser must actually be offline');
    assert.ok(offline.render.calls > 0, 'offline app must render frames');
    assert.equal(offline.errors.errors.length, 0, 'page/resource errors during offline reload');
    assert.equal(offline.errors.rejections.length, 0, 'unhandled rejections during offline reload');
    assert.deepEqual(offline.badResources, [], 'failed resources during offline reload');
    const offlineConsole = consoleMessages();
    const offlineBrowserErrors = browserErrors();
    assertCleanConsole(offlineConsole, 'offline reload');
    assert.deepEqual(offlineBrowserErrors, [], 'browser page errors during offline reload');

    result = {
      success: true,
      base,
      worker: { readyScript: first.readyScript, registrations: first.registrations },
      manifest: {
        ...manifestReport,
        onlineResources: onlineResources.length,
        onlineFailures,
        cacheNames: Object.keys(caches),
        cachedResources: manifest.filter((entry) => cachedUrls.has(entry.cacheUrl)).length,
        missingFromCache,
      },
      firstLoad: {
        state: first.state,
        render: first.render,
        errors: first.errors,
        console: firstConsole,
        browserErrors: firstBrowserErrors,
      },
      offlineReload: {
        ...offline,
        console: offlineConsole,
        browserErrors: offlineBrowserErrors,
      },
    };
  } catch (error) {
    result = {
      success: false,
      base,
      error: error.stack || String(error),
      previewLogs,
      ...(manifestReport ? { manifest: manifestReport } : {}),
    };
    process.exitCode = 1;
  } finally {
    if (session) {
      try { ab(['set', 'offline', 'off']); } catch (error) { cleanupWarnings.push(String(error)); }
      try { ab(['close']); } catch (error) { cleanupWarnings.push(String(error)); }
    }
    try { await stopPreview(); } catch (error) { cleanupWarnings.push(String(error)); }
    if (initPath) {
      try { rmSync(initPath, { force: true }); } catch (error) { cleanupWarnings.push(String(error)); }
    }
  }
  if (cleanupWarnings.length) result.cleanupWarnings = cleanupWarnings;
  if (output) writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}

// Exported parsers are unit-testable without starting a build or browser.
const invokedPath = process.argv[1] ? resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) await main();
