/**
 * @file R2 — Pip's hint paw. A small paw button fades in when the child seems
 * stuck (20 s without an open stream, or 2 losses on the same island). Tapping
 * it highlights ONE good move (source → target); it never plays the move.
 * Read-only: uses `suggestMove` from hint-paw-logic.js. Calm motion: no bobbing,
 * no marching dashes.
 */
import { registerFeatureMessages } from '../i18n.js';
import { HINT_PAW_CSS } from './hint-paw-css.js';
import { createOfferTracker, suggestMove } from './hint-paw-logic.js';

registerFeatureMessages('hintPaw', {
  nl: { label: 'Pips pootje: laat een tip zien', move: 'Probeer deze zet!', wait: 'Wacht op meer troepen' },
  fr: { label: 'La patte de Pip : montre un conseil', move: 'Essaie ce coup !', wait: 'Attends plus de troupes' },
  de: { label: 'Pips Pfötchen: zeig einen Tipp', move: 'Probier diesen Zug!', wait: 'Warte auf mehr Truppen' },
  en: { label: "Pip's paw: show a hint", move: 'Try this move!', wait: 'Wait for more troops' },
});

const SHOW_SECONDS = 6;
const SVG_NS = 'http://www.w3.org/2000/svg';

function injectStyle(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

export function createFeature(ctx) {
  injectStyle('pip-paw-style', HINT_PAW_CSS);
  const tracker = createOfferTracker();
  const calm = () => ctx.calmMotion();

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pip-paw';
  button.textContent = '\u{1F43E}';
  button.setAttribute('aria-label', ctx.t('features.hintPaw.label'));
  button.tabIndex = -1;
  const line = document.createElement('div');
  line.className = 'pip-paw-line';
  line.setAttribute('role', 'status');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'pip-paw-svg');
  svg.setAttribute('aria-hidden', 'true');
  const arrow = document.createElementNS(SVG_NS, 'line');
  svg.appendChild(arrow);
  const ringFrom = document.createElement('div');
  ringFrom.className = 'pip-paw-ring';
  const ringTo = document.createElement('div');
  ringTo.className = 'pip-paw-ring is-to';
  ringFrom.setAttribute('aria-hidden', 'true');
  ringTo.setAttribute('aria-hidden', 'true');
  ctx.layer.append(svg, ringFrom, ringTo, line, button);

  let idle = 0;
  let offered = false;
  let paused = false;
  let showLeft = 0;
  let move = null;
  // Last painted coordinates, so DOM writes happen only when something moved.
  const painted = { fx: NaN, fy: NaN, tx: NaN, ty: NaN };

  function setOffered(on) {
    offered = on;
    button.classList.toggle('is-on', on);
    button.tabIndex = on ? 0 : -1;
  }
  function endHighlight() {
    showLeft = 0;
    move = null;
    svg.classList.remove('is-on');
    ringFrom.classList.remove('is-on');
    ringTo.classList.remove('is-on');
    line.classList.remove('is-on');
  }
  function reset() { setOffered(false); endHighlight(); idle = 0; }

  button.addEventListener('click', () => {
    const game = ctx.getGame();
    setOffered(false);
    tracker.markUsed(idle);
    move = game ? suggestMove(game) : null;
    line.textContent = ctx.t(move ? 'features.hintPaw.move' : 'features.hintPaw.wait');
    line.classList.add('is-on');
    showLeft = move ? SHOW_SECONDS : 3;
    if (move) {
      svg.classList.toggle('is-calm', calm());
      svg.classList.add('is-on');
      ringFrom.classList.add('is-on');
      ringTo.classList.add('is-on');
      painted.fx = NaN;
    }
  });

  return {
    onEvent(name, payload) {
      if (name === 'levelStart') {
        reset();
        tracker.startLevel(payload.level?.id);
      } else if (name === 'levelEnd') {
        tracker.endLevel(ctx.getLevel()?.id, Boolean(payload.result?.won));
        reset();
      } else if (name === 'menu') {
        reset();
      } else if (name === 'pause') {
        paused = true;
      } else if (name === 'resume') {
        paused = false;
      } else if (name === 'stream' && payload.owner === 'player' && payload.action === 'opened') {
        tracker.playerActed();
        idle = 0;
        setOffered(false);
        endHighlight();
      } else if (name === 'idle') {
        idle = payload.seconds;
        if (!offered && !paused && !move && tracker.shouldOffer(idle)) {
          button.classList.toggle('is-calm', calm());
          setOffered(true);
        }
      } else if (name === 'locale') {
        button.setAttribute('aria-label', ctx.t('features.hintPaw.label'));
        if (showLeft > 0) {
          line.textContent = ctx.t(move ? 'features.hintPaw.move' : 'features.hintPaw.wait');
        }
      }
    },
    update(dt) {
      if (showLeft <= 0) return;
      showLeft -= dt;
      if (showLeft <= 0) { endHighlight(); return; }
      if (!move) return;
      const from = ctx.fortScreen(move.from);
      const fx = from.x;
      const fy = from.y;
      const fromVisible = from.visible;
      const to = ctx.fortScreen(move.to);
      if (fx === painted.fx && fy === painted.fy && to.x === painted.tx && to.y === painted.ty) return;
      painted.fx = fx; painted.fy = fy; painted.tx = to.x; painted.ty = to.y;
      const visible = fromVisible && to.visible;
      svg.style.visibility = ringFrom.style.visibility = ringTo.style.visibility = visible ? 'visible' : 'hidden';
      arrow.setAttribute('x1', fx); arrow.setAttribute('y1', fy);
      arrow.setAttribute('x2', to.x); arrow.setAttribute('y2', to.y);
      ringFrom.style.transform = `translate(${fx}px, ${fy}px)`;
      ringTo.style.transform = `translate(${to.x}px, ${to.y}px)`;
    },
    dispose() {
      button.remove(); line.remove(); svg.remove(); ringFrom.remove(); ringTo.remove();
    },
  };
}
