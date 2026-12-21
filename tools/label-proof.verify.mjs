// SPDX-License-Identifier: MIT
// Verify an immutable label-proof dist without rebuilding it.
// Usage: node tools/label-proof.verify.mjs /tmp/pip-label-leader-final-v3 > docs/reference/label-leader-build.json
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = process.cwd();
const outDir = resolve(process.argv[2] || process.env.LABEL_PROOF_DIST || '/tmp/pip-label-proof-dist');
const manifest = JSON.parse(await readFile(join(outDir, 'proof-build.json'), 'utf8'));
const aggregate = createHash('sha256');
const fileVerification = [];
// Match the builder's default Array.sort() byte-for-byte; localeCompare would
// order punctuation/case differently and produce a false aggregate mismatch.
for (const entry of [...manifest.files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
  const contents = await readFile(join(outDir, entry.path));
  const sha256 = createHash('sha256').update(contents).digest('hex');
  aggregate.update(entry.path);
  aggregate.update(contents);
  fileVerification.push({
    path: entry.path,
    bytesExpected: entry.bytes,
    bytesActual: contents.length,
    sha256Expected: entry.sha256,
    sha256Actual: sha256,
    verified: contents.length === entry.bytes && sha256 === entry.sha256,
  });
}
const aggregateActual = aggregate.digest('hex');
const manifestVerified = aggregateActual === manifest.hash && fileVerification.every((entry) => entry.verified);

const targets = [
  'src/render/board/LabelBatch.js',
  'src/render/board/FortBatch.js',
  'src/render/board/BoardScene.js',
  'tools/label-proof.js',
];
const sourceVerification = [];
for (const target of targets) {
  const actual = await readFile(join(root, target), 'utf8');
  const actualSha256 = createHash('sha256').update(actual).digest('hex');
  const matches = [];
  for (const entry of manifest.files.filter((file) => file.path.endsWith('.js.map'))) {
    const map = JSON.parse(await readFile(join(outDir, entry.path), 'utf8'));
    const index = map.sources.findIndex((source) => source.replaceAll('\\', '/').endsWith(`/${target}`));
    if (index < 0) continue;
    const embedded = map.sourcesContent?.[index];
    matches.push({
      map: entry.path,
      source: map.sources[index],
      embeddedSha256: typeof embedded === 'string' ? createHash('sha256').update(embedded).digest('hex') : null,
      byteIdentical: embedded === actual,
    });
  }
  sourceVerification.push({
    path: target,
    sha256: actualSha256,
    matches,
    verified: matches.length > 0 && matches.every((match) => match.byteIdentical),
  });
}

const result = {
  mode: 'immutable-production-verification',
  outDir,
  manifestHashExpected: manifest.hash,
  manifestHashActual: aggregateActual,
  manifestVerified,
  fileVerification,
  sourceVerification,
  sourcesVerified: sourceVerification.every((entry) => entry.verified),
  note: 'No build or dev server was run by this verifier. Browser measurements must name this manifest hash.',
};
console.log(JSON.stringify(result, null, 2));
if (!manifestVerified || !result.sourcesVerified) process.exitCode = 1;
