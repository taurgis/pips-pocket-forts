/**
 * @file Application entry point for Pip's Pocket Forts.
 *
 * Wires together the pure simulation engine, adaptive AI, Three.js BoardScene,
 * pointer/keyboard input, HUD UI, audio, read-aloud, PWA registration, and
 * the fixed-timestep (1/60 s) frame loop with presentation-only interpolation.
 */

import { createFeatureHub } from './ui/features/index.js';
import './polyfills.js';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/manrope';
// Before styles.css: what the game says of the update banner there wins.
import 'pips-engine/ui/update/update.css';
import './ui/pip/pip.css';
import './styles.css';
import './ui/map/places/places.css';
import './ui/map/map.css';
import 'pips-engine/feel/touch.css';
import { createTouchMarks } from 'pips-engine/feel/touch.js';
import 'pips-engine/feel/passage.css';
import { createPassage } from 'pips-engine/feel/passage.js';
import { LOOK } from './ui/passage.js';
import { LEVEL_COUNT, ORIGINAL_LEVELS, getLevel } from './levels/catalog.js';
import { createGame, step, on, isEnemy } from './core/simulation.js';
import { createAdaptiveAI, stepAdaptiveAI } from './core/adaptive-ai.js';
import { stepOpponent } from './core/opponent.js';
import { policy as runPlayerBot } from './core/level-runner.js';
import { updatePlayerModel, getDifficulty, shouldUpdatePlayerModel } from './core/player-model.js';
import { Engine } from './render/Engine.js';
import { QualityManager, detectInitialTier, ParticleBudget } from './render/QualityManager.js';
import { classifyDevice } from './platform/device-class.js';
import { AudioManager } from './audio/AudioManager.js';
import { themeForBiome } from './audio/music/themes.js';
import { biomeForLevel } from './render/biomes/biome-variants.js';
import { BoardScene } from './render/board/BoardScene.js';
import { GameInput } from './input/GameInput.js';
import { UI } from './ui/ui.js';
import { syncPips } from './ui/pip/pip-figure.js';
import { focusScreen } from './ui/focus-manager.js';
import { watchButtons } from './ui/button-sound.js';
import { watchBottomDock } from './ui/bottom-dock.js';
import './ui/turn.css';
import { watchTurn } from './ui/turn.js';
import { guardGhostTaps } from 'pips-engine/ui/base/ghost-taps.js';
import { countSlidTaps } from 'pips-engine/ui/base/slid-taps.js';
import {
  createMenuDemoState,
  setMenuDemoPaused as applyMenuDemoPaused,
  syncMenuDemoCalmMotion,
  shouldStepMenuDemo,
} from './ui/menu-demo-state.js';
import { loadStore, saveStore, resetProgress, getLastLoadInfo, getStorageHealth, storageWorks, syncStore, watchStore } from './platform/store.js';
import { addPlayTime, limitReached, registerIsland, restKind, grantExtraTime } from './platform/play-limits.js';
import { setLocale, ensureLocale, detectBrowserLocale, getLocale, t } from './ui/i18n.js';
import { showDrawFailed } from './ui/draw-failed.js';
import { isPageZoomed, watchPageZoom } from './platform/page-zoom.js';
import { initPWA } from './platform/pwa.js';
import { isStandaloneMode } from './platform/pwa-core.js';
import { createBackNavigation } from './platform/back-navigation.js';
import { createReader } from 'pips-engine/audio/read-aloud.js';
import { exposeDiagnostics } from './platform/diagnostics.js';
import { createLaunchHandlers, initLaunchRouting } from './platform/launch-routing.js';
import { crashReportsAvailable, setCrashReports, watchForCrashes } from './platform/crash-reports.js';
import {
  createRenderView,
  resetRenderView,
  snapshotRenderView,
  collectArrivals,
  finishRenderFrame,
} from './render/render-interpolation.js';

const DT = 1 / 60;
const canvas = document.getElementById('game-canvas');
const store = loadStore();
// Opt-in crash reports: nothing loads or is sent unless a grown-up turned it on.
setCrashReports(store.crashReports);
if (typeof window !== 'undefined') window.addEventListener('online', () => setCrashReports(store.crashReports));
const initialLoadInfo = getLastLoadInfo();
let storageHealth = getStorageHealth();
/** It was said that nothing can be saved: once a visit is enough. */
let unsavedTold = false;
let saveLocked = false;
// The player's own choice wins; otherwise follow the device language.
setLocale(store.locale || detectBrowserLocale());
const audio = new AudioManager(store.muted);
audio.setVolumes(store.volumes);
const reader = createReader({ getLocale, isEnabled: () => true });
let localeRequest = 0;
/** Read-aloud is offered only when the device has a voice for the current language. */
const syncReadAloud = () => ui?.setReadAvailable(reader.canSpeak());
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const calmMotion = () => store.reducedMotion || motionQuery.matches;
/** From a menu or a result into an island, behind a bank of clouds. */
const passage = createPassage({ look: LOOK, calm: calmMotion });

let engine;
let quality;
let board;
let input;
let ui;
/** Optional UI features (src/ui/features); a no-op hub until boot. */
let features = { emit() {}, update() {} };
let idleWholeSeconds = 0;
let game = null;
let demo = null;
let ai = null;
let difficulty = getDifficulty(store.playerModel, store.aiMode);
let currentLevelIndex = 0;
// Island of the day (features/daily.js): a custom level outside the campaign; null = campaign.
let dailyLevel = null;
const activeLevel = () => dailyLevel || getLevel(currentLevelIndex + 1);
let state = 'menu';
let paused = false;
let contextLostPaused = false;
/** "Think time" (features/plan-mode.js): sim + AI frozen, board still interactive. */
let planFrozen = false;
let planIntercept = null;
let accumulator = 0;
let demoAccumulator = 0;
// Presentation-only fixed-step interpolation; simulation state stays untouched.
const gameView = createRenderView(DT);
const demoView = createRenderView(DT);
let hudAccumulator = 0;
let idleSeconds = 0;
let idleHintShown = false;
let resultDelay = -1;
let resultData = null;
let mapOrigin = 'menu';
let mapOpener = null;
let unregisterMapBack = null;
const backNav = createBackNavigation();
let battleStats = { captures: 0, towersLost: 0 };
/** The child has sent animals in this battle: leaving it now would lose something. */
let battlePlayed = false;
let captureStreak = 0;
let lastTakenId = null; // the fort the child took last: where the win is cheered from
// Grown-ups corner bookkeeping (session only): kind lose screen + play-time tick.
const lossCounts = new Map();
let easierLevelId = null;
let battleEasy = false;
let playClock = 0;
let playSaveTicks = 0;
let lastCaptureTime = -10;
let tierToastCooldown = new Map();
let lastComebackTime = -30;
let postFXPromise = null;
/** What `initPWA` gave: `makeRoom` for a page that a new version took over from. */
let pwa = null;
// One caller-owned allocation per quality tier, shared by weather and effects.
let particleBudget = null;

/** Take in what another tab stored, and let the page, the sound and the picture hear of it. */
function takeOverSave() {
  if (saveLocked) return;
  const before = syncStore(store);
  // Only after this: a screen may be saving while it is drawn from the save as it was.
  if (before) queueMicrotask(() => adoptSave(before));
}

function save() {
  if (saveLocked) return false;
  takeOverSave();
  const ok = saveStore(store);
  storageHealth = getStorageHealth();
  // A save that fails is told on the menu, not over a battle.
  if (!ok) queueMicrotask(warnUnsaved);
  return ok;
}

/** A card for a grown-up, on the menu and over nothing else. */
function warnUnsaved() {
  if (unsavedTold || !ui || state !== 'menu' || ui.modalType || storageWorks()) return;
  unsavedTold = true;
  ui.openModal('unsaved');
}
function stopGuide() { reader.stop(); audio.setDucked(false); }

// Keep the attract screen in daylight: a dark biome fights the light menu copy
// and makes the first impression unnecessarily harsh for young children.
// The campaign itself still rotates through every biome, including night.
// Menu attract mode: a random, richer island where a player bot battles the
// real adaptive AI with the exact same rules as a campaign battle.
const DEMO_POOL = ORIGINAL_LEVELS.filter((level) => level.id > 20 && level.towers.length >= 7);
const DEMO_MAX_SECONDS = 90;
const DEMO_HOLD_SECONDS = 3.5; // linger on the finished battle
const DEMO_FADE_SECONDS = 0.7; // matches the #scene-fade CSS transition
const menuDemo = createMenuDemoState(calmMotion());
const DEMO_BOT = { profile: 'aggressive', thinkEvery: 0.6 };
const DEMO_DIFFICULTY = { cadenceScale: 1, noise: 0.3, coordination: 0.45, prediction: 0.45 };

let demoCount = 0;

/**
 * The first demo uses the authored islands only (no procedural generation on
 * the boot path). Later demos, during a scene fade, may pick any chapter, so
 * the menu shows bridges, tunnels and balloon forts again (a few ms each).
 */
function pickDemoLevel() {
  if (demoCount++ > 0) {
    for (let tries = 0; tries < 6; tries++) {
      const level = getLevel(21 + Math.floor(Math.random() * (LEVEL_COUNT - 20)));
      if (level && level.towers.length >= 7) return level;
    }
  }
  const pool = DEMO_POOL.length ? DEMO_POOL : ORIGINAL_LEVELS;
  return pool[Math.floor(Math.random() * pool.length)];
}

function createDemo() {
  const level = pickDemoLevel();
  const demoGame = createGame(level);
  demoGame.demoAI = createAdaptiveAI({ seed: Math.floor(Math.random() * 1e9) });
  demoGame.demoBotTimer = DEMO_BOT.thinkEvery; // first move right away
  return demoGame;
}

/** Advance the demo's two opponents by one fixed simulation step. */
function stepDemoOpponents(demoGame) {
  demoGame.demoBotTimer += DT;
  if (demoGame.demoBotTimer >= DEMO_BOT.thinkEvery) {
    demoGame.demoBotTimer = 0;
    runPlayerBot(demoGame, DEMO_BOT.profile);
  }
  stepAdaptiveAI(demoGame, demoGame.demoAI, DT, DEMO_DIFFICULTY);
}

function syncMenuMotion() {
  if (state !== 'menu') return;
  if (menuDemo.paused) {
    engine?.suspend('menu-calm');
    engine?.renderOnce();
  } else {
    engine?.resume('menu-calm');
  }
}

function syncDemoPauseUI(result) {
  if (result.paused) demoAccumulator = 0;
  if (result.clearedFade) document.body.classList.remove('scene-fading');
  ui?.setDemoPaused(result.paused);
  syncMenuMotion();
}

function setMenuDemoPaused(nextPaused) {
  syncDemoPauseUI(applyMenuDemoPaused(menuDemo, nextPaused));
}

function applyMotion() {
  const calm = calmMotion();
  document.body.classList.toggle('calm-motion', calm);
  board?.setReducedMotion(calm);
  audio.setCalm(calm);
  syncPips();
  syncDemoPauseUI(syncMenuDemoCalmMotion(menuDemo, calm));
  if (engine?.isSuspended && (state !== 'menu' || !menuDemo.paused)) {
    engine.renderOnce();
  }
}

function showMenu(focusTarget = null) {
  passage.drop();
  features.emit('menu');
  state = 'menu';
  paused = false;
  resultDelay = -1;
  resultData = null;
  game = null;
  unregisterMapBack = null;
  backNav.clear();
  input?.reset();
  if (input) input.enabled = false;
  stopGuide();
  demo = createDemo();
  menuDemo.demoSwitch = null;
  menuDemo.elapsed = 0;
  document.body.classList.remove('scene-fading');
  demoAccumulator = 0;
  resetRenderView(gameView);
  resetRenderView(demoView);
  if (board) {
    const demoSceneChanged = board.level?.id !== demo.level.id
      || board.level?.biome !== demo.level.biome;
    if (demoSceneChanged) board.loadLevel(demo.level, quality.preset);
    else board.effects.clear();
    board.setMode('menu');
    board.setReducedMotion(calmMotion());
  }
  ui.setDemoPaused(menuDemo.paused);
  ui.showMenu(focusTarget);
  // After whatever opens with the menu, so that the card is not wiped away unseen.
  queueMicrotask(warnUnsaved);
  audio.setMood('menu');
  audio.setPaused(false);
  if (menuDemo.paused) {
    engine?.suspend('menu-calm');
    engine?.resume('map');
    engine?.resume('modal');
    engine?.renderOnce();
  } else {
    engine?.resume('menu-calm');
    engine?.resume('map');
    engine?.resume('modal');
  }
}

function pushGameBackEntry() {
  backNav.push('game', () => {
    if (state !== 'game' || !game) return;
    // Keep the active battle represented on the stack beneath Pause so resuming
    // stays protected against another accidental back gesture.
    pushGameBackEntry();
    if (!paused && game.phase === 'playing') pauseGame();
  });
}

const canStart = (index, custom) => Boolean(custom) || (index >= 0 && index < LEVEL_COUNT && index + 1 <= store.unlocked);

/** A new island comes in behind the clouds; a restart and the rest card come at once. */
function sailTo(index, custom = null) {
  if (!canStart(index, custom) || limitReached(store)) startLevel(index, custom);
  else passage.go(() => startLevel(index, custom));
}

function startLevel(index, custom = null) {
  if (!canStart(index, custom)) return;
  // Today's play time is used up: a kind rest screen instead of a new island.
  if (limitReached(store)) { ui.showRest(); return; }
  unregisterMapBack = null;
  backNav.clear();
  pushGameBackEntry();
  dailyLevel = custom;
  if (!custom) currentLevelIndex = index;
  const level = custom || getLevel(index + 1);
  if (easierLevelId !== level.id) easierLevelId = null;
  battleEasy = easierLevelId === level.id;
  game = createGame(level);
  ai = createAdaptiveAI({ seed: level.id * 1009 + store.playerModel.battles * 97 });
  // An "easier try" only slows the computer's thinking (relaxed mode); it never changes troops.
  difficulty = getDifficulty(store.playerModel, battleEasy ? 'relaxed' : store.aiMode);
  battleStats = { captures: 0, towersLost: 0 };
  battlePlayed = false;
  captureStreak = 0;
  lastCaptureTime = -10;
  lastTakenId = null;
  tierToastCooldown = new Map();
  lastComebackTime = -30;
  accumulator = 0;
  idleSeconds = 0;
  idleHintShown = false;
  resetRenderView(gameView);
  resultDelay = -1;
  resultData = null;
  paused = false;
  state = 'game';
  stopGuide();
  input.reset();
  input.enabled = false;
  board.loadLevel(level, quality.preset);
  board.setMode('game');
  board.setReducedMotion(calmMotion());
  attachBattleEvents(game);
  ui.showGame(level);
  board.refitChrome();
  ui.updateHUD(game, isEnemy);
  input.enabled = true;
  audio.setTheme(themeForBiome(biomeForLevel(level).id));
  audio.setMood('battle');
  audio.setPaused(false);
  engine?.resume('map');
  engine?.resume('modal');
  engine?.resume('menu-calm');
  canvas.focus({ preventScroll: true });
  idleWholeSeconds = 0;
  features.emit('levelStart', { level, game, index });
}

function attachBattleEvents(battle) {
  battle.aiIntents = new Map();
  for (const name of ['capture', 'send', 'stream', 'clash', 'tierUp']) {
    on(battle, name, (event) => features.emit(name, event));
  }
  on(battle, 'stream', (event) => { if (event.owner === 'player' && event.action === 'opened') battlePlayed = true; });
  // Telegraphed AI attacks (adaptive-ai emits phase gathering → launch/cancel):
  // track active intents by owner:target and forward directly to UI features.
  on(battle, 'aiIntent', (event) => {
    const key = `${event.owner}:${event.target}`;
    if (event.phase === 'gathering') {
      battle.aiIntents.set(key, {
        type: 'gathering',
        targetId: event.target,
        owner: event.owner,
        sources: event.sources,
        strength: event.strength,
        eta: event.delay,
      });
    } else {
      battle.aiIntents.delete(key);
    }
    features.emit('aiIntent', event);
  });
  on(battle, 'capture', (event) => {
    const byPlayer = event.by === 'player';
    const lostByPlayer = event.prev === 'player' && !byPlayer;
    if (byPlayer) battleStats.captures++;
    if (lostByPlayer) battleStats.towersLost++;
    board.capture(event.tower.id, event.by);
    if (byPlayer) {
      lastTakenId = event.tower.id;
      idleSeconds = 0;
      idleHintShown = false;
      captureStreak = battle.time - lastCaptureTime <= 7.5 ? captureStreak + 1 : 1;
      lastCaptureTime = battle.time;
      if (event.kind === 'air') audio.landing();
      audio.capture(captureStreak);
      if (captureStreak >= 3) ui.showToast(t('toast.superCombo', { count: captureStreak }), 2100, 'success');
      else if (captureStreak === 2) ui.showToast(t('toast.combo', { count: captureStreak }), 2000, 'success');
      else if (event.tower.special === 'balloon') ui.showToast(t('toast.balloon'), 2400, 'success');
      else ui.showToast(t('toast.captured'), 1800, 'capture');
      ui.setCoach('coach.capture');
      if (!calmMotion()) navigator.vibrate?.(captureStreak >= 2 ? [25, 35, 35] : 25);
    } else if (lostByPlayer) {
      captureStreak = 0;
      audio.lost();
      ui.showToast(t('toast.lost'), 2000, 'lost');
      ui.setCoach('coach.lost');
      if (!calmMotion()) { ui.flashCapture(); navigator.vibrate?.(45); }
    }
  });
  on(battle, 'send', (event) => { if (event.owner === 'player') audio.send(event.kind); });
  on(battle, 'stream', (event) => {
    if (event.action === 'opened' && event.owner === 'player' && event.kind === 'air') audio.liftoff();
  });
  on(battle, 'clash', (event) => {
    board.clash(event.from, event.to, event.progress, event.ownerA, event.ownerB);
    audio.clash();
  });
  on(battle, 'tierUp', (event) => {
    if (event.tower.owner !== 'player') return;
    const last = tierToastCooldown.get(event.tower.id) ?? -20;
    if (battle.time - last < 15) return;
    tierToastCooldown.set(event.tower.id, battle.time);
    board.tierUp(event.tower.id, event.tier);
    audio.tierUp(event.tier);
    ui.showToast(t('toast.tierUp'), 1900, 'success');
  });
  on(battle, 'comeback', () => {
    if (battle.time - lastComebackTime < 25) return;
    lastComebackTime = battle.time;
    const playerTowers = battle.towers.filter((tw) => tw.owner === 'player');
    playerTowers.forEach((tw, i) => {
      if (i === 0) board.tierUp(tw.id, 2);
      else board.fortBatch?.pulse(tw.id);
    });
    audio.tierUp(2);
    ui.showToast(t('toast.comeback'), 2400, 'success');
  });
  on(battle, 'win', () => finishBattle(true));
  on(battle, 'lose', () => finishBattle(false));
}

function calculateStars(won) {
  if (!won) return 0;
  const levelId = activeLevel().id;
  const par = 120 + levelId * 4;
  if (battleStats.towersLost === 0 && game.time <= par) return 3;
  // Forgiving onboarding floor: never give a discouraging 1-star win on islands 1–5.
  if (levelId <= 5 || battleStats.towersLost <= 2 || game.time <= par * 1.5) return 2;
  return 1;
}

function finishBattle(won) {
  if (resultData) return;
  // Stars, unlocks and the skill are worked out from the save: another tab may have changed it.
  takeOverSave();
  const level = activeLevel();
  const daily = Boolean(dailyLevel); // free play: never touches stars, unlocks or the skill model
  const previousSkill = store.playerModel.skill;
  const previousBest = Number(store.stars[level.id]) || 0;
  const earnedStars = daily ? 0 : calculateStars(won);
  const alreadyBeaten = store.beaten.includes(level.id);
  // Only Auto-mode campaign battles (excluding easier tries, daily free-play, and replay wins) update skill.
  if (shouldUpdatePlayerModel({ aiMode: store.aiMode, battleEasy, daily, won, alreadyBeaten })) {
    store.playerModel = updatePlayerModel(store.playerModel, {
      won,
      duration: game.time,
      captures: battleStats.captures,
      towersLost: battleStats.towersLost,
      chapter: level.chapter,
    });
  }
  const losses = won ? 0 : (lossCounts.get(level.id) || 0) + 1;
  if (won) { lossCounts.delete(level.id); easierLevelId = null; } else lossCounts.set(level.id, losses);
  registerIsland(store);
  const rest = restKind(store);
  if (won) {
    if (!daily) {
      if (!store.beaten.includes(level.id)) store.beaten.push(level.id);
      store.unlocked = Math.max(store.unlocked, Math.min(LEVEL_COUNT, currentLevelIndex + 2));
      store.stars[level.id] = Math.max(previousBest, earnedStars);
    }
    audio.win();
    audio.setMood('celebrate');
    ui.hideToast(); // no notice over the last fort: this second is for the forts
    board.celebrate(game.towers, lastTakenId);
    // What was earned besides the stars goes into the same save: the page may close before the card.
    features.emit('won', { game });
  } else {
    audio.lose();
    audio.setMood('menu');
  }
  save();
  resultData = {
    won,
    stars: earnedStars,
    time: game.time,
    captures: battleStats.captures,
    newBest: won && !daily && earnedStars > previousBest,
    skillDelta: store.playerModel.skill - previousSkill,
    hasNext: !daily && currentLevelIndex < LEVEL_COUNT - 1,
    towersLost: battleStats.towersLost,
    losses,
    canEase: !won && losses >= 3 && store.aiMode !== 'relaxed' && !battleEasy,
    rest,
  };
  resultDelay = won ? 1.25 : 0.85;
  paused = true;
  stopGuide();
  input.enabled = false;
  input.reset();
}

function showResult() {
  if (!resultData) return;
  features.emit('levelEnd', { result: resultData });
  ui.showResult(resultData);
  resultDelay = -1;
  audio.setPaused(true);
  engine?.suspend('modal');
}

function pauseGame() {
  if (state !== 'game' || paused || !game || game.phase !== 'playing') return;
  paused = true;
  input.enabled = false;
  input.reset();
  audio.setPaused(true);
  stopGuide();
  ui.showPause();
  engine?.suspend('modal');
  features.emit('pause');
}

function openSettings() {
  if (state === 'game' && game?.phase === 'playing') {
    paused = true;
    input.enabled = false;
    input.reset();
    audio.setPaused(true);
  } else paused = true;
  stopGuide();
  ui.showSettings();
  engine?.suspend('modal');
}

function openMap(origin = 'menu') {
  passage.drop();
  mapOrigin = origin;
  const menuEl = document.getElementById('menu');
  const active = document.activeElement;
  mapOpener = origin === 'menu'
    ? (active && menuEl?.contains(active) ? active : document.getElementById('open-map'))
    : null;
  state = 'map';
  paused = true;
  input.enabled = false;
  input.reset();
  stopGuide();
  audio.setPaused(true);
  engine?.suspend('map');
  engine?.resume('modal');
  ui.showLevelSelect();
  if (origin !== 'game') backNav.clear();
  unregisterMapBack = backNav.push('map', () => closeMap({ fromBack: true }));
}

function closeMap({ fromBack = false } = {}) {
  const unreg = unregisterMapBack;
  unregisterMapBack = null;
  if ((mapOrigin === 'game' || mapOrigin === 'result') && game && mapOrigin === 'game') {
    if (!fromBack) unreg?.();
    state = 'game';
    paused = false;
    board.setMode('game');
    ui.showGame(activeLevel());
    ui.updateHUD(game, isEnemy);
    input.enabled = game.phase === 'playing';
    audio.setMood('battle');
    audio.setPaused(false);
    focusScreen(canvas, { preventScroll: true });
    engine?.resume('map');
  } else {
    const returnFocus = (mapOrigin === 'menu' && mapOpener?.isConnected)
      ? mapOpener
      : document.getElementById('open-map');
    showMenu(returnFocus);
  }
}

/** Read one line aloud with the device voice (per-line read-aloud); no line = the how-to text. */
function readGuide(line) {
  stopGuide();
  if (store.muted) { ui.showToast(t('hud.soundOff')); return; }
  let text = typeof line === 'string' ? line : '';
  if (!text) {
    if (state === 'game' && !paused && game?.phase === 'playing') {
      paused = true;
      input.enabled = false;
      input.reset();
      audio.setPaused(true);
      ui.showHow();
      engine?.suspend('modal');
    }
    text = [t('how.title'), ...[1, 2, 3].map((step) => `${t(`how.step${step}Title`)}. ${t(`how.step${step}Text`)}`), t('how.stop')].join(' ');
  }
  audio.ensure();
  audio.setDucked(true);
  const onUnavailable = () => {
    audio.setDucked(false);
    ui.showToast(t('toast.speech'));
  };
  if (!reader.speak(text, { onEnd: () => audio.setDucked(false), onUnavailable })) {
    onUnavailable();
  }
}

/** True when the WebGL2 context can render into HalfFloat colour targets; a sign of a newer GPU for the first tier. */
function canRenderHalfFloat(renderer) {
  try {
    const ext = renderer.extensions;
    return ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
  } catch {
    return false;
  }
}

function syncPostFX(preset) {
  if (!engine) return;
  if (preset.tier !== 'high') {
    if (engine.postFX) engine.postFX.enabled = false;
    return;
  }
  if (!postFXPromise) {
    postFXPromise = import('./render/PostFX.js').then(({ PostFX }) => {
      const effects = new PostFX(engine);
      engine.postFX = effects;
      return effects;
    }).catch((error) => {
      console.warn('Post-processing unavailable; using direct renderer', error);
      return null;
    });
  }
  postFXPromise.then(() => {
    // Not what the promise made: after a lost canvas the engine holds a new one.
    const effects = engine.postFX;
    if (!effects) return;
    const high = quality ? quality.tier === 'high' : preset.tier === 'high';
    effects.enabled = high;
    if (high) effects.setSize(canvas.parentElement.clientWidth, canvas.parentElement.clientHeight);
    if (engine?.isSuspended) engine.renderOnce();
  });
}

/** A battle, its result or the map opened from it: a reload would wipe it. */
const inBattle = () => state === 'game' || resultDelay >= 0 || (state === 'map' && mapOrigin === 'game');

const callbacks = {
  onPlay: () => sailTo(Math.min(store.unlocked, LEVEL_COUNT) - 1),
  onSelectLevel: sailTo,
  onRestart: () => startLevel(currentLevelIndex, dailyLevel),
  onNext: () => sailTo(currentLevelIndex + 1),
  onPause: pauseGame,
  onSettings: openSettings,
  onMap: openMap,
  onMapBack: closeMap,
  onMenu: () => showMenu(),
  halfPlayed: () => Boolean(battlePlayed && game && game.phase === 'playing'),
  onModalOpened: () => {
    engine?.suspend('modal');
  },
  onModalClosed: () => {
    stopGuide();
    paused = false;
    if (state === 'game' && game?.phase === 'playing') {
      input.enabled = true;
      audio.setMood('battle');
      audio.setPaused(false);
      canvas.focus({ preventScroll: true });
      features.emit('resume');
    }
    engine?.resume('modal');
  },
  // A card drawn again starts empty: the features put their rewards back.
  onResultDrawn: () => features.emit('resultDrawn', { result: resultData }),
  onEscape: (type) => {
    if (type === 'result') openMap('result');
    else ui.closeModal();
  },
  onVolume: (key, level) => {
    if (!['master', 'music', 'sfx'].includes(key)) return;
    store.volumes = { ...store.volumes, [key]: Math.min(10, Math.max(0, Math.round(level))) };
    audio.setVolumes(store.volumes);
    if (key !== 'music' && !store.muted) { audio.ensure(); audio.click(); } // hear the new level; the bed already plays music
    save();
  },
  onToggleSound: () => {
    store.muted = !store.muted;
    store.soundChosen = true;
    if (store.muted) stopGuide();
    audio.setMuted(store.muted);
    if (!store.muted) { audio.ensure(); audio.capture(1); audio.pipSay(t('soundInvite.text'), 'ask'); } // short friendly chirp: the tap itself is the gesture
    save();
    ui.refresh();
  },
  onToggleDemoPause: () => setMenuDemoPaused(!menuDemo.paused),
  crashReportsAvailable,
  // A service worker in charge of the page has stored the whole game.
  getAppState: () => ({ installed: isStandaloneMode(window), offline: Boolean(navigator.serviceWorker?.controller) }),
  onSetting: (key, value) => {
    if (key === 'limitMin' || key === 'breakEvery') store.parental = { ...store.parental, [key]: value };
    else if (key === 'readAloud' || key === 'soundInvited' || key === 'leftHanded' || key === 'crashReports') store[key] = Boolean(value);
    else return;
    save();
    ui.refresh();
    if (key === 'leftHanded' && board.mode === 'game') board.fitCamera();
    if (key === 'crashReports') setCrashReports(store.crashReports);
  },
  onSave: save,
  getStorageHealth: () => {
    storageHealth = getStorageHealth();
    return storageHealth;
  },
  onBeforeRestoreReload: () => { saveLocked = true; },
  onExtendTime: () => { grantExtraTime(store); save(); },
  onResetProgress: () => {
    takeOverSave();
    resetProgress(store);
    lossCounts.clear();
    easierLevelId = null;
    save();
    showMenu();
  },
  onEasierTry: () => {
    easierLevelId = activeLevel().id;
    startLevel(currentLevelIndex, dailyLevel);
    ui.showToast(t('toast.easierOn'), 2800, 'success');
  },
  onLocale: async (locale) => {
    stopGuide();
    const request = ++localeRequest;
    // Lazy languages load first (a few ms from the offline cache) so the UI
    // never flashes raw keys; a newer tap wins over a slower older one.
    const loaded = await ensureLocale(locale);
    if (request !== localeRequest) return;
    if (!loaded) {
      // Its file went with the version before: the new one, which has taken over, starts in this language.
      const keep = () => { store.locale = locale; store.localeChosen = true; save(); };
      return !inBattle() && pwa?.makeRoom?.(keep) ? 'reloads' : undefined;
    }
    store.locale = setLocale(locale);
    store.localeChosen = true;
    save();
    syncReadAloud();
    ui.refresh();
    document.querySelector('meta[name="description"]').setAttribute('content', t('menu.description'));
    features.emit('locale', { locale: store.locale });
  },
  onAIMode: (mode) => {
    store.aiMode = mode;
    difficulty = getDifficulty(store.playerModel, mode);
    save();
    ui.refresh();
  },
  onQualityMode: (mode) => {
    store.qualityMode = mode;
    quality?.setMode(mode);
    if (engine?.isSuspended) engine.renderOnce();
    save();
    ui.refresh();
  },
  onReducedMotion: (reduced) => {
    store.reducedMotion = reduced;
    save();
    applyMotion();
    ui.refresh();
  },
  onRead: readGuide,
  onPipSay: (text, mood) => audio.pipSay(text, mood),
  getQualityStats: () => quality?.getStats() || { tier: 'medium', fps: 60 },
};

function updateDemo(dt) {
  if (!demo || paused || menuDemo.paused) return;
  demoAccumulator += dt;
  let loops = 0;
  while (demoAccumulator >= DT && loops < 5) {
    snapshotRenderView(demoView, demo.groups);
    stepDemoOpponents(demo);
    step(demo, DT);
    collectArrivals(demoView);
    demoAccumulator -= DT;
    loops++;
  }
  if (!menuDemo.demoSwitch && (demo.time > DEMO_MAX_SECONDS || demo.phase !== 'playing')) {
    // Show the finished battle for a moment, then fade to the next island.
    menuDemo.demoSwitch = { hold: DEMO_HOLD_SECONDS, fading: false };
  }
  if (menuDemo.demoSwitch) advanceDemoSwitch(dt);
}

/** Hold → fade out → swap island → fade in. Timed by the frame loop. */
function advanceDemoSwitch(dt) {
  const pending = menuDemo.demoSwitch;
  if (!pending) return;
  pending.hold -= dt;
  if (!pending.fading && pending.hold <= 0) {
    pending.fading = true;
    pending.hold = DEMO_FADE_SECONDS;
    document.body.classList.add('scene-fading');
    return;
  }
  if (pending.fading && pending.hold <= 0) {
    demo = createDemo();
    demoAccumulator = 0;
    menuDemo.elapsed = 0;
    resetRenderView(demoView);
    board.loadLevel(demo.level, quality.preset);
    board.setMode('menu');
    menuDemo.demoSwitch = null;
    document.body.classList.remove('scene-fading');
  }
}

/** Count real play time per local day (no network); never interrupts a battle. */
function trackPlayTime(dt) {
  playClock += Math.min(dt, 0.25);
  if (playClock < 1) return;
  const crossed = addPlayTime(store, playClock);
  playClock = 0;
  if (crossed) ui.showToast(t('rest.limitToast'), 4200);
  playSaveTicks += 1;
  if (playSaveTicks >= 15) { playSaveTicks = 0; save(); }
}

function frame(dt, elapsed) {
  quality.sample(dt);
  if (state === 'game' && game) {
    // Think-time, or a card to read first: the clock and the enemy wait.
    const waiting = planFrozen || features.holdsTime();
    if (!paused && !waiting && game.phase === 'playing') {
      accumulator += dt;
      let loops = 0;
      while (accumulator >= DT && loops < 6 && game.phase === 'playing') {
        snapshotRenderView(gameView, game.groups);
        step(game, DT);
        stepOpponent(game, ai, DT, difficulty);
        collectArrivals(gameView);
        accumulator -= DT;
        loops++;
      }
      if (loops === 6) accumulator = 0;
    }
    if (!paused && game.phase === 'playing') trackPlayTime(dt);
    finishRenderFrame(gameView, accumulator, DT);
    gameView.renderArrived = !paused && !waiting && game.phase === 'playing';
    if (resultDelay >= 0) {
      resultDelay -= dt;
      if (resultDelay <= 0) showResult();
    }
    board.update(dt, elapsed, game, input.interaction, gameView);
    features.update(dt);
    if (!paused && !waiting && game.phase === 'playing') {
      if (game.streams.some((s) => s.owner === 'player')) idleWholeSeconds = 0;
      else {
        const before = Math.floor(idleWholeSeconds);
        idleWholeSeconds += dt;
        if (Math.floor(idleWholeSeconds) > before) features.emit('idle', { seconds: Math.floor(idleWholeSeconds) });
      }
    }
    hudAccumulator += dt;
    if (hudAccumulator > 0.15) {
      ui.updateHUD(game, isEnemy);
      audio.updateBattle(game.towers, game.streams);
      hudAccumulator = 0;
    }
    if (!paused && game.phase === 'playing' && activeLevel().id <= 5) {
      const hasPlayerStream = game.streams.some((s) => s.owner === 'player');
      if (hasPlayerStream) {
        idleSeconds = 0;
        if (idleHintShown) { idleHintShown = false; ui.setCoach('coach.streamOn', false); }
      } else {
        idleSeconds += dt;
        if (idleSeconds >= 10 && !idleHintShown) {
          idleHintShown = true;
          ui.setCoach('coach.idleHint', true);
        }
      }
    }
  } else if (demo) {
    const demoRunning = shouldStepMenuDemo(menuDemo, { screenState: state, modalPaused: paused });
    if (demoRunning) {
      updateDemo(dt);
      menuDemo.elapsed += dt;
    }
    finishRenderFrame(demoView, demoAccumulator, DT);
    demoView.renderArrived = demoRunning && demo.phase === 'playing';
    board.update(demoRunning ? dt : 0, menuDemo.elapsed, demo, {}, demoView);
  }
}

function handleContextLost() {
  save();
  stopGuide();
  audio.setPaused(true);
  contextLostPaused = !paused;
  paused = true;
  input?.reset();
  if (input) input.enabled = false;
  ui?.showContextRecovery();
}

function handleContextRestored() {
  if (!engine) return;
  if (!engine.postFX) {
    postFXPromise = null;
    if (quality?.tier === 'high') syncPostFX(quality.preset);
  }
  const activeSim = state === 'game' ? game : demo;
  const activeInteraction = state === 'game' && input ? input.interaction : {};
  const activeView = state === 'game' ? gameView : demoView;
  board?.refreshAfterContextRestore(activeSim, activeInteraction, activeView, engine.elapsed);
  ui?.hideContextRecovery(false);
  engine.start();
  // Rendering stays suspended behind a modal: draw one frame so the restored
  // canvas is not stale or blank behind it.
  if (engine.isSuspended) engine.renderOnce?.();
  if (contextLostPaused) {
    contextLostPaused = false;
    paused = false;
    if (state === 'game' && game?.phase === 'playing') {
      if (input) input.enabled = true;
      audio.setMood('battle');
      audio.setPaused(false);
      canvas.focus({ preventScroll: true });
    } else if (state === 'menu') {
      audio.setMood('menu');
      audio.setPaused(false);
    }
  }
}

function handleBootFailure(error) {
  console.error('Application boot failed', error);
  try { engine?.stop(); } catch { /* ignore */ }
  if (ui) {
    ui.showBootError();
    return;
  }
  const loading = document.getElementById('loading');
  if (loading) loading.classList.add('done', 'is-hidden');
  const bootError = document.getElementById('boot-error');
  if (bootError) {
    bootError.classList.remove('is-hidden');
    const reloadBtn = document.getElementById('boot-error-reload');
    if (reloadBtn) {
      reloadBtn.onclick = () => window.location.reload();
      reloadBtn.focus?.({ preventScroll: true });
    } else {
      bootError.focus?.({ preventScroll: true });
    }
  }
}

/** Another tab or window saved and `store` has taken that in: apply what changed. `before`: how it was. */
async function adoptSave(before) {
  const qualityChanged = before.qualityMode !== store.qualityMode;
  difficulty = getDifficulty(store.playerModel, store.aiMode);
  audio.setVolumes(store.volumes);
  audio.setMuted(store.muted);
  setCrashReports(store.crashReports);
  if (qualityChanged) quality?.setMode(store.qualityMode);
  applyMotion();
  const locale = store.locale || detectBrowserLocale();
  if (locale !== getLocale() && await ensureLocale(locale)) {
    setLocale(locale);
    syncReadAloud();
    features.emit('locale', { locale: store.locale });
  }
  ui.refresh();
}

async function boot() {
  // First, so that a tap that was not meant reaches no other listener, and a slid one all of them.
  guardGhostTaps();
  countSlidTaps();
  applyMotion();
  // The active language must be in memory before the first UI render.
  if (!(await ensureLocale(getLocale()))) {
    await ensureLocale('en');
    setLocale('en');
  }
  ui = new UI(store, callbacks, backNav);
  // A crash while reports are off: invite a grown-up once (unless they said
  // "no thanks" before). The error itself is only sent if they opt in.
  watchForCrashes({
    onCrashWhileOff: () => {
      if (store.crashReports || store.crashPromptDismissed) return;
      ui.showCrashPrompt({
        onOpen: () => ui.openCrashSettings(),
        onDismiss: () => { store.crashPromptDismissed = true; save(); },
      });
    },
  });
  watchStore(() => store, adoptSave);
  ui.setDemoPaused(menuDemo.paused);
  syncReadAloud();
  reader.onVoices(() => { syncReadAloud(); ui.refresh(); });
  pwa = initPWA({
    onInstall: (handler) => ui.setInstallHandler(handler),
    onIOSInstall: () => ui.showInstallGuide(),
    onOfflineReady: () => ui.showToastAfterInvite(t('toast.offlineReady'), 2600, 'success'),
    onInstalled: () => ui.showToast(t('toast.installed'), 2800, 'success'),
    onUpdateReady: (apply) => ui.showUpdate(apply),
    // Never auto-apply during a battle or its result (that would wipe it), nor
    // with a dialog open: a grown-up fetching a backup to paste switches apps.
    canApplyUpdate: () => !inBattle() && !ui.modalType,
  });
  canvas.addEventListener('paintfailed', (event) => showDrawFailed(event.detail));
  try {
    engine = new Engine(canvas, {
      onFrame: frame,
      onResize: (width, height) => {
        quality?.setViewport(width, height, window.devicePixelRatio);
        board?.resize(width, height);
      },
      onSuspendChange: (suspended) => quality?.setSuspended(suspended),
      onContextLost: handleContextLost,
      onContextRestored: handleContextRestored,
    });
  } catch (error) {
    console.error('WebGL initialization failed', error);
    ui.showUnsupported();
    return;
  }
  const device = classifyDevice(navigator, window.screen);
  const hasHalfFloatRenderTarget = typeof engine.renderer?.extensions?.has === 'function'
    ? canRenderHalfFloat(engine.renderer)
    : undefined;
  const maxTextureSize = engine.renderer?.capabilities?.maxTextureSize;
  const probedTier = detectInitialTier({
    hardwareConcurrency: navigator.hardwareConcurrency,
    deviceMemory: navigator.deviceMemory,
    mobile: window.matchMedia('(pointer: coarse)').matches,
    hasHalfFloatRenderTarget,
    maxTextureSize,
  });
  quality = new QualityManager(engine.renderer, {
    mode: store.qualityMode,
    ceiling: device.ceiling,
    initialTier: probedTier === 'low' ? 'low' : (device.startTier || probedTier),
    devicePixelRatio: window.devicePixelRatio,
    viewportWidth: canvas.parentElement?.clientWidth || window.innerWidth,
    viewportHeight: canvas.parentElement?.clientHeight || window.innerHeight,
    onChange: (preset) => {
      // Replace the owner before BoardScene/Effects sees the new tier. Effects
      // intentionally rejects a mismatched shared budget instead of silently
      // combining two different total particle limits.
      particleBudget = new ParticleBudget(preset);
      engine?.setTargetFps(preset.targetFps);
      board?.setQuality(preset, particleBudget);
      syncPostFX(preset);
    },
  });
  quality.setSuspended(engine.isSuspended);
  board = new BoardScene(engine, quality.preset, particleBudget);
  const marks = createTouchMarks({ sound: () => audio.tick(), calm: calmMotion });
  input = new GameInput({
    canvas,
    engine,
    board,
    getGame: () => game,
    onAction: (result) => {
      idleSeconds = 0;
      idleHintShown = false;
      if (!store.muted) audio.ensure();
      if (result === 'opened') { audio.drag(); ui.setCoach('coach.streamOn', false); }
      else { audio.click(); ui.showToast(t('toast.stopped')); ui.setCoach('coach.drag', false); }
      store.coachSeen = true;
      save();
    },
    onInvalid: () => { audio.click(); ui.showToast(t('toast.invalid'), 1800, 'lost'); ui.setCoach('coach.drag', false); },
    onNotYours: (id) => { board?.pulseFort?.(id); ui.showToast(t('toast.notYours'), 1800); },
    onSelection: (selected) => {
      idleSeconds = 0;
      if (selected) ui.setCoach('coach.selected', false);
      features.emit('select', { towerId: selected || null });
    },
    onPause: pauseGame,
    onNothing: (x, y) => { marks.ring(x, y); marks.tick(); },
    interceptAttempt: (from, to) => (planIntercept ? planIntercept(from, to) : null),
  });
  features = createFeatureHub({
    getGame: () => (state === 'game' ? game : null),
    getLevel: () => (state === 'game' ? activeLevel() : null),
    fortScreen: (towerId) => board.fortScreen(towerId),
    layer: document.getElementById('feature-layer'),
    bannerStack: document.getElementById('hud-banner-stack'),
    store,
    save,
    t,
    calmMotion,
    audio,
    read: readGuide,
    plan: { setFrozen: (frozen) => { planFrozen = frozen; }, setIntercept: (fn) => { planIntercept = fn; } },
    startCustomLevel: (level) => sailTo(currentLevelIndex, level),
    registerOverlay: (id, onBack) => backNav.push(`overlay:${id}`, onBack),
  });
  for (const button of document.querySelectorAll('[data-camera]')) {
    button.addEventListener('click', () => input.cameraAction(button.dataset.camera));
  }
  engine.resize();
  watchButtons(document, () => audio.click());
  window.addEventListener('pointerdown', () => { if (!store.muted) audio.ensure(); }, { passive: true });
  // On touch, only pointerup/touchend count as user activation (HTML spec),
  // so unlock audio there too or iOS may keep the context suspended.
  window.addEventListener('pointerup', () => { if (!store.muted) audio.ensure(); }, { passive: true });
  // iOS 15 Safari: a pinch that starts off the canvas (HUD, toasts) would zoom
  // the page during a match; block page zoom only while playing. A page that is
  // zoomed already keeps its pinch, to get out of it.
  for (const name of ['gesturestart', 'gesturechange']) {
    document.addEventListener(name, (event) => { if (state === 'game' && !isPageZoomed()) event.preventDefault(); }, { passive: false });
  }
  watchPageZoom(window);
  watchBottomDock(window);
  window.addEventListener('keydown', () => { if (!store.muted) audio.ensure(); });
  // Hidden: save, and stop the reading voice on every screen (it would read on in another app).
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { takeOverSave(); return; }
    save();
    stopGuide();
    if (state === 'game') pauseGame();
  });
  // On a phone on its side the game waits: a battle in the pause menu, the island standing still.
  const aloud = () => store.readAloud && !store.muted;
  watchTurn({
    reader: { speak: (text) => aloud() && reader.speak(text), canSpeak: () => aloud() && reader.canSpeak(), stop: stopGuide },
    hold(held) {
      if (!held) { engine?.resume('turned'); return; }
      if (state === 'game') pauseGame();
      engine?.suspend('turned');
    },
  });
  motionQuery.addEventListener('change', () => { applyMotion(); ui.refresh(); });
  window.addEventListener('pagehide', () => { stopGuide(); audio.setPaused(true); });
  // Back from the back/forward cache: undo that pause unless this screen is paused itself.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) audio.setPaused(state === 'map' || (state === 'game' && paused));
  });
  try { await document.fonts.ready; } catch { /* System fallbacks remain usable. */ }
  initLaunchRouting(window, createLaunchHandlers({
    battleOn: () => game?.phase === 'playing' && (state === 'game' || (state === 'map' && mapOrigin === 'game')),
    resting: () => limitReached(store),
    showMenu,
    play: () => callbacks.onPlay(),
    openMap: () => openMap('menu'),
  }));
  engine.start();
  ui.finishLoading();
  // Hydrate heavy optional UI features (album, daily, goals) after first paint.
  requestAnimationFrame(() => { setTimeout(() => { features.loadDeferred?.(); }, 0); });
  if (initialLoadInfo.recovered) {
    ui.showToast(t('toast.saveRecovered'), 4000);
  }

  // Production diagnostics lockdown (audit M5): by default window.__PIP__
  // exposes only a frozen, read-only snapshot API (getState/getRenderInfo/
  // getQuality/getAudioStats) — no live game/board objects, no mutators. The
  // full mutable proof API below requires the explicit ?pip-proof=1 opt-in;
  // mode selection and snapshot enforcement live in src/platform/diagnostics.js.
  exposeDiagnostics(window, window.location.search, {
    getState: () => state,
    getRenderInfo: () => {
      const info = engine.getRenderInfo();
      return {
        ...info.render,
        render: info.render,
        memory: info.memory,
        postFX: info.postFX,
        pixelRatio: info.pixelRatio,
        drawingBuffer: info.drawingBuffer,
        effects: board?.effects?.getStats() ?? null,
        weather: board?.weatherMesh?.count ?? 0,
        particleBudget: particleBudget?.getStats() ?? null,
      };
    },
    getQuality: () => quality.getStats(),
    getAudioStats: () => audio.getStats(),
    // Proof-mode-only deps (?pip-proof=1); never wired into the default API.
    getGame: () => game,
    getDemo: () => demo,
    getBoard: () => board,
    startLevel,
    showMenu,
    stepSimulation: (seconds) => {
      if (!game) return;
      const steps = Math.min(20000, Math.ceil(seconds / DT));
      for (let i = 0; i < steps && game.phase === 'playing'; i++) {
        step(game, DT);
        stepOpponent(game, ai, DT, difficulty);
      }
      resetRenderView(gameView);
    },
    recordAudio: (seconds = 8) => audio.record(seconds),
  });
}

// Classic compat bootstrap (public/unsupported.js, loaded in index.html before
// this module) sets window.__PIP_UNSUPPORTED__ when the browser fails the floor
// probes (ES2022 syntax, WebGL 2, pointer/observer APIs). The bootstrap already
// showed the localized unsupported screen and hid #loading; never boot the 3D
// app in that case. Supported browsers: flag is unset and boot() runs normally.
if (!window.__PIP_UNSUPPORTED__) boot().catch(handleBootFailure);
