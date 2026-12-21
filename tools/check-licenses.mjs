// Zero-dependency license compliance gate.
// Enforces SPDX allowlists (with strict production vs. development separation)
// on package-lock.json and verifies that public/THIRD_PARTY_NOTICES.txt is
// non-empty, copied to dist/THIRD_PARTY_NOTICES.txt, and attributes every
// bundled third-party package in dist/ with its license text.
//
// Run: npm run lint:licenses
// Options:
//   node tools/check-licenses.mjs [distDir]
//   node tools/check-licenses.mjs --lockfile-only
//   node tools/check-licenses.mjs --root <dir> --dist <dir>

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

export const PROD_LICENSE_ALLOWLIST = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'OFL-1.1',
  '0BSD',
  'CC0-1.0',
  'Unlicense',
  'MIT-0',
]);

export const DEV_LICENSE_ALLOWLIST = new Set([
  ...PROD_LICENSE_ALLOWLIST,
  'BlueOak-1.0.0',
]);

// Explicit scoped exceptions for existing development-only packages.
// These licenses are intentionally blocked from production dependencies.
export const DEV_SCOPED_EXCEPTIONS = [
  { license: 'MPL-2.0', packagePattern: /^lightningcss(?:-.+)?$/ },
  { license: 'CC-BY-4.0', packagePattern: /^caniuse-lite$/ },
];

// --- 1. SPDX expression evaluation -------------------------------------------

function tokenizeSpdx(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: ch, value: ch });
      i += 1;
      continue;
    }
    const rest = expr.slice(i);
    const match = rest.match(/^[A-Za-z0-9.+_-]+/);
    if (!match) {
      return { error: `unexpected character "${ch}" in SPDX expression "${expr}"` };
    }
    const word = match[0];
    if (word === 'OR' || word === 'AND') {
      tokens.push({ type: word, value: word });
    } else {
      tokens.push({ type: 'ID', value: word });
    }
    i += word.length;
  }
  return { tokens };
}

export function evaluateSpdxExpression(expr, isAllowedId) {
  if (typeof expr !== 'string' || !expr.trim()) {
    return { ok: false, disallowedIds: [], reason: 'missing license metadata' };
  }
  const trimmed = expr.trim();
  const lexed = tokenizeSpdx(trimmed);
  if (lexed.error) {
    return { ok: false, disallowedIds: [], reason: lexed.error };
  }
  const { tokens } = lexed;
  if (!tokens.length) {
    return { ok: false, disallowedIds: [], reason: 'empty license metadata' };
  }

  let pos = 0;
  const disallowedIds = new Set();

  function parseOr() {
    let result = parseAnd();
    while (pos < tokens.length && tokens[pos].type === 'OR') {
      pos += 1;
      const right = parseAnd();
      result = result || right;
    }
    return result;
  }

  function parseAnd() {
    let result = parsePrimary();
    while (pos < tokens.length && tokens[pos].type === 'AND') {
      pos += 1;
      const right = parsePrimary();
      result = result && right;
    }
    return result;
  }

  function parsePrimary() {
    if (pos >= tokens.length) {
      throw new Error(`unexpected end of SPDX expression "${trimmed}"`);
    }
    const tok = tokens[pos];
    if (tok.type === '(') {
      pos += 1;
      const inner = parseOr();
      if (pos >= tokens.length || tokens[pos].type !== ')') {
        throw new Error(`unclosed "(" in SPDX expression "${trimmed}"`);
      }
      pos += 1;
      return inner;
    }
    if (tok.type === 'ID') {
      pos += 1;
      const allowed = Boolean(isAllowedId(tok.value));
      if (!allowed) disallowedIds.add(tok.value);
      return allowed;
    }
    throw new Error(`unexpected token "${tok.value}" in SPDX expression "${trimmed}"`);
  }

  try {
    const ok = parseOr();
    if (pos < tokens.length) {
      return {
        ok: false,
        disallowedIds: [...disallowedIds],
        reason: `unexpected token "${tokens[pos].value}" in SPDX expression "${trimmed}"`,
      };
    }
    return {
      ok,
      disallowedIds: ok ? [] : [...disallowedIds],
    };
  } catch (err) {
    return {
      ok: false,
      disallowedIds: [...disallowedIds],
      reason: err.message,
    };
  }
}

// --- 2. Lockfile SPDX allowlist check ----------------------------------------

function extractPackageNameFromPath(pkgPath) {
  const matches = [...pkgPath.matchAll(/node_modules\/(@[^/]+\/[^/]+|[^/]+)/g)];
  return matches.length ? matches[matches.length - 1][1] : pkgPath;
}

function isAllowedForPackage(licenseId, pkgName, isDev) {
  if (!isDev) {
    return PROD_LICENSE_ALLOWLIST.has(licenseId);
  }
  if (DEV_LICENSE_ALLOWLIST.has(licenseId)) {
    return true;
  }
  return DEV_SCOPED_EXCEPTIONS.some(
    (ex) => ex.license === licenseId && ex.packagePattern.test(pkgName),
  );
}

export function checkLockfileLicenses(lockfileData) {
  const failures = [];
  const stats = { total: 0, prod: 0, dev: 0, scopedExceptionsUsed: 0 };

  if (!lockfileData || typeof lockfileData !== 'object' || !lockfileData.packages || typeof lockfileData.packages !== 'object') {
    failures.push('package-lock.json: missing or invalid "packages" map');
    return { failures, stats };
  }

  for (const [pkgPath, pkg] of Object.entries(lockfileData.packages)) {
    if (!pkgPath) continue; // root project entry
    if (!pkg || typeof pkg !== 'object') {
      failures.push(`lockfile: invalid package entry at ${pkgPath}`);
      continue;
    }
    if (pkg.link === true) continue; // workspace symlink

    const pkgName = pkg.name || extractPackageNameFromPath(pkgPath);
    const isDev = Boolean(pkg.dev || pkg.devOptional);
    const scope = isDev ? 'development' : 'production';

    stats.total += 1;
    if (isDev) stats.dev += 1;
    else stats.prod += 1;

    if (typeof pkg.license !== 'string' || !pkg.license.trim()) {
      failures.push(`lockfile: ${pkgName} (${pkgPath}, ${scope}) is missing license metadata`);
      continue;
    }

    let usedScopedException = false;
    const evaluation = evaluateSpdxExpression(pkg.license, (licenseId) => {
      const allowed = isAllowedForPackage(licenseId, pkgName, isDev);
      if (allowed && isDev && !DEV_LICENSE_ALLOWLIST.has(licenseId)) {
        usedScopedException = true;
      }
      return allowed;
    });

    if (usedScopedException && evaluation.ok) {
      stats.scopedExceptionsUsed += 1;
    }

    if (!evaluation.ok) {
      const detail = evaluation.reason
        ? evaluation.reason
        : `disallowed license "${pkg.license}" for ${scope} dependencies`;
      failures.push(`lockfile: ${pkgName} (${pkgPath}, ${scope}) — ${detail}`);
    }
  }

  return { failures, stats };
}

// --- 3. THIRD_PARTY_NOTICES.txt parsing & dist/ bundle inspection ------------

const DIVIDER_RE = /^-{20,}\s*$/;
const INTERNAL_BANNER_RE = /^SIL OPEN FONT LICENSE\b/i;
const LICENSE_TEXT_RE = /permission is hereby granted|sil open font license|apache license|redistribution and use|the software is provided|the font software is provided|copyright\b/i;

export function parseNoticeSections(noticeText) {
  const lines = noticeText.split(/\r?\n/);
  const sections = [];
  let current = null;
  let i = 0;

  while (i < lines.length) {
    if (DIVIDER_RE.test(lines[i])) {
      // Look ahead for a closing divider line within a short header block (1..8 lines).
      let closeIdx = -1;
      for (let j = i + 1; j < Math.min(i + 10, lines.length); j += 1) {
        if (DIVIDER_RE.test(lines[j])) {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx > i + 1) {
        const headerLines = lines.slice(i + 1, closeIdx).map((l) => l.trim()).filter(Boolean);
        const headerText = headerLines.join('\n');
        if (headerText && !INTERNAL_BANNER_RE.test(headerText)) {
          if (current) sections.push({ header: current.header, body: current.bodyLines.join('\n').trim() });
          current = { header: headerText, bodyLines: [] };
          i = closeIdx + 1;
          continue;
        }
      }
    }
    if (current) {
      current.bodyLines.push(lines[i]);
    }
    i += 1;
  }

  if (current) {
    sections.push({ header: current.header, body: current.bodyLines.join('\n').trim() });
  }
  return sections;
}

function hasSubstantialLicenseText(body) {
  return typeof body === 'string' && body.trim().length >= 80 && LICENSE_TEXT_RE.test(body);
}

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(fullPath, out);
    else out.push(fullPath);
  }
  return out;
}

function extractFontSlug(fileName) {
  const noExt = fileName.replace(/\.(?:woff2|woff|ttf|otf)$/i, '');
  // Strip fontsource subset/weight/style/hash suffix (e.g. -latin-ext-wght-normal-BzvOKk0a)
  const subsetStripped = noExt.replace(
    /-(?:latin-ext|latin|cyrillic-ext|cyrillic|greek-ext|greek|vietnamese|hebrew|arabic|devanagari|all)(?:-[^-]+)*$/i,
    '',
  );
  if (subsetStripped !== noExt && subsetStripped) return subsetStripped.toLowerCase();
  // Fallback: strip weight/style or Vite content hash suffix
  const weightStripped = noExt.replace(/-(?:wght|\d{3})-(?:normal|italic)(?:-[^-]+)?$/i, '');
  if (weightStripped !== noExt && weightStripped) return weightStripped.toLowerCase();
  return noExt.replace(/-[A-Za-z0-9_-]{8}$/, '').toLowerCase();
}

export function detectBundledPackages(distDir) {
  const bundled = new Map();
  const record = (pkgId, relPath) => {
    if (!bundled.has(pkgId)) bundled.set(pkgId, new Set());
    bundled.get(pkgId).add(relPath);
  };

  if (!existsSync(distDir)) return bundled;

  const files = walkFiles(distDir);
  for (const fullPath of files) {
    const rel = relative(distDir, fullPath).split('\\').join('/');
    const baseName = rel.split('/').pop();

    if (rel.endsWith('.js.map')) {
      try {
        const map = JSON.parse(readFileSync(fullPath, 'utf8'));
        for (const source of map.sources || []) {
          if (typeof source !== 'string') continue;
          const matches = [...source.matchAll(/node_modules\/(@[^/]+\/[^/]+|[^/]+)/g)];
          if (matches.length) {
            record(matches[matches.length - 1][1], rel);
          }
        }
      } catch {
        // Malformed sourcemaps are ignored here; JS/asset checks still run.
      }
      continue;
    }

    if (rel.endsWith('.js')) {
      if (/^workbox-/i.test(baseName)) {
        record('workbox', rel);
      } else if (rel === 'sw.js') {
        const src = readFileSync(fullPath, 'utf8');
        if (/\bworkbox\b/i.test(src)) {
          record('workbox', rel);
        }
      } else if (rel.startsWith('assets/')) {
        const src = readFileSync(fullPath, 'utf8');
        if (/THREE\.WebGLRenderer|WebGLRenderer/.test(src)) {
          record('three', rel);
        }
      }
      continue;
    }

    if (rel.startsWith('assets/') && /\.(?:woff2|woff|ttf|otf)$/i.test(baseName)) {
      const slug = extractFontSlug(baseName);
      if (slug) record(`font:${slug}`, rel);
    }
  }

  return bundled;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMatchingNoticeSection(pkgId, sections) {
  let patterns;
  if (pkgId === 'workbox' || pkgId.startsWith('workbox-')) {
    patterns = [/\bworkbox\b/i, new RegExp(`\\b${escapeRegExp(pkgId)}\\b`, 'i')];
  } else if (pkgId === 'three') {
    patterns = [/\bthree(?:\.js)?\b/i];
  } else if (pkgId.startsWith('font:')) {
    const slug = pkgId.slice('font:'.length);
    const flexName = slug.split('-').map(escapeRegExp).join('[-\\s]+');
    patterns = [new RegExp(`\\b${flexName}\\b`, 'i')];
  } else if (pkgId.startsWith('@fontsource-variable/') || pkgId.startsWith('@fontsource/')) {
    const slug = pkgId.split('/')[1];
    const flexName = slug.split('-').map(escapeRegExp).join('[-\\s]+');
    patterns = [new RegExp(`\\b${flexName}\\b`, 'i'), new RegExp(escapeRegExp(pkgId), 'i')];
  } else {
    const escaped = escapeRegExp(pkgId);
    patterns = [new RegExp(`(?:^|[^a-z0-9@/_-])${escaped}(?:\\.js)?(?:$|[^a-z0-9/_-])`, 'i')];
  }

  return sections.find((section) => patterns.some((re) => re.test(section.header))) || null;
}

export function checkNoticesAndDist({ rootDir, distDir, lockfileOnly = false }) {
  const failures = [];
  const warnings = [];
  const publicNoticesPath = join(rootDir, 'public', 'THIRD_PARTY_NOTICES.txt');
  let publicNoticesText = '';

  if (!existsSync(publicNoticesPath)) {
    failures.push('notices: public/THIRD_PARTY_NOTICES.txt is missing');
    return { failures, warnings, bundledCount: 0, sectionCount: 0 };
  }

  publicNoticesText = readFileSync(publicNoticesPath, 'utf8');
  if (!publicNoticesText.trim()) {
    failures.push('notices: public/THIRD_PARTY_NOTICES.txt is empty');
    return { failures, warnings, bundledCount: 0, sectionCount: 0 };
  }

  const sections = parseNoticeSections(publicNoticesText);
  if (!sections.length) {
    failures.push('notices: public/THIRD_PARTY_NOTICES.txt contains no formatted license sections');
  }

  if (lockfileOnly) {
    return { failures, warnings, bundledCount: 0, sectionCount: sections.length };
  }

  if (!existsSync(distDir)) {
    failures.push(`dist: build directory not found (${distDir}) — run "npm run build" first or pass --lockfile-only`);
    return { failures, warnings, bundledCount: 0, sectionCount: sections.length };
  }

  const distNoticesPath = join(distDir, 'THIRD_PARTY_NOTICES.txt');
  if (!existsSync(distNoticesPath)) {
    failures.push('dist: dist/THIRD_PARTY_NOTICES.txt is missing (public/THIRD_PARTY_NOTICES.txt was not copied to dist/)');
  } else {
    const distNoticesText = readFileSync(distNoticesPath, 'utf8');
    if (!distNoticesText.trim()) {
      failures.push('dist: dist/THIRD_PARTY_NOTICES.txt is empty');
    } else if (distNoticesText.replace(/\r\n/g, '\n') !== publicNoticesText.replace(/\r\n/g, '\n')) {
      failures.push('dist: dist/THIRD_PARTY_NOTICES.txt does not match public/THIRD_PARTY_NOTICES.txt');
    }
  }

  const distSwPath = join(distDir, 'sw.js');
  if (existsSync(distSwPath)) {
    const swText = readFileSync(distSwPath, 'utf8');
    if (!swText.includes('THIRD_PARTY_NOTICES.txt')) {
      failures.push('dist: dist/sw.js does not precache THIRD_PARTY_NOTICES.txt');
    }
  }

  const bundled = detectBundledPackages(distDir);
  for (const [pkgId, fileSet] of bundled.entries()) {
    const sampleFiles = [...fileSet].sort().slice(0, 3).join(', ');
    const section = findMatchingNoticeSection(pkgId, sections);
    if (!section) {
      failures.push(`notices: bundled package "${pkgId}" (from ${sampleFiles}) is missing from public/THIRD_PARTY_NOTICES.txt`);
    } else if (!hasSubstantialLicenseText(section.body)) {
      failures.push(`notices: bundled package "${pkgId}" (from ${sampleFiles}) is listed in public/THIRD_PARTY_NOTICES.txt without license text`);
    }
  }

  return { failures, warnings, bundledCount: bundled.size, sectionCount: sections.length };
}

// --- 4. Orchestrator & CLI ---------------------------------------------------

export function runLicenseCheck({
  rootDir = defaultRoot,
  distDir = join(rootDir, 'dist'),
  lockfileOnly = false,
} = {}) {
  const failures = [];
  const warnings = [];

  const lockfilePath = join(rootDir, 'package-lock.json');
  let lockStats = { total: 0, prod: 0, dev: 0, scopedExceptionsUsed: 0 };

  if (!existsSync(lockfilePath)) {
    failures.push(`lockfile: package-lock.json not found at ${lockfilePath}`);
  } else {
    try {
      const lockData = JSON.parse(readFileSync(lockfilePath, 'utf8'));
      const lockResult = checkLockfileLicenses(lockData);
      failures.push(...lockResult.failures);
      lockStats = lockResult.stats;
    } catch (err) {
      failures.push(`lockfile: failed to parse package-lock.json: ${err.message}`);
    }
  }

  const noticeResult = checkNoticesAndDist({ rootDir, distDir, lockfileOnly });
  failures.push(...noticeResult.failures);
  warnings.push(...noticeResult.warnings);

  return {
    failures,
    warnings,
    stats: {
      ...lockStats,
      bundledCount: noticeResult.bundledCount,
      sectionCount: noticeResult.sectionCount,
      lockfileOnly,
    },
  };
}

function parseCliArgs(argv) {
  let rootDir = defaultRoot;
  let distArg = null;
  let lockfileOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--lockfile-only') {
      lockfileOnly = true;
    } else if (arg === '--root' && argv[i + 1]) {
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
    ? (isAbsolute(distArg) ? distArg : join(rootDir, distArg))
    : join(rootDir, 'dist');

  return { rootDir, distDir, lockfileOnly };
}

// realpath on both sides: from a symlinked path (/tmp -> /private/tmp) a plain
// compare would skip the check and exit 0 (a silent false pass).
const realOrSelf = (path) => { try { return realpathSync(path); } catch { return path; } };
const isMain = process.argv[1] && realOrSelf(resolve(process.argv[1])) === realOrSelf(fileURLToPath(import.meta.url));

if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  const { failures, warnings, stats } = runLicenseCheck(opts);

  if (warnings.length) {
    console.log('LICENSE CHECK WARNINGS:');
    for (const w of warnings) console.log('  ' + w);
  }
  if (failures.length) {
    console.error('LICENSE COMPLIANCE FAILURES:');
    for (const f of failures) console.error('  ' + f);
    process.exit(1);
  }

  const modeSummary = stats.lockfileOnly
    ? 'lockfile-only mode (dist/ checks skipped)'
    : `${stats.bundledCount} bundled runtime component(s) verified against ${stats.sectionCount} notice section(s)`;
  console.log(
    `LICENSE CHECK OK — ${stats.total} lockfile packages (${stats.prod} prod, ${stats.dev} dev, ` +
    `${stats.scopedExceptionsUsed} scoped dev exceptions); ${modeSummary}`,
  );
}
