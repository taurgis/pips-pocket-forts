// SPDX-License-Identifier: MIT
// Unit tests for tools/spdx-lint.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SCRIPT_PATH = join(REPO_ROOT, 'tools', 'spdx-lint.mjs');

function runSpdxLint(args = []) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
}

function makeFixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'pip-spdx-test-'));
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = join(dir, relPath);
    mkdirSync(resolve(fullPath, '..'), { recursive: true });
    writeFileSync(fullPath, content, 'utf8');
  }
  return dir;
}

test('spdx-lint passes on the repository tree', () => {
  const res = runSpdxLint(['--dist', join(tmpdir(), 'pip-spdx-nonexistent-dist')]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /spdx-lint: OK/);
});

test('spdx-lint accepts valid headers across JS, CSS, Python, and Shell with shebangs', () => {
  const dir = makeFixture({
    'LICENSE': 'MIT License\n',
    'src/app.js': '// SPDX-License-Identifier: MIT\nexport const x = 1;\n',
    'src/theme.css': '/* SPDX-License-Identifier: MIT */\nbody { color: #000; }\n',
    'tools/cli.mjs': '#!/usr/bin/env node\n// SPDX-License-Identifier: MIT\nconsole.log(1);\n',
    'tools/gen.py': '#!/usr/bin/env python3\n# SPDX-License-Identifier: MIT\n"""Docstring."""\n',
    'tools/run.sh': '#!/bin/sh\n# SPDX-License-Identifier: MIT\necho ok\n',
    'tests/sample.test.js': '// SPDX-License-Identifier: MIT\n',
    'public/unsupported.js': '// SPDX-License-Identifier: MIT\n(function () {})();\n',
    'public/logo.svg': '<svg></svg>\n',
    'dist/LICENSE': 'MIT License\n',
  });
  try {
    const res = runSpdxLint(['--root', dir]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /7 code files checked, dist\/LICENSE OK/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('spdx-lint fails with non-zero status when a code file lacks an SPDX header', () => {
  const dir = makeFixture({
    'LICENSE': 'MIT License\n',
    'src/missing.js': 'export const ok = true;\n',
  });
  try {
    const res = runSpdxLint(['--root', dir]);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /src\/missing\.js/);
    assert.match(res.stderr, /SPDX-License-Identifier: MIT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('spdx-lint fails when dist/ exists without dist/LICENSE or with mismatched content', () => {
  const dirMissing = makeFixture({
    'LICENSE': 'MIT License\n',
    'src/ok.js': '// SPDX-License-Identifier: MIT\n',
    'dist/index.html': '<!doctype html>\n',
  });
  const dirMismatch = makeFixture({
    'LICENSE': 'MIT License\n',
    'src/ok.js': '// SPDX-License-Identifier: MIT\n',
    'dist/LICENSE': 'Different License\n',
  });
  try {
    const resMissing = runSpdxLint(['--root', dirMissing]);
    assert.notEqual(resMissing.status, 0);
    assert.match(resMissing.stderr, /dist\/LICENSE: missing/);

    const resMismatch = runSpdxLint(['--root', dirMismatch]);
    assert.notEqual(resMismatch.status, 0);
    assert.match(resMismatch.stderr, /does not match root LICENSE/);
  } finally {
    rmSync(dirMissing, { recursive: true, force: true });
    rmSync(dirMismatch, { recursive: true, force: true });
  }
});
