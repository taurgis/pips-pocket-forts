import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { pipFaceMarkup } from 'pips-engine/ui/pip-face/pip-face.js';
import { enlivenPips, pipHtml, pipPicture, reactPip, restPip, talkPip } from '../src/ui/pip/pip-figure.js';
import { STRIPS } from '../src/ui/pip/pictures/strips.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const pictures = new URL('../src/ui/pip/pictures/', import.meta.url);
const settle = () => new Promise((done) => { setImmediate(done); });

/** As much of an element as a Pip needs. */
class FakeNode {
  constructor(className = '', places = []) {
    this.className = className;
    this.places = places;
    this.children = [];
    this.style = {};
    this.parent = null;
    /** Every movement he was given. */
    this.moves = [];
  }

  get isConnected() { return this.parent !== null; }

  get classList() {
    return { contains: (name) => this.className.split(' ').includes(name), add: (name) => { this.className += ` ${name}`; } };
  }

  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }

  remove() { this.parent.children = this.parent.children.filter((node) => node !== this); this.parent = null; }

  closest(selector) { return this.places.includes(selector) || this.classList.contains(selector.slice(1)) ? this : null; }

  querySelector(tag) { return this.children.find((node) => node.tag === tag) ?? null; }

  querySelectorAll(selector) { return this.children.filter((node) => node.classList.contains(selector.slice(1))); }

  decode() { return Promise.resolve(); }

  animate(frames, timing) {
    const move = { frames, timing, cancelled: false, cancel() { move.cancelled = true; }, onfinish: null };
    this.moves.push(move);
    return move;
  }
}

/** A page with one Pip on it, in the places named. */
function page(t, { className = 'pip-avatar', places = [], calm = false } = {}) {
  const previous = globalThis.document;
  globalThis.document = /** @type {any} */ ({
    body: { classList: { contains: (name) => calm && name === 'calm-motion' } },
    createElement: (tag) => Object.assign(new FakeNode(), { tag }),
  });
  t.after(() => { globalThis.document = previous; });
  const host = new FakeNode(className, places);
  host.append(Object.assign(new FakeNode(), { tag: 'img', src: 'as in the markup' }));
  enlivenPips({ querySelectorAll: () => [host] });
  return host;
}
const shown = (host) => host.querySelector('img').src.match(/([a-z-]+)\.webp/)?.[1];
const strip = (host) => {
  const [node] = host.querySelectorAll('.pip-strip');
  const image = node?.children[0].children[0];
  return node && { name: image.src.match(/strip-([a-z]+)\.webp/)[1], down: image.moves.at(-1), starts: image.moves.length };
};

test('with calm motion the picture says the mood of the place he is in', (t) => {
  const cases = [['pip-avatar modal-hero', 'wave'], ['pip-avatar modal-hero pip-cheer', 'cheer'], ['pip-avatar modal-hero pip-oops', 'oops'], ['pip-avatar modal-hero pip-tired', 'tired']];
  for (const [className, mood] of cases) assert.equal(shown(page(t, { className, calm: true })), mood);
  assert.equal(shown(page(t, { places: ['.pip-greeting'], calm: true })), 'wave');
  assert.equal(shown(page(t, { places: ['.map-pip'], calm: true })), 'idle');
});

test('otherwise he sits until the living fox takes his place, so that nothing jumps', (t) => {
  assert.equal(shown(page(t, { className: 'pip-avatar modal-hero pip-cheer' })), 'idle');
});

test('calm motion hides the canvas and the strips and shows the picture', () => {
  const css = read('../src/ui/pip/pip.css');
  assert.match(css, /body\.calm-motion \.pip-avatar > img \{ visibility: visible; \}/);
  assert.match(css, /body\.calm-motion \.pip-strip, body\.calm-motion \.pip-avatar > canvas \{ display: none; \}/);
});

test('beside the line of text a reaction passes and he returns to the mood he was asked to keep', async (t) => {
  const host = page(t, { places: ['.coach-card'] });
  restPip(host, 'idle');
  await settle();
  assert.equal(strip(host).name, 'idle');
  assert.equal(strip(host).down.timing.iterations, Infinity);
  reactPip(host, 'cheer');
  await settle();
  restPip(host, 'point'); // a hint that arrives during the cheer waits for it to end
  assert.equal(strip(host).name, 'cheer');
  assert.equal(strip(host).down.timing.iterations, 1);
  strip(host).down.onfinish();
  assert.equal(strip(host).name, 'point');
});

test('a cheer is seen to its end, a second one does not start him over, and talking waits', async (t) => {
  const host = page(t, { places: ['.coach-card'] });
  restPip(host, 'idle');
  await settle();
  reactPip(host, 'cheer');
  await settle();
  reactPip(host, 'cheer');
  talkPip(host);
  assert.deepEqual([strip(host).name, strip(host).starts], ['cheer', 1]);
  strip(host).down.onfinish();
  assert.equal(strip(host).name, 'idle');
  talkPip(host);
  await settle();
  assert.equal(strip(host).name, 'talk');
});

/** The width and height in the head of a WebP file. */
function webpSize(name) {
  const file = readFileSync(new URL(name, pictures));
  const kind = file.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1];
  assert.equal(kind, 'VP8 ', `${name} is a kind of WebP this test does not know`);
  return [file.readUInt16LE(26) & 0x3fff, file.readUInt16LE(28) & 0x3fff];
}

test('every mood has its picture, and every strip is as large as its numbers say', () => {
  for (const mood of ['idle', 'wave', 'cheer', 'oops', 'tired', 'point', 'think']) {
    assert.ok(pipPicture(mood).endsWith(`/pictures/${mood}.webp`));
    const [wide, tall] = webpSize(`${mood}.webp`);
    assert.equal(wide, tall, mood);
  }
  for (const [name, { columns, rows, fps, wide, tall }] of Object.entries(STRIPS)) {
    const [width, height] = webpSize(`strip-${name}.webp`);
    // No side over 4096: an old iPad would make the picture smaller, and he would slide out of his window.
    assert.ok(width <= 4096 && height <= 4096, `${name}: ${width}x${height}`);
    assert.ok(Math.abs(width / columns / (height / rows) - wide / tall) < 0.01, name);
    assert.ok(fps >= 12 && columns * rows >= 24, name);
  }
});

test('the pictures of Pip stay small enough to keep offline', () => {
  const total = readdirSync(pictures).filter((name) => name.endsWith('.webp')).reduce((sum, name) => sum + statSync(new URL(name, pictures)).size, 0);
  assert.ok(total <= 700 * 1024, `${Math.round(total / 1024)} KB`);
});

test('the page shows him before any script runs, and nowhere the flat one', () => {
  const html = read('../index.html');
  assert.equal(/pip-fox/.test(html + pipHtml()), false);
  const places = [...html.matchAll(/<span class="pip-avatar[^"]*"[^>]*><img src="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(places.length, 4);
  for (const src of places) assert.ok(existsSync(new URL(src, new URL('../index.html', import.meta.url))), src);
});

test('the icons show the head that the other Pip games show', () => {
  const head = pipFaceMarkup();
  for (const icon of ['../public/favicon.svg', '../docs/reference/app-icon.svg', '../docs/reference/app-icon-maskable.svg', '../docs/reference/app-icon-apple.svg']) {
    assert.ok(read(icon).replaceAll('>\n<', '><').includes(head), icon);
  }
});
