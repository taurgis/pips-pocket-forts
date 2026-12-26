/**
 * @file R4 — "Incoming!" telegraph. A soft "!" bubble hovers over a player fort
 * while enemy troops are heading for it (open enemy stream or a big wave).
 * At most 3 bubbles, rate-limited, hidden when the threat or the fort is gone.
 * Also shows calm "Pip senses an attack soon" chips immediately on `aiIntent`
 * (`gathering` → `launch`/`cancel`), pooled up to `MAX_BUBBLES` (3) distinct
 * player forts while multiple enemies targeting the same fort share one chip.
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
  de: { bubble: 'Der Feind kommt', sense: 'Pip spürt: Gleich kommt ein Angriff' },
  en: { bubble: 'Enemy troops incoming', sense: 'Pip senses an attack soon' },
});

const SCAN_EVERY = 0.3;

export function createFeature(ctx) {
  injectStyle('pip-incoming-style', INCOMING_CSS);
  // Pooled DOM: MAX_BUBBLES bubbles + MAX_BUBBLES "senses" chips, created once.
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
  const sensePool = [];
  for (let i = 0; i < MAX_BUBBLES; i++) {
    const el = document.createElement('div');
    el.className = 'pip-sense';
    el.setAttribute('role', 'status');
    ctx.layer.appendChild(el);
    sensePool.push({ el, id: null, x: NaN, y: NaN, visible: true });
  }

  const threats = new Set();
  const counts = new Map();
  const intentsByTarget = new Map();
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

  function isPlayerFort(game, targetId) {
    if (!game || !targetId) return false;
    for (const tower of game.towers) {
      if (tower.id === targetId) return tower.owner === 'player';
    }
    return false;
  }

  function positionSense(slot) {
    const point = ctx.fortScreen(slot.id);
    if (!point) return;
    const visible = Boolean(point.visible);
    if (visible !== slot.visible) {
      slot.visible = visible;
      slot.el.style.visibility = visible ? '' : 'hidden';
    }
    // Chip sits below the fort so it never collides with a "!" bubble.
    if (point.x !== slot.x || point.y !== slot.y) {
      slot.x = point.x;
      slot.y = point.y;
      slot.el.style.transform = `translate(${point.x}px, ${point.y + 40}px) translateX(-50%)`;
    }
  }

  function showSense(targetId) {
    if (sensePool.some((slot) => slot.id === targetId)) return;
    const slot = sensePool.find((item) => item.id === null);
    if (!slot) return;
    slot.id = targetId;
    slot.x = NaN;
    slot.y = NaN;
    slot.el.textContent = ctx.t('features.incoming.sense');
    slot.el.classList.add('is-on');
    positionSense(slot);
  }

  function hideSense(targetId) {
    const slot = sensePool.find((item) => item.id === targetId);
    if (!slot) return;
    slot.id = null;
    slot.x = NaN;
    slot.y = NaN;
    slot.el.classList.remove('is-on');
    const game = ctx.getGame();
    for (const id of intentsByTarget.keys()) {
      if (sensePool.some((item) => item.id === id)) continue;
      if (isPlayerFort(game, id)) {
        showSense(id);
        break;
      }
    }
  }

  function handleIntent(event) {
    if (!event || !event.target || !event.owner) return;
    if (event.phase === 'gathering') {
      const game = ctx.getGame();
      if (!isPlayerFort(game, event.target)) return;
      let owners = intentsByTarget.get(event.target);
      if (!owners) {
        owners = new Set();
        intentsByTarget.set(event.target, owners);
      }
      owners.add(event.owner);
      showSense(event.target);
      return;
    }
    const owners = intentsByTarget.get(event.target);
    if (!owners) return;
    owners.delete(event.owner);
    if (owners.size === 0) {
      intentsByTarget.delete(event.target);
      hideSense(event.target);
    }
  }

  function clearTarget(targetId) {
    if (!targetId) return;
    intentsByTarget.delete(targetId);
    hideSense(targetId);
  }

  function reset() {
    tracker.clear();
    threats.clear();
    intentsByTarget.clear();
    for (const slot of sensePool) {
      slot.id = null;
      slot.x = NaN;
      slot.y = NaN;
      slot.el.classList.remove('is-on');
    }
    clock = 0;
    sinceScan = SCAN_EVERY;
  }

  return {
    onEvent(name, event) {
      if (name === 'levelStart' || name === 'levelEnd' || name === 'menu') {
        reset();
      } else if (name === 'aiIntent') {
        handleIntent(event);
      } else if (name === 'capture' && event?.by !== 'player') {
        clearTarget(event?.tower?.id);
      } else if (name === 'locale') {
        const bubbleLabel = ctx.t('features.incoming.bubble');
        for (const slot of pool) slot.el.setAttribute('aria-label', bubbleLabel);
        const senseText = ctx.t('features.incoming.sense');
        for (const slot of sensePool) {
          if (slot.id !== null) {
            slot.el.textContent = senseText;
            slot.x = NaN;
          }
        }
      }
    },
    update(dt) {
      const game = ctx.getGame();
      if (!game) return;
      // Nothing to warn about once the battle is decided: the island is for the forts.
      if (game.phase === 'won' || game.phase === 'lost') { reset(); return; }
      clock += dt;
      sinceScan += dt;
      if (sinceScan >= SCAN_EVERY) {
        sinceScan = 0;
        tracker.sync(scanThreats(game, threats, counts), clock);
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
      for (const slot of sensePool) {
        if (slot.id === null) continue;
        if (!isPlayerFort(game, slot.id)) {
          clearTarget(slot.id);
          continue;
        }
        positionSense(slot);
      }
    },
    dispose() {
      for (const slot of pool) slot.el.remove();
      for (const slot of sensePool) slot.el.remove();
    },
  };
}
