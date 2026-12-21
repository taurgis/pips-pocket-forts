// SPDX-License-Identifier: MIT
/*
 * Build an immutable, production-only label proof without changing the app's
 * vite.config.js or dist/. Run from the repository root:
 *   node tools/label-proof.build.mjs
 * Optional: LABEL_PROOF_OUT=/tmp/pip-label-proof-dist node tools/label-proof.build.mjs
 * The emitted proof-build.json contains the hash of every emitted asset.
 */
import { build } from 'vite';
import { createHash } from 'node:crypto';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

const root = process.cwd();
const outDir = resolve(process.env.LABEL_PROOF_OUT || '/tmp/pip-label-proof-dist');
await rm(outDir, { recursive: true, force: true });

await build({
  configFile: false,
  root,
  base: './',
  logLevel: 'info',
  build: {
    target: 'es2022',
    outDir,
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: { labelProof: resolve(root, 'tools/label-proof.html') },
    },
  },
});

async function filesBelow(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesBelow(path));
    else if (entry.isFile() && entry.name !== 'proof-build.json') files.push(path);
  }
  return files;
}

const files = (await filesBelow(outDir)).sort();
const hash = createHash('sha256');
const manifestFiles = [];
for (const path of files) {
  const contents = await readFile(path);
  const name = relative(outDir, path).split('\\').join('/');
  hash.update(name); hash.update(contents);
  manifestFiles.push({ path: name, bytes: contents.length, sha256: createHash('sha256').update(contents).digest('hex') });
}
const manifest = {
  mode: 'production',
  outDir,
  hash: hash.digest('hex'),
  files: manifestFiles,
  note: 'Generated once by tools/label-proof.build.mjs; serve this directory without rebuilding during measurement.',
};
await writeFile(join(outDir, 'proof-build.json'), `${JSON.stringify(manifest, null, 2)}\n`);
// Also place a copy beside the HTML for simple static servers / manual checks.
await writeFile(join(outDir, 'tools', 'proof-build.json'), `${JSON.stringify(manifest, null, 2)}\n`).catch(async () => {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(dirname(join(outDir, 'tools', 'proof-build.json')), { recursive: true });
  await writeFile(join(outDir, 'tools', 'proof-build.json'), `${JSON.stringify(manifest, null, 2)}\n`);
});
console.log(JSON.stringify(manifest, null, 2));
