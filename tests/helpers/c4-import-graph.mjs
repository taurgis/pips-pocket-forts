// SPDX-License-Identifier: MIT
// Deterministic C4 import/reference graph. Run from the repository root:
//   node tests/helpers/c4-import-graph.mjs . /tmp/c4-graph-after
// Static and literal dynamic imports are followed from src/main.js, every
// tests/*.test.js and every JS tool. Root sw.js precache entries and shim
// references are reported separately; non-literal dynamic imports are listed
// instead of guessed.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative, extname, join } from 'node:path';

const root = process.argv[2] || process.cwd();
const output = process.argv[3] || '/tmp/c4-graph';
const candidates = [
  'src/game/render.js', 'src/game/ai.js', 'src/game/audio.js',
  'src/game/input.js', 'src/game/board.js', 'src/game/motion.js',
  'src/render/animals/animal-motion.js', 'src/render/palette.js',
];
const abs = (file) => resolve(root, file);
const rel = (file) => relative(root, file).split('\\').join('/');
const read = (file) => readFileSync(abs(file), 'utf8');
const lineAt = (text, index) => text.slice(0, index).split('\n').length;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(abs(dir), { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else if (/\.(?:js|mjs)$/.test(entry.name)) out.push(path.split('\\').join('/'));
  }
  return out.sort();
}

// Mask comments while preserving strings, newlines and offsets. This prevents
// documentation examples such as "import ..." from becoming graph edges.
function maskComments(source) {
  const out = [...source];
  let state = 'code';
  let quote = null;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const n = source[i + 1];
    if (state === 'line') {
      if (c === '\n') state = 'code';
      else out[i] = ' ';
      continue;
    }
    if (state === 'block') {
      if (c === '*' && n === '/') { out[i] = out[i + 1] = ' '; i++; state = 'code'; }
      else if (c !== '\n') out[i] = ' ';
      continue;
    }
    if (state === 'string') {
      if (c === '\\') { i++; continue; }
      if (c === quote) { state = 'code'; quote = null; }
      continue;
    }
    if (c === '/' && n === '/') { out[i] = out[i + 1] = ' '; i++; state = 'line'; continue; }
    if (c === '/' && n === '*') { out[i] = out[i + 1] = ' '; i++; state = 'block'; continue; }
    if (c === "'" || c === '"' || c === '`') { state = 'string'; quote = c; }
  }
  return out.join('');
}

function resolveLocal(fromFile, specifier) {
  if (!specifier.startsWith('.')) return { external: specifier };
  const base = resolve(dirname(abs(fromFile)), specifier);
  const options = [base];
  if (!extname(base)) options.push(`${base}.js`, `${base}.mjs`, join(base, 'index.js'));
  const found = options.find((option) => existsSync(option));
  if (!found) return { unresolved: rel(base) };
  return { file: rel(found), asset: !/\.(?:js|mjs)$/.test(found) };
}

function importsFor(file) {
  const source = read(file);
  const masked = maskComments(source);
  const edges = [];
  const expressions = [];
  const staticRe = /(?:\bimport\s+(?:[^;'"]*?\s+from\s*)?|\bexport\s+[^;'"]*?\s+from\s*)(['"])([^'"]+)\1/g;
  for (const match of masked.matchAll(staticRe)) {
    const specifier = match[2];
    const target = resolveLocal(file, specifier);
    edges.push({ from: file, to: target.file || target.external || target.unresolved,
      kind: 'static', line: lineAt(source, match.index), specifier,
      external: Boolean(target.external), unresolved: Boolean(target.unresolved), asset: Boolean(target.asset) });
  }
  const dynamicLiteralRe = /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
  const literalSpans = [];
  for (const match of masked.matchAll(dynamicLiteralRe)) {
    const specifier = match[2];
    const target = resolveLocal(file, specifier);
    edges.push({ from: file, to: target.file || target.external || target.unresolved,
      kind: 'dynamic', line: lineAt(source, match.index), specifier,
      external: Boolean(target.external), unresolved: Boolean(target.unresolved), asset: Boolean(target.asset) });
    literalSpans.push([match.index, match.index + match[0].length]);
  }
  for (const match of masked.matchAll(/\bimport\s*\(/g)) {
    if (literalSpans.some(([start, end]) => match.index >= start && match.index < end)) continue;
    expressions.push({ file, line: lineAt(source, match.index),
      snippet: source.slice(match.index, Math.min(source.length, match.index + 140)).split('\n')[0] });
  }
  return { edges, expressions };
}

const groups = {
  main: ['src/main.js'],
  tests: walk('tests').filter((file) => file.endsWith('.test.js')),
  tools: walk('tools'),
};
const allEdges = new Map();
const allExpressions = [];
const reachability = {};
const paths = {};

for (const [group, roots] of Object.entries(groups)) {
  const queue = [...roots];
  const seen = new Set();
  const parent = new Map();
  reachability[group] = { roots, nodes: [] };
  paths[group] = {};
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!existsSync(abs(file)) || !/\.(?:js|mjs)$/.test(file)) continue;
    const { edges, expressions } = importsFor(file);
    allExpressions.push(...expressions.map((expression) => ({ ...expression, group })));
    for (const edge of edges) {
      const key = `${edge.from}:${edge.line}:${edge.kind}:${edge.to}`;
      if (!allEdges.has(key)) allEdges.set(key, { ...edge, groups: [] });
      const stored = allEdges.get(key);
      if (!stored.groups.includes(group)) stored.groups.push(group);
      if (!edge.external && !edge.unresolved && !edge.asset && !seen.has(edge.to)) {
        if (!parent.has(edge.to)) parent.set(edge.to, { from: file, edge });
        queue.push(edge.to);
      }
    }
  }
  reachability[group].nodes = [...seen].sort();
  for (const candidate of candidates) {
    if (!seen.has(candidate)) continue;
    const path = [];
    let cursor = candidate;
    while (cursor) {
      path.unshift(cursor);
      const step = parent.get(cursor);
      cursor = step?.from;
    }
    paths[group][candidate] = path;
  }
}

const swSource = read('sw.js');
const shellBlock = swSource.match(/const SHELL = \[([\s\S]*?)\];/);
const shell = [];
if (shellBlock) {
  const offset = shellBlock.index + shellBlock[0].indexOf(shellBlock[1]);
  for (const match of shellBlock[1].matchAll(/(['"])([^'"]+)\1/g)) {
    shell.push({ file: match[2], line: lineAt(swSource, offset + match.index),
      exists: match[2] === './' || existsSync(abs(match[2])) });
  }
}

const edges = [...allEdges.values()].sort((a, b) => a.from.localeCompare(b.from) || a.line - b.line || a.to.localeCompare(b.to));
const candidateReport = Object.fromEntries(candidates.map((candidate) => [candidate, {
  exists: existsSync(abs(candidate)),
  reachable: Object.fromEntries(Object.keys(groups).map((group) => [group, reachability[group].nodes.includes(candidate)])),
  paths: Object.fromEntries(Object.entries(paths).filter(([, value]) => value[candidate]).map(([group, value]) => [group, value[candidate]])),
  incoming: edges.filter((edge) => edge.to === candidate),
  precache: shell.filter((entry) => entry.file === candidate.replace(/^\.\//, '')),
}]));

const graph = { root: rel(abs('.')), groups: reachability, edges,
  dynamicExpressions: allExpressions, shell, candidates: candidateReport };
writeFileSync(`${output}.json`, JSON.stringify(graph, null, 2) + '\n');

const lines = [];
for (const [group, info] of Object.entries(reachability)) {
  lines.push(`ROOT-GROUP ${group} roots=${info.roots.length} reachable=${info.nodes.length}`);
  for (const rootFile of info.roots) lines.push(`  ROOT ${rootFile}`);
}
lines.push('', 'EDGES');
for (const edge of edges) {
  lines.push(`${edge.from}:${edge.line} -> ${edge.to} [${edge.kind}${edge.external ? ',external' : ''}${edge.unresolved ? ',UNRESOLVED' : ''}${edge.asset ? ',asset' : ''}; ${edge.groups.join(',')}]`);
}
lines.push('', 'DYNAMIC-EXPRESSIONS');
for (const expression of allExpressions) lines.push(`${expression.file}:${expression.line} [${expression.group}] ${expression.snippet}`);
lines.push('', 'SW-PRECACHE');
for (const entry of shell) lines.push(`sw.js:${entry.line} -> ${entry.file} [exists=${entry.exists}]`);
lines.push('', 'CANDIDATES');
for (const [candidate, info] of Object.entries(candidateReport)) {
  lines.push(`${candidate} exists=${info.exists} reachable=${JSON.stringify(info.reachable)}`);
  for (const edge of info.incoming) lines.push(`  IN ${edge.from}:${edge.line} [${edge.kind}; ${edge.groups.join(',')}]`);
  for (const entry of info.precache) lines.push(`  PRECACHE sw.js:${entry.line} exists=${entry.exists}`);
  for (const [group, path] of Object.entries(info.paths)) lines.push(`  PATH ${group}: ${path.join(' -> ')}`);
}
writeFileSync(`${output}.txt`, lines.join('\n') + '\n');
console.log(JSON.stringify({ output, edges: edges.length, dynamicExpressions: allExpressions.length,
  groups: Object.fromEntries(Object.entries(reachability).map(([key, value]) => [key, { roots: value.roots.length, reachable: value.nodes.length }])),
  candidates: candidateReport }, null, 2));
