/**
 * @file Pip as a strip of pictures, for beside the line of text while a battle runs. The pictures are the
 * 3D fox, drawn ahead by `npm run pip`; here they only slide past a window, by transforms, which the
 * browser does without the page and without the graphics chip that draws the island.
 *
 * Every strip begins and ends with him sitting, so any can follow any other.
 */

import { STRIPS } from './pictures/strips.js';

const percent = (value) => `${(value * 100).toFixed(3)}%`;

function el(className, tag = 'span') {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

/**
 * @param {Element} host the place, with his picture in it: that shows the mood when motion is calm
 * @param {(name: string) => string} picture
 */
export function createStrip(host, picture) {
  const still = host.querySelector('img');
  /** What he does when nothing happens. */
  let resting = 'idle';
  let now = '';
  /** @type {Animation[]} */
  let moves = [];
  /** @type {Record<string, { node: Element, along: Element, image: HTMLImageElement, ready: boolean }>} */
  const made = {};

  function make(name) {
    if (made[name]) return made[name];
    const { columns, rows, x, y, wide, tall } = STRIPS[name];
    const node = el('pip-strip');
    const along = el('pip-strip-along');
    const image = /** @type {HTMLImageElement} */ (el('', 'img'));
    Object.assign(node.style, { left: percent(x), top: percent(y), width: percent(wide), height: percent(tall) });
    Object.assign(along.style, { width: percent(columns), height: percent(rows) });
    image.alt = '';
    image.src = picture(`strip-${name}`);
    along.append(image);
    node.append(along);
    const strip = { node, along, image, ready: false };
    made[name] = strip;
    // Taken out of its file before it is shown, or he would be gone for a moment.
    Promise.resolve(image.decode?.()).then(() => {
      strip.ready = true;
      if (now === name) play(name);
    }, () => { delete made[name]; });
    return strip;
  }

  function play(name) {
    now = name;
    still.src = picture(name === 'talk' ? 'idle' : name);
    const strip = make(name);
    if (!strip.ready || !strip.node.animate) return;
    for (const move of moves) move.cancel();
    for (const other of host.querySelectorAll('.pip-strip')) if (other !== strip.node) other.remove();
    if (!strip.node.isConnected) host.append(strip.node);
    host.classList.add('has-strip');
    const { columns, rows, fps } = STRIPS[name];
    const row = (columns / fps) * 1000;
    const times = name === resting ? Infinity : 1;
    moves = [
      strip.along.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }], { duration: row, iterations: rows * times, easing: `steps(${columns})` }),
      strip.image.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }], { duration: row * rows, iterations: times, easing: `steps(${rows})` }),
    ];
    moves[1].onfinish = () => play(resting);
  }

  return {
    get now() { return now; },
    rest(mood) {
      const before = resting;
      resting = mood;
      // The others are fetched and unpacked once he is on the screen, not when they are needed.
      for (const name of Object.keys(STRIPS)) make(name);
      if (!now || now === before) { if (now !== mood) play(mood); }
    },
    once(mood) {
      // The same thing again while he is at it: let him finish, or he jumps back to the start in mid-air.
      if (now !== mood) play(mood);
    },
    talk() { if (now === 'idle') play('talk'); },
  };
}
