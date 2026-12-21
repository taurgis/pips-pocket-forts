/**
 * @file Pip's album — lazy-loaded dialog, in-battle sticker pop, and result row.
 *
 * Loaded on demand by `album.js` only when the player opens the album or earns
 * a new sticker, keeping `album-art.js`, `album-text.js`, and the dialog DOM
 * renderer out of the cold-boot entry chunk.
 */
import { registerFeatureMessages } from '../i18n.js';
import { FEATS } from '../../core/sticker-feats.js';
import {
  pagesFor, groupOfPage, pageOfFeat, featsOnPage, ownedFeats, stickerFor, stickerSvg, HINT_ICONS,
} from './album-art.js';
import { MESSAGES } from './album-text.js';

// Upgrade the shell's minimal menu-button copy to the full album dictionary.
registerFeatureMessages('album', MESSAGES);

const CLOSE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const ARROW_ICON = (flip) => `<svg class="icon${flip ? ' pa-flip' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>`;

/**
 * Create the heavy album UI controller (dialog, pop toast, and result row).
 * @param {import('./index.js').FeatureContext} ctx
 * @param {{ capResultStickers: (ids: string[]) => { shown: string[], more: number } }} helpers
 */
export function createAlbumUI(ctx, { capResultStickers }) {
  const text = (key, vars) => ctx.t(`features.album.${key}`, vars);
  const featText = (id) => text(`feats.${id}`);
  const animalName = (id) => text(`species.${stickerFor(id).species}`);
  const total = FEATS.length;
  const pageCount = pagesFor();
  const owned = () => new Set(ownedFeats(ctx.store.stickers));

  let overlay = null;
  let opener = null;
  let unregisterBack = null;
  let page = 1;
  let selected = '';
  let pop = null;
  let popId = '';

  // ----- album dialog ------------------------------------------------------
  function renderDetail(have) {
    const detail = overlay.querySelector('.pa-detail');
    if (!selected) { detail.innerHTML = ''; return; }
    const owns = have.has(selected);
    const count = ctx.store.stickers?.[selected] || 0;
    const sticker = stickerFor(selected);
    const body = owns
      ? `<strong>${animalName(selected)}</strong> ${featText(selected)}<small>${count > 1 ? text('times', { count }) : text('once')}</small>`
      : `<strong>${text('howTo')}</strong> ${featText(selected)}<small class="pa-hint-big" aria-hidden="true">${HINT_ICONS[selected]}</small>`;
    detail.innerHTML = `<div class="pa-detail-art">${stickerSvg(selected, { locked: !owns })}</div><p class="${sticker.isDog && owns ? 'is-dog' : ''}">${body}</p>`;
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
      return `<button type="button" class="pa-slot${owns ? ' is-owned' : ''}${id === selected ? ' is-selected' : ''}" data-id="${id}" aria-label="${label}">${stickerSvg(id, { locked: !owns })}${tail}</button>`;
    }).join('');
    overlay.querySelector('.pa-empty').hidden = have.size > 0;
    renderDetail(have);
  }

  function closeAlbum({ fromBack = false } = {}) {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.removeEventListener('keydown', onKey, true);
    const unreg = unregisterBack;
    unregisterBack = null;
    if (!fromBack) unreg?.();
    opener?.focus?.();
    opener = null;
  }

  function goto(next) {
    page = Math.min(pageCount, Math.max(1, next));
    selected = '';
    renderPage();
  }

  function onKey(event) {
    if (!overlay) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeAlbum(); }
    else if (event.key === 'ArrowRight') goto(page + 1);
    else if (event.key === 'ArrowLeft') goto(page - 1);
  }

  function openAlbum(startId = '', trigger = document.activeElement) {
    if (overlay) return;
    opener = trigger;
    selected = startId || '';
    const have = owned();
    const newest = startId || [...have].pop() || '';
    page = newest ? pageOfFeat(newest) : 1;
    overlay = document.createElement('div');
    overlay.className = `pa-overlay${ctx.calmMotion() ? ' is-calm' : ''}`;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', text('title'));
    overlay.innerHTML = `<div class="pa-backdrop" data-pa-close></div>
      <section class="pa-book">
        <header class="pa-head">
          <div><h2>${text('title')}</h2><span class="pa-count"></span></div>
          <button type="button" class="pa-close" data-pa-close aria-label="${text('close')}">${CLOSE_ICON}</button>
        </header>
        <p class="pa-empty" hidden>${text('empty')}</p>
        <div class="pa-pager">
          <button type="button" class="pa-prev pa-nav" aria-label="${text('prev')}">${ARROW_ICON(true)}</button>
          <div class="pa-page-head"><strong class="pa-page-title"></strong><small class="pa-page-no"></small></div>
          <button type="button" class="pa-next pa-nav" aria-label="${text('next')}">${ARROW_ICON(false)}</button>
        </div>
        <div class="pa-grid"></div>
        <div class="pa-detail" aria-live="polite"></div>
      </section>`;
    overlay.addEventListener('click', (event) => {
      const target = event.target.closest?.('button, [data-pa-close]');
      if (!target) return;
      if (target.hasAttribute('data-pa-close')) closeAlbum();
      else if (target.classList.contains('pa-prev')) goto(page - 1);
      else if (target.classList.contains('pa-next')) goto(page + 1);
      else if (target.dataset.id) { selected = target.dataset.id; renderPage(); }
    });
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    unregisterBack = ctx.registerOverlay?.('album', () => closeAlbum({ fromBack: true })) || null;
    renderPage();
    overlay.querySelector('.pa-close').focus();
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

  function showPop(next) {
    const el = ensurePop();
    if (!next || !el) return false;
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
    return true;
  }

  function hidePop() {
    popId = '';
    if (pop) { pop.hidden = true; pop.classList.remove('is-in'); }
  }

  function refreshLocale() {
    if (overlay) {
      overlay.setAttribute('aria-label', text('title'));
      const heading = overlay.querySelector('.pa-head h2');
      if (heading) heading.textContent = text('title');
      overlay.querySelector('.pa-close')?.setAttribute('aria-label', text('close'));
      const empty = overlay.querySelector('.pa-empty');
      if (empty) empty.textContent = text('empty');
      overlay.querySelector('.pa-prev')?.setAttribute('aria-label', text('prev'));
      overlay.querySelector('.pa-next')?.setAttribute('aria-label', text('next'));
      renderPage();
    }
    if (pop && !pop.hidden && popId) {
      const copy = pop.querySelector('.pa-pop-copy');
      if (copy) copy.innerHTML = `<strong>${text('newSticker')}</strong><small>${animalName(popId)} · ${featText(popId)}</small>`;
    }
  }

  // ----- result screen ------------------------------------------------------
  function buildResultRow(fresh, onOpen) {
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
      onOpen(button.dataset.id);
    });
    return row;
  }

  return {
    openAlbum,
    closeAlbum,
    showPop,
    hidePop,
    buildResultRow,
    refreshLocale,
    dispose() {
      closeAlbum();
      pop?.remove();
      pop = null;
    },
  };
}
