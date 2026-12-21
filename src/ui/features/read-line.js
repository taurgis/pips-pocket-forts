/**
 * @file Per-line read-aloud buttons (R13): a small speaker on the tutorial
 * caption of the ghost hand. (Coach text and the result line get theirs in
 * ui.js.) Speech itself is `src/audio/read-aloud.js` via `ctx.read(text)`;
 * this feature only draws the button and respects the grown-ups "read aloud"
 * switch (`store.readAloud`). Presentation only.
 */

import { injectStyle } from './inject-style.js';

const CSS = `
.line-read { width: 44px; height: 44px; min-width: 44px; min-height: 44px; border-radius: 14px; margin-left: 8px; vertical-align: middle; flex: none; }
.line-read .icon { width: 22px; height: 22px; }
.line-read-btn { pointer-events: auto; width: 44px; height: 44px; min-width: 44px; min-height: 44px; flex: none; margin: -4px -8px -4px 0; padding: 0; border: 2px solid #173f45; border-radius: 14px; background: #fff; color: #173f45; display: inline-flex; align-items: center; justify-content: center; }
.line-read-btn:focus-visible { outline: 4px solid var(--yellow); outline-offset: 3px; }
.line-read-btn svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.gh-root:not(.gh-on) .line-read-btn, .gh-root.gh-off .line-read-btn { pointer-events: none; visibility: hidden; }
.line-read-btn[hidden] { display: none; pointer-events: none; }
`;

const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10v4h3l4 4V6l-4 4zm10-1c1 1 1 5 0 6m2-8c2 2 2 8 0 10"/></svg>';

export function createFeature(ctx) {
  injectStyle('pip-read-line-style', CSS);
  let button = null;
  let caption = null;

  function ensure() {
    const found = ctx.layer.querySelector('.gh-caption');
    if (!found || found === caption) return;
    caption = found;
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'line-read-btn';
    button.innerHTML = SPEAKER;
    button.setAttribute('aria-label', ctx.t('menu.read'));
    button.addEventListener('click', () => ctx.read?.(caption.querySelector('span')?.textContent || ''));
    caption.appendChild(button);
  }

  function sync() {
    ensure();
    if (button) {
      const hide = !ctx.store.readAloud;
      if (hide && document.activeElement === button) {
        document.getElementById?.('game-canvas')?.focus?.();
      }
      button.hidden = hide;
      button.setAttribute('aria-label', ctx.t('menu.read'));
    }
  }

  return {
    onEvent(name) {
      if (name === 'levelStart' || name === 'resume' || name === 'idle' || name === 'menu' || name === 'locale') sync();
    },
  };
}
