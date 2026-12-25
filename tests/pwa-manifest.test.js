import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LAUNCH_ACTIONS,
  parseLaunchAction,
  stripActionParam,
  clearLaunchAction,
  routeLaunchAction,
  initLaunchRouting,
} from '../src/platform/launch-routing.js';
import {
  parseWorkboxManifest,
  findDuplicateWorkboxEntries,
} from './helpers/pwa-offline-smoke.mjs';

const rootUrl = new URL('..', import.meta.url);
const rootDir = fileURLToPath(rootUrl);

function pngDimensions(filePath) {
  const buf = readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${filePath} must be a PNG`);
  return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
}

// --- launch-routing unit tests ------------------------------------------------

test('parseLaunchAction accepts play and map from search strings or full URLs', () => {
  assert.deepEqual(LAUNCH_ACTIONS, ['play', 'map']);
  assert.equal(parseLaunchAction('?action=play'), 'play');
  assert.equal(parseLaunchAction('?action=map'), 'map');
  assert.equal(parseLaunchAction('?pip-proof=1&action=play'), 'play');
  assert.equal(parseLaunchAction('https://taurgis.github.io/pips-pocket-forts/?action=map#top'), 'map');
  assert.equal(parseLaunchAction('?action=unknown'), null);
  assert.equal(parseLaunchAction('?action=PLAY'), null);
  assert.equal(parseLaunchAction('?pip-proof=1'), null);
  assert.equal(parseLaunchAction(''), null);
  assert.equal(parseLaunchAction(null), null);
});

test('stripActionParam removes only action while preserving pip-proof and hash', () => {
  assert.equal(
    stripActionParam({ pathname: '/pips-pocket-forts/', search: '?action=play', hash: '' }),
    '/pips-pocket-forts/',
  );
  assert.equal(
    stripActionParam({ pathname: '/', search: '?action=play&pip-proof=1', hash: '#island' }),
    '/?pip-proof=1#island',
  );
  assert.equal(
    stripActionParam({ pathname: '/', search: '?pip-proof=1', hash: '' }),
    null,
  );
  assert.equal(stripActionParam({ pathname: '/', search: '', hash: '' }), null);
});

test('clearLaunchAction calls history.replaceState with cleaned relative URL', () => {
  const replaced = [];
  const win = {
    location: { pathname: '/app/', search: '?action=map&pip-proof=1', hash: '#v' },
    history: {
      state: { from: 'boot' },
      replaceState(state, title, url) { replaced.push({ state, title, url }); },
    },
  };
  assert.equal(clearLaunchAction(win), true);
  assert.deepEqual(replaced, [{ state: { from: 'boot' }, title: '', url: '/app/?pip-proof=1#v' }]);
});

test('initLaunchRouting boots directly into play or map, falls back on unknown, and handles launchQueue', () => {
  const makeWin = (search, withQueue = true) => {
    const replaced = [];
    let consumer = null;
    const win = {
      location: {
        href: `https://example.test/pips-pocket-forts/${search}`,
        pathname: '/pips-pocket-forts/',
        search,
        hash: '',
      },
      history: {
        state: null,
        replaceState(_s, _t, url) {
          replaced.push(url);
          const q = url.indexOf('?');
          win.location.search = q >= 0 ? url.slice(q) : '';
        },
      },
    };
    if (withQueue) {
      win.launchQueue = {
        setConsumer(fn) { consumer = fn; },
      };
    }
    return { win, replaced, triggerLaunch: (targetURL) => consumer?.({ targetURL }) };
  };

  // 1. ?action=play routes to onPlay, clears action, deduplicates initial launchQueue delivery,
  //    and routes subsequent focused relaunches.
  {
    const calls = [];
    const { win, replaced, triggerLaunch } = makeWin('?action=play&pip-proof=1');
    const initial = initLaunchRouting(win, {
      onPlay: () => calls.push('play'),
      onMap: () => calls.push('map'),
      onDefault: () => calls.push('default'),
    });
    assert.equal(initial, 'play');
    assert.deepEqual(calls, ['play']);
    assert.deepEqual(replaced, ['/pips-pocket-forts/?pip-proof=1']);
    assert.equal(win.location.search, '?pip-proof=1');

    // Initial launchQueue echo of the same URL is ignored.
    triggerLaunch('https://example.test/pips-pocket-forts/?action=play&pip-proof=1');
    assert.deepEqual(calls, ['play']);

    // Subsequent focused relaunch with map shortcut routes cleanly.
    triggerLaunch('https://example.test/pips-pocket-forts/?action=map');
    assert.deepEqual(calls, ['play', 'map']);

    // Relaunch without action keeps current screen untouched.
    triggerLaunch('https://example.test/pips-pocket-forts/');
    assert.deepEqual(calls, ['play', 'map']);
  }

  // 2. ?action=map routes to onMap and clears action.
  {
    const calls = [];
    const { win, replaced } = makeWin('?action=map', false);
    assert.equal(initLaunchRouting(win, {
      onPlay: () => calls.push('play'),
      onMap: () => calls.push('map'),
      onDefault: () => calls.push('default'),
    }), 'map');
    assert.deepEqual(calls, ['map']);
    assert.deepEqual(replaced, ['/pips-pocket-forts/']);
  }

  // 3. Unknown action falls back to main menu (onDefault).
  {
    const calls = [];
    const { win, replaced } = makeWin('?action=unknown', false);
    assert.equal(initLaunchRouting(win, {
      onPlay: () => calls.push('play'),
      onMap: () => calls.push('map'),
      onDefault: () => calls.push('default'),
    }), null);
    assert.deepEqual(calls, ['default']);
    assert.deepEqual(replaced, []);
  }

  // 4. Direct routeLaunchAction return values.
  {
    let count = 0;
    const handlers = { onPlay: () => { count += 1; }, onMap: () => { count += 10; } };
    assert.equal(routeLaunchAction('play', handlers), true);
    assert.equal(routeLaunchAction('map', handlers), true);
    assert.equal(routeLaunchAction(null, handlers), false);
    assert.equal(count, 11);
  }
});

// --- HTML & production build manifest / precache validation -------------------

test('index.html includes both SVG and 192x192 PNG favicon links', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<link\s+rel="icon"\s+href="\.\/favicon\.svg"\s+type="image\/svg\+xml">/);
  assert.match(html, /<link\s+rel="icon"\s+href="\.\/icons\/icon-192\.png"\s+type="image\/png"\s+sizes="192x192">/);
});

test('production build emits a rich, language-neutral manifest and excludes screenshots from Workbox precache', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'pip-pwa-manifest-'));
  try {
    const viteBin = join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
    execFileSync(process.execPath, [viteBin, 'build', '--outDir', outDir], {
      cwd: rootDir,
      stdio: 'pipe',
    });

    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)">/);
    assert.ok(descMatch, 'index.html must declare a meta description');

    const manifestPath = join(outDir, 'manifest.webmanifest');
    assert.ok(existsSync(manifestPath), 'manifest.webmanifest must be generated');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

    // The app speaks 16 languages and picks one at runtime; the manifest copy
    // is English, the fallback language.
    assert.equal(manifest.lang, 'en');
    assert.equal(manifest.dir, 'ltr');
    assert.equal(manifest.prefer_related_applications, false);
    assert.match(manifest.description, /3D strategy adventure/);
    assert.doesNotMatch(JSON.stringify(manifest.shortcuts), /Speel|Eiland|Kaart/);
    assert.deepEqual(manifest.launch_handler, { client_mode: ['focus-existing', 'auto'] });

    // Standard icons have explicit purpose: 'any'; all icon paths are relative.
    const icon192 = manifest.icons.find((i) => i.src === 'icons/icon-192.png');
    const icon512 = manifest.icons.find((i) => i.src === 'icons/icon-512.png');
    assert.equal(icon192?.purpose, 'any');
    assert.equal(icon512?.purpose, 'any');
    for (const icon of manifest.icons) {
      assert.ok(!icon.src.startsWith('/'), `icon src must be relative: ${icon.src}`);
    }

    // Screenshots: at least one wide and one narrow, exact PNG sizes, relative paths, English labels.
    assert.ok(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 2);
    assert.ok(manifest.screenshots.some((s) => s.form_factor === 'wide'), 'at least one wide screenshot required');
    assert.ok(manifest.screenshots.some((s) => s.form_factor === 'narrow'), 'at least one narrow screenshot required');
    for (const shot of manifest.screenshots) {
      assert.ok(!shot.src.startsWith('/'), `screenshot src must be relative: ${shot.src}`);
      assert.equal(shot.type, 'image/png');
      assert.ok(typeof shot.label === 'string' && shot.label.length > 0);
      const builtFile = join(outDir, shot.src);
      assert.ok(existsSync(builtFile), `built screenshot must exist: ${shot.src}`);
      assert.equal(pngDimensions(builtFile), shot.sizes, `screenshot sizes must match PNG dimensions: ${shot.src}`);
    }

    // Shortcuts: play and map with relative URLs and icons.
    assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 2);
    const playShortcut = manifest.shortcuts.find((s) => s.url === './?action=play');
    const mapShortcut = manifest.shortcuts.find((s) => s.url === './?action=map');
    assert.ok(playShortcut, 'play shortcut (./?action=play) must exist');
    assert.ok(mapShortcut, 'map shortcut (./?action=map) must exist');
    for (const shortcut of [playShortcut, mapShortcut]) {
      assert.ok(typeof shortcut.name === 'string' && shortcut.name.length > 0);
      assert.ok(Array.isArray(shortcut.icons) && shortcut.icons.length > 0);
      for (const icon of shortcut.icons) {
        assert.ok(!icon.src.startsWith('/'), `shortcut icon src must be relative: ${icon.src}`);
        assert.ok(existsSync(join(outDir, icon.src)), `shortcut icon must exist: ${icon.src}`);
      }
    }

    // Service worker precache manifest must exclude screenshots/ and have zero duplicates.
    const swPath = join(outDir, 'sw.js');
    assert.ok(existsSync(swPath), 'sw.js must be generated');
    const swSource = readFileSync(swPath, 'utf8');
    const entries = parseWorkboxManifest(swSource, 'https://example.test/pips-pocket-forts/');
    assert.ok(entries.length > 0, 'Workbox precache manifest should not be empty');
    // Without it the first page asks the network for what it has not loaded yet, a language for one, until it is
    // opened again.
    assert.match(swSource, /\.clientsClaim\(\)/, 'the first worker takes the page that brought it');
    assert.deepEqual(findDuplicateWorkboxEntries(entries), [], 'Workbox precache must have zero duplicate entries');
    const screenshotEntries = entries.filter((e) => e.path.includes('screenshots/'));
    assert.deepEqual(screenshotEntries, [], 'Workbox precache must exclude all screenshots/');
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
