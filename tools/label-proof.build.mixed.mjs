// SPDX-License-Identifier: MIT
/*
 * DISPOSABLE mixed-campaign proof build. Identical to tools/label-proof.build.mjs
 * except a vite resolve.alias swaps src/levels/index.js for a /tmp shim that overrides
 * LEVELS with the recomposed campaign (/tmp/cadet-analysis/campaign-mixed-module.js).
 * Production levels are NOT edited; the emitted dist is immutable and hashed like
 * any other proof dist. Run from the repository root:
 *   node tools/label-proof.build.mixed.mjs
 * Optional: LABEL_PROOF_OUT=/tmp/pip-label-mixed node tools/label-proof.build.mixed.mjs
 *           LABEL_PROOF_LEVELS_SHIM=/tmp/cadet-analysis/levels-mixed-shim.js (override shim)
 */
import { build } from 'vite';
import { createHash } from 'node:crypto';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

const root = process.cwd();
const outDir = resolve(process.env.LABEL_PROOF_OUT || '/tmp/pip-label-mixed-dist');
const shim = process.env.LABEL_PROOF_LEVELS_SHIM || '/tmp/cadet-analysis/levels-mixed-shim.js';
await rm(outDir, { recursive: true, force: true });

await build({
  configFile: false,
  root,
  base: './',
  logLevel: 'info',
  plugins: [
    {
      name: 'mixed-levels-shim',
      enforce: 'pre',
      async resolveId(source, importer, options) {
        if (importer === shim) return null; // never redirect the shim's own imports
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
        if (resolved && resolved.id === resolve(root, 'src/levels/index.js')) return shim;
        return null;
      },
    },
  ],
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
  campaign: 'recomposed-mixed (disposable shim, production levels untouched)',
  levelsShim: shim,
  outDir,
  hash: hash.digest('hex'),
  files: manifestFiles,
  note: 'Generated once by tools/label-proof.build.mixed.mjs; serve this directory without rebuilding during measurement.',
};
await writeFile(join(outDir, 'proof-build.json'), `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(join(outDir, 'tools', 'proof-build.json'), `${JSON.stringify(manifest, null, 2)}\n`).catch(async () => {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(dirname(join(outDir, 'tools', 'proof-build.json')), { recursive: true });
  await writeFile(join(outDir, 'tools', 'proof-build.json'), `${JSON.stringify(manifest, null, 2)}\n`);
});
console.log(JSON.stringify({ hash: manifest.hash, files: manifestFiles.length, campaign: manifest.campaign }, null, 2));
