/**
 * @file R4 — "Incoming!" telegraph. A soft "!" bubble hovers over a player fort
 * while enemy troops are heading for it (open enemy stream or a big wave).
 * At most 3 bubbles, rate-limited, hidden when the threat or the fort is gone.
 * Also shows a calm "Pip senses an attack soon" chip when `game.aiIntent`
 * (`{ type: 'gathering', targetId, eta }`) is present; no-op when absent.
 * No audio cue: AudioManager has no gentle alert cue and this feature adds no
 * new audio code. Calm motion: no pulse.
 */
import { registerFeatureMessages } from '../i18n.js';
import { INCOMING_CSS } from './incoming-css.js';
import { MAX_BUBBLES, createBubbleTracker, scanThreats } from './incoming-logic.js';
import { injectStyle } from './inject-style.js';

registerFeatureMessages('incoming', {
  nl: { bubble: 'Vijand komt eraan', sense: 'Pip voelt een aanval aankomen' },
  fr: { bubble: "L'ennemi arrive", sense: 'Pip sent une attaque arriver' },
  de: { bubble: 'Der Feind kommt', sense: 'Pip spürt bald einen Angriff' },
  en: { bubble: 'Enemy troops incoming', sense: 'Pip senses an attack soon' },
});

const SCAN_EVERY = 0.3;

export function createFeature(ctx) {
  injectStyle('pip-incoming-style', INCOMING_CSS);
  // Pooled DOM: MAX_BUBBLES bubbles + one "senses" chip, created once.
  const pool = [];
  for (let i = 0; i < MAX_BUBBLES; i++) {
    const el = document.createElement('div');
    el.className = 'pip-incoming';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', ctx.t('features.incoming.bubble'));
    const mark = document.createElement('span');
    mark.textContent = '!';
    el.appendChild(mark);
    ctx.layer.appendChild(el);
    pool.push({ el, id: null, x: NaN, y: NaN, visible: true });
  }
  const sense = document.createElement('div');
  sense.className = 'pip-sense';
  sense.setAttribute('role', 'status');
  ctx.layer.appendChild(sense);
  const senseState = { id: null, x: NaN, y: NaN, visible: true };

  const threats = new Set();
  const counts = new Map();
  let clock = 0;
  let sinceScan = SCAN_EVERY;

  const tracker = createBubbleTracker({
    onShow(id) {
      const slot = pool.find((item) => item.id === null);
      if (!slot) return;
      slot.id = id;
      slot.x = NaN;
      slot.el.classList.toggle('is-calm', ctx.calmMotion());
      slot.el.classList.add('is-on');
    },
    onHide(id) {
      const slot = pool.find((item) => item.id === id);
      if (!slot) return;
      slot.id = null;
      slot.el.classList.remove('is-on');
    },
  });

  function place(el, state, point) {
    if (point.x === state.x && point.y === state.y) return;
    state.x = point.x;
    state.y = point.y;
    el.style.transform = `translate(${point.x}px, ${point.y}px)`;
  }

  function updateSense(game) {
    const intent = game?.aiIntent;
    const target = intent && intent.type === 'gathering' && intent.targetId
      ? game.towers.find((tower) => tower.id === intent.targetId) : null;
    if (!target || target.owner !== 'player') {
      if (senseState.id !== null) { senseState.id = null; sense.classList.remove('is-on'); }
      return;
    }
    if (senseState.id !== target.id) {
      senseState.id = target.id;
      senseState.x = NaN;
      sense.textContent = ctx.t('features.incoming.sense');
      sense.classList.add('is-on');
    }
  }

  function reset() {
    tracker.clear();
    threats.clear();
    senseState.id = null;
    sense.classList.remove('is-on');
    clock = 0;
    sinceScan = SCAN_EVERY;
  }

  return {
    onEvent(name) {
      if (name === 'levelStart' || name === 'levelEnd' || name === 'menu') reset();
      else if (name === 'locale') {
        const bubbleLabel = ctx.t('features.incoming.bubble');
        for (const slot of pool) slot.el.setAttribute('aria-label', bubbleLabel);
        if (senseState.id !== null) {
          sense.textContent = ctx.t('features.incoming.sense');
          senseState.x = NaN;
        }
      }
    },
    update(dt) {
      const game = ctx.getGame();
      if (!game) return;
      clock += dt;
      sinceScan += dt;
      if (sinceScan >= SCAN_EVERY) {
        sinceScan = 0;
        tracker.sync(scanThreats(game, threats, counts), clock);
        updateSense(game);
      }
      for (const slot of pool) {
        if (slot.id === null) continue;
        const point = ctx.fortScreen(slot.id);
        const visible = Boolean(point.visible);
        if (visible !== slot.visible) {
          slot.visible = visible;
          slot.el.style.visibility = visible ? '' : 'hidden';
        }
        place(slot.el, slot, point);
      }
      if (senseState.id !== null) {
        const point = ctx.fortScreen(senseState.id);
        const visible = Boolean(point.visible);
        if (visible !== senseState.visible) {
          senseState.visible = visible;
          sense.style.visibility = visible ? '' : 'hidden';
        }
        // Chip sits below the fort so it never collides with a "!" bubble.
        if (point.x !== senseState.x || point.y !== senseState.y) {
          senseState.x = point.x;
          senseState.y = point.y;
          sense.style.transform = `translate(${point.x}px, ${point.y + 40}px) translateX(-50%)`;
        }
      }
    },
    dispose() {
      for (const slot of pool) slot.el.remove();
      sense.remove();
    },
  };
}
