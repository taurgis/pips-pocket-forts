/** What no shader may do, because a graphics chip in a child's tablet refuses it; and what is said when one is refused. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { watchShaders } from '../src/render/watch-shaders.js';

/** `vec4[4](…)`: the compiler of Mali chips refuses it ("no default precision"), and then nothing of it is drawn. */
const ARRAY_CONSTRUCTOR = /\b(?:float|int|uint|bool|[iub]?vec[234]|mat[234](?:x[234])?)\s*\[(?:\d*|\$\{[^}]*\})\]\s*\(/;
const src = new URL('../src/', import.meta.url);

test('no shader builds an array with a constructor', () => {
  const found = readdirSync(src, { recursive: true })
    .filter((file) => file.endsWith('.js') && ARRAY_CONSTRUCTOR.test(readFileSync(new URL(file, src), 'utf8')));
  assert.deepEqual(found, [], 'declare the array and set each element instead');
});

test('the first refused shader is told with the chip, the next ones are not', (t) => {
  t.mock.method(console, 'error', () => {});
  const renderer = { debug: {} };
  const canvas = new EventTarget();
  const told = [];
  canvas.addEventListener('paintfailed', (event) => told.push(event.detail));
  watchShaders(renderer, canvas);
  const gl = {
    getShaderInfoLog: (shader) => shader,
    getProgramInfoLog: () => '',
    getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }),
    getParameter: () => 'Mali-G52',
  };
  renderer.debug.onShaderError(gl, {}, '', 'ERROR: S0032:\nno default precision');
  renderer.debug.onShaderError(gl, {}, '', 'another');
  assert.deepEqual(told, ['ERROR: S0032: no default precision · Mali-G52']);
});
