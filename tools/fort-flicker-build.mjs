#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/*
 * Build the immutable production arms for the FortBatch flicker proof:
 *   <out>/dist-after   current src/render/board/FortBatch.js (root vite config)
 *   <out>/dist-before  verbatim pre-fix FortBatch fixture (proof vite config)
 * Both arms use the CURRENT src/render/board/PathBatch.js. Dist directories are chmod
 * a-w and sha256-pinned; the proof runner refuses writable snapshots.
 *
 * Usage: node tools/fort-flicker-build.mjs [--out /tmp/pip-fort-flicker]
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
}
const out = path.resolve(option('out', '/tmp/pip-fort-flicker'));
const sha = (data) => createHash('sha256').update(data).digest('hex');

function run(command, commandArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`${command} ${commandArgs.join(' ')} exited ${code}\n${stdout}\n${stderr}`));
      else resolve({ stdout, stderr });
    });
  });
}

async function hashDist(directory) {
  const manifest = {};
  async function visit(current, relative = '') {
    const info = await stat(current);
    if (info.mode & 0o222) throw new Error(`Dist snapshot is writable: ${current}`);
    if (info.isDirectory()) {
      for (const entry of (await readdir(current)).sort()) await visit(path.join(current, entry), path.join(relative, entry));
      return;
    }
    manifest[relative.split(path.sep).join('/')] = sha(await readFile(current));
  }
  await visit(directory);
  return { combinedSha256: sha(JSON.stringify(manifest)), files: manifest };
}

async function makeReadonly(directory) {
  async function visit(current) {
    const info = await stat(current);
    if (info.isDirectory()) for (const entry of await readdir(current)) await visit(path.join(current, entry));
    await chmod(current, 0o555);
  }
  await visit(directory);
}
async function makeWritable(directory) {
  async function visit(current) {
    let info;
    try { info = await stat(current); } catch { return; }
    if (info.isDirectory()) {
      await chmod(current, 0o755);
      for (const entry of await readdir(current)) await visit(path.join(current, entry));
    } else await chmod(current, 0o644);
  }
  await visit(directory);
}

async function sourceSnapshot() {
  const files = {};
  async function visit(current, relative = '') {
    const info = await stat(current);
    if (info.isDirectory()) {
      for (const entry of (await readdir(current)).sort()) await visit(path.join(current, entry), path.join(relative, entry));
    } else if (info.isFile()) files[relative.split(path.sep).join('/')] = sha(await readFile(current));
  }
  await visit(path.join(root, 'src'), 'src');
  for (const file of ['index.html', 'vite.config.js', 'tools/proof/fixtures/FortBatch.before.js', 'tools/proof/vite.fort-before.config.js']) {
    files[file] = sha(await readFile(path.join(root, file)));
  }
  return { combinedSha256: sha(JSON.stringify(files)), files };
}

const snapshotBefore = await sourceSnapshot();
await makeWritable(out);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const vite = path.join(root, 'node_modules/.bin/vite');
console.log('building after arm (current FortBatch + current PathBatch) ...');
await run(vite, ['build', '--outDir', path.join(out, 'dist-after'), '--emptyOutDir']);
console.log('building before arm (pre-fix FortBatch fixture + current PathBatch) ...');
await run(vite, ['build', '--config', 'tools/proof/vite.fort-before.config.js', '--outDir', path.join(out, 'dist-before'), '--emptyOutDir']);
const snapshotAfter = await sourceSnapshot();
if (snapshotBefore.combinedSha256 !== snapshotAfter.combinedSha256) {
  throw new Error('Source tree changed while the two arms were building; refusing mixed-snapshot evidence');
}

await makeReadonly(path.join(out, 'dist-after'));
await makeReadonly(path.join(out, 'dist-before'));
const after = await hashDist(path.join(out, 'dist-after'));
const before = await hashDist(path.join(out, 'dist-before'));
const hashes = {
  schema: 'fort-flicker-dist-hashes-v1',
  out,
  before: { dir: path.join(out, 'dist-before'), ...before },
  after: { dir: path.join(out, 'dist-after'), ...after },
  sourceSnapshot: snapshotBefore,
  sources: {
    'tools/proof/fixtures/FortBatch.before.js': sha(await readFile(path.join(root, 'tools/proof/fixtures/FortBatch.before.js'))),
    'src/render/board/FortBatch.js': sha(await readFile(path.join(root, 'src/render/board/FortBatch.js'))),
    'src/render/board/PathBatch.js': sha(await readFile(path.join(root, 'src/render/board/PathBatch.js'))),
  },
};
await writeFile(path.join(out, 'dist-hashes.json'), `${JSON.stringify(hashes, null, 2)}\n`);

// Apart from content-hashed JS chunks and their HTML references, the arms must
// be byte-identical. This catches an accidental second source redirect.
const normalizeName = (file) => file.replace(/(-[A-Za-z0-9_-]{8})\.(js|js\.map|css)$/, '-HASH.$2');
const normBefore = new Map(Object.entries(before.files).map(([file, hash]) => [normalizeName(file), hash]));
const normAfter = new Map(Object.entries(after.files).map(([file, hash]) => [normalizeName(file), hash]));
const normalizeHtml = (html) => html.replace(/(assets\/[A-Za-z0-9_-]+-)[A-Za-z0-9_-]{8}(\.(?:js|css))/g, '$1HASH$2');
const differing = [...normAfter.keys()].filter((file) => normBefore.get(file) !== normAfter.get(file));
const onlyBefore = [...normBefore.keys()].filter((file) => !normAfter.has(file));
const onlyAfter = [...normAfter.keys()].filter((file) => !normBefore.has(file));
const jsOnly = (file) => file.endsWith('.js') || file.endsWith('.js.map');
const nonJsDiff = differing.filter((file) => !jsOnly(file) && file !== 'index.html');
const htmlBefore = normalizeHtml(await readFile(path.join(out, 'dist-before/index.html'), 'utf8'));
const htmlAfter = normalizeHtml(await readFile(path.join(out, 'dist-after/index.html'), 'utf8'));
const htmlOk = htmlBefore === htmlAfter;
const integrityOk = nonJsDiff.length === 0 && onlyBefore.length === 0 && onlyAfter.length === 0 && htmlOk
  && differing.every((file) => jsOnly(file) || file === 'index.html');
console.log(JSON.stringify({
  out,
  beforeSha256: before.combinedSha256,
  afterSha256: after.combinedSha256,
  sourceSnapshotSha256: snapshotBefore.combinedSha256,
  differingFiles: differing,
  onlyBefore,
  onlyAfter,
  nonJsDiff,
  htmlOk,
  integrityOk,
}, null, 2));
if (!integrityOk) throw new Error('Arm integrity check failed: unexpected differences between before/after dists');
