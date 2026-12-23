import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enlivenPips, reactPip, restPip } from '../src/ui/pip-figure.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
const css = read('../src/styles.css');
const start = html.indexOf('<symbol id="pip-fox"');
const drawing = html.slice(start, html.indexOf('</symbol>', start));

function fakeSvg(classes = [], parentClasses = []) {
  const attributes = new Map();
  const list = (names) => ({ contains: (n) => names.includes(n), add: (n) => names.push(n) });
  return {
    classList: list([...classes]),
    parentNode: { classList: list(parentClasses) },
    children: [],
    setAttribute: (k, v) => attributes.set(k, String(v)),
    getAttribute: (k) => attributes.get(k) ?? null,
    removeAttribute: (k) => attributes.delete(k),
    replaceChildren(...parts) { this.children = parts; },
  };
}

test('every part that styles.css moves is in the drawing, and the drawing has no ids to duplicate', () => {
  const styled = new Set([...css.matchAll(/\.pip-live[^{,]*? \.(pip-[a-z-]+)/g)].map((m) => m[1]));
  assert.ok(styled.size > 8);
  for (const part of styled) assert.match(drawing, new RegExp(`class="(?:[^"]* )?${part}(?: [^"]*)?"`), part);
  assert.equal(drawing.slice(drawing.indexOf('>')).includes(' id='), false);
});

test('calm motion stops every Pip animation', () => {
  assert.match(css, /body\.calm-motion \.pip-live, body\.calm-motion \.pip-live \* \{ animation: none !important; \}/);
});

test('each Pip gets the parts and the mood of the place he is in', (t) => {
  const svgs = [fakeSvg(['modal-hero', 'pip-cheer']), fakeSvg(['modal-hero', 'pip-oops']), fakeSvg(['pip-avatar'], ['pip-greeting']), fakeSvg(['pip-avatar', 'small'])];
  const part = { cloneNode: () => ({ part: true }) };
  const previous = globalThis.document;
  globalThis.document = { getElementById: () => ({ children: [part] }) };
  t.after(() => { globalThis.document = previous; });
  enlivenPips({ querySelectorAll: () => svgs.map((svg) => ({ parentNode: svg })) });
  assert.deepEqual(svgs.map((svg) => svg.getAttribute('data-pip')), ['cheer', 'oops', 'wave', 'idle']);
  assert.ok(svgs.every((svg) => svg.children.length === 1));
});

test('a reaction passes and Pip returns to the mood he was asked to keep', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const svg = fakeSvg();
  restPip(svg, 'idle');
  reactPip(svg, 'cheer', 2000);
  restPip(svg, 'point'); // a hint that arrives during the cheer waits for it to end
  assert.equal(svg.getAttribute('data-pip'), 'cheer');
  t.mock.timers.tick(2000);
  assert.equal(svg.getAttribute('data-pip'), 'point');
});
