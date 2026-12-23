/**
 * @file Forecast chips ("will it capture?"): when the child selects one of their
 * forts, a small icon chip floats over each reachable target fort.
 *
 *   flag-in-circle  = a stream from here would capture it (soon)
 *   half circle     = almost / needs more patience or troops
 *   shield          = not yet (shows how many defenders would remain)
 *
 * Icon-first for pre-readers; shape differs per state so colour is never the
 * only signal. The prediction is the pure `src/core/forecast.js`; this file only
 * draws. Recomputes ≤ 5×/s, no per-frame allocation (chips are pooled DOM).
 */
import { registerFeatureMessages } from '../i18n.js';
import { forecastStream, VERDICT_YES } from '../../core/forecast.js';
import { canReach, towerById } from '../../core/simulation.js';

registerFeatureMessages('forecast', {
  nl: { yes: 'Dit fortje kun je veroveren', almost: 'Bijna genoeg troepen', no: 'Nog te sterk, stuur meer', need: '{n} verdedigers over' },
  fr: { yes: 'Tu peux prendre ce fort', almost: 'Presque assez de troupes', no: 'Encore trop fort, envoie plus', need: '{n} défenseurs restants' },
  de: { yes: 'Dieses Fort kannst du erobern', almost: 'Fast genug Truppen', no: 'Noch zu stark, schick mehr', need: '{n} Verteidiger übrig' },
  en: { yes: 'You can capture this fort', almost: 'Almost enough troops', no: 'Still too strong, send more', need: '{n} defenders left' },
});

const SVG = {
  yes: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="#fff" stroke="#14532d" stroke-width="2"/><path d="M6 12.5l4 4 8-9" fill="none" stroke="#14532d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  almost: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="#fff" stroke="#92400e" stroke-width="2"/><path d="M12 1.5a10.5 10.5 0 0 0 0 21z" fill="#f59e0b"/><circle cx="12" cy="12" r="10.5" fill="none" stroke="#92400e" stroke-width="2"/></svg>',
  no: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V5z" fill="#fff" stroke="#1e3a8a" stroke-width="2" stroke-linejoin="round"/><path d="M12 5v14" stroke="#1e3a8a" stroke-width="2" opacity=".35"/></svg>',
};
const KEYS = ['no', 'almost', 'yes'];
const RECOMPUTE_EVERY = 0.2;

export function createFeature(ctx) {
  import('./forecast.css').catch(() => {}); // dynamic: keeps this module importable from Node tests
  const root = document.createElement('div');
  root.className = 'forecast-layer';
  root.hidden = true;
  ctx.layer.appendChild(root);

  /** chip pool keyed by target id (created on demand, reused). */
  const chips = new Map();
  const result = { verdict: 0, time: 0, need: 0 };
  let selectedId = null;
  let sinceCompute = 0;
  let targetIds = [];

  function chipFor(id) {
    let chip = chips.get(id);
    if (chip) return chip;
    const el = document.createElement('div');
    el.className = 'forecast-chip';
    el.setAttribute('role', 'img');
    const icon = document.createElement('span');
    icon.className = 'forecast-icon';
    const num = document.createElement('span');
    num.className = 'forecast-num';
    el.append(icon, num);
    root.appendChild(el);
    chip = { el, icon, num, state: -1, label: -1, x: -9999, y: -9999, shown: false };
    chips.set(id, chip);
    return chip;
  }

  function hideAll() {
    root.hidden = true;
    for (const chip of chips.values()) { chip.el.style.display = 'none'; chip.shown = false; }
  }

  function collectTargets(game) {
    targetIds = [];
    for (const tower of game.towers) {
      if (tower.id !== selectedId && tower.owner !== 'player' && canReach(game, selectedId, tower.id)) targetIds.push(tower.id);
    }
  }

  function recompute() {
    const game = ctx.getGame();
    const source = game && selectedId ? towerById(game, selectedId) : null;
    if (!game || game.phase !== 'playing' || !source || source.owner !== 'player') { hideAll(); return; }
    collectTargets(game);
    root.hidden = false;
    for (const chip of chips.values()) chip.want = false;
    for (const id of targetIds) {
      if (!forecastStream(game, selectedId, id, result)) continue;
      const chip = chipFor(id);
      chip.want = true;
      const shownNeed = result.verdict === VERDICT_YES ? 0 : Math.min(99, result.need);
      const stateChanged = chip.state !== result.verdict;
      const labelChanged = chip.label !== shownNeed;
      if (stateChanged) {
        chip.state = result.verdict;
        chip.icon.innerHTML = SVG[KEYS[result.verdict]];
        chip.el.dataset.state = KEYS[result.verdict];
      }
      if (labelChanged) {
        chip.label = shownNeed;
        chip.num.textContent = shownNeed > 0 ? String(shownNeed) : '';
      }
      if (stateChanged || labelChanged) {
        const verdictText = ctx.t(`features.forecast.${KEYS[result.verdict]}`);
        const ariaLabel = shownNeed > 0 ? `${verdictText}, ${ctx.t('features.forecast.need', { n: shownNeed })}` : verdictText;
        chip.el.setAttribute('aria-label', ariaLabel);
      }
    }
    for (const chip of chips.values()) {
      if (!chip.want) { chip.el.style.display = 'none'; chip.shown = false; }
    }
  }

  function place() {
    if (root.hidden) return;
    for (const id of targetIds) {
      const chip = chips.get(id);
      if (!chip || !chip.want) continue;
      const pos = ctx.fortScreen(id);
      if (!pos.visible) { if (chip.shown) { chip.el.style.display = 'none'; chip.shown = false; } continue; }
      if (!chip.shown) { chip.el.style.display = ''; chip.shown = true; chip.x = -9999; }
      if (Math.abs(chip.x - pos.x) > 0.5 || Math.abs(chip.y - pos.y) > 0.5) {
        chip.x = pos.x; chip.y = pos.y;
        chip.el.style.transform = `translate(${Math.round(pos.x)}px, ${Math.round(pos.y)}px) translate(-50%, -190%)`;
      }
    }
  }

  return {
    onEvent(name, payload) {
      if (name === 'select') {
        selectedId = payload.towerId || null;
        sinceCompute = 0;
        if (selectedId) { recompute(); place(); } else hideAll();
      } else if (name === 'stream' || name === 'levelEnd' || name === 'menu' || name === 'pause' || name === 'levelStart') {
        // A stream opening/closing ends selection in GameInput; stay safe and hide.
        if (name !== 'stream' || payload.owner === 'player') { selectedId = null; hideAll(); }
      } else if (name === 'locale') {
        for (const chip of chips.values()) {
          if (chip.state >= 0) chip.el.setAttribute('aria-label', ctx.t(`features.forecast.${KEYS[chip.state]}`));
        }
      }
    },
    update(dt) {
      if (!selectedId) return;
      sinceCompute += dt;
      if (sinceCompute >= RECOMPUTE_EVERY) { sinceCompute = 0; recompute(); }
      place();
    },
    dispose() { root.remove(); },
  };
}
