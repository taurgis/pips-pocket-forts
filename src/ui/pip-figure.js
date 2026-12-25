// Pip's drawing is in index.html as <symbol id="pip-fox">. A <use> copy can only be moved as one piece
// (CSS does not reach inside it, certainly not on Safari 15), so every Pip on the page gets the parts
// themselves. features/pip-motion-css.js moves them; this file only says which mood he is in (data-pip).

import { injectStyle } from './features/inject-style.js';
import { PIP_MOTION_CSS } from './features/pip-motion-css.js';

// A mood that has to be seen to its end: the first pounce with its bow, the paw back down after an oops.
const LEAST_MS = { cheer: 4600, oops: 3400 };

const FIRST_MOOD = [['pip-cheer', 'cheer'], ['pip-oops', 'oops'], ['pip-tired', 'tired'], ['recovery-hero', 'think'], ['modal-hero', 'wave']];
const timers = new WeakMap();

const firstMood = (svg) => FIRST_MOOD.find(([name]) => svg.classList.contains(name))?.[1]
  ?? (svg.parentNode?.classList?.contains('pip-greeting') ? 'wave' : 'idle');

/** Give every `<use href="#pip-fox">` under `root` the parts of the drawing. */
export function enlivenPips(root) {
  const parts = globalThis.document?.getElementById?.('pip-fox')?.children;
  if (!parts?.length) return;
  injectStyle('pip-motion-style', PIP_MOTION_CSS);
  for (const use of root?.querySelectorAll?.('use[href="#pip-fox"]') ?? []) {
    const svg = use.parentNode;
    svg.replaceChildren(...Array.from(parts, (part) => part.cloneNode(true)));
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.classList.add('pip-live');
    svg.setAttribute('data-pip', firstMood(svg));
  }
}

/** Set an attribute so that the animations hanging on it start from the beginning. */
function restart(svg, name, value) {
  svg.removeAttribute(name);
  svg.getBoundingClientRect?.();
  svg.setAttribute(name, value);
}

/** The mood Pip stays in, until `reactPip` interrupts it for a moment. */
export function restPip(svg, mood) {
  if (!svg?.setAttribute) return;
  svg.setAttribute('data-rest', mood);
  if (!timers.has(svg) && svg.getAttribute('data-pip') !== mood) restart(svg, 'data-pip', mood);
}

/** A short reaction (cheer, oops), then back to the resting mood. */
export function reactPip(svg, mood, ms) {
  if (!svg?.setAttribute) return;
  // The same thing again while he is at it: let him finish, or he jumps back to the start in mid-air.
  if (timers.has(svg) && svg.getAttribute('data-pip') === mood) return;
  clearTimeout(timers.get(svg));
  restart(svg, 'data-pip', mood);
  timers.set(svg, setTimeout(() => {
    timers.delete(svg);
    restart(svg, 'data-pip', svg.getAttribute('data-rest') || 'idle');
  }, Math.max(ms, LEAST_MS[mood] ?? 0)));
}

/** His mouth moves while he says a new line. */
export function talkPip(svg) {
  if (svg?.setAttribute) restart(svg, 'data-talk', '');
}
