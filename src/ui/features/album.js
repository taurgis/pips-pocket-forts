/**
 * @file Pip's album — thin entry shell for tactical stickers.
 *
 * Keeps only the synchronous `#menu-album` button and `createStickerTracker`
 * battle tracking in the main bundle. The heavy SVG art (`album-art.js`),
 * full copy (`album-text.js`), and dialog/pop renderer (`album-modal.js`) load
 * dynamically the first time the player opens the album or earns a new sticker.
 */
import { registerFeatureMessages } from '../i18n.js';
import { createStickerTracker, recordFeat } from '../../core/sticker-feats.js';

export { MESSAGES } from './album-text.js';

// Only the two strings needed for the synchronous menu button live in the entry chunk;
// `album-modal.js` registers the full `MESSAGES` dictionary when loaded.
const SHELL_MESSAGES = {
  en: { title: "Pip's album", open: "Open Pip's album" },
  nl: { title: 'Het album van Pip', open: 'Open het album van Pip' },
  fr: { title: 'Album de Pip', open: "Ouvrir l'album de Pip" },
  de: { title: 'Pips Album', open: 'Pips Album öffnen' },
};

registerFeatureMessages('album', SHELL_MESSAGES);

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

/** @param {import('./index.js').FeatureContext} ctx */
export function createFeature(ctx) {
  // Styles load lazily (Vite splits them out); plain Node tests have no CSS loader.
  import('./album.css').catch(() => {});
  const text = (key, vars) => ctx.t(`features.album.${key}`, vars);

  let tracker = null;
  let menuButton = null;
  let fresh = []; // new stickers earned in the current battle
  const queue = [];
  let popLeft = 0;
  let modalUI = null;
  let modalPromise = null;
  let disposed = false;
  let openToken = 0;
  let resultToken = 0;

  function loadModal() {
    if (modalUI) return Promise.resolve(modalUI);
    if (!modalPromise) {
      modalPromise = import('./album-modal.js').then(({ createAlbumUI }) => {
        if (disposed) return null;
        modalUI = createAlbumUI(ctx, { capResultStickers });
        return modalUI;
      }).catch((error) => {
        console.warn('Could not load album modal', error);
        modalPromise = null;
        return null;
      });
    }
    return modalPromise;
  }

  function openAlbum(startId = '') {
    const trigger = document.activeElement;
    const token = ++openToken;
    loadModal().then((ui) => {
      if (disposed || !ui || token !== openToken) return;
      ui.openAlbum(startId, trigger);
    });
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
  function hidePop() {
    popLeft = 0;
    modalUI?.hidePop();
  }

  function onFeat(id, towerId) {
    const isNew = recordFeat(ctx.store, id);
    ctx.save();
    if (!isNew) return; // repeats only count up, silently
    fresh.push(id);
    queue.push({ id, towerId });
    loadModal();
  }

  // ----- result screen ------------------------------------------------------
  function showResultList() {
    if (!fresh.length) return;
    const earned = [...fresh];
    const token = ++resultToken;
    loadModal().then((ui) => {
      if (disposed || !ui || token !== resultToken) return;
      const card = document.getElementById('modal-card');
      if (!card) return;
      card.querySelector('.pa-results')?.remove();
      const row = ui.buildResultRow(earned, openAlbum);
      const strip = card.querySelector('.result-rewards');
      if (strip) { strip.appendChild(row); return; }
      const anchor = card.querySelector('.result-stars') || card.querySelector('.result-stats');
      if (anchor) anchor.insertAdjacentElement('afterend', row); else card.appendChild(row);
    });
  }

  function onEvent(name, payload) {
    if (name === 'menu') {
      tracker = null;
      resultToken += 1;
      hidePop();
      ensureMenuButton();
    } else if (name === 'levelStart') {
      fresh = [];
      queue.length = 0;
      openToken += 1;
      resultToken += 1;
      hidePop();
      tracker = payload?.game ? createStickerTracker(payload.game, onFeat) : null;
    } else if (name === 'levelEnd') {
      queue.length = 0;
      hidePop();
      showResultList();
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
    if (popLeft <= 0 && queue.length && modalUI) {
      const next = queue.shift();
      if (modalUI.showPop(next)) popLeft = POP_SECONDS;
    }
  }

  // main.js fires `pip:locale` once a new language is loaded and applied.
  const onLanguage = () => refreshMenuButton();
  document.addEventListener('pip:locale', onLanguage);
  ensureMenuButton();

  return {
    onEvent,
    update,
    dispose() {
      disposed = true;
      document.removeEventListener('pip:locale', onLanguage);
      modalUI?.dispose();
      menuButton?.remove();
    },
  };
}
