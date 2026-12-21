#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Zero-dependency SPDX header & dist/LICENSE verification script.
// Scans first-party code files in src/, tools/, tests/, and public/ for an
// `SPDX-License-Identifier: MIT` header within the first 10 lines, and when
// dist/ is present verifies that dist/LICENSE matches the root LICENSE file.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_DIRS = ['src', 'tools', 'tests', 'public'];
const MAX_HEADER_LINES = 10;

const HEADER_RULES = {
  '.js': {
    expected: '// SPDX-License-Identifier: MIT',
    pattern: /^\s*\/\/\s*SPDX-License-Identifier:\s*MIT\s*$/,
  },
  '.mjs': {
    expected: '// SPDX-License-Identifier: MIT',
    pattern: /^\s*\/\/\s*SPDX-License-Identifier:\s*MIT\s*$/,
  },
  '.cjs': {
    expected: '// SPDX-License-Identifier: MIT',
    pattern: /^\s*\/\/\s*SPDX-License-Identifier:\s*MIT\s*$/,
  },
  '.ts': {
    expected: '// SPDX-License-Identifier: MIT',
    pattern: /^\s*\/\/\s*SPDX-License-Identifier:\s*MIT\s*$/,
  },
  '.css': {
    expected: '/* SPDX-License-Identifier: MIT */',
    pattern: /^\s*\/\*\s*SPDX-License-Identifier:\s*MIT\s*\*\/\s*$/,
  },
  '.py': {
    expected: '# SPDX-License-Identifier: MIT',
    pattern: /^\s*#\s*SPDX-License-Identifier:\s*MIT\s*$/,
  },
  '.sh': {
    expected: '# SPDX-License-Identifier: MIT',
    pattern: /^\s*#\s*SPDX-License-Identifier:\s*MIT\s*$/,
  },
};

function parseArgs(argv) {
  let rootDir = DEFAULT_ROOT;
  let distArg = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root' && argv[i + 1]) {
      rootDir = resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--dist' && argv[i + 1]) {
      distArg = argv[i + 1];
      i += 1;
    } else if (!arg.startsWith('-') && !distArg) {
      distArg = arg;
    }
  }
  const distDir = distArg
    ? (isAbsolute(distArg) ? distArg : resolve(rootDir, distArg))
    : join(rootDir, 'dist');
  return { rootDir, distDir };
}

function collectCodeFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectCodeFiles(fullPath, out);
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      if (Object.hasOwn(HEADER_RULES, ext)) {
        out.push(fullPath);
      }
    }
  }
  return out;
}

function checkCodeFile(filePath, rootDir) {
  const ext = extname(filePath).toLowerCase();
  const rule = HEADER_RULES[ext];
  const raw = readFileSync(filePath, 'utf8');
  const content = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const lines = content.split(/\r?\n/, MAX_HEADER_LINES);
  const relPath = relative(rootDir, filePath).split('\\').join('/');

  const errors = [];
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].startsWith('#!')) {
      errors.push(`${relPath}:${i + 1}: shebang (#!) must remain on line 1`);
      break;
    }
  }

  const hasSpdx = lines.some((line) => rule.pattern.test(line));
  if (!hasSpdx) {
    errors.push(
      `${relPath}: missing SPDX header in first ${MAX_HEADER_LINES} lines (add "${rule.expected}")`,
    );
  }
  return errors;
}

function checkDistLicense(rootDir, distDir) {
  if (!existsSync(distDir) || !statSync(distDir).isDirectory()) {
    return { checked: false, errors: [] };
  }
  const rootLicensePath = join(rootDir, 'LICENSE');
  const distLicensePath = join(distDir, 'LICENSE');
  const errors = [];

  if (!existsSync(rootLicensePath)) {
    errors.push('LICENSE: root LICENSE file is missing');
    return { checked: true, errors };
  }
  if (!existsSync(distLicensePath)) {
    errors.push(`${relative(rootDir, distLicensePath) || 'dist/LICENSE'}: missing from build output`);
    return { checked: true, errors };
  }

  const rootBytes = readFileSync(rootLicensePath);
  const distBytes = readFileSync(distLicensePath);
  if (!rootBytes.equals(distBytes)) {
    errors.push(`${relative(rootDir, distLicensePath) || 'dist/LICENSE'}: content does not match root LICENSE`);
  }
  return { checked: true, errors };
}

function main() {
  const { rootDir, distDir } = parseArgs(process.argv.slice(2));
  const files = [];
  for (const dirName of SCAN_DIRS) {
    collectCodeFiles(join(rootDir, dirName), files);
  }
  files.sort();

  const errors = [];
  for (const filePath of files) {
    errors.push(...checkCodeFile(filePath, rootDir));
  }

  const distResult = checkDistLicense(rootDir, distDir);
  errors.push(...distResult.errors);

  if (errors.length > 0) {
    console.error(`spdx-lint: ${errors.length} issue(s) found:`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const distNote = distResult.checked ? ', dist/LICENSE OK' : ' (dist/ absent, skipped dist/LICENSE)';
  console.log(`spdx-lint: OK (${files.length} code files checked${distNote})`);
}

main();
