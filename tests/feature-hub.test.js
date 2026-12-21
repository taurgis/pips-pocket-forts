import test from 'node:test';
import assert from 'node:assert/strict';
import { createFeatureHub, EVENTS } from '../src/ui/features/index.js';
import { registerFeatureMessages, setLocale, t } from '../src/ui/i18n.js';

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

test('features register their own translations in all four languages', () => {
  registerFeatureMessages('demo', { nl: { hi: 'Hallo' }, fr: { hi: 'Salut' }, de: { hi: 'Hallo' }, en: { hi: 'Hi' } });
  setLocale('fr');
  assert.equal(t('features.demo.hi'), 'Salut');
  setLocale('nl');
  assert.throws(() => registerFeatureMessages('bad', { nl: {}, fr: {}, de: {} }), /missing locale "en"/);
});
