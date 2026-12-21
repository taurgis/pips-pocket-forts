#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Reference-evidence curation check (read-only; writes nothing).
 *
 * Verifies the docs/reference curation policy without deleting or modifying
 * any evidence:
 *   1. Budget  — bytes that WOULD be committed vs stay ignored (via git
 *      ls-files, so nothing is staged or touched).
 *   2. Keep-set — required immutable-build hashes, viewport/DPR evidence,
 *      manifests, compact metrics and reports must exist and be UNignored.
 *   3. Links   — markdown links into docs/reference are classified as
 *      committed / local-only (ignored raw) / missing.
 *
 * Exit code 0 = keep-set intact. Exit code 1 = a required keep file is
 * missing or ignored. Link findings are reported as warnings only: reports
 * may legitimately name local-only raw matrices (see
 * docs/reference/EVIDENCE-INDEX.md, "Local-only raw evidence").
 *
 * Usage: node tools/reference-curation.mjs [--json]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, readdirSync } from 'node:fs';
import { join, dirname, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const REF = join(ROOT, 'docs/reference');
const asJson = process.argv.includes('--json');

const gitLines = (args) => {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\n').filter(Boolean);
  } catch {
    return [];
  }
};
const bytesOf = (files) => files.reduce((sum, f) => {
  try { return sum + statSync(join(ROOT, f)).size; } catch { return sum; }
}, 0);

// --- 1. Budget -------------------------------------------------------------
const untracked = gitLines(['ls-files', '--others', '--exclude-standard', '-z', 'docs/reference']);
const ignored = gitLines(['ls-files', '--others', '--ignored', '--exclude-standard', '-z', 'docs/reference']);
const splitZ = (buf) => buf.filter(Boolean);
// execFileSync with encoding returns a string; -z separates with NUL.
const toList = (lines) => lines.flatMap((l) => l.split('\0')).filter(Boolean);
const commitList = toList(untracked);
const ignoredList = toList(ignored);
const onDisk = [];
(function walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p); else onDisk.push(relative(ROOT, p));
  }
})(REF);

const budget = {
  onDiskBytes: bytesOf(onDisk),
  onDiskFiles: onDisk.length,
  wouldCommitBytes: bytesOf(commitList),
  wouldCommitFiles: commitList.length,
  ignoredBytes: bytesOf(ignoredList),
  ignoredFiles: ignoredList.length,
};

const byExt = {};
for (const f of commitList) {
  const ext = f.slice(f.lastIndexOf('.') + 1).toLowerCase();
  byExt[ext] = byExt[ext] || { files: 0, bytes: 0 };
  byExt[ext].files++;
  try { byExt[ext].bytes += statSync(join(ROOT, f)).size; } catch {}
}

// --- 2. Keep-set -----------------------------------------------------------
// Required committed evidence: immutable-build hashes, viewport/DPR evidence,
// manifests, compact metrics and the reports that carry the measured results.
const REQUIRED_KEEP = [
  // Immutable-build hash records
  'docs/reference/label-final-build.json',
  'docs/reference/label-final2-build.json',
  'docs/reference/label-final3-build.json',
  'docs/reference/label-final-precise-build.json',
  'docs/reference/label-leader-build.json',
  'docs/reference/label-leader-final-build.json',
  'docs/reference/label-leader-pre-repair-build.json',
  'docs/reference/label-readability-before-build.json',
  'docs/reference/label-readability-before2-build.json',
  'docs/reference/label-readability-before3-build.json',
  'docs/reference/label-readability-after-build.json',
  'docs/reference/label-readability-after2-build.json',
  'docs/reference/label-readability-after3-build.json',
  'docs/reference/audio-dist-sha256.txt',
  'docs/reference/fort-flicker/build-comparison.json',
  'docs/reference/fort-flicker/integrity.json',
  // Viewport / DPR evidence (anatomy-camera-* is fetched at runtime by
  // tools/live-anatomy-runtime.js — must stay committed and unignored)
  'docs/reference/anatomy-camera-desktop-1280x800-level1.json',
  'docs/reference/anatomy-camera-mobile-390x844-level1.json',
  'docs/reference/label-final-dpr2.json',
  'docs/reference/label-final-safe-insets.json',
  // Manifests + compact metrics that carry the measured results
  'docs/reference/animal-spacing-evidence-manifest.json',
  'docs/reference/animal-vibration-metrics.json',
  'docs/reference/animal-open-points-metrics.json',
  'docs/reference/animal-open-points-before-metrics.json',
  'docs/reference/animal-open-points-after-metrics.json',
  'docs/reference/animal-open-points-traces.json',
  'docs/reference/animal-spacing-metrics.json',
  'docs/reference/animal-spacing-fullscale-layout.json',
  'docs/reference/animal-spacing-balance-alternatives.json',
  'docs/reference/animal-proportion-before.json',
  'docs/reference/animal-proportion-after.json',
  'docs/reference/label-leader-summary.json',
  'docs/reference/label-leader-source-comparison.json',
  'docs/reference/label-leader-pixel-diffs.json',
  'docs/reference/label-precise-mesh-validation.json',
  'docs/reference/label-camera-metrics.json',
  'docs/reference/label-camera-all-levels.json',
  'docs/reference/label-final-all-levels.json',
  'docs/reference/label-final-tier-metrics.json',
  'docs/reference/label-final-fit-hook.json',
  'docs/reference/label-final-leader-targeted.json',
  'docs/reference/label-final-regressions.json',
  'docs/reference/label-final-desktop-terminals.json',
  'docs/reference/label-readability-before-meta.json',
  'docs/reference/label-readability-final-before-gallery.json',
  'docs/reference/label-readability-final-after-gallery.json',
  'docs/reference/label-target-eval-after.json',
  'docs/reference/performance-allocation-before.json',
  'docs/reference/performance-allocation-after.json',
  'docs/reference/performance-allocation-comparison.json',
  'docs/reference/audio-metrics.json',
  'docs/reference/audio-proof-result.json',
  'docs/reference/campaign-balance-final.json',
  'docs/reference/cadet-clearance-metrics.json',
  'docs/reference/animation-envelope-metrics.json',
  // Legacy vibration run records read as INPUT by
  // tools/vibration-evidence-compact.mjs (superseded-evidence record)
  'docs/reference/vibration-before-desktop.json',
  'docs/reference/vibration-before-mobile.json',
  'docs/reference/vibration-after-desktop.json',
  'docs/reference/vibration-after-mobile.json',
  // Reports (readable research)
  'docs/reference/README.md',
  'docs/reference/EVIDENCE-INDEX.md',
  'docs/reference/label-readability-report.md',
  'docs/reference/label-screen-report.md',
  'docs/reference/label-precise-handoff.md',
  'docs/reference/fort-flicker-report.md',
  'docs/reference/fort-flicker/metrics.md',
  'docs/reference/path-ab-proof.md',
  'docs/reference/path-ab/summary.md',
  'docs/reference/render-interpolation-measurements.md',
  'docs/reference/audio-proof.md',
  'docs/reference/cli-parity-flags.md',
  // Curated visuals named by committed reports
  'docs/reference/label-readability-before-gallery-dark-night-390x844.png',
  'docs/reference/label-readability-after-gallery-dark-night-390x844.png',
  'docs/reference/label-leader-l7-390-after.png',
  'docs/reference/label-camera-after-390.png',
  'docs/reference/performance-ab-neon-documented-390x844.png',
  'docs/reference/fort-flicker/visual/L37-selection-detail.png',
  'docs/reference/biome-worlds/manifest.json',
  'docs/reference/audio-renders/mix-full-excerpt.wav',
];

const ignoredSet = new Set(ignoredList);
const keepFindings = REQUIRED_KEEP.map((f) => {
  const abs = join(ROOT, f);
  const exists = existsSync(abs);
  const isIgnored = ignoredSet.has(f);
  return { path: f, exists, ignored: isIgnored, ok: exists && !isIgnored };
});
const keepFailures = keepFindings.filter((k) => !k.ok);

// --- 3. Markdown links into docs/reference ---------------------------------
function walkMd(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walkMd(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}
const mdFiles = [
  ...walkMd(join(ROOT, 'docs')),
  join(ROOT, 'README.md'),
  join(ROOT, 'docs/architecture.md'),
  join(ROOT, 'docs/goal-and-requirements.md'),
].filter((f) => existsSync(f));

const linkRe = /!?\[[^\]]*\]\(([^)\s]+)[^)]*\)|\[[^\]]+\]:\s*(\S+)/g;
const bareRe = /`([a-z0-9][a-z0-9._-]+\.(?:json|png|svg|wav|txt|md))`/g;
const targets = new Map(); // resolved path -> set of md files
for (const f of mdFiles) {
  const txt = readFileSync(f, 'utf8');
  const add = (raw) => {
    const clean = raw.replace(/[<>]/g, '').split('#')[0];
    if (!clean || /^(https?:|mailto:)/.test(clean)) return;
    const r = normalize(join(dirname(f), clean));
    const rel = relative(ROOT, r);
    if (!rel.startsWith('docs/reference')) return;
    if (!targets.has(rel)) targets.set(rel, new Set());
    targets.get(rel).add(relative(ROOT, f));
  };
  let m;
  while ((m = linkRe.exec(txt))) add(m[1] || m[2] || '');
  while ((m = bareRe.exec(txt))) {
    const r = normalize(join(dirname(f), m[1]));
    if (existsSync(r)) add(m[1]);
  }
}

const linkFindings = [...targets.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([t, users]) => {
  const abs = join(ROOT, t);
  const exists = existsSync(abs);
  const isDir = exists && statSync(abs).isDirectory();
  const isIgnored = ignoredSet.has(t);
  return {
    target: t,
    status: !exists ? 'missing' : isDir ? 'dir' : isIgnored ? 'local-only' : 'committed',
    referencedBy: [...users],
  };
});
const missingLinks = linkFindings.filter((l) => l.status === 'missing' && !l.target.includes('*') && !l.target.includes('('));
const localOnlyLinks = linkFindings.filter((l) => l.status === 'local-only');

// --- Report ----------------------------------------------------------------
const report = {
  generatedAt: new Date().toISOString(),
  budget,
  wouldCommitByExt: byExt,
  keepSet: { required: REQUIRED_KEEP.length, failures: keepFailures },
  links: {
    total: linkFindings.length,
    committed: linkFindings.filter((l) => l.status === 'committed' || l.status === 'dir').length,
    localOnly: localOnlyLinks.map((l) => ({ target: l.target, referencedBy: l.referencedBy })),
    missing: missingLinks.map((l) => ({ target: l.target, referencedBy: l.referencedBy })),
  },
};

if (asJson) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  const fmt = (n) => n.toLocaleString('en-US');
  console.log('docs/reference curation check (read-only)\n');
  console.log(`On disk:        ${fmt(budget.onDiskBytes)} B in ${fmt(budget.onDiskFiles)} files`);
  console.log(`Would commit:   ${fmt(budget.wouldCommitBytes)} B in ${fmt(budget.wouldCommitFiles)} files`);
  console.log(`Stays ignored:  ${fmt(budget.ignoredBytes)} B in ${fmt(budget.ignoredFiles)} files`);
  console.log('\nWould-commit by extension:');
  for (const [ext, v] of Object.entries(byExt).sort((a, b) => b[1].bytes - a[1].bytes)) {
    console.log(`  .${ext.padEnd(6)} ${fmt(v.bytes).padStart(12)} B  ${fmt(v.files)} files`);
  }
  console.log(`\nKeep-set: ${REQUIRED_KEEP.length - keepFailures.length}/${REQUIRED_KEEP.length} required files present and unignored`);
  for (const f of keepFailures) {
    console.log(`  FAIL ${f.path}${f.exists ? ' (ignored!)' : ' (missing!)'}`);
  }
  console.log(`\nMarkdown links into docs/reference: ${report.links.committed} committed/dir, ${localOnlyLinks.length} local-only (ignored raw), ${missingLinks.length} missing`);
  for (const l of localOnlyLinks) console.log(`  local-only: ${l.target}  <- ${l.referencedBy.map((u) => u.split('/').pop()).join(', ')}`);
  for (const l of missingLinks) console.log(`  MISSING:    ${l.target}  <- ${l.referencedBy.map((u) => u.split('/').pop()).join(', ')}`);
  console.log('\nLocal-only targets are raw matrices named by reports; their measured results live in the committed reports/metrics. See docs/reference/EVIDENCE-INDEX.md.');
}

process.exit(keepFailures.length === 0 ? 0 : 1);
