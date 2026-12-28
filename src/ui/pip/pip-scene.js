/**
 * @file Pip as he is in every Pip game: the 3D fox of pips-engine, alone on a small see-through canvas.
 * The live Pip of the screens (pip-live.js) and the pictures of him (tools/pip-pictures.mjs) are both
 * drawn with this, so that one can take the place of the other without a jump.
 */

import { PerspectiveCamera, Scene, ShaderChunk, SRGBColorSpace, WebGLRenderer } from 'three';
import { createPip } from 'pips-engine/fox/Pip.js';
import { addLights } from 'pips-engine/look/lights.js';
import { actorInk, installFreshShade } from 'pips-engine/look/materials.js';
import { FILM, toneCurve } from 'pips-engine/look/tone.js';
import { boardLight } from '../../render/materials.js';

/**
 * The light Pip has in the other games, with its fresher shade. Three.js has one light for a whole page
 * and that is the board's here (render/materials.js), so his goes into his own materials.
 */
const LIGHT = 'lights_physical_pars_fragment';
const pipLight = boardLight.aside(() => {
  installFreshShade();
  return ShaderChunk[LIGHT];
});

function lit(material) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = function onBeforeCompile(shader, renderer) {
    before.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(`#include <${LIGHT}>`, pipLight);
  };
}

/** He stands a little turned, so that his nose and tail show. */
const TURN = -0.3;
/** What the camera looks at, how much of the world is in the box of the page, and from how far up. */
const LOOK = { y: 0.83, tall: 1.82, up: 0.1, lens: 18 };
/** His line: in a dark shade of his own colours, as in the other games, but thicker, because he is drawn so
 *  small here. `uBack` keeps it round him and out of his folds. */
const LINE = { uThickness: 0.038, uOwn: 1, uDark: 0.03, uBack: 0.12 };
/** The canvas is this much larger than his box, all round: room for a leap and his tail. */
export const ROOM = 1.5;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ preset?: 'high'|'balanced'|'saver', seed?: number, keep?: boolean, onLost?: () => void }} [options]
 */
export function createPipScene(canvas, { preset = 'balanced', seed = 7, keep = false, onLost = () => {} } = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: keep });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = toneCurve(FILM);
  renderer.debug.onShaderError = onLost;
  const scene = new Scene();
  addLights(scene);
  const pip = createPip({ preset, seed, steady: true });
  pip.group.rotation.y = TURN;
  scene.add(pip.group);
  pip.group.traverse((node) => {
    for (const material of [node.material ?? []].flat()) {
      if (!material.isMeshStandardMaterial || material.userData.pipLight) continue;
      material.userData.pipLight = true; // his fur is one material for every Pip
      lit(material);
    }
  });
  for (const [name, value] of Object.entries(LINE)) actorInk.uniforms[name].value = value;

  const camera = new PerspectiveCamera(LOOK.lens, 1, 0.1, 100);
  const away = (LOOK.tall * ROOM) / 2 / Math.tan((LOOK.lens * Math.PI) / 360);
  camera.position.set(0, LOOK.y + away * LOOK.up, away);
  camera.lookAt(0, LOOK.y, 0);

  return {
    pip,
    renderer,
    /** @param {number} pixels of one side of the canvas */
    resize(pixels) { renderer.setSize(pixels, pixels, false); },
    draw() { renderer.render(scene, camera); },
    ready: () => (renderer.extensions.has('KHR_parallel_shader_compile')
      ? renderer.compileAsync(scene, camera) : Promise.resolve()),
    close() {
      pip.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
