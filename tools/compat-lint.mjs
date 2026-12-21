// Compat lint — browser floor: Safari/iOS 15, Chrome/Edge 111, Firefox 114.
// 2026-12-21: floor verlaagd van Safari 16.4 naar 15 (gebruikersvraag: iPads/
// iPhones op iOS 15.x). build.target ['es2021','safari15'] verlaagt de static
// blocks/fields van Three r187; src/polyfills.js dekt Array/String/TypedArray
// .at en Object.hasOwn (15.4). De tekst hieronder beschrijft nog deels de
// oude 16.4-floor; de checks zelf zijn bijgewerkt.
// Expliciete gebruikerskeuze van 2026-12-20 (optie B+C); achtergrond, bewijs en
// de oude Safari 13–15-failures: docs/research/compatibility-audit.md.
// Run: npm run lint:compat
// Optioneel argument: alternative dist-directory voor de bundle-checks, bijv.
//   node tools/compat-lint.mjs /tmp/pip-proof-dist
//
// Wat deze lint controleert (bewust NIET het oude Safari-13-allowlist — die
// floor is door gebruikersbeslissing vervallen; die failures staan in de audit):
//  1. ES5-parse van de klassieke fallback-bootstrap (public/unsupported.js en
//     eventuele inline classic <script> in index.html) — acorn ecmaVersion 5
//     wanneer beschikbaar, anders een regex-denylist. De bootstrap moet op de
//     oudste browsers parsen, anders faalt de fallback zelf.
//  2. Post-floor JS-API's en -syntax in heel src/** (recursief, inclusief
//     engine/ en locales/), sw.js, vite.config.js en inline module-scripts:
//     Object.groupBy/Map.groupBy/Promise.withResolvers (Safari 17.4),
//     Set.prototype.symmetricDifference/isSubsetOf/isSupersetOf/isDisjointFrom
//     (17.0+), Iterator.from (18.2), RegExp.escape (18.2), Math.sumPrecise
//     (26.2), Uint8Array.fromBase64/fromHex (18.2), import attributes (17.2),
//     using-declaraties (18.2). Bewust NIET verboden (false positives: three.js
//     gebruikt Box3.union() e.d.): .union()/.intersection()/.difference()/
//     .transfer() — Set-union-gebruik vang je in review.
//     Bewust toegestaan op deze floor (ingetrokken regels): Array.fromAsync,
//     Atomics.waitAsync, toSorted/toReversed/toSpliced/with (allemaal 16.4),
//     optional chaining, logical assignment, class fields, static blocks.
//  3. Post-floor CSS in src/styles.css, inline <style>-blokken en gebouwde CSS:
//     nesting (16.5), text-wrap (17.5), light-dark() (17.5), @starting-style
//     (17.5), field-sizing (26.2), backdrop-filter zonder -webkit- (18).
//     Bewust toegestaan: inset, flex/grid gap, dvh/svh/lvh, :has(), @property,
//     oklch(), color-mix(), aspect-ratio, overscroll-behavior, :focus-visible,
//     @container, subgrid.
//  4. index.html-structuur: classic bootstrap aanwezig VÓÓR de module script,
//     module script aanwezig, viewport-fit=cover, #loading/#unsupported
//     aanwezig, <noscript>-fallback aanwezig; src/main.js bevat de
//     __PIP_UNSUPPORTED__-bootguard; vite.config.js heeft build.target ≤ es2022
//     (ES2022-syntax = exact wat Safari 16.4 ondersteunt; 'baseline-widely-
//     available' is bewust NIET toegestaan: die schuift met de datum op en kan
//     boven de vaste floor uitkomen). Uitvoeringsvolgorde-invariant (zowel in
//     bron als in de gebouwde bundle): de classic bootstrap mag geen
//     async/defer krijgen en de module script geen async — anders kan de
//     bundle vóór de bootstrap draaien en is de boot-guard nutteloos. Let op:
//     Vite hijst de module-tag in de build naar <head>, dus de TAG-volgorde in
//     dist is niet bootstrap-eerst; de veiligheid komt uit de script-semantiek
//     (parser-blocking classic vs. deferred module), niet uit tag-positie.
//  5. Bundle-checks wanneer de dist-directory bestaat (default ./dist, of het
//     pad uit argv[2]): elk emitted .js parseert met acorn op ecmaVersion 2022
//     (bewijs dat build.target es2022 geen post-ES2022-syntax emit — static
//     blocks zijn ES2022 en Safari 16.4+), geen top-level await in module-
//     chunks, post-floor API-regexes, gebouwde CSS-regels, en dist-integriteit
//     (unsupported.js aanwezig + ES5-clean, index.html verwijst ernaar,
//     manifest.webmanifest aanwezig en geldige JSON). Zonder dist-directory
//     worden de bundle-checks overgeslagen met een luide waarschuwing — draai
//     eerst npm run build voor volledige dekking.
//
// tools/*.mjs en tests/** draaien in Node, niet in browsers, en vallen buiten
// scope. Versie-bronnen: zie docs/research/compatibility-audit.md §6.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  parseWorkboxManifest,
  findDuplicateWorkboxEntries,
  uniqueWorkboxEntries,
} from '../tests/helpers/pwa-offline-smoke.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let acorn = null;
try { acorn = require('acorn'); } catch { acorn = null; }

const argDist = process.argv[2];
const distDir = argDist ? (isAbsolute(argDist) ? argDist : join(root, argDist)) : join(root, 'dist');

const failures = [];
const warnings = [];
const fail = (msg) => failures.push(msg);
const warn = (msg) => warnings.push(msg);

const read = (f) => readFileSync(join(root, f), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function walk(dir, out = []) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) walk(rel, out);
    else if (entry.name.endsWith('.js')) out.push(rel.split('\\').join('/'));
  }
  return out;
}

// --- 1. ES5-checks (fallback-bootstrap) -------------------------------------

const ES5_DENYLIST = [ // fallback wanneer acorn niet resolvebaar is
  [/=>/, 'arrow function'],
  [/\bconst\b|\blet\b/, 'const/let'],
  [/\bclass\b/, 'class'],
  [/`/, 'template literal'],
  [/\?\.|\?\?/, 'optional chaining / nullish coalescing'],
  [/\.\.\./, 'spread/rest'],
  [/\basync\b|\bawait\b|\byield\b/, 'async/await/yield'],
  [/\bfor\s*\([^)]*\bof\b/, 'for-of'],
  [/\*\*/, 'exponent operator'],
  [/\b0[bBoO][0-9a-fA-F]+/, 'binary/octal literal'],
];

function checkEs5(label, src) {
  if (acorn) {
    try {
      acorn.parse(src, { ecmaVersion: 5, sourceType: 'script' });
      return;
    } catch (e) {
      fail(`${label}: niet ES5-parseerbaar (acorn ecmaVersion 5): ${e.message}`);
      return;
    }
  }
  const stripped = stripComments(src);
  for (const [re, name] of ES5_DENYLIST) {
    if (re.test(stripped)) fail(`${label}: ES5-denylist treffer (fallback zonder acorn): ${name} ${re}`);
  }
}

// --- 2. JS floor-checks (post-15.0 verboden) ---------------------------------

const JS_FLOOR_BANS = [
  [/\bstructuredClone\s*\(/, 'structuredClone (Safari 15.4+)'],
  [/\.(findLast|findLastIndex)\s*\(/, 'Array.prototype.$1 (Safari 15.4+)'],
  [/\.(toSorted|toReversed|toSpliced)\s*\(/, 'Array.prototype.$1 (Safari 16.0+)'],
  [/\bArray\.fromAsync\s*\(/, 'Array.fromAsync (Safari 16.4+)'],
  [/\bcrypto\.randomUUID\s*\(/, 'crypto.randomUUID (Safari 15.4+)'],
  [/\.showModal\s*\(/, '<dialog>.showModal (Safari 15.4+)'],
  [/\bObject\.groupBy\s*\(/, 'Object.groupBy (Safari 17.4+)'],
  [/\bMap\.groupBy\s*\(/, 'Map.groupBy (Safari 17.4+)'],
  [/\bPromise\.withResolvers\s*\(/, 'Promise.withResolvers (Safari 17.4+)'],
  [/\.(symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\s*\(/, 'Set.prototype.$1 (Safari 17.0+)'],
  [/\bIterator\.from\s*\(/, 'Iterator.from / iterator helpers (Safari 18.2+)'],
  [/\bRegExp\.escape\s*\(/, 'RegExp.escape (Safari 18.2+)'],
  [/\bMath\.sumPrecise\s*\(/, 'Math.sumPrecise (Safari 26.2+)'],
  [/\bUint8Array\.(fromBase64|fromHex)\s*\(/, 'Uint8Array.fromBase64/fromHex (Safari 18.2+)'],
  [/\b(?:import|export)\b[^;\n]*\bwith\s*\{/, 'import attributes with { … } (Safari 17.2+)'],
  [/^\s*(?:await\s+)?using\s+[A-Za-z_$]/m, 'using-declaraties (Safari 18.2+)'],
];

function checkJsFloor(label, src, raw = false) {
  const text = raw ? src : stripComments(src);
  for (const [re, name] of JS_FLOOR_BANS) {
    if (re.test(text)) fail(`${label}: boven de floor (Safari 15): ${name}`);
  }
}

// --- 3. CSS floor-checks ------------------------------------------------------

const CSS_BANS = [
  [/\btext-wrap\s*:/, 'text-wrap (Safari 17.5+)'],
  [/light-dark\s*\(/, 'light-dark() (Safari 17.5+)'],
  [/@starting-style\b/, '@starting-style (Safari 17.5+)'],
  [/\bfield-sizing\s*:/, 'field-sizing (Safari 26.2+)'],
];

function checkNesting(css, label) {
  // Een '{' binnen een niet-at-rule block is CSS nesting (Safari 16.5+ — boven
  // de floor). Rules binnen @media/@keyframes zijn legaal. Beperking: net als
  // de oude lint parseert dit op karakterniveau; braces in strings kunnen de
  // telling verstoren (komt in src/styles.css niet voor).
  const stack = []; // true = at-rule block
  let decl = '';
  const lineAt = (pos) => css.slice(0, pos).split('\n').length;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      const sel = decl.trim();
      if (stack.length && !stack[stack.length - 1]) {
        fail(`${label}:${lineAt(i)}: CSS nesting ("${sel.slice(0, 60)}") — Safari 16.5+, boven de floor`);
      }
      stack.push(/^@/.test(sel));
      decl = '';
    } else if (ch === '}') {
      stack.pop();
      decl = '';
    } else if (ch === ';') {
      decl = '';
    } else {
      decl += ch;
    }
  }
}

function checkCss(label, src) {
  const css = stripComments(src);
  for (const [re, name] of CSS_BANS) {
    if (re.test(css)) fail(`${label}: boven de floor: ${name}`);
  }
  if (/backdrop-filter/.test(css) && !/-webkit-backdrop-filter/.test(css)) {
    fail(`${label}: backdrop-filter zonder -webkit- prefix (unprefixed pas Safari 18+)`);
  }
  checkNesting(css, label);
}

// --- 4. HTML/config-structuur -------------------------------------------------

function checkHtmlAndConfig() {
  const html = read('index.html');
  const bootstrapMatch = html.match(/<script[^>]*src=["']\.\/unsupported\.js["'][^>]*>/);
  if (!bootstrapMatch) fail('index.html: classic bootstrap <script src="./unsupported.js"> ontbreekt');
  const moduleMatch = html.match(/<script[^>]*type=["']module["'][^>]*>/);
  if (!moduleMatch) fail('index.html: module script ontbreekt');
  if (bootstrapMatch && moduleMatch && html.indexOf(bootstrapMatch[0]) > html.indexOf(moduleMatch[0])) {
    fail('index.html: bootstrap moet VÓÓR de module script staan (anders draait de bundle eerst)');
  }
  // Uitvoeringsvolgorde-invariant: parser-blocking classic bootstrap vs.
  // deferred module. async/defer op de bootstrap of async op de module zou
  // de garantie breken dat de bootstrap vóór de bundle draait.
  if (bootstrapMatch && /\b(?:async|defer)\b/.test(bootstrapMatch[0])) {
    fail('index.html: bootstrap-script mag geen async/defer-attribuut hebben — dan is uitvoering-vóór-de-module niet gegarandeerd');
  }
  if (moduleMatch && /\basync\b/.test(moduleMatch[0])) {
    fail('index.html: module script mag geen async-attribuut hebben — dan kan die vóór de bootstrap draaien');
  }
  if (!/viewport-fit=cover/.test(html)) fail('index.html: viewport meta mist viewport-fit=cover (nodig voor env(safe-area-inset-*))');
  if (!/id="loading"/.test(html)) fail('index.html: #loading ontbreekt (bootstrap verbergt deze)');
  if (!/id="unsupported"/.test(html)) fail('index.html: #unsupported ontbreekt (bootstrap toont deze)');
  if (!/<noscript>/.test(html)) fail('index.html: <noscript>-fallback ontbreekt (geen-JS-geval)');

  // Inline scripts: classic → ES5 (draait pre-bundle op elke browser),
  // module → floor-regels. Inline <style> → CSS-regels.
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    if (/type=["']module["']/.test(tag)) checkJsFloor('index.html inline module script', m[1]);
    else checkEs5('index.html inline classic script', m[1]);
  }
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    checkCss('index.html inline <style>', m[1]);
  }

  const main = read('src/main.js');
  if (!/__PIP_UNSUPPORTED__/.test(main)) fail('src/main.js: __PIP_UNSUPPORTED__ boot-guard ontbreekt');

  const vite = read('vite.config.js');
  const targetMatch = vite.match(/target:\s*\[([^\]]+)\]/);
  const targets = targetMatch ? [...targetMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]) : [];
  if (!targets.includes('safari15')) fail("vite.config.js: build.target moet 'safari15' bevatten (floor Safari/iOS 15)");
  const esTarget = targets.find((t) => /^es/.test(t));
  if (!esTarget || !/^(es2015|es2016|es2017|es2018|es2019|es2020|es2021)$/.test(esTarget)) {
    fail(`vite.config.js: build.target ES-versie '${esTarget}' moet ≤ es2021 zijn (static blocks/fields = Safari 16.4)`);
  }

}

// --- 5. Bundle-checks ----------------------------------------------------------

const FUNCTION_TYPES = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

function findTopLevelAwait(ast) {
  let found = null;
  (function walkNode(node, depth) {
    if (!node || typeof node.type !== 'string' || found) return;
    if (FUNCTION_TYPES.has(node.type)) depth += 1;
    if (node.type === 'AwaitExpression' && depth === 0) { found = node; return; }
    if (node.type === 'ForOfStatement' && node.await && depth === 0) { found = node; return; }
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) { walkNode(child, depth); if (found) return; }
      } else if (value && typeof value.type === 'string') {
        walkNode(value, depth);
        if (found) return;
      }
    }
  })(ast, 0);
  return found;
}

function checkBundle() {
  if (!existsSync(distDir)) {
    warn(`dist-directory niet gevonden (${distDir}) — bundle-checks overgeslagen. Draai eerst npm run build (of geef een dist-pad als argument) voor volledige dekking.`);
    return;
  }
  const jsFiles = [];
  const cssFiles = [];
  (function walkDist(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walkDist(p);
      else if (entry.name.endsWith('.js')) jsFiles.push(p);
      else if (entry.name.endsWith('.css')) cssFiles.push(p);
    }
  })(distDir);

  for (const f of jsFiles) {
    const rel = relative(root, f).split('\\').join('/');
    const src = readFileSync(f, 'utf8');
    const isModule = rel.includes('/assets/');
    if (acorn) {
      let ast = null;
      try {
        ast = acorn.parse(src, { ecmaVersion: 2021, sourceType: isModule ? 'module' : 'script' });
      } catch (e) {
        fail(`bundle ${rel}: parse op ecmaVersion 2021 mislukt (post-ES2021-syntax zoals static blocks? floor Safari 15): ${e.message}`);
      }
      if (ast && isModule && findTopLevelAwait(ast)) {
        fail(`bundle ${rel}: top-level await op module-niveau — Safari-ondersteuning is daarvoor deels/buggy; boven de floor`);
      }
    } else {
      warn('acorn niet beschikbaar — bundle-syntaxcheck beperkt tot regexes');
    }
    checkJsFloor(`bundle ${rel}`, src, true); // raw: minified code, comment-strip zou regex-literals korrumperen
  }
  for (const f of cssFiles) {
    checkCss(`bundle ${relative(root, f).split('\\').join('/')}`, readFileSync(f, 'utf8'));
  }

  const distIndex = join(distDir, 'index.html');
  if (!existsSync(distIndex)) fail(`bundle: ${distDir}/index.html ontbreekt`);
  else {
    const html = readFileSync(distIndex, 'utf8');
    if (!/unsupported\.js/.test(html)) fail('bundle index.html: verwijst niet naar unsupported.js (fallback ontbreekt in de build)');
    if (!/type="module"/.test(html)) fail('bundle index.html: module script ontbreekt');
    // Uitvoeringsvolgorde in het bouwartefact. Vite hijst de module-tag naar
    // <head>, dus tag-volgorde is hier bewust NIET bootstrap-eerst; de
    // garantie komt uit script-semantiek: de classic bootstrap moet parser-
    // blocking zijn (geen async/defer) en de module deferred (geen async).
    // Empirisch geverifieerd in Chromium op een immutable productiesnapshot
    // (geforceerd ontbrekende WebGL2 → flag vóór module-guard, boot overgeslagen);
    // zie docs/research/compatibility-audit.md §11.
    const distBoot = html.match(/<script[^>]*src=["'][^"']*unsupported\.js["'][^>]*>/);
    const distMod = html.match(/<script[^>]*type=["']module["'][^>]*>/);
    if (!distBoot) fail('bundle index.html: bootstrap-scripttag ontbreekt');
    else if (/\b(?:async|defer)\b/.test(distBoot[0])) {
      fail(`bundle index.html: bootstrap-tag "${distBoot[0]}" heeft async/defer — bootstrap-vóór-module is niet meer gegarandeerd`);
    }
    if (!distMod) fail('bundle index.html: module-scripttag ontbreekt');
    else if (/\basync\b/.test(distMod[0])) {
      fail(`bundle index.html: module-tag "${distMod[0]}" heeft async — kan vóór de bootstrap draaien`);
    }
  }
  const resolvedDist = resolve(distDir);
  const checkDistAsset = (label, rawPath) => {
    let cleanPath = String(rawPath || '').split(/[?#]/)[0];
    try { cleanPath = decodeURIComponent(cleanPath); } catch { /* keep raw path if not URI-encoded */ }
    cleanPath = cleanPath.replace(/^(?:\.\/|\/)+/, '');
    if (!cleanPath) {
      fail(`${label}: ongeldig leeg asset-pad (${rawPath})`);
      return;
    }
    const assetPath = resolve(resolvedDist, cleanPath);
    const rel = relative(resolvedDist, assetPath);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      fail(`${label}: pad buiten dist-directory (${rawPath})`);
      return;
    }
    if (!existsSync(assetPath)) {
      fail(`${label}: bestand ontbreekt in dist (${rawPath})`);
      return;
    }
    const stat = statSync(assetPath);
    if (!stat.isFile() || stat.size <= 0) {
      fail(`${label}: bestand in dist is leeg of geen regulier bestand (${rawPath})`);
    }
  };

  const boot = join(distDir, 'unsupported.js');
  if (!existsSync(boot)) fail('bundle: unsupported.js ontbreekt in de build-output (wordt public/ gekopieerd?)');
  else checkEs5('bundle unsupported.js', readFileSync(boot, 'utf8'));

  const swPath = join(distDir, 'sw.js');
  if (!existsSync(swPath)) {
    fail('bundle: sw.js ontbreekt in de build-output');
  } else {
    const swSource = readFileSync(swPath, 'utf8');
    if (!swSource.includes('precacheAndRoute')) {
      fail('bundle sw.js: precacheAndRoute ontbreekt (geen geldige Workbox service worker)');
    }
    if (swSource.includes('src/game/')) {
      fail('bundle sw.js: bevat legacy src/game/-paden');
    }
    const rawEntries = parseWorkboxManifest(swSource, 'https://pips.local/');
    if (rawEntries.length === 0) {
      fail('bundle sw.js: Workbox precache-manifest is leeg');
    } else {
      const duplicates = findDuplicateWorkboxEntries(rawEntries);
      if (duplicates.length > 0) {
        const summary = duplicates.map((d) => `${d.path} (rev=${d.revision}, ${d.count}x)`).join(', ');
        fail(`bundle sw.js: dubbele Workbox precache-entries: ${summary}`);
      }
      for (const entry of uniqueWorkboxEntries(rawEntries)) {
        checkDistAsset('bundle sw.js precache', entry.path);
      }
    }
  }

  const manifest = join(distDir, 'manifest.webmanifest');
  if (!existsSync(manifest)) fail('bundle: manifest.webmanifest ontbreekt');
  else {
    try {
      const parsed = JSON.parse(readFileSync(manifest, 'utf8'));
      if (!Array.isArray(parsed.icons) || parsed.icons.length === 0) {
        fail('bundle manifest.webmanifest: bevat geen icons');
      } else {
        for (const icon of parsed.icons) {
          if (!icon || typeof icon.src !== 'string' || !icon.src.trim()) {
            fail('bundle manifest.webmanifest: icon mist een geldige src');
          } else {
            checkDistAsset('bundle manifest.webmanifest icon', icon.src);
          }
        }
      }
    } catch (e) {
      fail(`bundle manifest.webmanifest: ongeldige JSON: ${e.message}`);
    }
  }
}

// --- Run -----------------------------------------------------------------------

const srcJs = walk('src');
for (const f of srcJs) checkJsFloor(f, read(f));
for (const f of ['sw.js', 'vite.config.js']) checkJsFloor(f, read(f));
checkEs5('public/unsupported.js', read('public/unsupported.js'));
checkCss('src/styles.css', read('src/styles.css'));
checkHtmlAndConfig();
checkBundle();

if (warnings.length) {
  console.log('WAARSCHUWINGEN:');
  for (const w of warnings) console.log('  ' + w);
}
if (failures.length) {
  console.log('COMPAT LINT FAILURES (floor: Safari/iOS 15, Chrome/Edge 111, Firefox 114):');
  for (const f of failures) console.log('  ' + f);
  process.exit(1);
}
console.log(`COMPAT LINT OK — floor Safari/iOS 15 / Chrome-Edge 111 / Firefox 114; ` +
  `${srcJs.length + 2} src/js-bestanden recursief, src/styles.css + inline styles, index.html-structuur, ` +
  `bootstrap ES5${acorn ? ' (acorn ecmaVersion 5)' : ' (regex-denylist, acorn ontbreekt)'}` +
  `${existsSync(distDir) ? `, bundle-checks op ${distDir}${acorn ? ' (acorn ecmaVersion 2021)' : ''}` : ''}`);
