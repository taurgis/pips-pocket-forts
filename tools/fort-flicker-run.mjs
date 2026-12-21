#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/*
 * Reproducible FortBatch immutable-production A/B matrix.
 * Build first: node tools/fort-flicker-build.mjs --out /tmp/pip-fort-flicker
 * Run all:   node tools/fort-flicker-run.mjs
 * Chunk:     node tools/fort-flicker-run.mjs --only high-all-on-37,high-all-on-rest,mobile-high-all-on
 *
 * Every run uses current PathBatch in BOTH arms, 40 rendered frames, identical
 * road/overlay world samples, real Chromium/GPU and animations enabled unless
 * the condition name explicitly says no-capture/fixed-clock/reduced-motion.
 * Mobile is an emulated 390x844 viewport, never a physical-device claim.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function option(name, fallback = null) {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
}
const beforeDist = path.resolve(option('before-dist', '/tmp/pip-fort-flicker/dist-before'));
const afterDist = path.resolve(option('after-dist', '/tmp/pip-fort-flicker/dist-after'));
const outRoot = path.resolve(option('out', path.join(root, 'docs/reference/fort-flicker')));
const frames = String(option('frames', '40'));
const only = option('only', null)?.split(',').filter(Boolean) || null;

const runs = [
  { name: 'high-all-on-37', out: 'high-all-on', levels: '37', modes: 'static,orbit,zoom', quality: 'high', selection: true, pulse: 10 },
  { name: 'high-all-on-rest', out: 'high-all-on', levels: '76,29,102', modes: 'static,orbit,zoom', quality: 'high', selection: true, pulse: 10 },
  { name: 'mobile-high-all-on', out: 'mobile-high-all-on', levels: '84', modes: 'static,orbit,zoom', quality: 'high', selection: true, pulse: 10, mobile: true },
  { name: 'desktop-1280-high-all-on', out: 'desktop-1280-high-all-on', levels: '37,76,29,102', modes: 'static,orbit,zoom', quality: 'high', selection: true, pulse: 10, width: 1280, height: 800, scale: 1 },
  { name: 'high-no-capture-selection', out: 'high-no-capture-selection', levels: '37,76,29,102', modes: 'static,orbit', quality: 'high', selection: true, pulse: 0 },
  { name: 'high-all-on-no-selection', out: 'high-all-on-no-selection', levels: '37,76,29,102', modes: 'static,orbit', quality: 'high', selection: false, pulse: 10 },
  { name: 'high-no-capture-no-selection', out: 'high-no-capture-no-selection', levels: '37,76,29,102', modes: 'static,orbit', quality: 'high', selection: false, pulse: 0 },
  { name: 'high-fixed-clock-no-capture-selection', out: 'high-fixed-clock-no-capture-selection', levels: '37', modes: 'static', quality: 'high', selection: true, pulse: 0, fixed: true },
  { name: 'high-fixed-clock-no-capture-no-selection', out: 'high-fixed-clock-no-capture-no-selection', levels: '37,76,29,102', modes: 'static', quality: 'high', selection: false, pulse: 0, fixed: true },
  { name: 'diagnostic-no-weather-no-capture-no-selection', out: 'diagnostic-no-weather-no-capture-no-selection', levels: '37,76,29,102', modes: 'static', quality: 'high', selection: false, pulse: 0, setup: 'window.__PIP__.getBoard().weatherMesh.visible = false; true' },
  { name: 'diagnostic-no-weather-no-capture-selection', out: 'diagnostic-no-weather-no-capture-selection', levels: '37,76,29,102', modes: 'static', quality: 'high', selection: true, pulse: 0, setup: 'window.__PIP__.getBoard().weatherMesh.visible = false; true' },
  { name: 'geometry-contract-high-all-on-no-selection', out: 'geometry-contract-high-all-on-no-selection', levels: '37,76,29,102', modes: 'static', quality: 'high', selection: false, pulse: 10 },
  { name: 'geometry-contract-high-all-on', out: 'geometry-contract-high-all-on', levels: '37,76,29,102', modes: 'static', quality: 'high', selection: true, pulse: 10 },
  { name: 'geometry-contract-mobile-high-all-on', out: 'geometry-contract-mobile-high-all-on', levels: '84', modes: 'static', quality: 'high', selection: true, pulse: 10, mobile: true },
  { name: 'high-reduced-motion', out: 'high-reduced-motion', levels: '37', modes: 'static', quality: 'high', selection: true, pulse: 10, setup: 'window.__PIP__.getBoard().setReducedMotion(true); true' },
  { name: 'balanced-all-on', out: 'balanced-all-on', levels: '37,76', modes: 'static,orbit', quality: 'balanced', selection: true, pulse: 10 },
  { name: 'battery-all-on', out: 'battery-all-on', levels: '37,76', modes: 'static,orbit', quality: 'battery', selection: true, pulse: 10 },
  { name: 'mobile-balanced-all-on', out: 'mobile-balanced-all-on', levels: '84', modes: 'static,orbit', quality: 'balanced', selection: true, pulse: 10, mobile: true },
  { name: 'mobile-battery-all-on', out: 'mobile-battery-all-on', levels: '84', modes: 'static,orbit', quality: 'battery', selection: true, pulse: 10, mobile: true },
];

function run(commandArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, commandArgs, { cwd: root, stdio: 'inherit' });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${commandArgs.join(' ')} exited ${code}`)));
  });
}

const selected = runs.filter((run) => !only || only.includes(run.name));
if (!selected.length) throw new Error(`No runs selected by --only ${only?.join(',')}`);
const merged = new Set();
for (const item of selected) {
  const out = path.join(outRoot, item.out);
  const commandArgs = [
    'tools/path-ab-proof.mjs',
    '--before-dist', beforeDist,
    '--after-dist', afterDist,
    '--out', out,
    '--arm', 'both',
    '--levels', item.levels,
    '--modes', item.modes,
    '--frames', frames,
    '--pulse-every', String(item.pulse),
    '--overlay-y', '0.325',
    '--overlay-half-width', '0.035',
    '--quality', item.quality,
    '--session-prefix', `fort-f-${process.pid}-${runs.indexOf(item)}`,
  ];
  if (item.selection) commandArgs.push('--selection');
  if (item.fixed) commandArgs.push('--fixed-clock');
  if (item.setup) commandArgs.push('--setup-eval', item.setup);
  if (item.mobile) commandArgs.push('--width', '390', '--height', '844', '--scale', '2');
  else if (item.width) commandArgs.push('--width', String(item.width), '--height', String(item.height), '--scale', String(item.scale || 1));
  console.log(`\n=== ${item.name} -> ${path.relative(root, out)} ===`);
  await run(commandArgs);
  merged.add(out);
}
for (const out of merged) await run(['tools/path-ab-proof.mjs', '--merge', '--out', out]);
console.log(`\nCompleted ${selected.length} run chunks. Evidence: ${outRoot}`);
