/**
 * @file "Pip's challenge" (R12): an optional, icon-first mastery goal per level.
 *
 *   - level start: a small icon card (dismisses itself, a tap on it or on the board closes it);
 *     the clock and the enemy wait while it is up
 *   - during play: a tappable HUD badge with live progress (tap = show the card)
 *   - result screen: medal badge when met (a separate `store.medals` entry, kept as soon as the island is won)
 *   - level map: a tiny medal next to the stars (injected at runtime)
 *
 * Rules live in the pure `src/core/goals.js`; this file only draws. Stars and
 * unlocking are never touched. The card never blocks a touch on the board.
 */
import { MEDAL_CSS, medalMiniSVG, medalReveal, medalSVG, medalTier } from './medal-art.js';
import { registerFeatureMessages } from '../i18n.js';
import { assignGoal, createGoalTracker, awardMedal } from '../../core/goals.js';
import { GOALS_CSS } from './goals-css.js';
import { injectStyle } from './inject-style.js';

registerFeatureMessages('goals', {
  nl: {
    title: 'Pips uitdaging', optional: 'Extra, voor de lol',
    rescue: 'Bevrijd dit grijze fortje als eerste', noloss: 'Win zonder een fortje te verliezen',
    use_bridge: 'Verover een fortje via een brug', use_tunnel: 'Verover een fortje via een tunnel', use_air: 'Verover een fortje met de ballon',
    timer: 'Win binnen {time}', home: 'Houd minstens {n} troepen in je thuisfortje',
    done: 'Uitdaging gehaald!', again: 'Pips uitdaging: volgende keer misschien!', medal: 'Uitdagingsmedaille',
  },
  fr: {
    title: 'Le défi de Pip', optional: 'En bonus, pour le plaisir',
    rescue: 'Libère ce fort gris en premier', noloss: 'Gagne sans perdre un fort',
    use_bridge: 'Prends un fort par un pont', use_tunnel: 'Prends un fort par un tunnel', use_air: 'Prends un fort avec le ballon',
    timer: 'Gagne en moins de {time}', home: 'Garde au moins {n} troupes dans ton fort de départ',
    done: 'Défi réussi !', again: 'Le défi de Pip : une prochaine fois !', medal: 'Médaille du défi',
  },
  de: {
    title: 'Pips Herausforderung', optional: 'Extra, nur zum Spaß',
    rescue: 'Befreie zuerst dieses graue Fort', noloss: 'Gewinne, ohne ein Fort zu verlieren',
    use_bridge: 'Erobere ein Fort über eine Brücke', use_tunnel: 'Erobere ein Fort durch einen Tunnel', use_air: 'Erobere ein Fort mit dem Ballon',
    timer: 'Gewinne in unter {time}', home: 'Halte mindestens {n} Truppen in deinem Heimatfort',
    done: 'Herausforderung geschafft!', again: 'Pips Herausforderung: vielleicht beim nächsten Mal!', medal: 'Herausforderungs-Medaille',
  },
  en: {
    title: "Pip's challenge", optional: 'Extra, just for fun',
    rescue: 'Rescue this grey fort first', noloss: 'Win without losing a fort',
    use_bridge: 'Capture a fort over a bridge', use_tunnel: 'Capture a fort through a tunnel', use_air: 'Capture a fort with the balloon',
    timer: 'Win within {time}', home: 'Keep at least {n} troops in your home fort',
    done: 'Challenge done!', again: "Pip's challenge: maybe next time!", medal: 'Challenge medal',
  },
});

const STROKE = 'fill="none" stroke="#1f2937" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const CASTLE = (fill) => `<path d="M5 20V9h3v2h2V9h4v2h2V9h3v11z" fill="${fill}" stroke="#1f2937" stroke-width="2" stroke-linejoin="round"/><path d="M10.5 20v-4a1.5 1.5 0 0 1 3 0v4" ${STROKE}/>`;
const ICONS = {
  rescue: `<svg viewBox="0 0 24 24" aria-hidden="true">${CASTLE('#9ca3af')}<path d="M12 9V3l5 2-5 2" fill="#fbbf24" stroke="#1f2937" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  noloss: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 3v6c0 5-3.4 9-8 11-4.6-2-8-6-8-11V5z" fill="#bbf7d0" stroke="#14532d" stroke-width="2" stroke-linejoin="round"/><path d="M8 12.5l3 3 5-6" fill="none" stroke="#14532d" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bridge: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h20M4 12a8 7 0 0 1 16 0" ${STROKE}/><path d="M2 18c3 1.5 5-1.5 10 0s7 1.5 10 0" fill="none" stroke="#3b82f6" stroke-width="2.2" stroke-linecap="round"/><path d="M12 5v7M7 7v5M17 7v5" ${STROKE}/></svg>`,
  tunnel: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 20V14a10 10 0 0 1 20 0v6z" fill="#a8a29e" stroke="#1f2937" stroke-width="2" stroke-linejoin="round"/><path d="M7 20v-5a5 5 0 0 1 10 0v5z" fill="#44403c"/></svg>',
  air: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="7" fill="#fca5a5" stroke="#1f2937" stroke-width="2"/><path d="M9 15l1.5 4M15 15l-1.5 4" fill="none" stroke="#1f2937" stroke-width="1.8" stroke-linecap="round"/><rect x="9.5" y="19" width="5" height="3" rx="1" fill="#d6a45c" stroke="#1f2937" stroke-width="1.6"/></svg>',
  timer: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="8" fill="#fff" stroke="#1f2937" stroke-width="2.2"/><path d="M12 13.5V8.5M12 2.5h0M9.5 2.5h5M18.5 5.5l1.5-1.5" fill="none" stroke="#1f2937" stroke-width="2.2" stroke-linecap="round"/><path d="M12 13.5l3 2" fill="none" stroke="#e11d48" stroke-width="2.2" stroke-linecap="round"/></svg>',
  home: `<svg viewBox="0 0 24 24" aria-hidden="true">${CASTLE('#bfdbfe')}<path d="M12 9V3l5 2-5 2" fill="#38bdf8" stroke="#1f2937" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
};
const MARK_OK = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#22c55e" stroke="#14532d" stroke-width="1.5"/><path d="M4.5 8.3l2.4 2.4 4.6-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MARK_FAIL = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#e5e7eb" stroke="#6b7280" stroke-width="1.5"/><path d="M5 8h6" stroke="#6b7280" stroke-width="2" stroke-linecap="round"/></svg>';

const CARD_SECONDS = 5;

/** Icon key for a goal. @param {{type: string, kind?: string}} goal */
function iconKey(goal) { return goal.type === 'use' ? goal.kind : goal.type; }
/** Translation key (under features.goals) for a goal caption. */
function captionKey(goal) { return goal.type === 'use' ? `use_${goal.kind}` : goal.type; }
/** m:ss text. */
function clock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function createFeature(ctx) {
  injectStyle('pip-goals-style', GOALS_CSS);
  injectStyle('pip-medal-style', MEDAL_CSS);
  const caption = (goal) => ctx.t(`features.goals.${captionKey(goal)}`, { time: clock(goal.seconds || 0), n: goal.min || 0 });

  const badge = document.createElement('button');
  badge.type = 'button';
  badge.className = 'pip-goal-badge';
  badge.hidden = true;
  const badgeIcon = document.createElement('span');
  badgeIcon.className = 'pip-goal-icon';
  const badgeNum = document.createElement('span');
  badgeNum.className = 'pip-goal-num';
  const badgeMark = document.createElement('span');
  badgeMark.className = 'pip-goal-mark';
  badge.append(badgeIcon, badgeNum, badgeMark);

  // The card is named by the words on it; the badge also says its number.
  const card = document.createElement('div');
  card.className = 'pip-goal-card';
  card.hidden = true;
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  const cardIcon = document.createElement('span');
  cardIcon.className = 'pip-goal-icon';
  const cardText = document.createElement('span');
  cardText.className = 'pip-goal-text';
  const cardKicker = document.createElement('small');
  const cardLine = document.createElement('strong');
  cardText.append(cardKicker, cardLine);
  card.append(cardIcon, cardText);

  const ring = document.createElement('div');
  ring.className = 'pip-goal-ring';
  ring.hidden = true;

  ctx.layer.append(badge, ring);
  (ctx.bannerStack || ctx.layer).append(card);

  let goal = null;
  let tracker = null;
  let cardLeft = 0;
  let sinceRefresh = 0;
  let shownState = '';
  let shownNum = '';
  let ringShown = false;
  let ringX = -9999;
  let ringY = -9999;

  function showCard() {
    if (!goal) return;
    card.hidden = false;
    // Force a frame between hidden → visible so the fade runs.
    card.classList.add('is-on');
    cardLeft = CARD_SECONDS;
  }
  function hideCard() { card.classList.remove('is-on'); cardLeft = 0; }
  // The first touch on the board takes the card away and does what it does.
  const canvas = document.getElementById('game-canvas');
  canvas?.addEventListener('pointerdown', hideCard, true);
  badge.addEventListener('click', showCard);
  card.addEventListener('click', hideCard);
  card.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') hideCard(); });

  function refresh(game) {
    if (!goal || !game) return;
    const time = game.time;
    tracker.tick(game);
    const state = tracker.status(time);
    let num = '';
    if (goal.type === 'timer') num = clock(Math.max(0, goal.seconds - time));
    else if (goal.type === 'home') { const troops = tracker.progress(); num = troops === null ? '' : String(troops); }
    if (state !== shownState) {
      shownState = state;
      badge.dataset.state = state;
      badgeMark.innerHTML = state === 'ok' && goal.type !== 'timer' && goal.type !== 'home' ? MARK_OK : state === 'failed' ? MARK_FAIL : '';
    }
    if (num !== shownNum) { shownNum = num; badgeNum.textContent = num; nameBadge(); }
  }

  // A number on the badge is part of its name, so it can be said aloud.
  function nameBadge() {
    if (!goal) return;
    const words = `${ctx.t('features.goals.title')}: ${caption(goal)}`;
    badge.setAttribute('aria-label', shownNum ? `${words}, ${shownNum}` : words);
  }

  function placeRing(game) {
    const show = goal && goal.type === 'rescue' && game && game.phase === 'playing' && tracker.status(game.time) === 'pending';
    if (!show) { if (ringShown) { ring.hidden = true; ringShown = false; } return; }
    const pos = ctx.fortScreen(goal.target);
    if (!pos.visible) { if (ringShown) { ring.hidden = true; ringShown = false; } return; }
    if (!ringShown) { ring.hidden = false; ringShown = true; ringX = -9999; }
    if (Math.abs(ringX - pos.x) > 0.5 || Math.abs(ringY - pos.y) > 0.5) {
      ringX = pos.x; ringY = pos.y;
      ring.style.transform = `translate(${Math.round(pos.x)}px, ${Math.round(pos.y)}px)`;
    }
  }

  function syncLocale() {
    if (goal) {
      const text = caption(goal);
      nameBadge();
      cardKicker.textContent = `${ctx.t('features.goals.title')} · ${ctx.t('features.goals.optional')}`;
      cardLine.textContent = text;
    }
    const levelGrid = document.getElementById('level-grid');
    if (levelGrid) {
      const medalLabel = ctx.t('features.goals.medal');
      for (const medal of levelGrid.querySelectorAll('.level-medal')) {
        medal.setAttribute('aria-label', medalLabel);
      }
    }
  }

  function startLevel(level, game) {
    goal = assignGoal(level);
    tracker = createGoalTracker(goal);
    shownState = ''; shownNum = '';
    badgeMark.innerHTML = ''; badgeNum.textContent = '';
    ring.hidden = true; ringShown = false;
    if (!goal) { goal = null; badge.hidden = true; hideCard(); return; }
    const key = iconKey(goal);
    badgeIcon.innerHTML = ICONS[key];
    cardIcon.innerHTML = ICONS[key];
    syncLocale();
    badge.hidden = false;
    showCard();
    refresh(game);
  }

  /** The finished island's challenge: met or not. Null before the end and after a lost battle. */
  let outcome = null;

  // The medal goes into the save with the stars: the card only comes later.
  function keepMedal(game) {
    if (!goal || !game) return;
    tracker.tick(game);
    if (tracker.result(true, game.time)) awardMedal(ctx.store, levelIdOf);
  }

  function addResultBadge() {
    const modal = document.getElementById('modal-card');
    if (!goal || !outcome || !modal || modal.querySelector('.pip-goal-result')) return;
    const { met, shown } = outcome;
    outcome.shown = true;
    const row = document.createElement('div');
    row.className = `pip-goal-result${met ? '' : ' is-pending'}`;
    const medal = document.createElement('span');
    medal.className = 'pip-goal-medal';
    const tier = medalTier(levelIdOf);
    if (met) {
      medal.classList.add('is-medal');
      const picture = medalSVG({ tier, emblem: ICONS[iconKey(goal)], label: ctx.t('features.goals.medal') });
      // It drops in and rings once; a card drawn again has it hanging there.
      medal.innerHTML = shown ? picture : medalReveal(picture);
      // The bell figure lands with the drop-in (after the win jingle has started).
      if (!shown) setTimeout(() => ctx.audio?.medal?.(tier), ctx.calmMotion?.() ? 900 : 1650);
    } else medal.innerHTML = ICONS[iconKey(goal)];
    const text = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = ctx.t(met ? 'features.goals.done' : 'features.goals.again');
    const sub = document.createElement('span');
    sub.textContent = caption(goal);
    text.append(strong, sub);
    row.append(medal, text);
    const strip = modal.querySelector('.result-rewards');
    const anchor = modal.querySelector('.result-stats') || modal.querySelector('.modal-actions');
    if (strip) strip.appendChild(row);
    else if (anchor) anchor.before(row); else modal.appendChild(row);
  }
  let levelIdOf = 0;

  // Level map: a tiny medal next to the stars. Idempotent, so our own edits never loop.
  function decorateMap() {
    const grid = document.getElementById('level-grid');
    if (!grid || !ctx.store.medals) return;
    for (const button of grid.querySelectorAll('.level-button')) {
      const row = button.querySelector('.level-stars');
      if (!row) continue;
      const id = parseInt((button.querySelector('.level-index') || {}).textContent, 10);
      const has = row.querySelector('.level-medal');
      if (id && ctx.store.medals[id] === true) {
        if (has) continue;
        const medal = document.createElement('span');
        medal.className = 'level-medal';
        medal.setAttribute('role', 'img');
        medal.setAttribute('aria-label', ctx.t('features.goals.medal'));
        medal.innerHTML = medalMiniSVG({ tier: medalTier(id) });
        row.appendChild(medal);
      } else if (has) has.remove();
    }
  }
  let observer = null;
  const grid = document.getElementById('level-grid');
  if (grid && typeof MutationObserver === 'function') {
    let queued = false;
    observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; decorateMap(); });
    });
    observer.observe(grid, { childList: true, subtree: true });
    decorateMap();
  }

  return {
    onEvent(name, payload) {
      if (name === 'levelStart') { levelIdOf = payload.level.id; startLevel(payload.level, payload.game); }
      else if (name === 'capture') tracker?.onCapture(payload);
      else if (name === 'won') keepMedal(payload.game);
      else if (name === 'resultDrawn') addResultBadge();
      else if (name === 'levelEnd') {
        outcome = goal && payload.result?.won ? { met: tracker.result(true, payload.result.time), shown: false } : null;
        badge.hidden = true; hideCard(); ring.hidden = true; ringShown = false;
      } else if (name === 'menu') { goal = null; badge.hidden = true; hideCard(); ring.hidden = true; ringShown = false; }
      else if (name === 'locale') syncLocale();
    },
    update(dt) {
      if (!goal) return;
      const game = ctx.getGame();
      if (cardLeft > 0) {
        cardLeft -= dt;
        if (cardLeft <= 0) hideCard();
      }
      sinceRefresh += dt;
      if (sinceRefresh >= 0.25 && game) { sinceRefresh = 0; refresh(game); }
      placeRing(game);
    },
    holdsTime() { return cardLeft > 0; },
    dispose() {
      canvas?.removeEventListener('pointerdown', hideCard, true);
      observer?.disconnect(); badge.remove(); card.remove(); ring.remove();
    },
  };
}
