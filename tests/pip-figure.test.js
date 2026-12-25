import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enlivenPips, reactPip, restPip } from '../src/ui/pip-figure.js';
import { PIP_MOTION_CSS as css } from '../src/ui/features/pip-motion-css.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../index.html');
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

test('every part that is moved is in the drawing, and the drawing has no ids to duplicate', () => {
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
  reactPip(svg, 'cheer', 5000);
  restPip(svg, 'point'); // a hint that arrives during the cheer waits for it to end
  assert.equal(svg.getAttribute('data-pip'), 'cheer');
  t.mock.timers.tick(5000);
  assert.equal(svg.getAttribute('data-pip'), 'point');
});

test('a cheer is seen to its end, and a second one does not start him over', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const svg = fakeSvg();
  let starts = 0;
  const set = svg.setAttribute;
  svg.setAttribute = (k, v) => { if (k === 'data-pip' && v === 'cheer') starts += 1; set(k, v); };
  reactPip(svg, 'cheer', 2600);
  t.mock.timers.tick(2600);
  assert.equal(svg.getAttribute('data-pip'), 'cheer'); // the pounce and its bow take longer
  reactPip(svg, 'cheer', 2600);
  assert.equal(starts, 1);
  t.mock.timers.tick(2000);
  assert.equal(svg.getAttribute('data-pip'), 'idle');
});

/** The keyframes of one movement as [percent, declarations]. */
function frames(name) {
  const rule = css.match(new RegExp(`@keyframes ${name} \\{(.*)\\}\\n`))[1];
  return [...rule.matchAll(/([0-9.%, ]+?)\s*\{([^}]*)\}/g)]
    .flatMap(([, stops, body]) => stops.split(',').map((stop) => [Number.parseFloat(stop), body]))
    .sort((a, b) => a[0] - b[0]);
}
const lifted = (name) => frames(name).filter(([, body]) => /translate\(-?[\d.]+px, -[\d.]+px\)/.test(body)).map(([stop]) => stop);

test('no paw waves beside his head, and the two front paws never do the same', () => {
  assert.equal(/pip-arm/.test(css + drawing), false);
  assert.notDeepEqual(frames('pip-reach-l'), frames('pip-reach-r'));
  assert.ok(lifted('pip-reach-l').length > 0 && lifted('pip-reach-r').length > 0);
});

test('a pounce gathers low before it leaves the floor, and goes over a curve', () => {
  const pounce = frames('pip-pounce');
  const height = (body) => Number(body.match(/translate\([^,]+, (-?[\d.]+)px\)/)?.[1] ?? 0);
  const squash = (body) => Number(body.match(/scale\([^,]+, ([\d.]+)\)/)?.[1] ?? 1);
  const takeOff = pounce.findIndex(([, body]) => height(body) < 0);
  assert.ok(pounce.slice(0, takeOff).some(([, body]) => squash(body) < 0.85));
  const top = pounce.reduce((a, b) => (height(b[1]) < height(a[1]) ? b : a));
  assert.ok(pounce.some(([stop, body]) => stop < top[0] && height(body) < 0 && height(body) > height(top[1])));
  assert.ok(pounce.some(([stop, body]) => stop > top[0] && height(body) < 0 && height(body) > height(top[1])));
});
