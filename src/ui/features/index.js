/**
 * @file Feature hub: the one seam between the game loop and optional UI
 * features (tutorial ghost hand, hint paw, forecast chips, …).
 *
 * Why: features live in their own files (`src/ui/features/<name>.js` + CSS +
 * translations via `registerFeatureMessages`) so several people can work on
 * them in parallel without touching `main.js`, `ui.js` or the locale files.
 *
 * A feature module exports `createFeature(ctx)` returning any of:
 *   - `onEvent(name, payload)` — game/UI events (see EVENTS below)
 *   - `update(dt)`             — every rendered frame while a level is on screen
 *   - `dispose()`              — page teardown (rarely needed)
 * Features must never change game rules; they only read state and draw UI.
 * They must stay cheap (no per-frame allocations) for iPad Air 2.
 * Body classes for feature CSS: `layout-left` (left-handed: mirror your corner buttons), `calm-motion`, `gh-active`.
 */
import { createFeature as createAlbum } from './album.js';

import { createFeature as ghostHand } from './ghost-hand.js';

import { createFeature as createHintPaw } from './hint-paw.js';
import { createFeature as createIncoming } from './incoming.js';

import { createFeature as createForecast } from './forecast.js';
import { createFeature as createPlanMode } from './plan-mode.js';
import { createFeature as createEmotes } from './emotes.js';

import { createFeature as createReadLine } from './read-line.js';
import { createFeature as createGoals } from './goals.js';

import { createFeature as createDaily } from './daily.js';

/**
 * Events emitted by main.js:
 * - `levelStart` { level, game, index }
 * - `levelEnd`   { result } (result screen data: won, stars, time, …)
 * - `menu`       {}
 * - `pause` / `resume` {}
 * - `select`     { towerId } (player picked a source fort, from GameInput)
 * - `capture` / `send` / `stream` / `clash` / `tierUp` (simulation payloads)
 * - `idle`       { seconds } (player has no open stream; fired once per idle second)
 */
export const EVENTS = Object.freeze([
  'levelStart', 'levelEnd', 'menu', 'pause', 'resume', 'select',
  'capture', 'send', 'stream', 'clash', 'tierUp', 'idle',
]);

/** Registered feature factories, in render order. Add new features here. */
const FEATURES = [
  ghostHand,
  createAlbum,
  createHintPaw,
  createIncoming,
  createForecast,
  createPlanMode,
  createEmotes,
  createReadLine,
  createGoals,
  createDaily,
];

/**
 * @typedef {object} FeatureContext
 * @property {() => object|null} getGame current battle (null in menu)
 * @property {() => object|null} getLevel current level definition
 * @property {(towerId: string) => {x: number, y: number, visible: boolean}} fortScreen
 *   CSS-pixel position of a fort on screen (for overlays)
 * @property {HTMLElement} layer absolutely positioned overlay root for feature DOM
 * @property {object} store save store (read; write only through documented fields)
 * @property {() => void} save persist the store
 * @property {(key: string, vars?: object) => string} t translate
 * @property {() => boolean} calmMotion reduced-motion preference
 * @property {object} audio AudioManager (play existing cues only)
 * @property {(text: string) => void} [read] read a line aloud (device voice; honours mute)
 * @property {object} levels LEVELS array
 * @property {{setFrozen: (on: boolean) => void, setIntercept: (fn: ((from: string, to: string) => string|null)|null) => void}} plan
 *   think-time hooks: freeze sim+AI, and route the child's stream attempts to a queue
 * @property {(level: object) => void} startCustomLevel start a non-campaign level (free play: no stars/unlocks)
 * @property {{
 *   closeModal: (restoreFocus?: boolean) => void,
 *   openOverlay: (id: string, close: () => void) => void,
 *   closeOverlay: (id?: string) => void,
 * }} [modals] modal and feature-overlay coordination (ensures only one dialog/overlay is open at a time)
 */

/**
 * Create the hub and every registered feature.
 * @param {FeatureContext} ctx
 * @param {Array<(ctx: FeatureContext) => object>} [factories] override for tests
 */
export function createFeatureHub(ctx, factories = FEATURES) {
  const features = [];
  for (const factory of factories) {
    try {
      features.push(factory(ctx) || {});
    } catch (error) {
      // A broken optional feature must never break the game.
      console.warn('feature failed to start', error);
    }
  }
  return {
    emit(name, payload = {}) {
      for (const feature of features) {
        try { feature.onEvent?.(name, payload); } catch (error) { console.warn('feature event failed', name, error); }
      }
    },
    update(dt) {
      for (const feature of features) {
        if (feature.update) {
          try { feature.update(dt); } catch (error) { console.warn('feature update failed', error); }
        }
      }
    },
    dispose() {
      for (const feature of features) feature.dispose?.();
    },
    get size() { return features.length; },
  };
}
