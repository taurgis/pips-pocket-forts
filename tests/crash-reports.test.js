import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { scrubEvent, isGameCrash, sentryOptions, crashReportsAvailable, setCrashReports, watchForCrashes } = await import('../src/platform/crash-reports.js');

test('without a build-time DSN nothing can be turned on or loaded', async () => {
  assert.equal(crashReportsAvailable(), false);
  assert.equal(await setCrashReports(true), false);
  const target = { location: { origin: 'https://x' }, addEventListener() { throw new Error('must not listen'); } };
  assert.doesNotThrow(() => watchForCrashes({ target }));
});

test('events are scrubbed down to the error and its stack', () => {
  const event = scrubEvent({
    message: 'boom',
    user: { ip_address: '{{auto}}', id: 'kid' },
    request: { url: 'https://example.test/?save=abc', headers: { 'User-Agent': 'iPad' } },
    server_name: 'host', breadcrumbs: [{ message: 'clicked' }], extra: { save: 'x' }, tags: { a: 1 },
    contexts: { device: { model: 'iPad' }, os: { name: 'iOS' }, runtime: { name: 'browser' } },
    exception: { values: [{ type: 'Error', stacktrace: { frames: [{ filename: 'https://g.test/assets/a.js?v=1', abs_path: 'https://g.test/assets/a.js#x', vars: { x: 1 } }] } }] },
  });
  for (const key of ['request', 'server_name', 'breadcrumbs', 'extra', 'tags']) assert.equal(key in event, false, key);
  assert.deepEqual(event.user, { ip_address: null }, 'explicit null IP: the server must not infer it from the connection');
  assert.equal(event.sdk.settings.infer_ip, 'never');
  assert.deepEqual(event.contexts, { runtime: { name: 'browser' } });
  const frame = event.exception.values[0].stacktrace.frames[0];
  assert.equal(frame.filename, 'https://g.test/assets/a.js');
  assert.equal(frame.abs_path, 'https://g.test/assets/a.js');
  assert.equal('vars' in frame, false);
});

test('errors only: no PII, tracing, replay, sessions, breadcrumbs or URL/UA context', () => {
  const options = sentryOptions();
  assert.equal(options.sendDefaultPii, false);
  assert.equal('tracesSampleRate' in options, false);
  assert.equal('replaysSessionSampleRate' in options, false);
  assert.equal(options.maxBreadcrumbs, 0);
  assert.equal(options.beforeBreadcrumb(), null);
  const defaults = ['InboundFilters', 'FunctionToString', 'BrowserApiErrors', 'Breadcrumbs', 'GlobalHandlers', 'LinkedErrors', 'Dedupe', 'HttpContext', 'BrowserSession', 'Replay', 'BrowserTracing'].map((name) => ({ name }));
  assert.deepEqual(options.integrations(defaults).map((i) => i.name), ['InboundFilters', 'FunctionToString', 'GlobalHandlers', 'LinkedErrors', 'Dedupe']);
  assert.equal(options.beforeSend({ message: 'x' }), null, 'nothing is sent while switched off');
});

test('only real crashes of our own code invite a grown-up', () => {
  const origin = 'https://taurgis.github.io';
  assert.equal(isGameCrash(new TypeError('x is undefined'), `${origin}/pips-pocket-forts/assets/main.js`, origin), true);
  assert.equal(isGameCrash(new TypeError('x'), 'chrome-extension://abc/content.js', origin), false);
  assert.equal(isGameCrash(new Error('ResizeObserver loop completed with undelivered notifications.'), '', origin), false);
  assert.equal(isGameCrash(Object.assign(new Error('play'), { name: 'NotAllowedError' }), '', origin), false);
  assert.equal(isGameCrash('a string', '', origin), false);
  assert.equal(isGameCrash(undefined, '', origin), false);
});

test('off by default in the save; the switch and prompt are wired behind the grown-ups gate', () => {
  const store = readFileSync(new URL('../src/platform/store.js', import.meta.url), 'utf8');
  assert.match(store, /crashReports: false/);
  assert.match(store, /crashReports: saved\.crashReports === true/);
  const ui = readFileSync(new URL('../src/ui/ui.js', import.meta.url), 'utf8');
  assert.match(ui, /crashReportsAvailable\?\.\(\) \? sw\('crash-switch'/, 'switch only when this build has a DSN');
  assert.match(ui, /document\.body\.dataset\.screen === 'game'/, 'prompt never covers a running match');
  assert.match(ui, /openModal\('gate', \{ next: 'grownups'.*section: 'about'/, 'prompt opens the gate (from a closed modal), then the About section');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /store\.crashReports \|\| store\.crashPromptDismissed/);
  assert.doesNotMatch(main, /@sentry\/browser/, 'the SDK is never in the main bundle');
  assert.match(readFileSync(new URL('../src/platform/crash-reports.js', import.meta.url), 'utf8'), /import\('.\/crash-sdk\.js'\)/, 'loaded lazily');
});
