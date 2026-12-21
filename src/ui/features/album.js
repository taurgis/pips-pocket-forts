/**
 * @file Pip's album — one deterministic sticker per beaten island.
 *
 * Healthy reward design: earned only by winning, never lost, no randomness,
 * no timers, no streaks. Ownership is derived from `store.beaten` (already
 * saved), so this feature adds no save field and works fully offline.
 *
 * - `levelEnd` (won, first time this session): a small "new sticker!" card is
 *   injected into the result dialog; tapping it opens the album on that page.
 * - `menu`: a small album button is injected into the existing menu top bar
 *   (robust if the anchor is missing — the feature then simply has no button).
 * - The album is its own dialog (one page per chapter, silhouettes for stickers
 *   not yet earned). Features never change game rules.
 */
import { registerFeatureMessages } from '../i18n.js';
import {
  pagesFor, stickerFor, stickerSvg, ownedIds, chapterOfLevel, levelsOnPage,
} from './album-art.js';

export const MESSAGES = {
  en: {
    title: "Pip's album", open: "Open Pip's album", close: 'Close', count: '{count} of {total} stickers',
    prev: 'Previous page', next: 'Next page', page: 'Page {number} of {total}',
    newSticker: 'New sticker!', tapToSee: 'Tap to see it in the album', island: 'Island {number}',
    earned: '{animal} from island {number}', locked: 'Win island {number} to get this sticker.',
    empty: 'Win an island to get your first sticker!',
    species: { fox: 'Fox', bunny: 'Bunny', bear: 'Bear', owl: 'Owl', frog: 'Frog', penguin: 'Penguin', cat: 'Cat', hedgehog: 'Hedgehog', panda: 'Panda', turtle: 'Turtle', mouse: 'Mouse' },
  },
  nl: {
    title: 'Het album van Pip', open: 'Open het album van Pip', close: 'Sluiten', count: '{count} van {total} stickers',
    prev: 'Vorige pagina', next: 'Volgende pagina', page: 'Pagina {number} van {total}',
    newSticker: 'Nieuwe sticker!', tapToSee: 'Tik om hem in het album te zien', island: 'Eiland {number}',
    earned: '{animal} van eiland {number}', locked: 'Win eiland {number} voor deze sticker.',
    empty: 'Win een eiland voor je eerste sticker!',
    species: { fox: 'Vos', bunny: 'Konijn', bear: 'Beer', owl: 'Uil', frog: 'Kikker', penguin: 'Pinguïn', cat: 'Kat', hedgehog: 'Egel', panda: 'Panda', turtle: 'Schildpad', mouse: 'Muis' },
  },
  fr: {
    title: 'Album de Pip', open: "Ouvrir l'album de Pip", close: 'Fermer', count: '{count} sur {total} autocollants',
    prev: 'Page précédente', next: 'Page suivante', page: 'Page {number} sur {total}',
    newSticker: 'Nouvel autocollant !', tapToSee: "Touche pour le voir dans l'album", island: 'Île {number}',
    earned: '{animal} de l’île {number}', locked: 'Gagne l’île {number} pour cet autocollant.',
    empty: 'Gagne une île pour ton premier autocollant !',
    species: { fox: 'Renard', bunny: 'Lapin', bear: 'Ours', owl: 'Chouette', frog: 'Grenouille', penguin: 'Pingouin', cat: 'Chat', hedgehog: 'Hérisson', panda: 'Panda', turtle: 'Tortue', mouse: 'Souris' },
  },
  de: {
    title: 'Pips Album', open: 'Pips Album öffnen', close: 'Schließen', count: '{count} von {total} Stickern',
    prev: 'Vorherige Seite', next: 'Nächste Seite', page: 'Seite {number} von {total}',
    newSticker: 'Neuer Sticker!', tapToSee: 'Tippe, um ihn im Album zu sehen', island: 'Insel {number}',
    earned: '{animal} von Insel {number}', locked: 'Gewinne Insel {number} für diesen Sticker.',
    empty: 'Gewinne eine Insel für deinen ersten Sticker!',
    species: { fox: 'Fuchs', bunny: 'Hase', bear: 'Bär', owl: 'Eule', frog: 'Frosch', penguin: 'Pinguin', cat: 'Katze', hedgehog: 'Igel', panda: 'Panda', turtle: 'Schildkröte', mouse: 'Maus' },
  },
};

registerFeatureMessages('album', MESSAGES);

const BOOK_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="m12 8 .9 1.9 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1L9 10.2l2.1-.3z"/></svg>';
const CLOSE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const ARROW_ICON = (flip) => `<svg class="icon${flip ? ' pa-flip' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>`;

/** @param {import('./index.js').FeatureContext} ctx */
export function createFeature(ctx) {
  // Styles load lazily (Vite splits them out); plain Node tests have no CSS loader.
  import('./album.css').catch(() => {});
  const text = (key, vars) => ctx.t(`features.album.${key}`, vars);
  const total = () => ctx.levels.length;
  const owned = () => new Set(ownedIds(ctx.store.beaten, total()));
  const pageCount = () => pagesFor(total());
  // Stickers already shown this session (starts with everything beaten at boot).
  const seen = new Set(owned());
  let overlay = null;
  let opener = null;
  let page = 1;
  let selected = 0;
  let menuButton = null;

  const animalName = (id) => text(`species.${stickerFor(id).species}`);

  function chapterName(chapter) {
    return ctx.t(`chapters.${chapter}`);
  }

  function renderDetail(have) {
    const detail = overlay.querySelector('.pa-detail');
    if (!selected) { detail.innerHTML = ''; return; }
    const sticker = stickerFor(selected);
    const owns = have.has(selected);
    const caption = owns
      ? text('earned', { animal: animalName(selected), number: sticker.id })
      : text('locked', { number: sticker.id });
    detail.innerHTML = `<div class="pa-detail-art">${stickerSvg(selected, { locked: !owns })}</div><p>${caption}</p>`;
  }

  function renderPage() {
    const have = owned();
    const ids = levelsOnPage(page, total());
    overlay.querySelector('.pa-count').textContent = text('count', { count: have.size, total: total() });
    overlay.querySelector('.pa-page-title').textContent = chapterName(page);
    overlay.querySelector('.pa-page-no').textContent = text('page', { number: page, total: pageCount() });
    overlay.querySelector('.pa-prev').disabled = page <= 1;
    overlay.querySelector('.pa-next').disabled = page >= pageCount();
    const grid = overlay.querySelector('.pa-grid');
    grid.innerHTML = ids.map((id) => {
      const owns = have.has(id);
      const label = owns ? `${text('island', { number: id })}: ${animalName(id)}` : `${text('island', { number: id })}: ${text('locked', { number: id })}`;
      return `<button type="button" class="pa-slot${owns ? ' is-owned' : ''}${id === selected ? ' is-selected' : ''}" data-id="${id}" aria-label="${label}">${stickerSvg(id, { locked: !owns })}<span class="pa-num">${id}</span></button>`;
    }).join('');
    overlay.querySelector('.pa-empty').hidden = have.size > 0;
    renderDetail(have);
  }

  function closeAlbum() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.removeEventListener('keydown', onKey, true);
    opener?.focus?.();
    opener = null;
  }

  function onKey(event) {
    if (!overlay) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeAlbum(); }
    else if (event.key === 'ArrowRight' && page < pageCount()) { page += 1; selected = 0; renderPage(); }
    else if (event.key === 'ArrowLeft' && page > 1) { page -= 1; selected = 0; renderPage(); }
  }

  function openAlbum(startId = 0) {
    if (overlay) return;
    opener = document.activeElement;
    const have = owned();
    const latest = startId || ownedIds(ctx.store.beaten, total()).pop() || 0;
    page = latest ? chapterOfLevel(latest) : 1;
    selected = startId || 0;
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
      else if (target.classList.contains('pa-prev')) { page -= 1; selected = 0; renderPage(); }
      else if (target.classList.contains('pa-next')) { page += 1; selected = 0; renderPage(); }
      else if (target.dataset.id) { selected = Number(target.dataset.id); renderPage(); }
    });
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    renderPage();
    overlay.querySelector('.pa-close').focus();
    return have;
  }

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

  function showReveal(levelId) {
    const card = document.getElementById('modal-card');
    const stars = card?.querySelector('.result-stars');
    if (!card || !stars) return;
    card.querySelector('.pa-reveal')?.remove();
    const reveal = document.createElement('button');
    reveal.type = 'button';
    reveal.className = `pa-reveal${ctx.calmMotion() ? ' is-calm' : ''}`;
    reveal.setAttribute('aria-label', `${text('newSticker')} ${animalName(levelId)}`);
    reveal.innerHTML = `<span class="pa-reveal-art">${stickerSvg(levelId)}</span><span class="pa-reveal-copy"><strong>${text('newSticker')}</strong><small>${animalName(levelId)} · ${text('tapToSee')}</small></span>`;
    reveal.addEventListener('click', () => {
      document.querySelector('#modal [data-modal-close]')?.click();
      openAlbum(levelId);
    });
    stars.insertAdjacentElement('afterend', reveal);
  }

  function onEvent(name, payload) {
    if (name === 'menu') {
      ensureMenuButton();
    } else if (name === 'levelEnd') {
      if (!payload?.result?.won) return;
      const id = ctx.getLevel?.()?.id;
      if (!id || seen.has(id)) return;
      seen.add(id);
      if (owned().has(id)) showReveal(id);
    }
  }

  // The language picker lives in the menu: refresh the button label after it.
  const onLanguage = (event) => {
    if (event.target.closest?.('[data-locale]')) setTimeout(refreshMenuButton, 0);
  };
  document.addEventListener('click', onLanguage);
  ensureMenuButton();

  return {
    onEvent,
    dispose() {
      document.removeEventListener('click', onLanguage);
      closeAlbum();
      menuButton?.remove();
    },
  };
}
