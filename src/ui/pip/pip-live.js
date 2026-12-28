/**
 * @file The living Pip of the screens. There is one, on one small canvas with a graphics context of its
 * own; he goes to whichever place shows him and stops when none does. He is only asked for where the
 * battle stands still, so the island and he never share a picture on a small tablet or a phone.
 */

import { createPipScene, ROOM } from './pip-scene.js';

/** The pose of each mood, and after how many seconds he does it again. */
const DOES = {
  wave: { pose: 'wave', every: 12 },
  cheer: { pose: 'cheer' },
  oops: { pose: 'oops' },
  tired: { pose: 'tired' },
  think: { pose: 'think' },
  idle: { pose: null },
};
/** He sits for a moment first, so that the child sees the movement begin. */
const FIRST = 0.35;
/** The most pixels of one side: sharper than this nobody sees at this size. */
const MOST = 400;

/** @param {{ onLost: () => void }} options */
export async function createLivePip({ onLost }) {
  const canvas = document.createElement('canvas');
  let host = null;
  let does = DOES.idle;
  let wait = 0;
  let frame = 0;
  let last = 0;
  let gone = false;

  function lost() {
    if (gone) return;
    gone = true;
    leave();
    canvas.remove();
    scene.close();
    onLost();
  }
  const scene = createPipScene(canvas, { onLost: () => setTimeout(lost) });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost();
  });
  const { pip } = scene;
  await scene.ready();

  function step(now) {
    frame = requestAnimationFrame(step);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    wait -= dt;
    if (wait <= 0) {
      pip.setPose(does.pose);
      wait = does.every ?? Infinity;
    }
    pip.update(dt);
    scene.draw();
  }

  /** @param {Element} place @param {string} mood */
  function enter(place, mood) {
    if (gone || place === host) return;
    leave();
    host = place;
    does = DOES[mood] ?? DOES.idle;
    wait = FIRST;
    // Out of what he did in the last place, back to how the picture shows him.
    pip.setCalm(true);
    pip.setPose(null);
    pip.setCalm(false);
    scene.resize(Math.min(MOST, Math.round(host.clientWidth * ROOM * window.devicePixelRatio)));
    scene.draw();
    host.append(canvas);
    host.classList.add('has-live');
    last = performance.now();
    frame = requestAnimationFrame(step);
  }

  function leave() {
    cancelAnimationFrame(frame);
    host?.classList.remove('has-live');
    host = null;
    canvas.remove();
  }

  return { enter, leave };
}
