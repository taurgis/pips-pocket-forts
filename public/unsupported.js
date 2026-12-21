// SPDX-License-Identifier: MIT
/* Pip's Pocket Forts — classic compatibility bootstrap (ES5 syntax only).
 *
 * Loaded in index.html as a CLASSIC script, immediately before the deferred
 * module bundle, so it runs first on every browser — including browsers that
 * cannot parse the ES2022 module bundle at all. It probes the syntax and APIs
 * the production bundle needs (floor: Safari/iOS 15, Chrome/Edge 111,
 * Firefox 114 — lowered from 16.4 on 2026-12-21 at the user's request; see
 * docs/research/compatibility-audit.md).
 *
 * If any probe fails it:
 *   1. sets window.__PIP_UNSUPPORTED__ = true (src/main.js reads this flag and
 *      skips boot(), so the 3D app never starts on an unsupported browser),
 *   2. hides #loading and shows #unsupported with a localized message
 *      (nl default, plus fr/de/en),
 * so old browsers never hang on the loading spinner.
 *
 * On supported browsers it changes nothing; the module bundle boots normally.
 *
 * Keep this file strictly ES5: tools/compat-lint.mjs parses it with acorn at
 * ecmaVersion 5 and tests/compat-bootstrap.test.js exercises it with stubs.
 * Only reference window, document, navigator and (guarded) window.console.
 */
(function () {
  'use strict';

  var FLOOR = 'Chrome/Edge 111+, Firefox 114+, Safari 15+ (iPhone/iPad: iOS 15+)';

  var MESSAGES = {
    nl: {
      title: 'Je browser heeft een update nodig',
      text: 'Pocket Forts is een 3D-spel en heeft een moderne browser met WebGL 2 nodig. Gebruik ' + FLOOR + '. Op dit apparaat kan de 3D-versie niet starten.',
      detail: 'Ontbrekende ondersteuning'
    },
    fr: {
      title: 'Votre navigateur doit être mis à jour',
      text: 'Pocket Forts est un jeu 3D qui nécessite un navigateur moderne avec WebGL 2. Utilisez ' + FLOOR + '. Sur cet appareil, la version 3D ne peut pas démarrer.',
      detail: 'Support manquant'
    },
    de: {
      title: 'Dein Browser braucht ein Update',
      text: 'Pocket Forts ist ein 3D-Spiel und benötigt einen modernen Browser mit WebGL 2. Nutze ' + FLOOR + '. Auf diesem Gerät kann die 3D-Version nicht starten.',
      detail: 'Fehlende Unterstützung'
    },
    en: {
      title: 'Your browser needs an update',
      text: 'Pocket Forts is a 3D game and needs a modern browser with WebGL 2. Use ' + FLOOR + '. The 3D version cannot start on this device.',
      detail: 'Missing support'
    }
  };

  // Syntax probes: new Function() only parses, so a browser without the
  // feature throws SyntaxError here. The names mention the Safari version
  // that introduced the feature. Static class fields/blocks (16.4) are NOT
  // probed: the build lowers them (build.target safari15), so iOS 15 can run.
  var SYNTAX_PROBES = [
    ['optional chaining (13.1+)', 'var x = a?.b;'],
    ['nullish coalescing (13.1+)', 'var x = a ?? b;'],
    ['logical assignment (14+)', 'var x; x ||= 1;'],
    ['class fields (14.1+)', 'class A { x = 1; }'],
    ['private class fields (14.1+)', 'class A { #x = 1; }'],
    ['private methods (15+)', 'class A { #m() {} }'],
    ['private brand checks (15+)', 'class A { #x; static h(o) { return #x in o; } }']
  ];

  function detectLocale() {
    var lang = 'nl';
    try {
      var list = navigator.languages && navigator.languages.length
        ? navigator.languages
        : [navigator.language || navigator.userLanguage || 'nl'];
      lang = String(list[0] || 'nl').toLowerCase().slice(0, 2);
    } catch (e) {
      lang = 'nl';
    }
    return MESSAGES[lang] ? lang : 'nl';
  }

  function probeSyntax(source) {
    try {
      new Function(source);
      return true;
    } catch (e) {
      return false;
    }
  }

  function collectFailures() {
    var failures = [];
    var i;
    try {
      if (!('noModule' in document.createElement('script'))) failures.push('ES modules (10.1+)');
    } catch (e) { failures.push('ES modules (10.1+)'); }
    for (i = 0; i < SYNTAX_PROBES.length; i++) {
      if (!probeSyntax(SYNTAX_PROBES[i][1])) failures.push(SYNTAX_PROBES[i][0]);
    }
    try {
      var canvas = document.createElement('canvas');
      if (typeof canvas.getContext !== 'function' || !canvas.getContext('webgl2')) failures.push('WebGL 2 (15+)');
    } catch (e) { failures.push('WebGL 2 (15+)'); }
    try {
      if (!('PointerEvent' in window)) failures.push('Pointer Events (13+)');
    } catch (e) { failures.push('Pointer Events (13+)'); }
    try {
      if (!('ResizeObserver' in window)) failures.push('ResizeObserver (13.1+)');
    } catch (e) { failures.push('ResizeObserver (13.1+)'); }
    try {
      if (typeof document.createElement('div').replaceChildren !== 'function') failures.push('Element.replaceChildren (14+)');
    } catch (e) { failures.push('Element.replaceChildren (14+)'); }
    try {
      if (typeof window.matchMedia !== 'function') failures.push('matchMedia');
      else if (typeof window.matchMedia('(min-width: 0px)').addEventListener !== 'function') failures.push('MediaQueryList.addEventListener (14+)');
    } catch (e) { failures.push('MediaQueryList.addEventListener (14+)'); }
    try {
      if (typeof window.Promise !== 'function') failures.push('Promise');
    } catch (e) { failures.push('Promise'); }
    return failures;
  }

  function showUnsupported(failures) {
    // Set the flag FIRST: src/main.js must never boot, even if the DOM
    // update below fails for any reason.
    window.__PIP_UNSUPPORTED__ = true;
    var msg = MESSAGES[detectLocale()];
    try {
      var loading = document.getElementById('loading');
      var unsupported = document.getElementById('unsupported');
      if (loading && loading.classList) loading.classList.add('is-hidden');
      if (unsupported) {
        if (unsupported.classList) unsupported.classList.remove('is-hidden');
        var title = unsupported.getElementsByTagName('h1')[0];
        var text = unsupported.getElementsByTagName('p')[0];
        if (title) title.textContent = msg.title;
        if (text) text.textContent = msg.text;
        var detail = document.getElementById('unsupported-detail');
        if (!detail) {
          detail = document.createElement('p');
          detail.id = 'unsupported-detail';
          detail.className = 'unsupported-detail';
          unsupported.appendChild(detail);
        }
        detail.textContent = msg.detail + ': ' + failures.join(', ');
      }
    } catch (e) {
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('Pocket Forts: unsupported-melding kon niet worden getoond.', e);
      }
    }
  }

  var failures = collectFailures();
  if (failures.length > 0) showUnsupported(failures);
})();
