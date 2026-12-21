/**
 * @file R14 — fort emotes. Small icon bubbles over forts from engine events:
 * ★ when the child captures a fort, ♥ when one of their forts reaches a higher
 * tier. ("!" for incoming attacks lives in incoming.js.) Max 2 at once, 1.5 s
 * each, rate-limited (emotes-logic.js), pooled DOM, calm-motion aware. Icons are
 * decorative (aria-hidden): the toasts/coach already say it in words.
 */
import { EMOTES_CSS } from './emotes-css.js';
import { MAX_EMOTES, createEmoteLimiter } from './emotes-logic.js';

const STAR = '<svg class="e-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" fill="#fff" stroke="#173f45" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const HEART = '<svg class="e-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-8.5-5.2-8.5-11.2A4.8 4.8 0 0 1 12 7a4.8 4.8 0 0 1 8.5 2.8C20.5 15.8 12 21 12 21z" fill="#fff" stroke="#173f45" stroke-width="1.6" stroke-linejoin="round"/></svg>';

function injectStyle(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

export function createFeature(ctx) {
  injectStyle('pip-emotes-style', EMOTES_CSS);
  const pool = [];
  for (let i = 0; i < MAX_EMOTES; i++) {
    const el = document.createElement('div');
    el.className = 'pip-emote';
    el.setAttribute('aria-hidden', 'true');
    const bubble = document.createElement('span');
    bubble.innerHTML = STAR + HEART;
    el.appendChild(bubble);
    ctx.layer.appendChild(el);
    pool.push({ el, id: null, x: NaN, y: NaN, visible: true });
  }
  let clock = 0;

  const limiter = createEmoteLimiter({
    onShow(slot, id, kind) {
      const item = pool[slot];
      item.id = id;
      item.x = NaN;
      item.el.dataset.kind = kind;
      item.el.classList.toggle('is-calm', ctx.calmMotion());
      item.el.classList.add('is-on');
    },
    onHide(slot) {
      const item = pool[slot];
      item.id = null;
      item.el.classList.remove('is-on');
    },
  });

  return {
    onEvent(name, payload) {
      if (name === 'capture') {
        if (payload.by === 'player' && payload.tower) limiter.request(payload.tower.id, 'star', clock);
      } else if (name === 'tierUp') {
        if (payload.tower?.owner === 'player') limiter.request(payload.tower.id, 'heart', clock);
      } else if (name === 'levelStart' || name === 'levelEnd' || name === 'menu') {
        limiter.clear();
      }
    },
    update(dt) {
      clock += dt;
      if (limiter.active === 0) return;
      limiter.tick(clock);
      for (const item of pool) {
        if (item.id === null) continue;
        const point = ctx.fortScreen(item.id);
        const visible = Boolean(point.visible);
        if (visible !== item.visible) {
          item.visible = visible;
          item.el.style.visibility = visible ? '' : 'hidden';
        }
        if (point.x !== item.x || point.y !== item.y) {
          item.x = point.x;
          item.y = point.y;
          item.el.style.transform = `translate(${point.x}px, ${point.y}px)`;
        }
      }
    },
    dispose() { for (const item of pool) item.el.remove(); },
  };
}
