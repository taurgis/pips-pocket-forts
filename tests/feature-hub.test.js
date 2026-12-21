import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Feature modules import their own .css (bundled by Vite); stub it for node.
register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, context, next) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default "";', shortCircuit: true };
  return next(url, context);
}`));
const { createFeatureHub, EVENTS } = await import('../src/ui/features/index.js');
const { registerFeatureMessages, ensureLocale, setLocale, t } = await import('../src/ui/i18n.js');

globalThis.document ??= { documentElement: { lang: '' }, title: '' };

test('feature hub forwards events and updates, and isolates broken features', () => {
  const seen = [];
  const warn = console.warn;
  console.warn = () => {};
  try {
    const hub = createFeatureHub({}, [
      () => ({ onEvent: (name, payload) => seen.push([name, payload.id]), update: (dt) => seen.push(['update', dt]) }),
      () => { throw new Error('boom'); },
      () => ({ onEvent: () => { throw new Error('event boom'); } }),
    ]);
    assert.equal(hub.size, 2);
    hub.emit('capture', { id: 'a' });
    hub.update(0.5);
    assert.deepEqual(seen, [['capture', 'a'], ['update', 0.5]]);
  } finally {
    console.warn = warn;
  }
  assert.ok(EVENTS.includes('levelStart') && EVENTS.includes('idle'));
});

test('feature hub loads deferred features dynamically, replays active lifecycle, isolates errors, and respects dispose', async () => {
  const seen = [];
  const warn = console.warn;
  console.warn = () => {};
  try {
    const liveGame = { id: 'g1' };
    const hub = createFeatureHub(
      { getGame: () => liveGame },
      [() => ({ onEvent: (name) => seen.push(['eager', name]) })],
      [
        async () => ({
          createFeature: () => ({
            onEvent: (name, payload) => seen.push(['lazy', name, payload.game?.id ?? null]),
            update: (dt) => seen.push(['lazy-update', dt]),
          }),
        }),
        async () => { throw new Error('chunk failed'); },
        async () => ({ createFeature: () => { throw new Error('deferred boom'); } }),
      ],
    );
    assert.equal(hub.size, 1);
    hub.emit('levelStart', { game: liveGame });
    await hub.loadDeferred();
    assert.equal(hub.size, 2);
    hub.update(0.25);
    assert.deepEqual(seen, [
      ['eager', 'levelStart'],
      ['lazy', 'levelStart', 'g1'],
      ['lazy-update', 0.25],
    ]);

    // Disposing before a slow deferred import resolves must not mount the feature.
    let resolveLate;
    const lateHub = createFeatureHub({}, [], [
      () => new Promise((resolve) => { resolveLate = resolve; }),
    ]);
    const loading = lateHub.loadDeferred();
    lateHub.dispose();
    resolveLate({ createFeature: () => ({ onEvent: () => {} }) });
    await loading;
    assert.equal(lateHub.size, 0);
  } finally {
    console.warn = warn;
  }
});

test('features register their own translations in all four languages and survive locale switches', async () => {
  await ensureLocale('en');
  setLocale('en');
  registerFeatureMessages('demo', { nl: { hi: 'Hallo' }, fr: { hi: 'Salut' }, de: { hi: 'Hallo DE' }, en: { hi: 'Hi' } });
  assert.equal(t('features.demo.hi'), 'Hi');
  await ensureLocale('fr');
  setLocale('fr');
  assert.equal(t('features.demo.hi'), 'Salut');
  await ensureLocale('de');
  setLocale('de');
  assert.equal(t('features.demo.hi'), 'Hallo DE');
  setLocale('nl');
  assert.throws(() => registerFeatureMessages('bad', { nl: {}, fr: {}, de: {} }), /missing locale "en"/);
});
