// Focused tests voor de compat-fallback (optie B+C, floor Safari/iOS 15 /
// Chrome-Edge 111 / Firefox 114). Zie docs/research/compatibility-audit.md.
//
// De bootstrap (public/unsupported.js) wordt hier met gestubde browser-globals
// uitgevoerd via new Function('window','document','navigator','console', src).
// Let op: de syntax-probes (new Function binnen de bootstrap) draaien in Node
// op een moderne V8 en slagen daarom altijd hier; het echte old-browser-
// syntaxgedrag is alleen op een fysiek oude browser te testen (niet gedaan —
// zie de audit). Wat wél getest wordt: WebGL2/API-probes, DOM-effecten, de
// boot-flag, taalkeuze en de ES5-parseerbaarheid van de bootstrap zelf.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as acorn from 'acorn';

const rootUrl = new URL('..', import.meta.url);
const root = fileURLToPath(rootUrl);
const read = (p) => readFileSync(new URL(p, rootUrl), 'utf8');

const BOOTSTRAP = read('public/unsupported.js');

// --- stub-omgeving ------------------------------------------------------------

function makeElement(tag) {
  return {
    tagName: tag.toUpperCase(),
    children: [],
    id: '',
    className: '',
    textContent: '',
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
    appendChild(child) { this.children.push(child); return child; },
    getElementsByTagName(t) { return this.children.filter((c) => c.tagName === t.toUpperCase()); },
  };
}

function makeDom({ webgl2, modern }) {
  const loading = makeElement('section');
  loading.id = 'loading';
  const unsupported = makeElement('section');
  unsupported.id = 'unsupported';
  unsupported.classList.add('is-hidden');
  const h1 = makeElement('h1');
  const p = makeElement('p');
  unsupported.appendChild(h1);
  unsupported.appendChild(p);
  const byId = { loading, unsupported };
  const document = {
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => {
      const el = makeElement(tag);
      if (tag === 'canvas') {
        el.getContext = (type) => (type === 'webgl2' && webgl2 ? { isWebGL2: true } : null);
      }
      if (tag === 'div' && modern) el.replaceChildren = function () {};
      if (tag === 'script' && modern) el.noModule = true;
      return el;
    },
  };
  return { document, loading, unsupported, h1, p, byId };
}

function makeWindow({ modern }) {
  const win = {
    Promise,
    matchMedia: () => (modern
      ? { addEventListener() {}, addListener() {} }
      : { addListener() {} }),
  };
  if (modern) {
    win.PointerEvent = function () {};
    win.ResizeObserver = function () {};
  }
  return win;
}

function runBootstrap({ webgl2 = true, modern = true, language = 'nl-NL', languages = null } = {}) {
  const dom = makeDom({ webgl2, modern });
  const window = makeWindow({ modern });
  const navigator = { language, languages: languages || [language] };
  const fn = new Function('window', 'document', 'navigator', 'console', BOOTSTRAP);
  fn(window, dom.document, navigator, { warn() {} });
  return { window, dom };
}

// --- tests --------------------------------------------------------------------

test('bootstrap is strikt ES5-parseerbaar (acorn ecmaVersion 5)', () => {
  assert.doesNotThrow(() => acorn.parse(BOOTSTRAP, { ecmaVersion: 5, sourceType: 'script' }));
});

test('bootstrap bevat NL-default plus FR/DE/EN-meldingen', () => {
  for (const locale of ['nl', 'fr', 'de', 'en']) {
    assert.match(BOOTSTRAP, new RegExp(`\\b${locale}: \\{`), `locale ${locale} ontbreekt`);
  }
  assert.match(BOOTSTRAP, /return MESSAGES\[lang\] \? lang : 'nl';/, 'NL moet de default zijn');
});

test('syntax-probe-strings zijn welgevormd (parsen in een moderne engine)', () => {
  const probes = [...BOOTSTRAP.matchAll(/\['([^']+)',\s*'([^']+)'\]/g)];
  assert.ok(probes.length >= 7, 'minstens 7 syntax-probes verwacht');
  for (const [, name, source] of probes) {
    assert.doesNotThrow(() => new Function(source), `probe '${name}' is niet welgevormd`);
  }
});

test('ondersteunde browser: geen flag, loading blijft staan, unsupported blijft verborgen', () => {
  const { window, dom } = runBootstrap({ webgl2: true, modern: true });
  assert.strictEqual(window.__PIP_UNSUPPORTED__, undefined);
  assert.strictEqual(dom.loading.classList.contains('is-hidden'), false, 'loading mag niet verborgen worden');
  assert.strictEqual(dom.unsupported.classList.contains('is-hidden'), true, 'unsupported moet verborgen blijven');
  assert.strictEqual(dom.h1.textContent, '', 'bootstrap mag de melding niet overschrijven');
});

test('WebGL2 ontbreekt: flag gezet, loading verborgen, unsupported getoond (NL default)', () => {
  const { window, dom } = runBootstrap({ webgl2: false, modern: true, language: 'nl-NL' });
  assert.strictEqual(window.__PIP_UNSUPPORTED__, true, 'boot-flag moet gezet zijn');
  assert.strictEqual(dom.loading.classList.contains('is-hidden'), true, 'loading moet verborgen zijn (geen eindeloze spinner)');
  assert.strictEqual(dom.unsupported.classList.contains('is-hidden'), false, 'unsupported moet zichtbaar zijn');
  assert.strictEqual(dom.h1.textContent, 'Je browser heeft een update nodig');
  assert.match(dom.p.textContent, /WebGL 2/);
  assert.match(dom.p.textContent, /Safari 15\+/);
  const detail = dom.unsupported.children.find((c) => c.id === 'unsupported-detail');
  assert.ok(detail, 'detail-regel moet aangemaakt zijn');
  assert.match(detail.textContent, /WebGL 2 \(15\+\)/, 'detail moet de gefaalde probe noemen');
});

test('oude browser (meerdere API\'s ontbreken): detail noemt alle gefaalde probes', () => {
  const { window, dom } = runBootstrap({ webgl2: false, modern: false });
  assert.strictEqual(window.__PIP_UNSUPPORTED__, true);
  const detail = dom.unsupported.children.find((c) => c.id === 'unsupported-detail');
  assert.ok(detail);
  for (const expected of ['ES modules', 'WebGL 2', 'Pointer Events', 'ResizeObserver', 'Element.replaceChildren', 'MediaQueryList.addEventListener']) {
    assert.match(detail.textContent, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `detail mist '${expected}'`);
  }
});

test('taalkeuze: fr/de/en via navigator.language, NL default bij onbekende taal', () => {
  const cases = [
    ['fr-FR', 'Votre navigateur doit être mis à jour'],
    ['de-DE', 'Dein Browser braucht ein Update'],
    ['en-US', 'Your browser needs an update'],
    ['xx-ZZ', 'Je browser heeft een update nodig'],
  ];
  for (const [language, title] of cases) {
    const { dom } = runBootstrap({ webgl2: false, language });
    assert.strictEqual(dom.h1.textContent, title, `taal ${language}`);
  }
  // languages-array heeft prioriteit boven language
  const { dom } = runBootstrap({ webgl2: false, language: 'en-US', languages: ['de-DE', 'en-US'] });
  assert.strictEqual(dom.h1.textContent, 'Dein Browser braucht ein Update');
});

test('index.html: bootstrap staat VÓÓR de module script, noscript aanwezig', () => {
  const html = read('index.html');
  const bootIdx = html.indexOf('<script src="./unsupported.js">');
  const moduleIdx = html.indexOf('<script type="module"');
  assert.ok(bootIdx !== -1, 'bootstrap-scripttag ontbreekt');
  assert.ok(moduleIdx !== -1, 'module-scripttag ontbreekt');
  assert.ok(bootIdx < moduleIdx, 'bootstrap moet vóór de module script staan');
  assert.match(html, /<noscript>/, 'noscript-fallback ontbreekt');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /id="loading"/);
  assert.match(html, /id="unsupported"/);
});

test('index.html: uitvoeringsvolgorde-invariant — bootstrap zonder async/defer, module zonder async', () => {
  // De garantie dat de bootstrap vóór de bundle draait komt uit script-
  // semantiek (parser-blocking classic vs. deferred module), niet uit
  // tag-positie — Vite hijst de module-tag in builds naar <head>. Deze
  // attributen zouden die garantie breken; de lint handhaaft hetzelfde, ook
  // op de gebouwde bundle. Zie docs/research/compatibility-audit.md §11.
  const html = read('index.html');
  const boot = html.match(/<script[^>]*src=["']\.\/unsupported\.js["'][^>]*>/);
  const mod = html.match(/<script[^>]*type=["']module["'][^>]*>/);
  assert.ok(boot, 'bootstrap-scripttag ontbreekt');
  assert.ok(mod, 'module-scripttag ontbreekt');
  assert.doesNotMatch(boot[0], /\b(?:async|defer)\b/, 'bootstrap mag geen async/defer hebben');
  assert.doesNotMatch(mod[0], /\basync\b/, 'module script mag geen async hebben');
});

test('src/main.js bevat de boot-guard op __PIP_UNSUPPORTED__', () => {
  const main = read('src/main.js');
  assert.match(main, /if \(!window\.__PIP_UNSUPPORTED__\) boot\(\)(?:\.catch\([^)]+\))?;/, 'guard aan de boot()-aanroep ontbreekt');
});

test('src/styles.css bevat fallback-stijlen gescoped op unsupported/noscript', () => {
  const css = read('src/styles.css');
  assert.match(css, /\.unsupported-detail\s*\{/);
  assert.match(css, /\.noscript-note\s*\{/);
});

test('compat-lint slaagt op de bronbestanden (source-only modus)', () => {
  // Niet-bestaand dist-pad → deterministische source-only run zonder bundle-checks.
  const missing = `/tmp/pip-lint-no-dist-${process.pid}`;
  const result = spawnSync(process.execPath, ['tools/compat-lint.mjs', missing], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 0, `lint faalde:\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /COMPAT LINT OK/);
  assert.match(result.stdout, /floor Safari\/iOS 15 /);
});

test('a module bundle that fails to download shows the load error instead of an endless spinner', () => {
  const dom = makeDom({ webgl2: true, modern: true });
  const screen = makeElement('section');
  screen.classList.add('is-hidden');
  screen.setAttribute = function (name, value) { this[name] = value; };
  const title = makeElement('h1');
  const text = makeElement('p');
  const label = makeElement('span');
  const button = makeElement('button');
  button.appendChild(label);
  Object.assign(dom.byId, { 'boot-error': screen, 'boot-error-title': title, 'boot-error-text': text, 'boot-error-reload': button });
  const window = makeWindow({ modern: true });
  let onError = null;
  window.addEventListener = (type, fn, capture) => { if (type === 'error' && capture) onError = fn; };
  new Function('window', 'document', 'navigator', 'console', BOOTSTRAP)(window, dom.document, { language: 'de-DE' }, { warn() {} });

  onError({ target: { tagName: 'IMG' } });
  onError({ target: window });
  assert.ok(screen.classList.contains('is-hidden'), 'other errors are left alone');
  onError({ target: { tagName: 'SCRIPT', type: 'module' } });
  assert.ok(!screen.classList.contains('is-hidden'));
  assert.ok(dom.loading.classList.contains('is-hidden'));
  assert.equal(title.textContent, 'Spiel konnte nicht gestartet werden');
  assert.equal(label.textContent, 'Neu laden');
});

test('the load error screen uses the same words as the locale files, in all languages', async () => {
  const table = new Function(`return (${BOOTSTRAP.match(/var LOAD_ERRORS = (\{[\s\S]*?\n {2}\});/)[1]});`)();
  const { LOCALE_IDS } = await import('pips-engine/i18n/locale-list.js');
  assert.deepEqual(Object.keys(table).sort(), [...LOCALE_IDS].sort());
  for (const id of LOCALE_IDS) {
    const { bootError } = Object.values(await import(`../src/ui/locales/${id}.js`))[0];
    assert.deepEqual(table[id], [bootError.title, bootError.text, bootError.reload], id);
  }
});
