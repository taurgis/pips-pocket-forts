/**
 * @file Island of the day (R17): thin menu-button shell (free play, no streaks, no FOMO).
 *
 * Keeps only the synchronous `#menu-daily` button, HUD label, and result stamp
 * in the entry chunk. The day-picker sheet, `generateDaily`, and baked
 * `daily-salts.js` table load dynamically via `daily-sheet.js` when the player
 * opens the sheet.
 */
import { registerFeatureMessages, getLocale } from '../i18n.js';
import { calendarEntries, dayLabel, badgeSvg, playedKey } from './daily-logic.js';

export const MESSAGES = {
  en: {
    title: 'Island of the day', open: 'Open the island of the day', close: 'Close', today: 'Today',
    note: 'Play any island from the last 7 days, as often as you like. Nothing is counted and nothing is lost.',
    play: 'Play', played: 'Played', hud: 'ISLAND OF THE DAY', stamp: 'Day stamp!', stampText: 'You won the island of {date}',
    again: 'More days', kicker: 'Free play',
  },
  nl: {
    title: 'Eiland van de dag', open: 'Open het eiland van de dag', close: 'Sluiten', today: 'Vandaag',
    note: 'Speel elk eiland van de afgelopen 7 dagen, zo vaak je wilt. Er wordt niets geteld en niets gemist.',
    play: 'Speel', played: 'Gespeeld', hud: 'EILAND VAN DE DAG', stamp: 'Dagstempel!', stampText: 'Je won het eiland van {date}',
    again: 'Andere dagen', kicker: 'Vrij spelen',
  },
  fr: {
    title: 'Île du jour', open: "Ouvrir l'île du jour", close: 'Fermer', today: "Aujourd'hui",
    note: 'Joue à n’importe quelle île des 7 derniers jours, autant que tu veux. Rien n’est compté, rien n’est perdu.',
    play: 'Jouer', played: 'Joué', hud: 'ÎLE DU JOUR', stamp: 'Tampon du jour !', stampText: 'Tu as gagné l’île du {date}',
    again: 'Autres jours', kicker: 'Jeu libre',
  },
  de: {
    title: 'Insel des Tages', open: 'Insel des Tages öffnen', close: 'Schließen', today: 'Heute',
    note: 'Spiele jede Insel der letzten 7 Tage, so oft du willst. Nichts wird gezählt, nichts geht verloren.',
    play: 'Spielen', played: 'Gespielt', hud: 'INSEL DES TAGES', stamp: 'Tagesstempel!', stampText: 'Du hast die Insel vom {date} gewonnen',
    again: 'Andere Tage', kicker: 'Freies Spiel',
  },
};

registerFeatureMessages('daily', MESSAGES);

/** @param {import('./index.js').FeatureContext} ctx */
export function createFeature(ctx) {
  import('./daily.css').catch(() => {});
  const text = (key, vars) => ctx.t(`features.daily.${key}`, vars);
  const played = new Set(); // won this session only; never saved
  let menuButton = null;
  let hudObserver = null;
  let sheetUI = null;
  let sheetPromise = null;
  let disposed = false;
  let openToken = 0;

  function loadSheet() {
    if (sheetUI) return Promise.resolve(sheetUI);
    if (!sheetPromise) {
      sheetPromise = import('./daily-sheet.js').then(({ createDailySheet }) => {
        if (disposed) return null;
        sheetUI = createDailySheet(ctx, { text, played });
        return sheetUI;
      }).catch((error) => {
        console.warn('Could not load daily sheet', error);
        sheetPromise = null;
        return null;
      });
    }
    return sheetPromise;
  }

  function closeSheet() {
    openToken += 1;
    sheetUI?.closeSheet();
  }

  function openSheet() {
    const trigger = document.activeElement;
    const token = ++openToken;
    loadSheet().then((sheet) => {
      if (disposed || !sheet || token !== openToken) return;
      sheet.openSheet(trigger);
    });
  }

  // Narrow phones: the top bar is already full, so the button becomes a slim pill under the map card.
  const narrow = () => (typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches);

  function refreshMenuButton() {
    if (!menuButton) return;
    const entry = calendarEntries(new Date(), ctx.store.unlocked, played)[0];
    const isPill = menuButton.classList.contains('pd-pill');
    if (isPill) menuButton.removeAttribute('aria-label');
    else menuButton.setAttribute('aria-label', text('open'));
    menuButton.title = text('title');
    menuButton.innerHTML = badgeSvg(entry.biome)
      + (isPill ? `<span class="pd-pill-copy"><strong>${text('title')}</strong> <small>${dayLabel(entry.dayIndex, getLocale())}</small></span>` : '');
  }

  function ensureMenuButton() {
    const pill = narrow();
    if (menuButton?.isConnected && menuButton.classList.contains('pd-pill') === pill) { refreshMenuButton(); return; }
    menuButton?.remove();
    document.getElementById('menu')?.style.removeProperty('--dock-extra');
    const dock = document.querySelector('#menu .menu-dock');
    const card = dock?.querySelector('.map-card');
    const bar = document.querySelector('#menu .topbar-actions');
    const fallback = document.querySelector('#menu .menu-actions');
    if (!(pill && card) && !bar && !fallback) return; // Missing anchors: stay silent, game is unaffected.
    menuButton = document.createElement('button');
    menuButton.type = 'button';
    menuButton.id = 'menu-daily';
    menuButton.addEventListener('click', () => openSheet());
    if (pill && card) {
      menuButton.className = 'secondary-button pd-menu-button pd-pill';
      card.insertAdjacentElement('afterend', menuButton);
      // The menu buttons sit above the dock: make room for the extra pill row.
      document.getElementById('menu')?.style.setProperty('--dock-extra', '68px');
    } else if (bar) {
      menuButton.className = 'icon-button pd-menu-button';
      bar.insertBefore(menuButton, bar.querySelector('#menu-settings'));
    } else {
      menuButton.className = 'secondary-button pd-menu-button';
      fallback.appendChild(menuButton);
    }
    refreshMenuButton();
  }

  // The HUD title comes from the campaign tables; a daily island has no entry there.
  function labelHud(level) {
    const number = document.getElementById('hud-level-number');
    const name = document.getElementById('hud-level-name');
    if (!number || !name) return;
    const apply = () => {
      const label = dayLabel(level.daily.dayIndex, getLocale());
      if (number.textContent !== text('hud')) number.textContent = text('hud');
      if (name.textContent !== label) name.textContent = label;
    };
    hudObserver?.disconnect();
    apply();
    if (typeof MutationObserver === 'function') {
      hudObserver = new MutationObserver(apply);
      hudObserver.observe(number, { childList: true, characterData: true, subtree: true });
      hudObserver.observe(name, { childList: true, characterData: true, subtree: true });
    }
  }

  function dressResult(level, won) {
    const card = document.getElementById('modal-card');
    if (!card) return;
    const date = dayLabel(level.daily.dayIndex, getLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
    card.querySelector('.result-stars')?.remove();
    card.querySelector('.new-best')?.remove();
    const kicker = card.querySelector('.modal-kicker');
    if (kicker) kicker.textContent = text('kicker');
    const map = card.querySelector('#result-map');
    if (map) {
      const picture = map.querySelector('svg');
      map.textContent = text('again');
      if (picture) map.prepend(picture); // keep the map picture for pre-readers
      map.onclick = () => { document.querySelector('#modal [data-modal-close]')?.click(); openSheet(); };
    }
    if (!won) return;
    card.querySelector('.pd-stamp')?.remove();
    const stamp = document.createElement('div');
    stamp.className = `pd-stamp${ctx.calmMotion() ? ' is-calm' : ''}`;
    stamp.innerHTML = `${badgeSvg(level.daily.biome, { stamp: true })}<span><strong>${text('stamp')}</strong><small>${text('stampText', { date })}</small></span>`;
    const strip = card.querySelector('.result-rewards');
    const anchor = card.querySelector('.result-stats');
    if (strip) strip.appendChild(stamp);
    else if (anchor) anchor.insertAdjacentElement('beforebegin', stamp);
  }

  function onEvent(name, payload) {
    if (name === 'menu') {
      hudObserver?.disconnect();
      ensureMenuButton();
    } else if (name === 'levelStart') {
      closeSheet();
      if (payload?.level?.daily) labelHud(payload.level);
      else hudObserver?.disconnect();
    } else if (name === 'levelEnd') {
      const level = ctx.getLevel?.();
      if (!level?.daily) return;
      const won = Boolean(payload?.result?.won);
      if (won) played.add(playedKey(level.daily.dayIndex, level.daily.band));
      dressResult(level, won);
    } else if (name === 'locale') {
      refreshMenuButton();
      sheetUI?.refreshLocale();
      const level = ctx.getLevel?.();
      if (level?.daily) labelHud(level);
    }
  }

  const onResize = () => ensureMenuButton();
  window.addEventListener('resize', onResize);
  ensureMenuButton();

  return {
    onEvent,
    dispose() {
      disposed = true;
      window.removeEventListener('resize', onResize);
      hudObserver?.disconnect();
      closeSheet();
      menuButton?.remove();
    },
  };
}
