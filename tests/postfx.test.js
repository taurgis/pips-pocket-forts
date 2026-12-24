import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { PostFX } from '../src/render/PostFX.js';

/** A renderer that only notes what is drawn, and into what. */
function noting() {
  const drawn = [];
  let target = null;
  const renderer = {
    drawn,
    setRenderTarget(next) { target = next; },
    getRenderTarget: () => target,
    getDrawingBufferSize: (size) => size.set(renderer.width, 600),
    getPixelRatio: () => 1,
    getSize: (size) => size.set(renderer.width, 600),
    render(what) { drawn.push({ what, into: target }); },
    copyFramebufferToTexture(picture) { drawn.push({ what: 'copy', picture }); },
    clear() {},
    width: 800,
  };
  return renderer;
}

test('the high tier draws the board to the canvas, so numbers keep their own colours', () => {
  const renderer = noting();
  const scene = new Scene();
  const engine = { renderer, scene, camera: new PerspectiveCamera(), canvas: { parentElement: { clientWidth: 800, clientHeight: 600 } } };
  const effects = new PostFX(engine);
  renderer.drawn.length = 0;
  effects.render(0.016);
  const board = renderer.drawn.find((d) => d.what === scene || d.what.isScene);
  assert.ok(board, 'the board is drawn');
  assert.equal(board.into, null, 'straight to the canvas: tone mapping is each material’s own choice');
  assert.equal(renderer.drawn.at(-1).into, null, 'the graded picture ends on the canvas');
  assert.equal(renderer.drawn.at(-1).what.material.toneMapped, false);
});

test('the copy of the frame follows the canvas and is freed', () => {
  const renderer = noting();
  const engine = { renderer, scene: new Scene(), camera: new PerspectiveCamera(), canvas: { parentElement: { clientWidth: 800, clientHeight: 600 } } };
  const effects = new PostFX(engine);
  const first = effects.picture;
  let freed = 0;
  first.addEventListener('dispose', () => { freed += 1; });
  effects.render();
  assert.equal(effects.picture, first, 'kept while the size stays');
  renderer.width = 640;
  effects.render();
  assert.equal(effects.picture.image.width, 640);
  assert.equal(freed, 1, 'the old one is freed');
  effects.dispose();
  assert.equal(effects.picture, null);
  renderer.drawn.length = 0;
  effects.render();
  assert.equal(renderer.drawn.length, 0, 'nothing is drawn after dispose');
});
