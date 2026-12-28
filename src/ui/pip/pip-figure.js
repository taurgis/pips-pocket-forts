/**
 * @file Every Pip on the screens: the 3D fox of pips-engine, the same as in the other Pip games. A place
 * holds a picture of him, and what is laid over it depends on the place:
 * - large, where the battle stands still (cards, the island map, the start screen of a wide screen):
 *   the living fox (pip-live.js), one for the whole page, wherever the child looks now;
 * - beside the line of text in a battle: a strip of pictures (strip.js), which costs the island nothing;
 * - small, on a phone on its side, while loading or restoring, and everywhere with calm motion: the
 *   picture alone, in the pose of the mood.
 */

import { createStrip } from './strip.js';

const MOOD_OF = [['pip-cheer', 'cheer'], ['pip-oops', 'oops'], ['pip-tired', 'tired'], ['modal-hero', 'wave'], ['recovery-hero', 'think']];
/** Which of the places in sight gets the living fox: the first that is there. */
const PLACES = ['.modal-hero', '.map-pip', '.pip-greeting'];
/** After so many graphics contexts that were lost or refused, the pictures do. */
const TRIES = 3;

/** @param {string} mood a mood of MOOD_OF, 'idle' or 'point' */
export const pipPicture = (mood) => new URL(`./pictures/${mood}.webp`, import.meta.url).href;

/** Pip for a piece of markup. `enlivenPips` brings him to life. */
export const pipHtml = (className = '') => `<span class="pip-avatar ${className}" aria-hidden="true"><img src="${pipPicture('idle')}" alt="" draggable="false"></span>`;

const isCalm = () => Boolean(globalThis.document?.body?.classList.contains('calm-motion'));
const moodOf = (host) => MOOD_OF.find(([name]) => host.classList.contains(name))?.[1]
  ?? (host.closest('.pip-greeting') ? 'wave' : 'idle');

/** @type {WeakMap<Element, ReturnType<typeof createStrip>>} */
const strips = new WeakMap();
/** The places on the screen now that may have the living fox. @type {Set<Element>} */
const inSight = new Set();
let watcher = null;
let live = null;
let loading = false;
let refused = 0;

/** Without the living fox the picture has to say it: then it shows the mood. */
function showPicture(host) {
  const alone = isCalm() || refused >= TRIES;
  host.querySelector('img').src = pipPicture(alone ? moodOf(host) : 'idle');
}

function lost() {
  live = null;
  refused += 1;
  inSight.forEach(showPicture);
  choose();
}

/** Bring the living fox to where the child looks, or let him rest. */
async function choose() {
  for (const host of inSight) if (!host.isConnected) inSight.delete(host);
  const host = isCalm() ? null : PLACES.map((place) => [...inSight].find((one) => one.closest(place))).find(Boolean);
  if (!host) { live?.leave(); return; }
  if (live) { live.enter(host, moodOf(host)); return; }
  if (loading || refused >= TRIES) return;
  loading = true;
  try {
    const { createLivePip } = await import('./pip-live.js');
    live = await createLivePip({ onLost: lost });
    loading = false;
    choose();
  } catch {
    loading = false;
    lost();
  }
}

function watch(host) {
  if (typeof IntersectionObserver !== 'function') return;
  watcher ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) inSight.add(target);
      else inSight.delete(target);
    }
    choose();
  });
  watcher.observe(host);
}

/** Bring every Pip under `root` to life, each as his place asks. */
export function enlivenPips(root) {
  for (const host of root?.querySelectorAll?.('.pip-avatar') ?? []) {
    if (host.closest('.coach-card')) {
      if (!strips.has(host)) strips.set(host, createStrip(host, pipPicture));
    } else if (PLACES.some((place) => host.closest(place))) {
      showPicture(host);
      watch(host);
    }
  }
}

/** Calm motion was turned on or off. */
export function syncPips() {
  globalThis.document?.querySelectorAll?.('.pip-avatar').forEach((host) => {
    if (PLACES.some((place) => host.closest(place))) showPicture(host);
  });
  choose();
}

/** The mood the Pip beside the line of text stays in, until `reactPip` interrupts it for a moment. */
export function restPip(host, mood) { strips.get(host)?.rest(mood); }

/** A short reaction (cheer, oops), seen to its end, then back to the resting mood. */
export function reactPip(host, mood) { strips.get(host)?.once(mood); }

/** His mouth moves while he says a new line. A hint or a reaction goes first. */
export function talkPip(host) { strips.get(host)?.talk(); }
