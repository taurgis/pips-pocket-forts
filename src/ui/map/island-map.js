/**
 * @file The island map: one journey over the lands of the ten chapters, the first
 * at the bottom, with a bridge from island to island. Every ten levels have an
 * island of their own, one of those ten as it is in the game. A tap on it shows
 * its ten levels, each with a drawing of its island.
 *
 * The bridge is there as far as Pip has come. Further on lie dots, and the islands
 * there are under a cloud. The pictures are made by `npm run map` of pips-engine
 * from tools/map-scenes.js.
 */

import { CHAPTER_COUNT, CHAPTER_SIZE, chapterOf, getLevel, LEVEL_COUNT } from '../../levels/catalog.js';
import { focusScreen } from '../focus-manager.js';
import { levelName, t } from '../i18n.js';
import { enlivenPips } from '../pip-figure.js';
import { islandSketch } from './island-sketch.js';
import { ISLANDS, LANDS } from './lands.js';

/** Levels of one stop. */
export const PART_SIZE = 10;
const PARTS_PER_CHAPTER = CHAPTER_SIZE / PART_SIZE;

/** Where a stop stands, in % from the left: now on this side, now on that. */
const across = (part) => (part % 2 ? 30 : 70);
const partOf = (id) => Math.ceil(id / PART_SIZE);
const range = (part) => `${(part - 1) * PART_SIZE + 1}–${part * PART_SIZE}`;

const icon = (name, extra = '') => `<svg class="icon ${extra}" aria-hidden="true"><use href="#icon-${name}"/></svg>`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** From one stop to the next, or up to the first. Built: planks; not yet: dots. */
function bridge(from, to, built, kind) {
  const d = `M${from} 100C${from} 45 ${to} 55 ${to} 0`;
  const lines = built ? ['edge', 'rope', 'planks'] : ['dots-edge', 'dots'];
  const holder = el('span', `map-bridge map-bridge--${kind}`);
  holder.setAttribute('aria-hidden', 'true');
  holder.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${lines.map((line) => `<path class="map-${line}" vector-effect="non-scaling-stroke" d="${d}"/>`).join('')}</svg>`;
  return holder;
}

/**
 * @param {object} deps
 * @param {HTMLElement} deps.field what scrolls
 * @param {HTMLElement} [deps.title] the heading of the screen
 * @param {{ unlocked: number, beaten: number[], stars: Record<string, number> }} deps.store
 * @param {(index: number) => void} deps.onLevel
 * @param {(close: () => void) => (() => void)} [deps.onPart] a part opens: closes with the device's back button too
 * @param {() => ScrollBehavior} [deps.behavior]
 */
export function createIslandMap({ field, title, store, onLevel, onPart = () => () => {}, behavior = () => 'auto' }) {
  /** The ten levels that are shown, or 0: the journey. */
  let open = 0;
  let leavePart = null;

  const starsOf = (id) => Math.max(0, Math.min(3, Number(store.stars[id]) || 0));
  const levelNow = () => Math.min(store.unlocked, LEVEL_COUNT);

  const isle = (part) => el('span', `map-isle walk-is--island-${ISLANDS[part - 1]}`);

  function stop(part) {
    const ids = Array.from({ length: PART_SIZE }, (_, i) => (part - 1) * PART_SIZE + i + 1);
    const done = ids.every((id) => store.beaten.includes(id));
    const here = part === partOf(levelNow());
    const stars = ids.reduce((sum, id) => sum + starsOf(id), 0);
    const button = el('button', `map-stop${done ? ' is-done' : ''}${here ? ' is-here' : ''}`);
    button.type = 'button';
    button.append(isle(part));
    const sign = el('span', 'map-sign');
    const numbers = el('span', 'map-range', range(part));
    numbers.setAttribute('dir', 'ltr');
    sign.append(numbers);
    if (stars) {
      const row = el('span', 'map-stars');
      row.innerHTML = `${icon('star')}<span>${stars}</span>`;
      sign.append(row);
    }
    if (done) sign.insertAdjacentHTML('beforeend', icon('check', 'map-check'));
    // After what is on screen, so that the name still starts with that (WCAG 2.5.3).
    sign.append(el('span', 'sr-only', [
      '', t(`chapters.${chapterOf(ids[0])}`),
      ...(stars ? [t('select.stars', { count: stars })] : []),
      ...(done ? [t('select.completed')] : []),
      ...(here ? [t('select.current')] : []),
    ].join(' — ')));
    button.append(sign);
    button.addEventListener('click', () => showPart(part));
    return button;
  }

  function row(part, reached) {
    const node = el('div', 'map-row');
    const left = `${across(part)}%`;
    if (part === 1) node.append(bridge(50, across(1), true, 'first'));
    if (part < ISLANDS.length) node.append(bridge(across(part), across(part + 1), part < reached, part % PARTS_PER_CHAPTER ? 'near' : 'far'));
    if (part <= reached) node.append(stop(part));
    else {
      const ahead = el('span', 'map-ahead');
      ahead.setAttribute('aria-hidden', 'true');
      ahead.append(isle(part));
      node.append(ahead);
    }
    node.children[node.children.length - 1].style.left = left;
    if (part === reached) {
      const pip = el('span', `map-pip map-pip--${across(part) < 50 ? 'right' : 'left'}`);
      pip.style.left = left;
      pip.setAttribute('aria-hidden', 'true');
      pip.innerHTML = '<svg class="pip-avatar"><use href="#pip-fox"/></svg>';
      node.append(pip);
    }
    return node;
  }

  function journey() {
    const reached = partOf(levelNow());
    const way = el('div', 'map-way');
    for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter += 1) {
      const name = t(`chapters.${chapter}`);
      const first = (chapter - 1) * PARTS_PER_CHAPTER + 1;
      const node = el('section', `map-chapter walk-at--${LANDS[chapter - 1]}`);
      node.style.setProperty?.('--under', String(CHAPTER_COUNT - chapter));
      const gate = el('div', 'map-gate');
      // The names of the lands to come are for later: nothing says what is still missing.
      if (first <= reached) gate.append(el('h3', 'map-name', name));
      node.append(gate);
      for (let part = first; part < first + PARTS_PER_CHAPTER; part += 1) node.append(row(part, reached));
      way.append(node);
    }
    return way;
  }

  function levelButton(level) {
    const index = level.id - 1;
    const locked = level.id > store.unlocked;
    const done = store.beaten.includes(level.id);
    const current = level.id === levelNow();
    const count = starsOf(level.id);
    const button = el('button', `level-button${locked ? ' locked' : ''}${done ? ' done' : ''}${current ? ' current' : ''}`);
    button.type = 'button';
    button.disabled = locked;
    if (current) button.append(el('span', 'current-badge', t('select.current')));
    const picture = el('span', 'level-picture');
    picture.innerHTML = islandSketch(level, { done });
    if (locked) picture.insertAdjacentHTML('beforeend', icon('lock', 'lock-icon'));
    button.append(picture, el('span', 'level-index', locked ? '' : String(level.id).padStart(2, '0')), el('span', 'level-name', levelName(level.id)));
    const stars = el('span', 'level-stars');
    stars.innerHTML = [1, 2, 3].map((value) => icon('star', value <= count ? 'earned' : '')).join('');
    button.append(stars, el('span', 'sr-only', locked
      ? `${level.id} — ${t('select.locked', { number: index })}`
      : `${done ? ` — ${t('select.completed')}` : ''} — ${t('select.stars', { count })}`));
    if (!locked) button.addEventListener('click', () => onLevel(index));
    return button;
  }

  function levels(part) {
    const first = (part - 1) * PART_SIZE + 1;
    const node = el('div', `map-part walk-at--${LANDS[chapterOf(first) - 1]}`);
    const grid = el('div', 'level-grid');
    for (let id = first; id < first + PART_SIZE; id += 1) grid.append(levelButton(getLevel(id)));
    node.append(el('p', 'map-part-range', t('select.chapterRange', { first, last: first + PART_SIZE - 1 })), grid);
    return node;
  }

  /** Draw what is open, again after a change of language. */
  function render() {
    if (title) title.textContent = open ? t(`chapters.${chapterOf(open * PART_SIZE)}`) : t('select.title');
    field.replaceChildren(open ? levels(open) : journey());
    if (!open) enlivenPips(field);
  }

  function look(selector, block) {
    const node = field.querySelector(selector);
    node?.scrollIntoView?.({ behavior: behavior(), block, inline: 'nearest' });
    return node;
  }

  function showPart(part) {
    open = part;
    render();
    field.scrollTop = 0;
    leavePart = onPart(() => {
      leavePart = null;
      back();
    });
    focusScreen(title, { preventScroll: true });
    look('.level-button.current', 'nearest');
  }

  /** From the ten levels to the journey. @returns {boolean} whether it was needed */
  function back() {
    if (!open) return false;
    const left = open;
    leavePart?.();
    leavePart = null;
    open = 0;
    render();
    const button = field.querySelectorAll('.map-stop')[left - 1];
    button?.scrollIntoView?.({ behavior: 'auto', block: 'center' });
    focusScreen(button, { preventScroll: true });
    return true;
  }

  return {
    /** The journey, with the island where the child is in the middle. */
    show() {
      open = 0;
      leavePart = null;
      render();
      field.querySelector('.map-stop.is-here')?.scrollIntoView?.({ behavior: 'auto', block: 'center' });
    },
    render,
    back,
  };
}
