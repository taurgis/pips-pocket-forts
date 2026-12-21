#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/*
 * Reproducible immutable-production A/B proof for road/overlay rendering.
 * Measures the user-reported flickering/dashed lines on REAL Chromium (GPU)
 * framebuffer pixels via tools/proof/path-probe.js (gl.readPixels after every
 * rendered frame + live camera projection). NOT a physical phone: desktop
 * Chromium on the host GPU; mobile-sized viewports are emulated viewports only.
 *
 * Arms (built by tools/path-ab-build.mjs, chmod a-w + sha256 pinned):
 *   before = verbatim pre-fix PathBatch fixture; after = current PathBatch.
 *   Every other module is byte-identical between the arms (build integrity check).
 *
 * Usage (chunkable; each invocation appends per-scenario files under <out>):
 *   node tools/path-ab-proof.mjs --before-dist /tmp/pip-path-ab/dist-before \
 *     --after-dist /tmp/pip-path-ab/dist-after --out docs/reference/path-ab \
 *     --arm after --levels 37,76 --modes static,orbit,zoom [--mobile-level 84]
 *   node tools/path-ab-proof.mjs --before-dist ... --after-dist ... --out ... --merge
 *
 * Scenario files: <out>/scenarios/<arm>-L<level>-<mode>.json
 *   viewport = requested CSS size; pageViewport = measured inner/outer/screen
 *   size + devicePixelRatio; rawBuffer/probeViewport = actual drawing buffer.
 * Environment:    <out>/env-<arm>.json
 * Screenshots:    <out>/shots/<arm>-L<level>-<biome>-<mode>-<first|last>.png
 * Merge:          <out>/result.json + <out>/summary.md (no timestamps; normal
 *                 frame-delivery jitter can still change temporal metrics).
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../src/levels/index.js';
import { biomeForLevel } from '../src/render/biomes/biome-variants.js';
import { OWNER_INFO } from '../src/render/palette.js';
import {
  FORT_PLATFORM_Y, FORT_BASE_RADIUS, ROAD_TOP_Y, FURNITURE_TOP_Y,
  OVERLAY_ENDPOINT_INSET, ROAD_ENDPOINT_TUCK,
  ROAD_THIRD_ZONE, OVERLAY_THIRD_ZONE,
} from '../src/render/animals/cadet-spatial.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function option(name, fallback = null) {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  if (index + 1 >= args.length) throw new Error(`Missing value for --${name}`);
  return args[index + 1];
}
const beforeDist = path.resolve(option('before-dist', '/tmp/pip-path-ab/dist-before'));
const afterDist = path.resolve(option('after-dist', '/tmp/pip-path-ab/dist-after'));
const out = path.resolve(option('out', path.join(root, 'docs/reference/path-ab')));
const arm = option('arm', 'both');
const frames = Number(option('frames', '40'));
const width = Number(option('width', '1152'));
const height = Number(option('height', '720'));
const scale = Number(option('scale', '1'));
const qualityMode = option('quality', 'high');
const selectionEnabled = args.includes('--selection');
const fixedClock = args.includes('--fixed-clock');
const overlayYOption = option('overlay-y', null);
const overlayHalfWidthOption = option('overlay-half-width', null);
const overlayYOverride = overlayYOption === null ? null : Number(overlayYOption);
const overlayHalfWidthOverride = overlayHalfWidthOption === null ? null : Number(overlayHalfWidthOption);
const modes = option('modes', 'static,orbit,zoom').split(',').filter(Boolean);
// Mid-session viewport changes do NOT change devicePixelRatio (QualityManager
// captures dpr at boot), so mobile-DPR evidence must use --width/--height/--scale
// at session start. --mobile-level is kept for small-viewport runs at the
// session DPR and is DISABLED by default to avoid silently mislabeled evidence.
const mobileLevel = option('mobile-level', null) ? Number(option('mobile-level', null)) : null;
const mergeOnly = args.includes('--merge');
const sessionPrefix = option('session-prefix', `pathab-${process.pid}`);
const probeSource = await readFile(path.join(root, 'tools/proof/path-probe.js'), 'utf8');

if (!['before', 'after', 'both'].includes(arm)) throw new Error('--arm must be before, after or both');
if (!Number.isInteger(frames) || frames < 10) throw new Error('--frames must be an integer >= 10');
if (!Number.isFinite(scale) || scale <= 0) throw new Error('--scale must be a positive number');
if (!['high', 'balanced', 'battery'].includes(qualityMode)) throw new Error('--quality must be high, balanced or battery');
if (overlayYOverride !== null && !Number.isFinite(overlayYOverride)) throw new Error('--overlay-y must be numeric');
if (overlayHalfWidthOverride !== null && (!Number.isFinite(overlayHalfWidthOverride) || overlayHalfWidthOverride <= 0)) {
  throw new Error('--overlay-half-width must be a positive number');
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
      if (code !== 0 && !allowFailure) reject(new Error(`${command} ${commandArgs.join(' ')} exited ${code}\n${stdout}\n${stderr}`));
      else resolve(result);
    });
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

// ---- level selection: densest level per contrast biome + overall stress level ----
function pickLevels() {
  const wanted = ['meadow', 'winter', 'night', 'neon'];
  const byBiome = new Map();
  for (const level of LEVELS) {
    const biome = biomeForLevel(level);
    if (!byBiome.has(biome.id)) byBiome.set(biome.id, []);
    byBiome.get(biome.id).push(level);
  }
  const picked = [];
  for (const id of wanted) {
    const list = byBiome.get(id);
    if (!list) continue;
    const densest = [...list].sort((a, b) => b.links.length - a.links.length)[0];
    picked.push(densest);
  }
  return picked;
}
function levelIndexById(id) {
  const index = LEVELS.findIndex((level) => level.id === id);
  if (index < 0) throw new Error(`Unknown level id ${id}`);
  return index;
}
const autoLevels = pickLevels();
const levelsArg = option('levels', null);
const levelIds = levelsArg
  ? levelsArg.split(',').map(Number)
  : autoLevels.map((level) => level.id);

// ---- immutable dist verification (same contract as tools/postfx-ab.mjs) ----
async function hashDist(directory) {
  const manifest = {};
  async function visit(current, relative = '') {
    const info = await stat(current);
    if (info.mode & 0o222) throw new Error(`Dist snapshot is writable: ${current}; chmod -R a-w it before A/B`);
    if (info.isDirectory()) {
      for (const entry of (await readdir(current)).sort()) await visit(path.join(current, entry), path.join(relative, entry));
      return;
    }
    manifest[relative.split(path.sep).join('/')] = createHash('sha256').update(await readFile(current)).digest('hex');
  }
  await visit(directory);
  return { combinedSha256: createHash('sha256').update(JSON.stringify(manifest)).digest('hex'), files: manifest };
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
      response.writeHead(200, { 'Content-Type': contentType(file), 'Content-Length': info.size, 'Cache-Control': 'no-store' });
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

// ---- small mat4 projection (mirrors the probe) for real-input drag coordinates ----
function multiply(a, b) {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  }
  return out;
}
function makeProjector(p, v, buf, rect) {
  const vp = multiply(p, v);
  return (x, y, z) => {
    const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
    const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
    const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15] || 1;
    const bx = (cx / cw * 0.5 + 0.5) * buf.w;
    const by = (1 - (cy / cw * 0.5 + 0.5)) * buf.h;
    return { x: rect.x + (bx / buf.w) * rect.w, y: rect.y + (by / buf.h) * rect.h };
  };
}

async function mergeResults() {
  const dir = path.join(out, 'scenarios');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json') && !f.endsWith('-series.json')).sort();
  const scenarios = [];
  for (const file of files) scenarios.push(JSON.parse(await readFile(path.join(dir, file), 'utf8')));
  const envs = {};
  for (const armName of ['before', 'after']) {
    try { envs[armName] = JSON.parse(await readFile(path.join(out, `env-${armName}.json`), 'utf8')); } catch { /* arm not run */ }
  }
  const distMismatches = scenarios.filter((scenario) => scenario.distSha256 && envs[scenario.arm]
    && scenario.distSha256 !== envs[scenario.arm].dist.combinedSha256)
    .map((scenario) => ({ arm: scenario.arm, levelId: scenario.levelId, mode: scenario.mode }));
  if (distMismatches.length) throw new Error(`Scenario/dist hash mismatch: ${JSON.stringify(distMismatches)}`);
  const result = { schema: 'path-ab-proof-v1', scenarios, environment: envs, distMismatches };
  await writeFile(path.join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  const mean = (stat) => (stat && Number.isFinite(stat.mean) ? stat.mean : '—');
  const lines = [
    '# Path A/B proof — auto-generated summary', '',
    'Run `node tools/path-ab-proof.mjs ... --merge` after all scenario chunks.',
    'static modes: temporal std of luminance on the same buffer pixels across frames (fort animations included).',
    'orbit/zoom modes: world-anchored sample std under camera motion (motion resampling dominates; reported separately).',
    'dash = color-classified centerline continuity (matchFrac mean / transitionRate mean; lower transitions = more continuous).',
    'overlay end = distance from the target fort center where overlay color last appears (platform top radius 0.91, base radius 1.02, contract inset 1.06).',
    'platform px = overlay-colored pixels inside fort platform hulls (colored/total mask pixels).', '',
    '| arm | level | biome | mode | CSS inner/DPR (* = requested only) | raw buffer @ renderer ratio | road std mean all/near/mid | overlay std mean | road dash match/trans | overlay dash match/trans | overlay end from target | platform px colored/total |',
    '|-----|-------|-------|------|----------------------------|----------------------------|---------------------------|-----------------|------------------------|---------------------------|------------------------|---------------------------|',
  ];
  for (const s of scenarios) {
    const m = s.metrics || {};
    const moving = s.mode !== 'static';
    const road = moving ? (m.worldAnchoredStd || {}) : (m.road || {});
    const overlayAll = moving ? null : ((m.overlay || {}).all || null);
    const dashR = (s.dash && s.dash.road) || {};
    const dashO = (s.dash && s.dash.overlay) || {};
    const geo = s.geometryFirst || {};
    const overlap = (geo.platformOverlap && geo.platformOverlap.overlay) || null;
    const ends = (geo.overlayEnd || []).map((e) => e.endDistFromTarget).filter((v) => v !== null).join(',');
    const css = s.pageViewport
      ? `${s.pageViewport.innerWidth}x${s.pageViewport.innerHeight}@${s.pageViewport.devicePixelRatio}`
      : `${s.viewport ? `${s.viewport.w}x${s.viewport.h}` : '?'} requested*@${s.viewport ? s.viewport.scale : '?'}`;
    const raw = s.rawBuffer
      ? `${s.rawBuffer.width}x${s.rawBuffer.height}@${s.rawBuffer.rendererPixelRatio}`
      : (s.probeViewport ? `${s.probeViewport.bufferW}x${s.probeViewport.bufferH}@${s.probeViewport.pixelRatio}` : '?');
    lines.push(`| ${s.arm} | ${s.levelId} | ${s.biome ? s.biome.id : '?'} | ${s.mode} | ${css} | ${raw} | ${mean(road.all)}/${mean(road.nearFort)}/${mean(road.midLink)} | ${mean(overlayAll)} | ${mean(dashR.matchFracMean)}/${mean(dashR.transitionMean)} | ${mean(dashO.matchFracMean)}/${mean(dashO.transitionMean)} | ${ends || '—'} | ${overlap ? `${overlap.coloredCount}/${overlap.count}` : '—'} |`);
  }
  await writeFile(path.join(out, 'summary.md'), `${lines.join('\n')}\n`);
  console.log(JSON.stringify({ merged: scenarios.length, result: path.join(out, 'result.json'), summary: path.join(out, 'summary.md') }, null, 2));
}

if (mergeOnly) {
  await mergeResults();
  process.exit(0);
}

await mkdir(path.join(out, 'scenarios'), { recursive: true });
await mkdir(path.join(out, 'shots'), { recursive: true });

const arms = arm === 'both' ? ['before', 'after'] : [arm];
const dists = { before: beforeDist, after: afterDist };
const distHashes = {};
for (const armName of arms) distHashes[armName] = await hashDist(dists[armName]);

const hexToRgb = (hex) => {
  const value = hex.replace('#', '');
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
};

for (const armName of arms) {
  const session = `${sessionPrefix}-${armName}`;
  const browser = (commandArgs, options) => run('agent-browser', ['--session', session, ...commandArgs], options);
  const evalRaw = async (script) => (await browser(['eval', '--stdin'], { input: script })).stdout.trim();
  // agent-browser prints string results JSON-quoted (double-encoded) and object
  // results as pretty JSON; decode both, plus raw numbers/booleans.
  const evaluate = async (script) => {
    const raw = await evalRaw(script);
    let value = JSON.parse(raw);
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch { /* plain string result */ }
    }
    return value;
  };
  const waitFor = async (script, label, attempts = 120) => {
    for (let attempt = 0; attempt < attempts; attempt++) {
      try { if (await evaluate(script)) return; } catch { /* page busy */ }
      await sleep(250);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };

  const { server, origin } = await serveDist(dists[armName]);
  try {
    const initPath = path.join(out, `init-${armName}.js`);
    const initStore = JSON.stringify(JSON.stringify({
      unlocked: 120, qualityMode, locale: 'en', reducedMotion: false, coachSeen: true,
    }));
    await writeFile(initPath, `
localStorage.setItem('pip-pocket-forts.v2', ${initStore});
if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
}
`);
    await browser(['set', 'viewport', String(width), String(height), String(scale)]);
    await browser(['--init-script', initPath, 'open', `${origin}/?pip-proof=1`]);
    await waitFor("Boolean(window.__PIP__) && window.__PIP__.mode === 'proof'", 'application boot (?pip-proof=1 proof mode)');
    await waitFor("Boolean(document.querySelector('#loading') && document.querySelector('#loading').classList.contains('done'))", 'loading done');

    // Environment evidence (real Chromium + host GPU; NOT a physical phone).
    const gpu = await evaluate(`(() => {
      const gl = window.__PIP__.getBoard().engine.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return JSON.stringify({
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        version: gl.getParameter(gl.VERSION),
        devicePixelRatio,
      });
    })()`);
    const env = {
      arm: armName,
      dist: { path: dists[armName], ...distHashes[armName] },
      browser: {
        driver: 'agent-browser CLI (CDP)',
        agentBrowserVersion: execFileSync('agent-browser', ['--version'], { encoding: 'utf8' }).trim(),
        gpu,
        note: 'Real Chromium on the host GPU. NOT a physical phone; mobile runs use an emulated viewport only.',
      },
      system: {
        platform: process.platform,
        release: os.release(),
        macOSProductVersion: process.platform === 'darwin' ? execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim() : null,
        cpu: os.cpus()[0] ? os.cpus()[0].model : null,
      },
      method: {
        pixels: 'gl.readPixels of the default framebuffer immediately after each rendered frame (engine.render hook); DOM overlays never included',
        projection: 'live orthographic camera matrices (projectionMatrix x matrixWorldInverse) per frame',
        simulation: 'frozen via the __PIP__ debug handle (custom engine.onFrame calls board.update without stepping the game); rendering, flags, weather and capture pulses stay live',
        camera: 'static, or slow orbit/zoom driven per frame through BoardScene.rotateBy/zoomBy (the same APIs the input layer uses)',
        streams: 'opened with real pointer drags on the canvas (GameInput -> toggleStream); debug-push fallback is flagged per scenario',
        quality: `${qualityMode} (localStorage qualityMode), reducedMotion false`,
        controls: {
          selection: selectionEnabled ? 'deterministic selected/valid/focus ids' : 'none ({})',
          fixedClock,
          frameClosure: 'reinstalled after stream setup and setup-eval for every mode with t=0 and identical interaction in both arms',
          overlayYOverride,
          overlayHalfWidthOverride,
        },
        disclaimer: 'readPixels stalls the GPU pipeline; captured frame rates are NOT performance measurements. No real-device FPS or child-usability claims.',
      },
    };
    await writeFile(path.join(out, `env-${armName}.json`), `${JSON.stringify(env, null, 2)}\n`);

    const runLevel = async (levelId, viewport) => {
      const index = levelIndexById(levelId);
      const level = LEVELS[index];
      const biome = biomeForLevel(level);
      if (viewport) await browser(['set', 'viewport', String(viewport.w), String(viewport.h), String(viewport.scale)]);
      await evaluate(`window.__PIP__.startLevel(${index}); true`);
      await waitFor(`Boolean(window.__PIP__.getBoard().level && window.__PIP__.getBoard().level.id === ${levelId} && window.__PIP__.getBoard().pathBatch)`, `level ${levelId} load`);
      const info = await evaluate(`(() => {
        const b = window.__PIP__.getBoard();
        b.resetCamera();
        b.setReducedMotion(false);
        const game = window.__PIP__.getGame();
        const engine = b.engine;
        let t = 0;
        engine.onFrame = (dt) => { t += dt; b.update(dt, t, game, {}); };
        const cam = engine.camera;
        const rect = engine.renderer.domElement.getBoundingClientRect();
        const gl = engine.renderer.getContext();
        return JSON.stringify({
          biome: { id: b.biome.id, name: b.biome.name, path: b.biome.path },
          level: b.level.id,
          links: b.linkObjects.length,
          towers: b.positions.size,
          rig: { ...b.rig },
          page: {
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
            devicePixelRatio: window.devicePixelRatio,
            outerWidth: window.outerWidth,
            outerHeight: window.outerHeight,
            screenWidth: window.screen ? window.screen.width : null,
            screenHeight: window.screen ? window.screen.height : null,
          },
          cam: {
            p: Array.from(cam.projectionMatrix.elements),
            v: Array.from(cam.matrixWorldInverse.elements),
            rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
            buf: { w: gl.drawingBufferWidth, h: gl.drawingBufferHeight },
          },
          pos: [...b.positions.entries()].map(([id, p]) => [id, p.x, p.y, p.z]),
        });
      })()`);
      const project = makeProjector(info.cam.p, info.cam.v, info.cam.buf, info.cam.rect);
      const posMap = new Map(info.pos.map(([id, x, y, z]) => [id, { x, y, z }]));
      const proofInteraction = selectionEnabled ? {
        selectedId: level.towers[0]?.id || null,
        validIds: level.towers.slice(1, 3).map((tower) => tower.id),
        focusId: level.towers[3]?.id || null,
      } : {};

      // Open up to two streams with REAL pointer drags from player-owned forts.
      const ownerById = new Map(level.towers.map((t) => [t.id, t.owner]));
      const candidates = level.links
        .map(([a, b]) => ({ a, b }))
        .filter(({ a, b }) => ownerById.get(a) === 'player' && posMap.has(a) && posMap.has(b))
        .slice(0, 2);
      const opened = [];
      const seenPairs = new Set();
      for (const candidate of candidates) {
        const pairKey = `${candidate.a}->${candidate.b}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        const pa = posMap.get(candidate.a);
        const pb = posMap.get(candidate.b);
        const sa = project(pa.x, 1.0, pa.z);
        const sb = project(pb.x, 1.0, pb.z);
        const before = await evaluate('window.__PIP__.getGame().streams.length');
        await browser(['mouse', 'move', String(Math.round(sa.x)), String(Math.round(sa.y))]);
        await browser(['mouse', 'down', 'left']);
        await browser(['mouse', 'move', String(Math.round(sb.x)), String(Math.round(sb.y)), '--duration', '300', '--steps', '10']);
        await browser(['mouse', 'up', 'left']);
        const after = await evaluate('window.__PIP__.getGame().streams.length');
        // A drop that lands on the wrong fort can SEVER an existing stream
        // (toggleStream semantics), so record the actual delta, not just success.
        opened.push({
          ...candidate,
          method: after > before ? 'real-drag' : after < before ? 'real-drag-severed' : 'real-drag-noop',
          before,
          after,
        });
      }
      // Guarantee at least one active stream for overlay evidence: verify the
      // ACTUAL count (a later drag may have severed an earlier one) and fall
      // back to an explicitly flagged debug push when needed.
      let streamCount = await evaluate('window.__PIP__.getGame().streams.length');
      if (!streamCount && candidates.length) {
        const c = candidates[0];
        await evaluate(`(() => { const g = window.__PIP__.getGame(); g.streams.push({ from: ${JSON.stringify(c.a)}, to: ${JSON.stringify(c.b)}, owner: 'player', timer: 0 }); return g.streams.length; })()`);
        opened.push({ ...c, method: 'debug-push' });
        streamCount = await evaluate('window.__PIP__.getGame().streams.length');
      }

      for (const mode of modes) {
        await evaluate('window.__PIP__.getBoard().resetCamera(); true');
        const setupEval = option('setup-eval', null);
        if (setupEval) await evaluate(setupEval);
        // Install the measurement closure only now: stream setup and any
        // setup-eval have finished, and every arm/mode starts at the same phase.
        await evaluate(`(() => {
          const b = window.__PIP__.getBoard();
          const game = window.__PIP__.getGame();
          const engine = b.engine;
          let t = 0;
          const interaction = ${JSON.stringify(proofInteraction)};
          const fixed = ${JSON.stringify(fixedClock)};
          engine.onFrame = (dt) => {
            if (!fixed) t += dt;
            b.update(dt, fixed ? 0 : t, game, interaction);
          };
          window.__PATH_PROOF_RUNTIME__ = { interaction, fixedClock: fixed, elapsed: () => t };
          return true;
        })()`);
        const cfg = {
          arm: armName,
          mode,
          frames,
          dumpSeries: args.includes('--dump-series'),
          yawStep: 0.006,
          zoomStep: 1.004,
          pulseEvery: Number(option('pulse-every', '10')),
          roadY: 0.2,
          roadHalfWidth: 0.115,
          roadTopY: ROAD_TOP_Y,
          overlayY: overlayYOverride ?? (armName === 'before' ? 0.34 : 0.325),
          overlayHalfWidth: overlayHalfWidthOverride ?? (armName === 'before' ? 0.065 : 0.035),
          platformY: FORT_PLATFORM_Y,
          platformTopRadius: 0.91,
          baseRadius: FORT_BASE_RADIUS,
          nearFortRadius: 1.25,
          sampleStep: 0.02,
          movingSampleStep: 0.05,
          satThreshold: 80,
          minLum: 40,
          dashThreshold: 28,
          roadColor: hexToRgb(info.biome.path),
          roadColorThreshold: 60,
          dashColorThreshold: 60,
          overlayColorThreshold: 60,
          streamColors: Object.fromEntries(Object.entries(OWNER_INFO).map(([owner, info2]) => [owner, hexToRgb(info2.color)])),
          contract: {
            OVERLAY_ENDPOINT_INSET, ROAD_ENDPOINT_TUCK, FURNITURE_TOP_Y,
            ROAD_THIRD_ZONE, OVERLAY_THIRD_ZONE,
          },
        };
        await evaluate(`window.__PATH_PROBE_CONFIG__ = ${JSON.stringify(cfg)}; true`);
        await browser(['eval', '--stdin'], { input: `${probeSource}\n;true` });
        await evaluate('window.__PATH_PROBE__.start(); true');
        const shotBase = `${armName}-L${levelId}-${info.biome.id}-${mode}`;
        await browser(['screenshot', path.join(out, 'shots', `${shotBase}-first.png`)]);
        await waitFor('Boolean(window.__PATH_PROBE__) && window.__PATH_PROBE__.done === true', `probe ${armName} L${levelId} ${mode}`, 480);
        const result = await evaluate('JSON.stringify(window.__PATH_PROBE__.result())');
        await browser(['screenshot', path.join(out, 'shots', `${shotBase}-last.png`)]);
        const runtime = await evaluate(`(() => {
          const r = window.__PATH_PROOF_RUNTIME__;
          return { fixedClock: r.fixedClock, elapsed: r.elapsed(), interaction: r.interaction };
        })()`);
        const scenario = {
          ...result,
          probeViewport: result.viewport,
          viewport: viewport || { w: width, h: height, scale },
          pageViewport: info.page,
          rawBuffer: {
            width: result.viewport.bufferW,
            height: result.viewport.bufferH,
            rendererPixelRatio: result.viewport.pixelRatio,
          },
          distSha256: distHashes[armName].combinedSha256,
          qualityMode,
          fixedClock,
          interaction: proofInteraction,
          runtime,
          sampling: { roadY: cfg.roadY, roadHalfWidth: cfg.roadHalfWidth, overlayY: cfg.overlayY, overlayHalfWidth: cfg.overlayHalfWidth },
          streamOpen: { opened, count: streamCount },
          levelInfo: { links: info.links, towers: info.towers, rigAtStart: info.rig },
          screenshots: [`shots/${shotBase}-first.png`, `shots/${shotBase}-last.png`],
        };
        const file = path.join(out, 'scenarios', `${armName}-L${levelId}-${mode}${viewport ? '-mobile' : ''}.json`);
        if (scenario.seriesDump) {
          const seriesFile = file.replace(/\.json$/, '-series.json');
          await writeFile(seriesFile, `${JSON.stringify(scenario.seriesDump)}\n`);
          delete scenario.seriesDump;
          scenario.seriesFile = path.relative(out, seriesFile);
        }
        await writeFile(file, `${JSON.stringify(scenario, null, 2)}\n`);
        console.log(`done ${armName} L${levelId} ${info.biome.id} ${mode}${viewport ? ' mobile' : ''} -> ${path.relative(root, file)}`);
      }
    };

    for (const levelId of levelIds) await runLevel(levelId, null);
    if (mobileLevel) {
      await runLevel(mobileLevel, { w: 390, h: 844, scale: 2 });
    }
    await browser(['close'], { allowFailure: true }).catch(() => {});
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
console.log('all requested scenarios complete; run with --merge to build result.json + summary.md');
