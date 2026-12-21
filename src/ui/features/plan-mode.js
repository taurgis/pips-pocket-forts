/**
 * @file R11 — "think time" (plan mode). A 56 px hourglass button freezes the
 * simulation (and so the computer opponent) but leaves the board fully
 * interactive: forts can be selected, forecast chips show, camera moves. Paths
 * the child draws are queued as dashed ghost lines and only open when time
 * resumes (▶ button or tapping the button again) via the real `toggleStream`.
 * No modal covers the board; the pause menu is untouched. Calm motion: ghost
 * lines do not march. Pooled DOM, no per-frame allocation.
 */
import { registerFeatureMessages } from '../i18n.js';
import { PLAN_CSS } from './plan-mode-css.js';
import { MAX_QUEUED, createPlanQueue } from './plan-logic.js';
import { injectStyle } from './inject-style.js';

registerFeatureMessages('plan', {
  nl: { think: 'Denktijd: zet de tijd stil', resume: 'Verder spelen', banner: 'Denktijd, de tijd staat stil', queued: 'Klaar: {n}' },
  fr: { think: 'Temps de réflexion : arrête le temps', resume: 'Reprendre le jeu', banner: 'Temps de réflexion, le temps est arrêté', queued: 'Prêts : {n}' },
  de: { think: 'Denkzeit: Zeit anhalten', resume: 'Weiterspielen', banner: 'Denkzeit, die Zeit steht still', queued: 'Bereit: {n}' },
  en: { think: 'Think time: stop the clock', resume: 'Keep playing', banner: 'Think time, the clock is stopped', queued: 'Ready: {n}' },
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const GLASS = '<svg class="t-glass" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12M6 21h12M7 3c0 5 3 6.5 5 9-2 2.5-5 4-5 9M17 3c0 5-3 6.5-5 9 2 2.5 5 4 5 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M9 19c.8-1.6 2-2.4 3-2.4s2.2.8 3 2.4z" fill="currentColor"/></svg>';
const PLAY = '<svg class="t-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';

export function createFeature(ctx) {
  injectStyle('pip-think-style', PLAN_CSS);
  const queue = createPlanQueue();

  const tint = document.createElement('div');
  tint.className = 'pip-think-tint';
  tint.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'pip-think-svg');
  svg.setAttribute('aria-hidden', 'true');
  const slots = [];
  for (let i = 0; i < MAX_QUEUED; i++) {
    const line = document.createElementNS(SVG_NS, 'line');
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('r', '7');
    line.style.display = dot.style.display = 'none';
    svg.append(line, dot);
    slots.push({
      line,
      dot,
      ax: NaN,
      ay: NaN,
      bx: NaN,
      by: NaN,
      visible: false,
      severs: false,
    });
  }
  const banner = document.createElement('div');
  banner.className = 'pip-think-banner';
  banner.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pip-think';
  button.innerHTML = `${GLASS}${PLAY}<span class="pip-think-count"></span>`;
  const count = button.querySelector('.pip-think-count');
  const tip = document.createElement('div');
  tip.className = 'pip-think-tip';
  tip.setAttribute('role', 'status');
  const tipText = document.createElement('span');
  tipText.className = 'pip-think-tip-text';
  const tipClose = document.createElement('button');
  tipClose.type = 'button';
  tipClose.className = 'pip-think-tip-close';
  tipClose.textContent = '\u00d7';
  tip.append(tipText, tipClose);
  ctx.layer.append(tint, svg, tip, button);
  (ctx.bannerStack || ctx.layer).append(banner);

  let planning = false;
  let drawn = 0;

  function label() {
    button.setAttribute('aria-label', ctx.t(planning ? 'features.plan.resume' : 'features.plan.think'));
    button.setAttribute('aria-pressed', planning ? 'true' : 'false');
    tipText.textContent = ctx.t('features.plan.think');
    tipClose.setAttribute('aria-label', ctx.t('common.close'));
  }
  function hideTip() {
    tip.classList.remove('is-on');
  }
  function showTip() {
    label();
    tip.classList.add('is-on');
  }
  function markPlanModeSeen() {
    hideTip();
    if (ctx.store && !ctx.store.planModeSeen) {
      ctx.store.planModeSeen = true;
      ctx.save?.();
    }
  }
  function paintCount() {
    count.textContent = String(queue.size);
    count.classList.toggle('has-items', queue.size > 0);
    banner.textContent = queue.size > 0
      ? `${ctx.t('features.plan.banner')} · ${ctx.t('features.plan.queued', { n: queue.size })}`
      : ctx.t('features.plan.banner');
  }
  function hideGhosts() {
    for (let i = 0; i < drawn; i++) {
      const slot = slots[i];
      if (slot.visible) {
        slot.visible = false;
        slot.line.style.display = slot.dot.style.display = 'none';
      }
    }
    drawn = 0;
  }

  function enter() {
    const game = ctx.getGame();
    if (planning || !game || game.phase !== 'playing') return;
    planning = true;
    ctx.plan.setFrozen(true);
    ctx.plan.setIntercept(intercept);
    svg.classList.toggle('is-calm', ctx.calmMotion());
    button.classList.add('is-planning');
    tint.classList.add('is-on');
    banner.classList.add('is-on');
    paintCount();
    label();
  }
  function leave(apply) {
    if (!planning) return;
    planning = false;
    ctx.plan.setIntercept(null);
    const game = ctx.getGame();
    if (apply && game && queue.size > 0) {
      const tally = queue.apply(game);
      if (tally.opened + tally.severed > 0) ctx.audio.drag?.();
    }
    queue.clear();
    ctx.plan.setFrozen(false);
    button.classList.remove('is-planning');
    tint.classList.remove('is-on');
    banner.classList.remove('is-on');
    hideGhosts();
    label();
  }
  function intercept(from, to) {
    const result = queue.toggle(ctx.getGame(), from, to);
    paintCount();
    ctx.audio.click?.();
    return result;
  }
  function reset() {
    leave(false);
    hideTip();
    button.classList.remove('is-ready');
  }

  const onLocale = () => {
    label();
    if (planning) paintCount();
  };
  document.addEventListener?.('pip:locale', onLocale);
  tipClose.addEventListener('click', () => {
    markPlanModeSeen();
    ctx.audio?.click?.();
  });
  button.addEventListener('click', () => {
    markPlanModeSeen();
    if (planning) leave(true);
    else enter();
  });
  label();

  return {
    onEvent(name) {
      if (name === 'levelStart') {
        leave(false);
        const ready = typeof ctx.getLevel === 'function' ? Number(ctx.getLevel()?.id) >= 2 : true;
        button.classList.toggle('is-ready', ready);
        if (ready && !ctx.store?.planModeSeen) showTip();
        else hideTip();
      } else if (name === 'levelEnd' || name === 'menu') reset();
      else if (name === 'locale') {
        label();
        if (planning) paintCount();
      }
    },
    update() {
      if (!planning) return;
      const game = ctx.getGame();
      if (!game || game.phase !== 'playing') { reset(); return; }
      const items = queue.items;
      const total = items.length;
      for (let i = 0; i < total; i++) {
        const a = ctx.fortScreen(items[i].from);
        const ax = a.x;
        const ay = a.y;
        const aVisible = a.visible;
        const b = ctx.fortScreen(items[i].to);
        const bx = b.x;
        const by = b.y;
        const show = Boolean(aVisible && b.visible);
        const slot = slots[i];
        const { line, dot } = slot;
        if (slot.visible !== show) {
          slot.visible = show;
          line.style.display = dot.style.display = show ? '' : 'none';
        }
        if (!show) continue;
        if (slot.ax !== ax) { slot.ax = ax; line.setAttribute('x1', ax); }
        if (slot.ay !== ay) { slot.ay = ay; line.setAttribute('y1', ay); }
        if (slot.bx !== bx) { slot.bx = bx; line.setAttribute('x2', bx); dot.setAttribute('cx', bx); }
        if (slot.by !== by) { slot.by = by; line.setAttribute('y2', by); dot.setAttribute('cy', by); }
        const severs = Boolean(items[i].severs);
        if (slot.severs !== severs) {
          slot.severs = severs;
          line.classList.toggle('is-sever', severs);
          dot.classList.toggle('is-sever', severs);
        }
      }
      for (let i = total; i < drawn; i++) {
        const slot = slots[i];
        if (slot.visible) {
          slot.visible = false;
          slot.line.style.display = slot.dot.style.display = 'none';
        }
      }
      drawn = total;
    },
    dispose() {
      leave(false);
      document.removeEventListener?.('pip:locale', onLocale);
      tint.remove(); svg.remove(); banner.remove(); tip.remove(); button.remove();
    },
  };
}
