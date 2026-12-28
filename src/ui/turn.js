/**
 * @file On a phone on its side the game waits behind a picture that says: hold the phone
 * upright. Nothing is lost: what was on the screen is there again when it is turned back.
 */

import { isSideways } from 'pips-engine/platform/sideways.js';
import { t } from './i18n.js';
import { pipPicture } from './pip/pip-figure.js';

/** iOS can give the new size of the page a moment after it says that the phone turned. */
const LATE_MS = 350;

const ART = `<svg class="turn-art" viewBox="0 0 200 200" aria-hidden="true">
  <path class="turn-arrow" d="M16 98C16 52 40 20 76 12" />
  <path class="turn-head" d="M70 0l24 10-18 18z" />
  <g class="turn-phone">
    <rect class="turn-case" x="62" y="34" width="76" height="140" rx="14" />
    <rect class="turn-glass" x="70" y="48" width="60" height="106" rx="4" />
    <image class="turn-pip" x="58" y="62" width="84" height="84" href="${pipPicture('idle')}" />
    <path class="turn-home" d="M90 164h20" />
  </g>
</svg>`;

const SPEAKER = `<svg class="turn-speaker" viewBox="0 0 24 24" aria-hidden="true">
  <path d="M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />
</svg>`;

/**
 * @param {object} hooks
 * @param {(held: boolean) => void} hooks.hold stop the game, or let it go on
 * @param {{ speak(text: string): unknown, canSpeak(): boolean, stop(): void }} [hooks.reader] says the sentence where the game reads aloud
 * @param {Window} [hooks.win]
 */
export function watchTurn({ hold, reader, win = window }) {
  const doc = win.document;
  const coarse = win.matchMedia?.('(pointer: coarse)');
  let node = null;
  let turned = false;
  let late = 0;
  let before = null;

  const say = () => reader?.speak(t('turn.ask'));

  function build() {
    node = doc.createElement('div');
    node.className = 'turn';
    node.setAttribute('role', 'alertdialog');
    node.setAttribute('aria-modal', 'true');
    node.tabIndex = -1;
    node.innerHTML = `${ART}<p class="turn-words"></p>${SPEAKER}`;
    node.addEventListener('click', say);
  }

  function words() {
    const text = t('turn.ask');
    node.setAttribute('aria-label', text);
    node.querySelector('.turn-words').textContent = text;
    node.querySelector('.turn-speaker').style.display = reader?.canSpeak() ? '' : 'none';
  }

  function show() {
    if (!node) build();
    words();
    before = doc.activeElement;
    doc.body.append(node);
    doc.body.dataset.turned = 'yes';
    node.focus();
    hold(true);
    say();
  }

  function leave() {
    reader?.stop();
    delete doc.body.dataset.turned;
    node.remove();
    hold(false);
    if (before?.isConnected) before.focus?.({ preventScroll: true });
    before = null;
  }

  function look() {
    const page = doc.documentElement;
    const next = isSideways({
      coarse: Boolean(coarse?.matches),
      width: page.clientWidth,
      height: page.clientHeight,
      screenWidth: win.screen.width,
      screenHeight: win.screen.height,
    });
    if (next === turned) return;
    turned = next;
    if (turned) show();
    else leave();
  }

  function turnedRound() {
    look();
    win.clearTimeout(late);
    late = win.setTimeout(look, LATE_MS);
  }

  win.addEventListener('resize', turnedRound);
  win.addEventListener('orientationchange', turnedRound);
  look();
}
