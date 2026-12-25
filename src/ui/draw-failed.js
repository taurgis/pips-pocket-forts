/**
 * @file A shader was refused (render/watch-shaders.js): part of the island may be missing. A grown-up is asked to look;
 * the game may still be playable, so the screen can be closed.
 */
import { applyTranslations } from './i18n.js';

/** @param {string} detail what was wrong and the graphics chip: not a text to translate */
export function showDrawFailed(detail, root = document) {
  const screen = root.getElementById('draw-failed');
  if (!screen) return;
  root.getElementById('draw-failed-detail').textContent = detail;
  root.getElementById('draw-failed-reload').onclick = () => window.location.reload();
  root.getElementById('draw-failed-close').onclick = () => screen.classList.add('is-hidden');
  applyTranslations(root);
  screen.classList.remove('is-hidden');
  screen.focus({ preventScroll: true });
}
