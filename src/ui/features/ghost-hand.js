/**
 * @file Ghost-hand tutorial (R1): a friendly paw drags from the child's fort
 * to the suggested target so pre-readers can *see* what to do.
 *
 * Levels 1–3 and the first bridge / tunnel / balloon level (from level data).
 * Hidden the moment the child opens a stream; returns after RETURN_IDLE
 * seconds without one; retires for the session after two successful captures
 * per tutorial key. Presentation only: pointer-events none, no game changes.
 * Calm motion → static rings + arrow, no animation.
 */
import './ghost-hand.css';
import { registerFeatureMessages } from '../i18n.js';
import {
  findMechanicIntros, tutorialKind, pickSuggestion, createGhostMachine,
} from './ghost-hand-logic.js';

registerFeatureMessages('ghostHand', {
  nl: { drag: 'Sleep naar het buurfort!', tap: 'Tik op het buurfort!', bridge: 'Brug = sneller!', tunnel: 'Tunnel = onder de grond!', balloon: 'Ballon vliegt overal heen!' },
  fr: { drag: 'Glisse vers le fort voisin !', tap: 'Touche le fort voisin !', bridge: 'Pont = plus rapide !', tunnel: 'Tunnel = sous terre !', balloon: 'Le ballon vole partout !' },
  de: { drag: 'Zieh zum Nachbarfort!', tap: 'Tipp auf das Nachbarfort!', bridge: 'Brücke = schneller!', tunnel: 'Tunnel = unter der Erde!', balloon: 'Der Ballon fliegt überall hin!' },
  en: { drag: 'Drag to the next fort!', tap: 'Tap the next fort!', bridge: 'Bridges are faster!', tunnel: 'Tunnels go underground!', balloon: 'Balloons fly anywhere!' },
});

const PAW = `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
<ellipse cx="32" cy="42" rx="17" ry="14" fill="#ffb347" stroke="#fff" stroke-width="4"/>
<circle cx="14" cy="26" r="7" fill="#ffb347" stroke="#fff" stroke-width="4"/>
<circle cx="26" cy="15" r="7.5" fill="#ffb347" stroke="#fff" stroke-width="4"/>
<circle cx="40" cy="15" r="7.5" fill="#ffb347" stroke="#fff" stroke-width="4"/>
<circle cx="52" cy="26" r="7" fill="#ffb347" stroke="#fff" stroke-width="4"/>
<ellipse cx="32" cy="44" rx="9" ry="7" fill="#ff8a5c"/></svg>`;

function el(className, html = '') {
  const node = document.createElement('div');
  node.className = className;
  if (html) node.innerHTML = html;
  return node;
}

export function createFeature(ctx) {
  const { layer } = ctx;
  if (!layer) return {};
  const intros = findMechanicIntros(ctx.levels || []);
  const machine = createGhostMachine();

  const root = el('gh-root');
  root.setAttribute('aria-hidden', 'true');
  const ringFrom = el('gh-ring gh-ring-from');
  const ringTo = el('gh-ring gh-ring-to');
  const arrow = el('gh-arrow');
  const handPos = el('gh-hand-pos');
  const hand = el('gh-hand', PAW);
  const caption = el('gh-caption', `${PAW}<span></span>`);
  const captionText = caption.querySelector('span');
  handPos.appendChild(hand);
  root.append(arrow, ringFrom, ringTo, handPos, caption);
  layer.appendChild(root);

  let kind = null;
  let move = null; // {from, to} tower ids
  let shown = false;
  let offscreen = false;
  let tapMode = false;
  let calm = false;
  let obsFrom = false;
  let obsTo = false;
  // Last written geometry: DOM is touched only when something moved.
  let fx = -1; let fy = -1; let tx = -1; let ty = -1;

  function syncObstacles() {
    const active = shown && !offscreen;
    const nextFrom = active && !tapMode;
    const nextTo = active;
    if (nextFrom !== obsFrom) {
      obsFrom = nextFrom;
      if (nextFrom) ringFrom.setAttribute('data-label-obstacle', 'ghost-ring');
      else ringFrom.removeAttribute('data-label-obstacle');
    }
    if (nextTo !== obsTo) {
      obsTo = nextTo;
      if (nextTo) ringTo.setAttribute('data-label-obstacle', 'ghost-ring');
      else ringTo.removeAttribute('data-label-obstacle');
    }
  }

  function setShown(next) {
    if (next === shown) return;
    shown = next;
    root.classList.toggle('gh-on', next);
    document.body.classList.toggle('gh-active', next); // the coach box would repeat the caption
    if (next) {
      captionText.textContent = ctx.t(`features.ghostHand.${kind === 'basic' ? (tapMode ? 'tap' : 'drag') : kind}`);
      fx = -1;
    } else {
      offscreen = false;
    }
    syncObstacles();
  }

  function refreshMove() {
    const game = ctx.getGame();
    move = game ? pickSuggestion(game, kind) : null;
  }

  function place(node, x, y) { node.style.transform = `translate3d(${x}px,${y}px,0)`; }

  function layout() {
    const a = ctx.fortScreen(move.from);
    const ax0 = a.x; const ay0 = a.y; const avis = a.visible;
    const b = ctx.fortScreen(move.to);
    if (!avis || !b.visible) {
      if (!offscreen) {
        offscreen = true;
        root.classList.add('gh-off');
        document.body.classList.remove('gh-active');
        syncObstacles();
      }
      return;
    }
    if (offscreen) {
      offscreen = false;
      root.classList.remove('gh-off');
      document.body.classList.add('gh-active');
      syncObstacles();
    }
    const minDim = typeof window !== 'undefined' ? Math.min(window.innerWidth || 0, window.innerHeight || 0) : 800;
    const compact = minDim > 0 && minDim <= 520;
    const baseOffsetY = compact ? 6 : 8;
    const arrowPad = compact ? 22 : 26;
    const ax = ax0; const ay = ay0 + baseOffsetY;
    const bx = b.x; const by = b.y + baseOffsetY;
    if (Math.abs(ax - fx) < 0.5 && Math.abs(ay - fy) < 0.5 && Math.abs(bx - tx) < 0.5 && Math.abs(by - ty) < 0.5) return;
    fx = ax; fy = ay; tx = bx; ty = by;
    place(ringFrom, ax, ay);
    place(ringTo, bx, by);
    place(handPos, tapMode ? bx : ax, tapMode ? by : ay);
    hand.style.setProperty('--dx', `${bx - ax}px`);
    hand.style.setProperty('--dy', `${by - ay}px`);
    const length = Math.hypot(bx - ax, by - ay);
    arrow.style.width = `${Math.max(0, length - arrowPad * 2)}px`;
    arrow.style.transform = `translate3d(${ax}px,${ay}px,0) rotate(${Math.atan2(by - ay, bx - ax)}rad) translateX(${arrowPad}px)`;
  }

  return {
    onEvent(name, payload) {
      switch (name) {
        case 'levelStart':
          kind = tutorialKind(payload.level, intros);
          machine.start(kind);
          machine.begin();
          machine.paused = false;
          tapMode = false;
          move = null;
          setShown(false);
          break;
        case 'levelEnd': case 'menu':
          machine.stop();
          setShown(false);
          break;
        case 'pause': machine.paused = true; setShown(false); break;
        case 'resume': machine.paused = false; break;
        case 'stream':
          if (payload.owner === 'player' && payload.action === 'opened') {
            machine.streamOpened();
            tapMode = false;
            setShown(false);
          }
          break;
        case 'select':
          // Tap-tap variant: after the child taps the suggested source, the paw taps the target.
          tapMode = Boolean(move && payload.towerId === move.from);
          fx = -1;
          if (shown) captionText.textContent = ctx.t(`features.ghostHand.${kind === 'basic' ? (tapMode ? 'tap' : 'drag') : kind}`);
          root.classList.toggle('gh-tap', tapMode);
          syncObstacles();
          break;
        case 'capture':
          if (payload.by === 'player') { machine.captured(); refreshMove(); fx = -1; if (!machine.armed) setShown(false); }
          break;
        case 'idle':
          machine.idle(payload.seconds);
          break;
        default:
      }
    },
    update(dt) {
      const visible = machine.tick(dt);
      if (!visible) { if (shown) setShown(false); return; }
      if (!shown) {
        refreshMove();
        if (!move) return;
        setShown(true);
      }
      const nextCalm = ctx.calmMotion();
      if (nextCalm !== calm) { calm = nextCalm; root.classList.toggle('gh-calm', calm); }
      layout();
    },
    dispose() { root.remove(); document.body.classList.remove('gh-active'); },
  };
}
