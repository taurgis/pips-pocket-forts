import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEV_LICENSE_ALLOWLIST,
  DEV_SCOPED_EXCEPTIONS,
  PROD_LICENSE_ALLOWLIST,
  checkLockfileLicenses,
  checkNoticesAndDist,
  detectBundledPackages,
  evaluateSpdxExpression,
  parseNoticeSections,
  runLicenseCheck,
} from '../tools/check-licenses.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT_PATH = fileURLToPath(new URL('../tools/check-licenses.mjs', import.meta.url));

const MIT_TEXT = `The MIT License

Copyright (c) 2026 Example Authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, subject to the following conditions:

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY.`;

const OFL_TEXT = `Copyright 2026 Example Font Authors

This Font Software is licensed under the SIL Open Font License, Version 1.1.

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining a copy
of the Font Software, to use, study, copy, merge, embed, modify, redistribute,
and sell modified and unmodified copies of the Font Software.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.`;

function makeFixtureNotices() {
  return [
    'Example notices',
    '===============',
    '',
    '----------------------------------------------------------------------',
    'three.js (MIT)',
    '----------------------------------------------------------------------',
    MIT_TEXT,
    '',
    '----------------------------------------------------------------------',
    'Workbox (MIT)',
    '----------------------------------------------------------------------',
    MIT_TEXT,
    '',
    '----------------------------------------------------------------------',
    'Manrope (SIL Open Font License 1.1)',
    '----------------------------------------------------------------------',
    OFL_TEXT,
    '',
  ].join('\n');
}

function createTempFixture({
  lockfile,
  publicNotices = makeFixtureNotices(),
  distNotices = publicNotices,
  createDist = true,
  extraDistFiles = {},
  swContent = 'self.__WB_MANIFEST=[{url:"THIRD_PARTY_NOTICES.txt",revision:"1"}];/* workbox */',
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pip-license-test-'));
  const defaultLock = lockfile ?? {
    name: 'fixture',
    lockfileVersion: 3,
    packages: {
      '': { name: 'fixture', license: 'MIT' },
      'node_modules/three': { version: '0.187.0', license: 'MIT' },
      'node_modules/lightningcss': { version: '1.0.0', dev: true, license: 'MPL-2.0' },
      'node_modules/caniuse-lite': { version: '1.0.0', dev: true, license: 'CC-BY-4.0' },
    },
  };
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(defaultLock, null, 2));

  if (publicNotices !== null) {
    mkdirSync(join(dir, 'public'), { recursive: true });
    writeFileSync(join(dir, 'public', 'THIRD_PARTY_NOTICES.txt'), publicNotices);
  }

  if (createDist) {
    mkdirSync(join(dir, 'dist', 'assets'), { recursive: true });
    if (distNotices !== null) {
      writeFileSync(join(dir, 'dist', 'THIRD_PARTY_NOTICES.txt'), distNotices);
    }
    if (swContent !== null) {
      writeFileSync(join(dir, 'dist', 'sw.js'), swContent);
    }
    writeFileSync(
      join(dir, 'dist', 'assets', 'index-abc12345.js.map'),
      JSON.stringify({ version: 3, sources: ['../node_modules/three/build/three.module.js'] }),
    );
    writeFileSync(
      join(dir, 'dist', 'assets', 'manrope-latin-wght-normal-B6Sd7_ZV.woff2'),
      'woff2-stub',
    );
    writeFileSync(join(dir, 'dist', 'workbox-12345678.js'), '// workbox runtime');

    for (const [relPath, content] of Object.entries(extraDistFiles)) {
      const fullPath = join(dir, 'dist', relPath);
      mkdirSync(join(fullPath, '..'), { recursive: true });
      writeFileSync(fullPath, content);
    }
  }

  return {
    dir,
    distDir: join(dir, 'dist'),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test('evaluateSpdxExpression parses simple, OR, AND, and nested expressions accurately', () => {
  const allow = (id) => PROD_LICENSE_ALLOWLIST.has(id);

  assert.equal(evaluateSpdxExpression('MIT', allow).ok, true);
  assert.equal(evaluateSpdxExpression('OFL-1.1', allow).ok, true);
  assert.equal(evaluateSpdxExpression('(MIT OR CC0-1.0)', allow).ok, true);
  assert.equal(evaluateSpdxExpression('(MIT OR GPL-3.0-only)', allow).ok, true);
  assert.equal(evaluateSpdxExpression('(MIT AND BSD-3-Clause)', allow).ok, true);
  assert.equal(evaluateSpdxExpression('((ISC OR GPL-3.0-only) AND Apache-2.0)', allow).ok, true);

  assert.equal(evaluateSpdxExpression('GPL-3.0-only', allow).ok, false);
  assert.equal(evaluateSpdxExpression('(MIT AND GPL-3.0-only)', allow).ok, false);
  assert.equal(evaluateSpdxExpression('UNLICENSED', allow).ok, false);
  assert.equal(evaluateSpdxExpression('SEE LICENSE IN LICENSE', allow).ok, false);
  assert.equal(evaluateSpdxExpression('', allow).ok, false);
  assert.equal(evaluateSpdxExpression(undefined, allow).ok, false);
  assert.equal(evaluateSpdxExpression('(MIT OR', allow).ok, false);
});

test('checkLockfileLicenses enforces production vs. development separation and scoped exceptions', () => {
  assert.ok(PROD_LICENSE_ALLOWLIST.has('MIT'));
  assert.ok(PROD_LICENSE_ALLOWLIST.has('OFL-1.1'));
  assert.ok(!PROD_LICENSE_ALLOWLIST.has('MPL-2.0'));
  assert.ok(!PROD_LICENSE_ALLOWLIST.has('CC-BY-4.0'));
  assert.ok(DEV_LICENSE_ALLOWLIST.has('BlueOak-1.0.0'));
  assert.equal(DEV_SCOPED_EXCEPTIONS.length, 2);

  // Valid fixture: prod MIT/OFL-1.1 + dev BlueOak-1.0.0 + scoped dev MPL-2.0 / CC-BY-4.0 + OR expression
  const passing = checkLockfileLicenses({
    packages: {
      '': { license: 'MIT' },
      'node_modules/three': { license: 'MIT' },
      'node_modules/@fontsource-variable/manrope': { license: 'OFL-1.1' },
      'node_modules/jackspeak': { dev: true, license: 'BlueOak-1.0.0' },
      'node_modules/type-fest': { dev: true, license: '(MIT OR CC0-1.0)' },
      'node_modules/lightningcss': { dev: true, license: 'MPL-2.0' },
      'node_modules/lightningcss-linux-x64-gnu': { devOptional: true, license: 'MPL-2.0' },
      'node_modules/caniuse-lite': { dev: true, license: 'CC-BY-4.0' },
    },
  });
  assert.deepEqual(passing.failures, []);
  assert.equal(passing.stats.prod, 2);
  assert.equal(passing.stats.dev, 5);
  assert.equal(passing.stats.scopedExceptionsUsed, 3);

  // Scoped dev exceptions MUST be rejected in production dependencies
  const prodScopedViolation = checkLockfileLicenses({
    packages: {
      '': { license: 'MIT' },
      'node_modules/lightningcss': { license: 'MPL-2.0' },
      'node_modules/caniuse-lite': { license: 'CC-BY-4.0' },
      'node_modules/jackspeak': { license: 'BlueOak-1.0.0' },
    },
  });
  assert.equal(prodScopedViolation.failures.length, 3);
  assert.match(prodScopedViolation.failures[0], /lightningcss.*production.*MPL-2\.0/);
  assert.match(prodScopedViolation.failures[1], /caniuse-lite.*production.*CC-BY-4\.0/);
  assert.match(prodScopedViolation.failures[2], /jackspeak.*production.*BlueOak-1\.0\.0/);

  // Scoped dev exceptions MUST NOT apply to unrelated dev packages
  const unscopedDevViolation = checkLockfileLicenses({
    packages: {
      '': { license: 'MIT' },
      'node_modules/other-mpl-pkg': { dev: true, license: 'MPL-2.0' },
      'node_modules/other-cc-pkg': { dev: true, license: 'CC-BY-4.0' },
      'node_modules/gpl-pkg': { dev: true, license: 'GPL-3.0-only' },
    },
  });
  assert.equal(unscopedDevViolation.failures.length, 3);
  assert.match(unscopedDevViolation.failures[0], /other-mpl-pkg/);
  assert.match(unscopedDevViolation.failures[1], /other-cc-pkg/);
  assert.match(unscopedDevViolation.failures[2], /gpl-pkg/);

  // Missing or empty license metadata MUST fail
  const missingMeta = checkLockfileLicenses({
    packages: {
      '': { license: 'MIT' },
      'node_modules/mystery-lib': { version: '1.0.0' },
      'node_modules/empty-lic': { version: '1.0.0', dev: true, license: '   ' },
    },
  });
  assert.equal(missingMeta.failures.length, 2);
  assert.match(missingMeta.failures[0], /mystery-lib.*missing license metadata/);
  assert.match(missingMeta.failures[1], /empty-lic.*missing license metadata/);
});

test('repository package-lock.json and public/THIRD_PARTY_NOTICES.txt pass policy checks', () => {
  const lockData = JSON.parse(readFileSync(join(REPO_ROOT, 'package-lock.json'), 'utf8'));
  const lockResult = checkLockfileLicenses(lockData);
  assert.deepEqual(lockResult.failures, []);
  assert.ok(lockResult.stats.total > 0);
  assert.ok(lockResult.stats.prod >= 3);

  const noticesText = readFileSync(join(REPO_ROOT, 'public', 'THIRD_PARTY_NOTICES.txt'), 'utf8');
  const sections = parseNoticeSections(noticesText);
  // three.js, Sentry, Workbox, vite-plugin-pwa, vite, off-main-thread, Bricolage Grotesque, Manrope, pips-engine
  assert.equal(sections.length, 9, 'expected 9 curated notice sections');
  assert.ok(sections.some((section) => section.header.startsWith('pips-engine ')), 'the shared engine is named');
});

test('detectBundledPackages and checkNoticesAndDist catch missing notices, missing license bodies, and unattributed assets', () => {
  // 1. Passing complete fixture
  const okFixture = createTempFixture();
  try {
    const bundled = detectBundledPackages(okFixture.distDir);
    assert.ok(bundled.has('three'));
    assert.ok(bundled.has('workbox'));
    assert.ok(bundled.has('font:manrope'));
    const res = runLicenseCheck({ rootDir: okFixture.dir, distDir: okFixture.distDir });
    assert.deepEqual(res.failures, []);
  } finally {
    okFixture.cleanup();
  }

  // 2. Unattributed bundled JS package in dist sourcemap
  const unlistedJs = createTempFixture({
    extraDistFiles: {
      'assets/extra-12345678.js.map': JSON.stringify({
        version: 3,
        sources: ['../node_modules/unlisted-runtime-pkg/index.js'],
      }),
    },
  });
  try {
    const res = checkNoticesAndDist({ rootDir: unlistedJs.dir, distDir: unlistedJs.distDir });
    assert.ok(res.failures.some((f) => f.includes('unlisted-runtime-pkg') && f.includes('missing from public/THIRD_PARTY_NOTICES.txt')));
  } finally {
    unlistedJs.cleanup();
  }

  // 3. Unattributed bundled font asset in dist/assets/
  const unlistedFont = createTempFixture({
    extraDistFiles: {
      'assets/inter-latin-wght-normal-AbCd1234.woff2': 'woff2-stub',
    },
  });
  try {
    const res = checkNoticesAndDist({ rootDir: unlistedFont.dir, distDir: unlistedFont.distDir });
    assert.ok(res.failures.some((f) => f.includes('font:inter') && f.includes('missing from public/THIRD_PARTY_NOTICES.txt')));
  } finally {
    unlistedFont.cleanup();
  }

  // 4. Notice header present without license text body
  const emptyBodyNotices = [
    '----------------------------------------------------------------------',
    'three.js (MIT)',
    '----------------------------------------------------------------------',
    'MIT',
    '',
    '----------------------------------------------------------------------',
    'Workbox (MIT)',
    '----------------------------------------------------------------------',
    MIT_TEXT,
    '',
    '----------------------------------------------------------------------',
    'Manrope (SIL Open Font License 1.1)',
    '----------------------------------------------------------------------',
    OFL_TEXT,
  ].join('\n');
  const missingBody = createTempFixture({ publicNotices: emptyBodyNotices });
  try {
    const res = checkNoticesAndDist({ rootDir: missingBody.dir, distDir: missingBody.distDir });
    assert.ok(res.failures.some((f) => f.includes('three') && f.includes('without license text')));
  } finally {
    missingBody.cleanup();
  }

  // 5. Missing dist/THIRD_PARTY_NOTICES.txt and mismatched copy
  const missingDistNotice = createTempFixture({ distNotices: null });
  try {
    const res = checkNoticesAndDist({ rootDir: missingDistNotice.dir, distDir: missingDistNotice.distDir });
    assert.ok(res.failures.some((f) => f.includes('dist/THIRD_PARTY_NOTICES.txt is missing')));
  } finally {
    missingDistNotice.cleanup();
  }

  const mismatchedDistNotice = createTempFixture({ distNotices: 'stale copy' });
  try {
    const res = checkNoticesAndDist({ rootDir: mismatchedDistNotice.dir, distDir: mismatchedDistNotice.distDir });
    assert.ok(res.failures.some((f) => f.includes('does not match public/THIRD_PARTY_NOTICES.txt')));
  } finally {
    mismatchedDistNotice.cleanup();
  }

  // 6. Missing public/THIRD_PARTY_NOTICES.txt
  const missingPublicNotice = createTempFixture({ publicNotices: null });
  try {
    const res = checkNoticesAndDist({ rootDir: missingPublicNotice.dir, distDir: missingPublicNotice.distDir });
    assert.ok(res.failures.some((f) => f.includes('public/THIRD_PARTY_NOTICES.txt is missing')));
  } finally {
    missingPublicNotice.cleanup();
  }
});

test('CLI exits 0 on valid fixtures (fast, < 2s) and non-zero on compliance violations', () => {
  // Repo lockfile-only check works even before dist/ is built
  const t0 = Date.now();
  const repoProc = spawnSync(process.execPath, [SCRIPT_PATH, '--lockfile-only'], { encoding: 'utf8' });
  const elapsedMs = Date.now() - t0;
  assert.equal(repoProc.status, 0, repoProc.stdout + repoProc.stderr);
  assert.match(repoProc.stdout, /LICENSE CHECK OK/);
  assert.ok(elapsedMs < 2000, `expected compliance check < 2000ms, got ${elapsedMs}ms`);

  // Passing full fixture via CLI
  const passFixture = createTempFixture();
  try {
    const proc = spawnSync(process.execPath, [SCRIPT_PATH, '--root', passFixture.dir], { encoding: 'utf8' });
    assert.equal(proc.status, 0, proc.stdout + proc.stderr);
    assert.match(proc.stdout, /LICENSE CHECK OK/);
  } finally {
    passFixture.cleanup();
  }

  // Failing fixture (disallowed license) via CLI
  const failFixture = createTempFixture({
    lockfile: {
      name: 'fixture',
      lockfileVersion: 3,
      packages: {
        '': { name: 'fixture', license: 'MIT' },
        'node_modules/bad-gpl-dep': { version: '1.0.0', license: 'GPL-3.0-only' },
      },
    },
  });
  try {
    const proc = spawnSync(process.execPath, [SCRIPT_PATH, '--root', failFixture.dir], { encoding: 'utf8' });
    assert.notEqual(proc.status, 0);
    assert.match(proc.stderr, /LICENSE COMPLIANCE FAILURES/);
    assert.match(proc.stderr, /bad-gpl-dep/);
    assert.match(proc.stderr, /GPL-3\.0-only/);
  } finally {
    failFixture.cleanup();
  }
});
