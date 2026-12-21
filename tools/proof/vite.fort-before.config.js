// SPDX-License-Identifier: MIT
// Proof-only Vite config for the before arm of the FortBatch flicker A/B.
// It is the root vite.config.js plus one resolveId redirect that swaps
// src/render/board/FortBatch.js for the immutable pre-fix fixture. The root config and
// PathBatch are not modified; both arms therefore use the same current PathBatch.
import { mergeConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rootConfig from '../../vite.config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = path.join(root, 'tools/proof/fixtures/FortBatch.before.js');

const fortBatchBefore = {
  name: 'fort-flicker-before-fixture',
  enforce: 'pre',
  resolveId(source) {
    if (source === './FortBatch.js' || source.endsWith('/src/render/board/FortBatch.js')) return fixture;
    return null;
  },
};

export default mergeConfig(rootConfig, {
  root,
  plugins: [fortBatchBefore],
});
