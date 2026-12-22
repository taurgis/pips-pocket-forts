/**
 * @file Pip's album — tactical stickers.
 *
 * A sticker is a reward for a clever moment in a battle (see
 * `src/core/sticker-feats.js`), never for merely finishing an island. Healthy
 * reward design: each sticker is earned once (a small ×N shows how often),
 * nothing is ever taken away, no randomness, no timers or streaks.
 *
 * - `levelStart`: a tracker starts listening to the battle's events.
 * - `update`: the tracker looks at the board a few times per second; a new
 *   sticker pops up calmly next to the fort where it happened (one at a time,
 *   the rest queue up; fade-only in calm motion). The pop never blocks taps.
 * - `levelEnd`: new stickers of that battle are listed on the result screen;
 *   tapping one opens the album on it.
 * - `menu`: a small album button is injected into the existing menu top bar
 *   (robust if the anchor is missing — the feature then simply has no button).
 * Features never change game rules.
 */
import { registerFeatureMessages } from '../i18n.js';
import { createStickerTracker, recordFeat, FEATS } from '../../core/sticker-feats.js';
import {
  pagesFor, groupOfPage, pageOfFeat, featsOnPage, ownedFeats, stickerFor, stickerSvg, HINT_ICONS,
} from './album-art.js';
import { openFeatureDialog } from './dialog-shell.js';
import { MESSAGES } from './album-text.js';

export { MESSAGES };

registerFeatureMessages('album', MESSAGES);

const POP_SECONDS = 3.2;
/** Most sticker thumbnails the result card shows; the rest become one "+N" button. */
export const RESULT_STICKER_MAX = 3;

/**
 * Split this battle's new stickers into the thumbnails shown on the result card and a "+N" remainder.
 * @param {string[]} ids
 * @param {number} [max]
 * @returns {{ shown: string[], more: number }}
 */
export function capResultStickers(ids, max = RESULT_STICKER_MAX) {
  const shown = ids.slice(0, max);
  return { shown, more: ids.length - shown.length };
}
const BOOK_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="m12 8 .9 1.9 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1L9 10.2l2.1-.3z"/></svg>';
const SPEAKER_ICON = '<svg class="icon" aria-hidden="true"><use href="#icon-read"/></svg>';
const ARROW_ICON = (flip) => `<svg class="icon${flip ? ' pa-flip' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>`;

/** @param {import('./index.js').FeatureContext} ctx */
export function createFeature(ctx) {
  // Styles load lazily (Vite splits them out); plain Node tests have no CSS loader.
  import('./album.css').catch(() => {});
  const text = (key, vars) => ctx.t(`features.album.${key}`, vars);
  const featText = (id) => text(`feats.${id}`);
  const animalName = (id) => text(`species.${stickerFor(id).species}`);
  const total = FEATS.length;
  const pageCount = pagesFor();
  const owned = () => new Set(ownedFeats(ctx.store.stickers));

  let tracker = null;
  let dialog = null;
  let overlay = null;
  let unregisterBack = null;
  let page = 1;
  let selected = '';
  let menuButton = null;
  let fresh = []; // new stickers earned in the current battle
  const queue = [];
  let pop = null;
  let popLeft = 0;
  let popId = '';

  // ----- album dialog ------------------------------------------------------
  /** What the chosen sticker says, or how to earn it: the line the speaker button reads. */
  function detailLine(owns) {
    return owns ? `${animalName(selected)}: ${featText(selected)}` : `${text('howTo')} ${featText(selected)}`;
  }

  function renderDetail(have) {
    const detail = overlay.querySelector('.pa-detail');
    if (!selected) { detail.innerHTML = ''; return; }
    const owns = have.has(selected);
    const count = ctx.store.stickers?.[selected] || 0;
    const sticker = stickerFor(selected);
    const body = owns
      ? `<strong>${animalName(selected)}</strong> ${featText(selected)}<small>${count > 1 ? text('times', { count }) : text('once')}</small>`
      : `<strong>${text('howTo')}</strong> ${featText(selected)}<small class="pa-hint-big" aria-hidden="true">${HINT_ICONS[selected]}</small>`;
    // `.line-read` also hides it on a device without a voice for this language.
    const read = ctx.store.readAloud ? `<button type="button" class="icon-button line-read" aria-label="${ctx.t('menu.read')}">${SPEAKER_ICON}</button>` : '';
    detail.innerHTML = `<div class="pa-detail-art">${stickerSvg(selected, { locked: !owns })}</div><p class="${sticker.isDog && owns ? 'is-dog' : ''}">${body}</p>${read}`;
  }

  function renderPage() {
    const have = owned();
    const ids = featsOnPage(page);
    overlay.querySelector('.pa-count').textContent = text('count', { count: have.size, total });
    overlay.querySelector('.pa-page-title').textContent = text(`pages.${groupOfPage(page)}`);
    overlay.querySelector('.pa-page-no').textContent = text('page', { number: page, total: pageCount });
    overlay.querySelector('.pa-prev').disabled = page <= 1;
    overlay.querySelector('.pa-next').disabled = page >= pageCount;
    overlay.querySelector('.pa-grid').innerHTML = ids.map((id) => {
      const owns = have.has(id);
      const count = ctx.store.stickers?.[id] || 0;
      const label = owns ? `${animalName(id)}: ${featText(id)}` : `${text('howTo')} ${featText(id)}`;
      const tail = owns
        ? (count > 1 ? `<span class="pa-times" aria-hidden="true">★${count}</span>` : '')
        : `<span class="pa-hint" aria-hidden="true">${HINT_ICONS[id]}</span>`;
      return `<button type="button" class="pa-slot${owns ? ' is-owned' : ''}${id === selected ? ' is-selected' : ''}" data-id="${id}" aria-pressed="${id === selected}" aria-label="${label}">${stickerSvg(id, { locked: !owns })}${tail}</button>`;
    }).join('');
    overlay.querySelector('.pa-empty').hidden = have.size > 0;
    renderDetail(have);
  }

  function selectSlot(id) {
    selected = id;
    for (const slot of overlay.querySelectorAll('.pa-slot')) {
      const active = slot.dataset.id === selected;
      slot.classList.toggle('is-selected', active);
      slot.setAttribute('aria-pressed', String(active));
    }
    renderDetail(owned());
  }

  function closeAlbum({ fromBack = false } = {}) {
    if (!dialog) return;
    dialog.close({ fromBack });
  }

  function goto(next) {
    page = Math.min(pageCount, Math.max(1, next));
    selected = '';
    renderPage();
  }

  function onKey(event) {
    if (!overlay) return;
    if (event.key === 'ArrowRight') goto(page + 1);
    else if (event.key === 'ArrowLeft') goto(page - 1);
  }

  function openAlbum(startId = '') {
    if (dialog) return;
    selected = startId || '';
    const have = owned();
    const newest = startId || [...have].pop() || '';
    page = newest ? pageOfFeat(newest) : 1;
    dialog = openFeatureDialog({
      label: text('title'),
      closeLabel: text('close'),
      overlayClass: 'pa-overlay',
      cardClass: 'pa-book',
      calm: ctx.calmMotion(),
      initialFocus: '.modal-close',
      onKeyDown: onKey,
      onClose: ({ fromBack = false } = {}) => {
        dialog = null;
        overlay = null;
        const unreg = unregisterBack;
        unregisterBack = null;
        if (!fromBack) unreg?.();
      },
      contentHtml: `<header class="pa-head">
          <div><h2>${text('title')}</h2><span class="pa-count"></span></div>
        </header>
        <p class="pa-empty" hidden>${text('empty')}</p>
        <div class="pa-pager">
          <button type="button" class="pa-prev pa-nav" aria-label="${text('prev')}">${ARROW_ICON(true)}</button>
          <div class="pa-page-head"><strong class="pa-page-title"></strong><small class="pa-page-no"></small></div>
          <button type="button" class="pa-next pa-nav" aria-label="${text('next')}">${ARROW_ICON(false)}</button>
        </div>
        <div class="pa-grid"></div>
        <div class="pa-detail" aria-live="polite"></div>`,
    });
    overlay = dialog.overlay;
    dialog.card.addEventListener('click', (event) => {
      const target = event.target.closest?.('button');
      if (!target || target.hasAttribute('data-dialog-close')) return;
      if (target.classList.contains('pa-prev')) goto(page - 1);
      else if (target.classList.contains('pa-next')) goto(page + 1);
      else if (target.dataset.id) { selectSlot(target.dataset.id); }
      else if (target.classList.contains('line-read')) ctx.read?.(detailLine(owned().has(selected)));
    });
    unregisterBack = ctx.registerOverlay?.('album', () => closeAlbum({ fromBack: true })) || null;
    renderPage();
    dialog.focusInitial();
  }

  // ----- menu button --------------------------------------------------------
  function refreshMenuButton() {
    if (menuButton) {
      menuButton.setAttribute('aria-label', text('open'));
      menuButton.title = text('title');
    }
  }

  function ensureMenuButton() {
    if (menuButton?.isConnected) { refreshMenuButton(); return; }
    const bar = document.querySelector('#menu .topbar-actions');
    const fallback = document.querySelector('#menu .menu-actions');
    const anchor = bar || fallback;
    if (!anchor) return; // Missing anchor: stay silent, game is unaffected.
    menuButton = document.createElement('button');
    menuButton.type = 'button';
    menuButton.id = 'menu-album';
    menuButton.className = bar ? 'icon-button pa-menu-button' : 'secondary-button pa-menu-button';
    menuButton.innerHTML = BOOK_ICON;
    menuButton.addEventListener('click', () => openAlbum());
    const before = bar ? bar.querySelector('#menu-settings') : null;
    anchor.insertBefore(menuButton, before);
    refreshMenuButton();
  }

  // ----- in-battle pop ------------------------------------------------------
  function ensurePop() {
    if (pop?.isConnected) return pop;
    if (!ctx.layer) return null;
    pop = document.createElement('div');
    pop.className = 'pa-pop';
    pop.setAttribute('role', 'status');
    pop.hidden = true;
    ctx.layer.appendChild(pop);
    return pop;
  }

  function showNextPop() {
    const next = queue.shift();
    const el = ensurePop();
    if (!next || !el) return;
    el.innerHTML = `<span class="pa-pop-art">${stickerSvg(next.id)}</span><span class="pa-pop-copy"><strong>${text('newSticker')}</strong><small>${animalName(next.id)} · ${featText(next.id)}</small></span>`;
    popId = next.id;
    el.hidden = false;
    el.classList.remove('is-in');
    const width = Math.min(300, window.innerWidth - 16);
    const spot = next.towerId && ctx.fortScreen ? ctx.fortScreen(next.towerId) : null;
    const x = spot && spot.visible ? spot.x : window.innerWidth / 2;
    const y = spot && spot.visible ? spot.y - 150 : 96;
    el.style.width = `${width}px`;
    el.style.left = `${Math.round(Math.min(window.innerWidth - width - 8, Math.max(8, x - width / 2)))}px`;
    el.style.top = `${Math.round(Math.min(window.innerHeight - 120, Math.max(72, y)))}px`;
    void el.offsetWidth; // restart the CSS transition
    el.classList.add('is-in');
    popLeft = POP_SECONDS;
  }

  function hidePop() {
    popLeft = 0;
    popId = '';
    if (pop) { pop.hidden = true; pop.classList.remove('is-in'); }
  }

  function onFeat(id, towerId) {
    const isNew = recordFeat(ctx.store, id);
    ctx.save();
    if (!isNew) return; // repeats only count up, silently
    fresh.push(id);
    queue.push({ id, towerId });
  }

  // ----- result screen --------------------------------------------------------
  function showResultList() {
    const card = document.getElementById('modal-card');
    if (!card || !fresh.length) return;
    card.querySelector('.pa-results')?.remove();
    const { shown, more } = capResultStickers(fresh);
    const row = document.createElement('div');
    row.className = 'pa-results';
    row.setAttribute('role', 'group');
    const label = fresh.length > 1 ? text('newStickers') : text('newSticker');
    row.setAttribute('aria-label', label);
    const thumbs = shown.map((id) => `<button type="button" class="pa-result" data-id="${id}" aria-label="${animalName(id)}: ${featText(id)}">${stickerSvg(id)}</button>`).join('');
    // Never a wall of stickers: a few thumbnails, the rest behind "+N" (opens the album on the next new one).
    const moreButton = more ? `<button type="button" class="pa-result pa-result-more" data-id="${fresh[shown.length]}" aria-label="${text('moreStickers', { count: more })}">+${more}</button>` : '';
    row.innerHTML = `<strong>${label}</strong><div class="pa-results-row">${thumbs}${moreButton}</div><small class="pa-results-hint">${text('tapToSee')}</small>`;
    row.addEventListener('click', (event) => {
      const button = event.target.closest?.('.pa-result');
      if (!button) return;
      document.querySelector('#modal [data-modal-close]')?.click();
      openAlbum(button.dataset.id);
    });
    const strip = card.querySelector('.result-rewards');
    if (strip) { strip.appendChild(row); return; }
    const anchor = card.querySelector('.result-stars') || card.querySelector('.result-stats');
    if (anchor) anchor.insertAdjacentElement('afterend', row); else card.appendChild(row);
  }

  function refreshOverlayLocale() {
    if (!dialog || !overlay) return;
    dialog.card.setAttribute('aria-label', text('title'));
    const heading = overlay.querySelector('.pa-head h2');
    if (heading) heading.textContent = text('title');
    dialog.closeButton?.setAttribute('aria-label', text('close'));
    const empty = overlay.querySelector('.pa-empty');
    if (empty) empty.textContent = text('empty');
    overlay.querySelector('.pa-prev')?.setAttribute('aria-label', text('prev'));
    overlay.querySelector('.pa-next')?.setAttribute('aria-label', text('next'));
    renderPage();
  }

  function onEvent(name, payload) {
    if (name === 'menu') {
      tracker = null;
      hidePop();
      ensureMenuButton();
    } else if (name === 'levelStart') {
      fresh = [];
      queue.length = 0;
      hidePop();
      tracker = payload?.game ? createStickerTracker(payload.game, onFeat) : null;
    } else if (name === 'levelEnd') {
      queue.length = 0;
      hidePop();
      showResultList();
    } else if (name === 'locale') {
      refreshMenuButton();
      refreshOverlayLocale();
      if (pop && !pop.hidden && popId) {
        const copy = pop.querySelector('.pa-pop-copy');
        if (copy) copy.innerHTML = `<strong>${text('newSticker')}</strong><small>${animalName(popId)} · ${featText(popId)}</small>`;
      }
    }
  }

  function update(dt) {
    if (tracker) {
      const game = ctx.getGame();
      if (game) tracker.tick(game);
    }
    if (popLeft > 0) {
      popLeft -= dt;
      if (popLeft <= 0) hidePop();
    }
    if (popLeft <= 0 && queue.length) showNextPop();
  }

  ensureMenuButton();

  return {
    onEvent,
    update,
    dispose() {
      closeAlbum();
      menuButton?.remove();
      pop?.remove();
    },
  };
}
