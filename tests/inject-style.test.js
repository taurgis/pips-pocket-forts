import test from 'node:test';
import assert from 'node:assert/strict';
import { injectStyle } from '../src/ui/features/inject-style.js';
import { createFeature as createReadLine } from '../src/ui/features/read-line.js';

function withMockDocument(fn) {
  const prev = globalThis.document;
  const headChildren = [];
  const byId = new Map();
  globalThis.document = {
    head: {
      appendChild(el) {
        headChildren.push(el);
        if (el.id) byId.set(el.id, el);
        return el;
      },
    },
    getElementById(id) {
      return byId.get(id) ?? null;
    },
    createElement(tag) {
      return { tagName: tag.toUpperCase(), id: '', textContent: '' };
    },
  };
  try {
    fn({ headChildren, byId });
  } finally {
    globalThis.document = prev;
  }
}

test('injectStyle inserts a style element on first call', () => {
  withMockDocument(({ headChildren, byId }) => {
    injectStyle('pip-test-style', '.a { color: red; }');
    assert.equal(headChildren.length, 1);
    assert.equal(headChildren[0].tagName, 'STYLE');
    assert.equal(headChildren[0].id, 'pip-test-style');
    assert.equal(headChildren[0].textContent, '.a { color: red; }');
    assert.strictEqual(byId.get('pip-test-style'), headChildren[0]);
  });
});

test('injectStyle skips duplicate insertion for an existing ID', () => {
  withMockDocument(({ headChildren }) => {
    injectStyle('pip-dup-style', '.first { display: block; }');
    injectStyle('pip-dup-style', '.second { display: none; }');
    assert.equal(headChildren.length, 1);
    assert.equal(headChildren[0].textContent, '.first { display: block; }');
  });
});

test('injectStyle inserts separate style elements for distinct IDs', () => {
  withMockDocument(({ headChildren }) => {
    injectStyle('pip-one-style', '.one { opacity: 1; }');
    injectStyle('pip-two-style', '.two { opacity: 0; }');
    assert.equal(headChildren.length, 2);
    assert.deepEqual(
      headChildren.map((el) => [el.id, el.textContent]),
      [
        ['pip-one-style', '.one { opacity: 1; }'],
        ['pip-two-style', '.two { opacity: 0; }'],
      ],
    );
  });
});

test('read-line feature deduplicates style injection across repeated initializations', () => {
  withMockDocument(({ headChildren, byId }) => {
    const ctx = { layer: { querySelector: () => null }, store: { readAloud: false }, t: (k) => k };
    createReadLine(ctx);
    createReadLine(ctx);
    assert.equal(headChildren.length, 1);
    assert.equal(headChildren[0].id, 'pip-read-line-style');
    assert.ok(byId.get('pip-read-line-style').textContent.includes('.line-read-btn'));
  });
});
