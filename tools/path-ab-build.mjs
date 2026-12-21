#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/*
 * Builds the two immutable production dists for the path A/B proof:
 *   <out>/dist-after   current src/render/board/PathBatch.js (root vite config)
 *   <out>/dist-before  verbatim pre-fix PathBatch fixture (tools/proof/vite.path-before.config.js)
 * Both are chmod -R a-w (read-only) and sha256-pinned in <out>/dist-hashes.json.
 * The proof runner (tools/path-ab-proof.mjs) refuses to measure writable dists.
 *
 * Usage: node tools/path-ab-build.mjs [--out /tmp/pip-path-ab]
 * Re-running on unchanged sources yields identical file hashes.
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
const out = path.resolve(option('out', '/tmp/pip-path-ab'));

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
    manifest[relative.split(path.sep).join('/')] = createHash('sha256').update(await readFile(current)).digest('hex');
  }
  await visit(directory);
  const combinedSha256 = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  return { combinedSha256, files: manifest };
}

async function makeReadonly(directory) {
  async function visit(current) {
    const info = await stat(current);
    if (info.isDirectory()) {
      for (const entry of await readdir(current)) await visit(path.join(current, entry));
    }
    await chmod(current, 0o555);
  }
  await visit(directory);
}

async function makeWritable(directory) {
  // Previous runs leave dists read-only (chmod a-w); restore write permission
  // so a re-build can replace them.
  async function visit(current) {
    let info;
    try { info = await stat(current); } catch { return; }
    if (info.isDirectory()) {
      await chmod(current, 0o755);
      for (const entry of await readdir(current)) await visit(path.join(current, entry));
    } else {
      await chmod(current, 0o644);
    }
  }
  await visit(directory);
}

const vite = path.join(root, 'node_modules/.bin/vite');
await makeWritable(out);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

console.log('building after arm (current PathBatch) ...');
await run(vite, ['build', '--outDir', path.join(out, 'dist-after'), '--emptyOutDir']);
console.log('building before arm (pre-fix PathBatch fixture) ...');
await run(vite, ['build', '--config', 'tools/proof/vite.path-before.config.js', '--outDir', path.join(out, 'dist-before'), '--emptyOutDir']);

await makeReadonly(path.join(out, 'dist-after'));
await makeReadonly(path.join(out, 'dist-before'));

const after = await hashDist(path.join(out, 'dist-after'));
const before = await hashDist(path.join(out, 'dist-before'));
const fixtureHash = createHash('sha256').update(await readFile(path.join(root, 'tools/proof/fixtures/PathBatch.before.js'))).digest('hex');
const currentHash = createHash('sha256').update(await readFile(path.join(root, 'src/render/board/PathBatch.js'))).digest('hex');

const hashes = {
  schema: 'path-ab-dist-hashes-v1',
  out,
  before: { dir: path.join(out, 'dist-before'), ...before },
  after: { dir: path.join(out, 'dist-after'), ...after },
  sources: {
    'tools/proof/fixtures/PathBatch.before.js': fixtureHash,
    'src/render/board/PathBatch.js': currentHash,
  },
};
await writeFile(path.join(out, 'dist-hashes.json'), `${JSON.stringify(hashes, null, 2)}\n`);

// Integrity: apart from the content-hashed JS chunks (and the index.html
// references to them), every file must be byte-identical between the arms.
// Asset filenames carry a content hash, so compare normalized names.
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
console.log(JSON.stringify({
  out,
  beforeSha256: before.combinedSha256,
  afterSha256: after.combinedSha256,
  differingFiles: differing,
  onlyBefore,
  onlyAfter,
  nonJsDiff,
  htmlOk,
  integrityOk: nonJsDiff.length === 0 && onlyBefore.length === 0 && onlyAfter.length === 0 && htmlOk
    && differing.every((file) => jsOnly(file) || file === 'index.html'),
}, null, 2));
if (nonJsDiff.length || onlyBefore.length || onlyAfter.length || !htmlOk) {
  throw new Error('Arm integrity check failed: unexpected differences between before/after dists');
}
