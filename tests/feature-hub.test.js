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
const { registerFeatureMessages, loadLocale, t } = await import('../src/ui/i18n.js');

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

test('features register their own translations in all four languages', async () => {
  registerFeatureMessages('demo', { nl: { hi: 'Hallo' }, fr: { hi: 'Salut' }, de: { hi: 'Hallo' }, en: { hi: 'Hi' } });
  await loadLocale('fr');
  assert.equal(t('features.demo.hi'), 'Salut');
  await loadLocale('nl');
  assert.throws(() => registerFeatureMessages('bad', { nl: {}, fr: {}, de: {} }), /missing locale "en"/);
});
