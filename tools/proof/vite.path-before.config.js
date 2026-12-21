// SPDX-License-Identifier: MIT
// Proof-only Vite config for the "before" arm of the path A/B (tools/path-ab-build.mjs).
// It is the root vite.config.js plus one resolveId redirect that swaps
// src/render/board/PathBatch.js for the verbatim pre-fix fixture in
// tools/proof/fixtures/PathBatch.before.js. The root config file itself is
// never modified; every other module builds identically in both arms.
import { mergeConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rootConfig from '../../vite.config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(root, 'tools/proof/fixtures/PathBatch.before.js');

const pathBatchBefore = {
  name: 'path-ab-before-fixture',
  enforce: 'pre',
  resolveId(source) {
    // Match the module specifier as written ('./PathBatch.js') and the
    // resolved absolute path; never match the fixture itself.
    if (source === './PathBatch.js' || source.endsWith('/src/render/board/PathBatch.js')) return fixture;
    return null;
  },
};

export default mergeConfig(rootConfig, {
  root,
  plugins: [pathBatchBefore],
});
