#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Offline listening renders of the procedural score (and SFX) from the real
// production build: build -> serve a dist snapshot -> drive Chrome via
// agent-browser -> OfflineAudioContext render (same code path as live) ->
// WAV uploads -> ffmpeg ebur128 loudness measurement.
//
// Usage: node tools/audio-render/run.mjs [--no-build] [--only name1,name2] [--out docs/reference/audio-renders]
// Env: AUDIO_RENDER_PORT (8141), AUDIO_RENDER_WORK (/tmp/pip-audio-render)
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const args = process.argv.slice(2);
const arg = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const skipBuild = args.includes('--no-build');
const only = arg('--only', '');
const outDir = resolve(root, arg('--out', 'docs/reference/audio-renders'));
const port = Number(process.env.AUDIO_RENDER_PORT || 8141);
const work = process.env.AUDIO_RENDER_WORK || '/tmp/pip-audio-render';
const run = (cmd, a, o = {}) => execFileSync(cmd, a, { cwd: root, encoding: 'utf8', ...o });
let server = null;
let session = null;

try {
  if (!skipBuild) run('npm', ['run', 'build'], { stdio: 'inherit' });
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, 'artifacts'), { recursive: true });
  cpSync(join(root, 'dist'), join(work, 'dist'), { recursive: true });
  server = spawn('python3', [join(root, 'tools/audio-proof/serve.py'), '--root', work, '--port', String(port), '--upload-dir', join(work, 'artifacts')], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/dist/index.html`)).ok) break; } catch { /* starting */ }
    await sleep(100);
  }
  session = run('agent-browser', ['session', 'id', '--scope', 'worktree', '--prefix', `audio-render-${process.pid}`]).trim();
  const ab = (a, o) => run('agent-browser', ['--session', session, ...a], o);
  ab(['open', `http://127.0.0.1:${port}/dist/index.html?audio-proof=1`]);
  ab(['wait', '--fn', 'Boolean(window.__PIP_AUDIO__)', '--timeout', '30000']);
  const filter = only ? `window.__RENDER_ONLY__ = ${JSON.stringify(only.split(','))};\n` : '';
  const source = filter + readFileSync(join(root, 'tools/audio-render/render.js'), 'utf8');
  const envelope = JSON.parse(ab(['eval', '--json', '--stdin'], { input: source }));
  if (!envelope.success) throw new Error(JSON.stringify(envelope.error));
  const metrics = [];
  mkdirSync(outDir, { recursive: true });
  for (const file of readdirSync(join(work, 'artifacts')).filter((f) => f.endsWith('.wav')).sort()) {
    const wav = join(work, 'artifacts', file);
    const probe = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
    metrics.push({ file, ...parseEbur(probe.stderr) });
    copyFileSync(wav, join(outDir, file));
  }
  const report = { renders: envelope.data?.result ?? envelope.data, loudness: metrics };
  writeFileSync(join(outDir, 'glowup-metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(metrics, null, 2));
} finally {
  try { if (session) run('agent-browser', ['--session', session, 'close']); } catch { /* ignore */ }
  if (server) server.kill('SIGTERM');
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
}

function parseEbur(text) {
  const pick = (re) => { const m = [...text.matchAll(re)].pop(); return m ? Number(m[1]) : null; };
  return { integratedLUFS: pick(/I:\s+(-?[\d.]+)\s+LUFS/g), truePeakDBTP: pick(/Peak:\s+(-?[\d.]+)\s+dBFS/g), loudnessRange: pick(/LRA:\s+([\d.]+)\s+LU/g) };
}
