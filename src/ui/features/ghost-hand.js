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
import { CHAPTER_COUNT, levelsOfChapter } from '../../levels/catalog.js';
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

const EMPTY_INTROS = Object.freeze({ bridge: null, tunnel: null, balloon: null });

export function createFeature(ctx) {
  const { layer } = ctx;
  if (!layer) return {};
  let intros = null;
  function introsFor(level) {
    if (intros) return intros;
    if (ctx.levels) {
      intros = findMechanicIntros(ctx.levels);
      return intros;
    }
    // Chapters 1..6 and daily islands have no bridges/tunnels/balloons; defer
    // master chapter lookup until a player enters chapters 7..10 (ids > 120).
    if (!level || level.daily || level.id <= 120) return EMPTY_INTROS;
    const masterLevels = [];
    for (let chapter = 7; chapter <= CHAPTER_COUNT; chapter++) {
      masterLevels.push(...levelsOfChapter(chapter));
    }
    intros = findMechanicIntros(masterLevels);
    return intros;
  }
  const machine = createGhostMachine();

  const root = el('gh-root');
  const ringFrom = el('gh-ring gh-ring-from');
  const ringTo = el('gh-ring gh-ring-to');
  const arrow = el('gh-arrow');
  const handPos = el('gh-hand-pos');
  const hand = el('gh-hand', PAW);
  const caption = el('gh-caption', `${PAW}<span></span>`);
  const captionText = caption.querySelector('span');
  // Said aloud by a screen reader, as the coach's box that it stands in for is.
  captionText.setAttribute('aria-live', 'polite');
  for (const decorative of [arrow, ringFrom, ringTo, handPos]) decorative.setAttribute('aria-hidden', 'true');
  caption.hidden = true;
  handPos.appendChild(hand);
  root.append(arrow, ringFrom, ringTo, handPos, caption);
  layer.appendChild(root);

  let kind = null;
  let move = null; // {from, to} tower ids
  let shown = false;
  let tapMode = false;
  let calm = false;
  // Last written geometry: DOM is touched only when something moved.
  let fx = -1; let fy = -1; let tx = -1; let ty = -1;

  function setCaptionVisible(visible) {
    const hadFocus = !visible && Boolean(document.activeElement && caption.contains(document.activeElement));
    caption.hidden = !visible;
    if (hadFocus) document.getElementById?.('game-canvas')?.focus?.();
  }

  function updateCaption() {
    if (!kind) return;
    captionText.textContent = ctx.t(`features.ghostHand.${kind === 'basic' ? (tapMode ? 'tap' : 'drag') : kind}`);
  }

  function setShown(next) {
    if (next === shown) return;
    shown = next;
    root.classList.toggle('gh-on', next);
    if (!next) root.classList.remove('gh-off');
    document.body.classList.toggle('gh-active', next); // the coach box would repeat the caption
    setCaptionVisible(next);
    if (next) {
      updateCaption();
      fx = -1;
    }
  }

  function refreshMove() {
    const game = ctx.getGame();
    move = game ? pickSuggestion(game, kind) : null;
  }

  function place(node, x, y) { node.style.transform = `translate3d(${x}px,${y}px,0)`; }

  function layout() {
    const a = ctx.fortScreen(move.from);
    const ax = a.x; const ay = a.y; const avis = a.visible;
    const b = ctx.fortScreen(move.to);
    if (!avis || !b.visible) {
      root.classList.add('gh-off');
      document.body.classList.remove('gh-active');
      setCaptionVisible(false);
      return;
    }
    root.classList.remove('gh-off');
    document.body.classList.add('gh-active');
    setCaptionVisible(true);
    const bx = b.x; const by = b.y;
    if (Math.abs(ax - fx) < 0.5 && Math.abs(ay - fy) < 0.5 && Math.abs(bx - tx) < 0.5 && Math.abs(by - ty) < 0.5) return;
    fx = ax; fy = ay; tx = bx; ty = by;
    place(ringFrom, ax, ay);
    place(ringTo, bx, by);
    place(handPos, tapMode ? bx : ax, tapMode ? by : ay);
    hand.style.setProperty('--dx', `${bx - ax}px`);
    hand.style.setProperty('--dy', `${by - ay}px`);
    const length = Math.hypot(bx - ax, by - ay);
    arrow.style.width = `${Math.max(0, length - 56)}px`;
    arrow.style.transform = `translate3d(${ax}px,${ay}px,0) rotate(${Math.atan2(by - ay, bx - ax)}rad) translateX(28px)`;
  }

  return {
    onEvent(name, payload) {
      switch (name) {
        case 'levelStart':
          kind = tutorialKind(payload.level, introsFor(payload.level));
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
          if (shown) updateCaption();
          root.classList.toggle('gh-tap', tapMode);
          break;
        case 'capture':
          if (payload.by === 'player') { machine.captured(); refreshMove(); fx = -1; if (!machine.armed) setShown(false); }
          break;
        case 'idle':
          machine.idle(payload.seconds);
          break;
        case 'locale':
          if (shown) updateCaption();
          break;
        default:
      }
    },
    update(dt) {
      if (machine.paused) { if (shown) setShown(false); return; }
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
    dispose() { setCaptionVisible(false); root.remove(); document.body.classList.remove('gh-active'); },
  };
}
