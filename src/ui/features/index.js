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
import { createFeature as ghostHand } from './ghost-hand.js';
import { createFeature as createHintPaw } from './hint-paw.js';
import { createFeature as createIncoming } from './incoming.js';
import { createFeature as createForecast } from './forecast.js';
import { createFeature as createPlanMode } from './plan-mode.js';
import { createFeature as createEmotes } from './emotes.js';
import { createFeature as createReadLine } from './read-line.js';

/**
 * Events emitted by main.js:
 * - `levelStart` { level, game, index }
 * - `won`        { game } (the island is won; fires before the save, so that rewards go into it)
 * - `levelEnd`   { result } (result screen data: won, stars, time, …; the card comes right after)
 * - `resultDrawn` { result } (the result card was drawn, the first time or again: draw on it here)
 * - `menu`       {}
 * - `pause` / `resume` {}
 * - `select`     { towerId } (player picked a source fort, from GameInput)
 * - `capture` / `send` / `stream` / `clash` / `tierUp` / `aiIntent` (simulation/AI payloads)
 * - `idle`       { seconds } (player has no open stream; fired once per idle second)
 * - `locale`     { locale } (active language changed)
 */
export const EVENTS = Object.freeze([
  'levelStart', 'won', 'levelEnd', 'resultDrawn', 'menu', 'pause', 'resume', 'select',
  'capture', 'send', 'stream', 'clash', 'tierUp', 'aiIntent', 'idle', 'locale',
]);

/** Lightweight features mounted synchronously at boot, in render order. */
const FEATURES = [
  ghostHand,
  createHintPaw,
  createIncoming,
  createForecast,
  createPlanMode,
  createEmotes,
  createReadLine,
];

/** Heavy optional features loaded dynamically after first paint or when triggered. */
const DEFERRED_FEATURES = [
  () => import('./album.js'),
  () => import('./daily.js'),
  () => import('./goals.js'),
];

/**
 * @typedef {object} FeatureContext
 * @property {() => object|null} getGame current battle (null in menu)
 * @property {() => object|null} getLevel current level definition
 * @property {(towerId: string) => {x: number, y: number, visible: boolean}} fortScreen
 *   CSS-pixel position of a fort on screen (for overlays)
 * @property {HTMLElement} layer absolutely positioned overlay root for feature DOM
 * @property {HTMLElement|null} [bannerStack] shared top-center flex stack for HUD banners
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
 * @property {(id: string, onBack: () => void) => () => void} [registerOverlay]
 *   register a modal overlay on the shared back-navigation stack; returns an unregister callback
 */

/**
 * Create the hub and mount eager features; heavy optional features hydrate
 * dynamically via `loadDeferred()` (or on first battle trigger).
 *
 * @param {FeatureContext} ctx
 * @param {Array<(ctx: FeatureContext) => object>} [factories] override for tests
 * @param {Array<() => Promise<{ createFeature?: (ctx: FeatureContext) => object }>>} [deferredLoaders]
 */
export function createFeatureHub(
  ctx,
  factories = FEATURES,
  deferredLoaders = factories === FEATURES ? DEFERRED_FEATURES : [],
) {
  const features = [];
  let disposed = false;
  let deferredPromise = null;
  let lastLifecycle = null;

  function mount(factory) {
    try {
      const instance = factory(ctx) || {};
      features.push(instance);
      return instance;
    } catch (error) {
      // A broken optional feature must never break the game.
      console.warn('feature failed to start', error);
      return null;
    }
  }

  for (const factory of factories) mount(factory);

  function loadDeferred() {
    if (deferredPromise) return deferredPromise;
    if (!deferredLoaders.length || disposed) {
      deferredPromise = Promise.resolve();
      return deferredPromise;
    }
    deferredPromise = Promise.all(
      deferredLoaders.map(async (load) => {
        let mod;
        try {
          mod = await load();
        } catch (error) {
          console.warn('deferred feature failed to load', error);
          return;
        }
        if (disposed) return;
        const factory = typeof mod === 'function' ? mod : mod?.createFeature;
        if (typeof factory !== 'function') return;
        const instance = mount(factory);
        if (!instance || !lastLifecycle) return;
        const { name, payload } = lastLifecycle;
        if (name === 'menu' || (name === 'levelStart' && ctx.getGame?.() === payload?.game)) {
          try { instance.onEvent?.(name, payload); } catch (error) { console.warn('feature event failed', name, error); }
        }
      }),
    ).then(() => {});
    return deferredPromise;
  }

  return {
    emit(name, payload = {}) {
      if (name === 'menu' || name === 'levelStart') lastLifecycle = { name, payload };
      else if (name === 'levelEnd') lastLifecycle = null;
      if ((name === 'levelStart' || name === 'levelEnd') && deferredLoaders.length && !deferredPromise) {
        loadDeferred();
      }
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
    /** True while a feature shows something to be read first: the game waits. */
    holdsTime() { return features.some((feature) => feature.holdsTime?.() === true); },
    loadDeferred,
    dispose() {
      disposed = true;
      for (const feature of features) feature.dispose?.();
    },
    get size() { return features.length; },
  };
}
