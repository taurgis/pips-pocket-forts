/**
 * @file Island of the day — lazy-loaded day-picker sheet and level generator bridge.
 *
 * Loaded on demand by `daily.js` only when the player opens the daily sheet,
 * keeping `src/levels/daily.js` and `src/levels/daily-salts.js` out of the
 * cold-boot entry chunk.
 */
import { getLocale } from '../i18n.js';
import { generateDaily, bandForUnlocked } from '../../levels/daily.js';
import { calendarEntries, dayLabel, badgeSvg } from './daily-logic.js';

const CLOSE_ICON = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';

/**
 * Create the lazy-loaded daily sheet dialog controller.
 * @param {import('./index.js').FeatureContext} ctx
 * @param {{ text: (key: string, vars?: object) => string, played: Set<string> }} deps
 */
export function createDailySheet(ctx, { text, played }) {
  let overlay = null;
  let opener = null;

  function closeSheet() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.removeEventListener('keydown', onKey, true);
    opener?.focus?.();
    opener = null;
  }

  function onKey(event) {
    if (overlay && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeSheet(); }
  }

  function playDay(dayIndex) {
    const band = bandForUnlocked(ctx.store.unlocked);
    // The same date always yields the same island; only the difficulty follows progress.
    const level = generateDaily(dayIndex, band);
    closeSheet();
    ctx.startCustomLevel?.(level);
  }

  function openSheet(trigger = document.activeElement) {
    if (overlay) return;
    opener = trigger;
    const locale = getLocale();
    const entries = calendarEntries(new Date(), ctx.store.unlocked, played);
    overlay = document.createElement('div');
    overlay.className = `pd-overlay${ctx.calmMotion() ? ' is-calm' : ''}`;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', text('title'));
    const items = entries.map((entry) => {
      const date = dayLabel(entry.dayIndex, locale);
      const title = entry.today ? text('today') : date;
      const sub = entry.played ? text('played') : (entry.today ? date : text('play'));
      return `<li><button type="button" class="pd-day${entry.today ? ' is-today' : ''}" data-day="${entry.dayIndex}" aria-label="${title}, ${date}${entry.played ? `, ${text('played')}` : ''}">${badgeSvg(entry.biome, { stamp: entry.played })}<span class="pd-day-copy"><strong>${title}</strong><small>${sub}</small></span></button></li>`;
    }).join('');
    overlay.innerHTML = `<div class="pd-backdrop" data-pd-close></div>
      <section class="pd-sheet">
        <header class="pd-head"><h2>${text('title')}</h2><button type="button" class="pd-close" data-pd-close aria-label="${text('close')}">${CLOSE_ICON}</button></header>
        <p class="pd-note">${text('note')}</p>
        <ul class="pd-list">${items}</ul>
      </section>`;
    overlay.addEventListener('click', (event) => {
      const target = event.target.closest?.('button, [data-pd-close]');
      if (!target) return;
      if (target.hasAttribute('data-pd-close')) closeSheet();
      else if (target.dataset.day) playDay(Number(target.dataset.day));
    });
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    overlay.querySelector('.pd-day').focus();
  }

  return { openSheet, closeSheet };
}
