/**
 * @file DOM screen, HUD, island-map, modal, and toast controller.
 *
 * Keeps all UI rendering decoupled from the Three.js scene and simulation loop.
 */

import { applyTranslations, getLocale, levelName, levelShortName, t, formatTime, localeDir } from './i18n.js';
import { languageEntryHtml, languageGridHtml, bindLanguageGrid, endonym } from './language-picker.js';
import {
  LEVEL_COUNT, CHAPTER_SIZE, CHAPTER_COUNT, chapterOf, levelsOfChapter, getLevel,
} from '../levels/catalog.js';
import { biomeForLevel } from '../render/biomes/biome-variants.js';
import { exportSave, importSaveDetailed, getStorageHealth } from '../platform/store.js';
import { LIMIT_CHOICES, BREAK_CHOICES, EXTRA_MINUTES, minutesToday } from '../platform/play-limits.js';
import {
  makeChallenge, challengeWords, isCorrect, createGateState, registerAttempt, lockSecondsLeft, GATE_MAX_DIGITS, toAsciiDigits,
} from './parental-gate.js';
import { pickLoseTip } from './lose-tip.js';
import { howAnimation } from './how-anim.js';
import { enlivenPips, reactPip, restPip, talkPip } from './pip-figure.js';
import { focusScreen, bindTablist } from './focus-manager.js';
import { createSettle } from './settle.js';

const SUPPORT_URL = 'https://www.buymeacoffee.com/taurgis';
export const RESTART_HOLD_MS = 800;
const GATED_MODALS = new Set(['grownups', 'about', 'reset']);
const cap = (text) => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);

// `data-icon` lets CSS mirror direction-implying icons (arrow/back) in right-to-left languages.
const icon = (name, className = '') => `<svg class="icon ${className}" data-icon="${name}" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
const pip = (className = '') => `<svg class="pip-avatar ${className}" aria-hidden="true"><use href="#pip-fox"/></svg>`;
/** Small flag for the "forts taken" stat, so pre-readers see a picture next to the number. */
const FLAG_ICON = '<svg class="icon result-stat-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4"/><path d="M6 4h11l-2.5 4L17 12H6"/></svg>';
const stars = (count, className = '') => `<div class="result-stars ${className}" aria-label="${t('result.stars')}: ${count}">${[1, 2, 3].map((value) => icon('star', value <= count ? 'earned' : '')).join('')}</div>`;
/** The full privacy page, in the language on screen. A hash, not a query: the offline cache must still match. */
function privacyLink() {
  return `<a class="privacy-link" href="./privacy.html#${getLocale()}" target="_blank" rel="noopener">${t('about.privacyLink')}</a>`;
}

/** The device's own "reduce motion" setting, which the game always follows. */
function deviceAsksCalm() {
  return Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

export class UI {
  constructor(store, callbacks, backNav = null) {
    this.store = store;
    this.callbacks = callbacks;
    this.backNav = backNav;
    this.settle = createSettle(globalThis.document);
    this.modalStack = [];
    this.modalType = null;
    this.modalData = null;
    this.lastFocus = null;
    this.toastTimer = null;
    this.coachKey = 'coach.drag';
    this.activeChapter = null;
    this.chapterTabsEl = null;
    this.chapterPanelEl = null;
    this.chapterTablist = null;
    this.activeLevel = null;
    this.fortsLeftCount = null;
    this.elements = {};
    this.gate = createGateState();
    this.gateInput = '';
    this.gateOpen = false; // true once a grown-up solved the gate, until the modal closes
    this.gateTimer = null;
    this.readAvailable = true; // false when the device has no voice for the current language
    this.demoPaused = false;
    this.inviteEl = null;
    this.inviteTimer = null;
    this.renderedType = null;
    this.recoveryTimer = null;
    this.recoveryLastFocus = null;
    this.onViewportResize = null;
    const elementIds = [
      'menu', 'level-select', 'game-hud', 'game-bottom',
      'modal', 'modal-card', 'level-grid', 'level-dots',
      'play-subtitle', 'menu-level-name', 'menu-level-number',
      'hud-level-number', 'hud-level-name', 'coach-text',
      'forts-left', 'toast', 'capture-vignette', 'install-button',
      'map-progress', 'loading', 'unsupported', 'update-banner', 'update-button',
      'context-recovery', 'recovery-title', 'recovery-text', 'recovery-progress',
      'recovery-actions', 'recovery-reload', 'boot-error', 'boot-error-reload',
    ];
    for (const id of elementIds) {
      this.elements[id] = document.getElementById(id);
    }
    enlivenPips(document);
    this.bind();
    this.refresh();
  }

  bind() {
    const on = (id, event, handler) => document.getElementById(id).addEventListener(event, handler);
    on('play-button', 'click', () => this.callbacks.onPlay());
    on('how-button', 'click', () => this.showHow());
    on('open-map', 'click', () => this.callbacks.onMap('menu'));
    on('map-back', 'click', () => this.callbacks.onMapBack());
    on('pause-button', 'click', () => this.callbacks.onPause());
    this.bindRestartHold(document.getElementById('restart-button'));
    on('camera-toggle', 'click', () => {
      const controls = document.getElementById('camera-controls');
      const open = !controls.classList.contains('open');
      controls.classList.toggle('open', open);
      document.getElementById('camera-toggle').setAttribute('aria-expanded', String(open));
    });
    on('settings-button', 'click', () => this.callbacks.onSettings());
    on('menu-settings', 'click', () => this.callbacks.onSettings());
    on('menu-sound', 'click', () => this.callbacks.onToggleSound());
    on('menu-demo-pause', 'click', () => this.callbacks.onToggleDemoPause?.());
    on('game-sound', 'click', () => this.callbacks.onToggleSound());
    on('menu-read', 'click', () => this.callbacks.onRead());
    on('coach-read', 'click', () => this.callbacks.onRead(this.elements['coach-text'].textContent));
    // The whole bubble reads its line aloud: a much larger target for a child than
    // the small button, which stays as the control for keyboards and screen readers.
    this.elements['coach-text']?.closest?.('.coach-card')?.addEventListener('click', (event) => {
      if (!this.store.readAloud || event.target.closest?.('button')) return;
      this.callbacks.onRead(this.elements['coach-text'].textContent);
    });
    on('menu-language', 'click', () => this.showLanguage());
    this.elements['modal-card'].addEventListener('focusin', (event) => {
      const target = event.target;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    document.addEventListener('keydown', (event) => this.keyDown(event));
  }

  /**
   * The HUD restart button only restarts when HELD (no accidental restarts
   * in the middle of a battle). A quick tap just explains what to do.
   */
  bindRestartHold(button) {
    let timer = null;
    let due = 0;
    let raf = 0;
    let fired = false;
    let downAt = 0;
    const stopProgress = () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      button.style.removeProperty('--hold-progress');
    };
    const cancel = () => {
      clearTimeout(timer);
      timer = null;
      if (due) { cancelAnimationFrame(due); due = 0; }
      stopProgress();
      button.classList.remove('holding');
    };
    const fire = () => {
      cancel();
      fired = true;
      this.callbacks.onRestart();
    };
    const start = (event) => {
      if (timer) return;
      fired = false;
      downAt = event.timeStamp;
      const startedAt = performance.now();
      button.style.setProperty('--hold-progress', '0');
      button.classList.add('holding');
      const tick = () => {
        if (!timer) return;
        const progress = Math.min(1, Math.max(0, (performance.now() - startedAt) / RESTART_HOLD_MS));
        button.style.setProperty('--hold-progress', progress.toFixed(4));
        if (progress < 1) raf = requestAnimationFrame(tick);
        else raf = 0;
      };
      raf = requestAnimationFrame(tick);
      // A busy page can run the timer before a release that is already waiting:
      // one more frame lets that be heard first.
      timer = setTimeout(() => { due = requestAnimationFrame(fire); }, RESTART_HOLD_MS);
    };
    // How long the finger or key really stayed decides, not which was heard first.
    const release = (event) => {
      if (timer && event.timeStamp - downAt >= RESTART_HOLD_MS) fire();
      else cancel();
    };
    button.addEventListener('pointerdown', (event) => { if (event.button === 0 || event.pointerType === 'touch') start(event); });
    for (const name of ['pointerup', 'keyup']) button.addEventListener(name, release);
    for (const name of ['pointerleave', 'pointercancel', 'blur']) button.addEventListener(name, cancel);
    button.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) { event.preventDefault(); start(event); }
    });
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      if (fired) { fired = false; return; }
      this.showToast(t('toast.holdRestart'), 2200);
    });
  }

  keyDown(event) {
    const blockingOverlay = [this.elements['boot-error'], this.elements['context-recovery']]
      .find((el) => el && !el.classList.contains('is-hidden'));
    if (blockingOverlay) {
      if (event.key === 'Escape') { event.preventDefault(); return; }
      if (event.key === 'Tab') {
        const focusable = [...blockingOverlay.querySelectorAll('button:not(:disabled)')]
          .filter((el) => !el.closest('.is-hidden'));
        if (!focusable.length) { blockingOverlay.focus({ preventScroll: true }); event.preventDefault(); return; }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
        else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
        else if (!blockingOverlay.contains(document.activeElement)) { first.focus(); event.preventDefault(); }
      }
      return;
    }
    if (!this.modalType) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.callbacks.onEscape(this.modalType);
      return;
    }
    if (this.modalType === 'gate' && !(event.target instanceof HTMLTextAreaElement)) {
      const digit = toAsciiDigits(event.key);
      if (/^\d$/.test(digit)) { event.preventDefault(); this.gatePress(digit); return; }
      if (event.key === 'Backspace') { event.preventDefault(); this.gatePress('erase'); return; }
      // Enter on a button or link presses that; anywhere else it sends the answer.
      if (event.key === 'Enter' && !event.target.closest?.('button, a')) { event.preventDefault(); this.gatePress('ok'); return; }
    }
    if (event.key !== 'Tab') return;
    const focusable = [...this.elements['modal-card'].querySelectorAll('button:not(:disabled):not([tabindex="-1"]), [href], textarea, [tabindex="0"]')]
      .filter((el) => !el.closest('[hidden], .is-hidden, .corner-pane:not(.active)'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
    else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
  }

  refresh() {
    applyTranslations(document);
    this.syncLanguageEntry();
    this.setSound(this.store.muted);
    this.setDemoPaused(this.demoPaused);
    document.body.classList.toggle('layout-left', Boolean(this.store.leftHanded));
    for (const id of ['menu-read', 'coach-read']) document.getElementById(id)?.classList.toggle('is-hidden', !this.store.readAloud);
    if (this.store.soundChosen) this.hideSoundInvite();
    else if (this.inviteEl) {
      const inviteText = this.inviteEl.querySelector('span');
      if (inviteText) inviteText.textContent = t('soundInvite.text');
      this.placeSoundInvite();
    }
    document.querySelectorAll('[data-camera], .hud-button, .icon-button:not(.labeled)').forEach((button) => {
      const label = button.getAttribute('aria-label');
      if (label) button.title = label;
    });
    this.elements['coach-text'].textContent = t(this.coachKey);
    if (!this.elements['game-hud'].classList.contains('is-hidden') && this.activeLevel) {
      this.setLevel(this.activeLevel);
      if (this.fortsLeftCount !== null) {
        this.elements['forts-left'].setAttribute('aria-label', t('hud.fortsLeft', { count: this.fortsLeftCount }));
      }
    }
    if (!this.elements.menu.classList.contains('is-hidden')) this.updateMenu();
    if (!this.elements['level-select'].classList.contains('is-hidden')) this.renderLevelGrid();
    if (this.modalType) this.renderModal(false);
  }

  updateMenu() {
    const index = Math.min(this.store.unlocked, LEVEL_COUNT) - 1;
    const levelId = index + 1;
    this.elements['play-subtitle'].textContent = t(this.store.beaten.length ? 'menu.continue' : 'menu.newGame', { number: levelId });
    this.elements['menu-level-name'].textContent = levelShortName(levelId);
    this.elements['menu-level-number'].textContent = String(levelId).padStart(2, '0');
    const mapCard = this.elements['menu-level-number'].parentElement;
    if (mapCard) {
      let badge = mapCard.querySelector('.menu-stars-badge');
      const totalStars = Object.values(this.store.stars || {}).reduce((sum, value) => sum + Math.max(0, Math.min(3, Number(value) || 0)), 0);
      if (totalStars > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'menu-stars-badge';
          this.elements['menu-level-number'].after(badge);
        }
        badge.textContent = `★ ${totalStars}`;
        badge.setAttribute('aria-label', `${t('result.stars')}: ${totalStars}`);
      } else if (badge) {
        badge.remove();
      }
    }
    this.elements['level-dots'].replaceChildren();
    // One dot per chapter (six chapters of 20 levels): done when all 20 are
    // beaten, current when the next playable level sits in that chapter.
    for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter++) {
      const dot = document.createElement('i');
      const firstId = (chapter - 1) * CHAPTER_SIZE + 1;
      const lastId = firstId + CHAPTER_SIZE - 1;
      let allDone = true;
      for (let id = firstId; id <= lastId; id++) {
        if (!this.store.beaten.includes(id)) { allDone = false; break; }
      }
      if (allDone) dot.className = 'done';
      if (chapterOf(levelId) === chapter) dot.className = 'current';
      this.elements['level-dots'].append(dot);
    }
  }

  showMenu(focusTarget = null) {
    this.hideModal(false);
    this.elements.menu.classList.remove('is-hidden');
    this.elements['level-select'].classList.add('is-hidden');
    this.elements['game-hud'].classList.add('is-hidden');
    this.elements['game-bottom'].classList.add('is-hidden');
    document.body.dataset.screen = 'menu';
    this.updateMenu();
    this.maybeInviteSound();
    const target = focusTarget || this.elements.menu.querySelector('h1') || document.getElementById('play-button');
    focusScreen(target);
  }

  showGame(level) {
    this.hideModal(false);
    this.elements.menu.classList.add('is-hidden');
    this.elements['level-select'].classList.add('is-hidden');
    this.elements['game-hud'].classList.remove('is-hidden');
    this.elements['game-bottom'].classList.remove('is-hidden');
    this.hideSoundInvite();
    document.body.dataset.screen = 'game';
    this.setLevel(level);
    // After the first islands a phone on its side has no room for the sentence (styles.css).
    document.body.classList.toggle('coach-folded', Number(level.id) > 3);
    this.setCoach('coach.drag');
  }

  showLevelSelect() {
    this.hideModal(false);
    this.elements.menu.classList.add('is-hidden');
    this.elements['game-hud'].classList.add('is-hidden');
    this.elements['game-bottom'].classList.add('is-hidden');
    this.elements['level-select'].classList.remove('is-hidden');
    this.hideSoundInvite();
    document.body.dataset.screen = 'map';
    // Open the map on the chapter holding the next playable level.
    const currentIndex = Math.min(this.store.unlocked, LEVEL_COUNT) - 1;
    this.activeChapter = chapterOf(currentIndex + 1);
    // Scroll the next island into view; the focus still goes to the map's title, which is read aloud first.
    this.renderLevelGrid({ focusCurrent: true });
    focusScreen(this.elements['level-select'].querySelector('h2') || document.getElementById('map-back'), { preventScroll: true });
  }

  scrollBehavior() {
    const reduced = Boolean(this.store.reducedMotion)
      || document.body?.classList?.contains('calm-motion')
      || deviceAsksCalm();
    return reduced ? 'auto' : 'smooth';
  }

  renderLevelGrid({ focusCurrent = false } = {}) {
    const grid = this.elements['level-grid'];
    grid.style.display = 'block';
    const currentIndex = Math.min(this.store.unlocked, LEVEL_COUNT) - 1;
    const currentLevel = getLevel(currentIndex + 1);
    const currentChapter = chapterOf(currentLevel.id);
    if (!this.activeChapter) this.activeChapter = currentChapter;

    if (!this.chapterTabsEl || !grid.contains(this.chapterTabsEl) || !this.chapterPanelEl || !grid.contains(this.chapterPanelEl)) {
      this.chapterTablist?.destroy();
      grid.replaceChildren();
      this.chapterTabsEl = this.renderChapterTabs();
      this.chapterPanelEl = document.createElement('div');
      this.chapterPanelEl.id = 'chapter-panel';
      this.chapterPanelEl.setAttribute('role', 'tabpanel');
      grid.append(this.chapterTabsEl, this.chapterPanelEl);
      this.chapterTablist = bindTablist(this.chapterTabsEl, {
        onSelect: (tab) => {
          this.activeChapter = Number(tab.dataset.chapter);
          this.renderChapterPanel();
          this.revealPanelStart();
        },
      });
    }

    this.syncChapterTabs();
    this.chapterTablist.sync(this.activeChapter - 1);
    this.renderChapterPanel({ focusCurrent });
  }

  // The row of worlds may be stuck at the top: a newly picked world then starts below it, not halfway.
  revealPanelStart() {
    const hidden = this.chapterTabsEl.getBoundingClientRect?.().bottom - this.chapterPanelEl.getBoundingClientRect?.().top;
    if (hidden > 0) this.elements['level-select'].scrollTop -= hidden;
  }

  renderChapterPanel({ focusCurrent = false } = {}) {
    if (!this.chapterPanelEl) return;
    const currentIndex = Math.min(this.store.unlocked, LEVEL_COUNT) - 1;
    const currentLevel = getLevel(currentIndex + 1);
    const currentChapter = chapterOf(currentLevel.id);
    const chapter = this.activeChapter || currentChapter;
    const levels = levelsOfChapter(chapter);

    this.chapterPanelEl.setAttribute('aria-labelledby', `chapter-tab-${chapter}`);
    this.chapterPanelEl.replaceChildren();

    const header = document.createElement('div');
    header.className = 'chapter-header';
    const headingGroup = document.createElement('div');
    headingGroup.className = 'chapter-heading-group';
    const title = document.createElement('h3');
    title.className = 'chapter-title';
    title.textContent = `${chapter}. ${t(`chapters.${chapter}`)}`;
    const range = document.createElement('span');
    range.className = 'chapter-range';
    range.textContent = t('select.chapterRange', { first: levels[0].id, last: levels[levels.length - 1].id });
    headingGroup.append(title, range);
    header.append(headingGroup);

    if (chapter !== currentChapter) {
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'jump-current-button';
      const num = String(currentLevel.id).padStart(2, '0');
      jump.innerHTML = `<span>${t('select.jumpToCurrent', { number: num })}</span>${icon('arrow', 'small')}`;
      jump.addEventListener('click', () => {
        this.activeChapter = currentChapter;
        this.renderLevelGrid({ focusCurrent: true });
      });
      header.append(jump);
    }

    const chapterGrid = document.createElement('div');
    chapterGrid.className = 'level-grid';
    for (const level of levels) chapterGrid.append(this.renderLevelButton(level, currentIndex));

    this.chapterPanelEl.append(header, chapterGrid);
    this.elements['map-progress'].textContent = `${this.store.beaten.length} / ${LEVEL_COUNT}`;

    const behavior = this.scrollBehavior();
    const activeTab = this.chapterTabsEl?.querySelector('.chapter-tab.active');
    if (activeTab && typeof activeTab.scrollIntoView === 'function') {
      activeTab.scrollIntoView({ behavior, inline: 'center', block: 'nearest' });
    }
    if (focusCurrent) {
      const currentTile = chapterGrid.querySelector('.level-button.current');
      if (currentTile) {
        if (typeof currentTile.scrollIntoView === 'function') {
          currentTile.scrollIntoView({ behavior, block: 'center', inline: 'nearest' });
        }
        if (typeof currentTile.focus === 'function') {
          currentTile.focus({ preventScroll: true });
        }
      }
    }
  }

  // Horizontally scrollable biome-themed chapter pills; locked chapters remain selectable for preview.
  renderChapterTabs() {
    const tabs = document.createElement('div');
    tabs.className = 'chapter-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('select.title'));
    for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter++) {
      const levels = levelsOfChapter(chapter);
      const done = levels.filter((level) => this.store.beaten.includes(level.id)).length;
      const earnedStars = levels.reduce((sum, level) => sum + Math.max(0, Math.min(3, Number(this.store.stars[level.id]) || 0)), 0);
      const chapterLocked = levels.every((level) => level.id > this.store.unlocked);
      const active = chapter === this.activeChapter;
      const biome = biomeForLevel(levels[0]);
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `chapter-tab-${chapter}`;
      button.dataset.chapter = String(chapter);
      button.className = `chapter-tab${active ? ' active' : ''}${chapterLocked ? ' locked' : ''}`;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(active));
      button.setAttribute('aria-controls', 'chapter-panel');
      button.setAttribute('tabindex', active ? '0' : '-1');

      const accent = document.createElement('span');
      accent.className = 'chapter-tab-biome';
      accent.setAttribute('aria-hidden', 'true');
      accent.style.background = `linear-gradient(90deg, ${biome.grass}, ${biome.sky})`;
      button.append(accent);

      const titleRow = document.createElement('span');
      titleRow.className = 'chapter-tab-title';
      if (chapterLocked) titleRow.insertAdjacentHTML('beforeend', icon('lock', 'chapter-tab-lock'));
      const label = document.createElement('span');
      label.textContent = `${chapter}. ${t(`chapters.${chapter}`)}`;
      titleRow.append(label);
      button.append(titleRow);

      const progress = document.createElement('small');
      progress.className = 'chapter-tab-meta';
      progress.textContent = earnedStars > 0 ? `${done}/${levels.length} · ★${earnedStars}` : `${done}/${levels.length}`;
      // Extra context for screen readers AFTER the visible text, so the
      // accessible name still starts with what is on screen (WCAG 2.5.3).
      const sr = document.createElement('span');
      sr.className = 'sr-only';
      const starText = earnedStars > 0 ? `, ${t('select.stars', { count: earnedStars })}` : '';
      const lockedText = chapterLocked ? `, ${t('select.chapterLocked')}` : '';
      sr.textContent = ` — ${t('select.chapterTab', { number: chapter, name: t(`chapters.${chapter}`) })}${starText}${lockedText}`;
      button.append(progress, sr);
      tabs.append(button);
    }
    return tabs;
  }

  syncChapterTabs() {
    if (!this.chapterTabsEl) return;
    this.chapterTabsEl.setAttribute('aria-label', t('select.title'));
    for (const button of this.chapterTabsEl.querySelectorAll('[role="tab"]')) {
      const chapter = Number(button.dataset.chapter);
      const levels = levelsOfChapter(chapter);
      const done = levels.filter((level) => this.store.beaten.includes(level.id)).length;
      const earnedStars = levels.reduce((sum, level) => sum + Math.max(0, Math.min(3, Number(this.store.stars[level.id]) || 0)), 0);
      const chapterLocked = levels.every((level) => level.id > this.store.unlocked);
      button.classList.toggle('locked', chapterLocked);
      const titleRow = button.querySelector('.chapter-tab-title');
      if (titleRow) {
        const lockEl = titleRow.querySelector('.chapter-tab-lock');
        if (chapterLocked && !lockEl) titleRow.insertAdjacentHTML('afterbegin', icon('lock', 'chapter-tab-lock'));
        else if (!chapterLocked && lockEl) lockEl.remove();
        const label = titleRow.querySelector('span');
        if (label) label.textContent = `${chapter}. ${t(`chapters.${chapter}`)}`;
      }
      const progress = button.querySelector('.chapter-tab-meta');
      if (progress) progress.textContent = earnedStars > 0 ? `${done}/${levels.length} · ★${earnedStars}` : `${done}/${levels.length}`;
      const sr = button.querySelector('.sr-only');
      if (sr) {
        const starText = earnedStars > 0 ? `, ${t('select.stars', { count: earnedStars })}` : '';
        const lockedText = chapterLocked ? `, ${t('select.chapterLocked')}` : '';
        sr.textContent = ` — ${t('select.chapterTab', { number: chapter, name: t(`chapters.${chapter}`) })}${starText}${lockedText}`;
      }
    }
  }

  renderLevelButton(level, currentIndex) {
    // LEVELS is ordered by id 1..200, so the global index is id - 1.
    const index = level.id - 1;
    const locked = index + 1 > this.store.unlocked;
    const done = this.store.beaten.includes(level.id);
    const current = index === currentIndex;
    const count = Math.max(0, Math.min(3, Number(this.store.stars[level.id]) || 0));
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `level-button${locked ? ' locked' : ''}${done ? ' done' : ''}${current && !locked ? ' current' : ''}`;
    button.disabled = locked;
    if (!locked) {
      const biome = biomeForLevel(level);
      const strip = document.createElement('span');
      strip.className = 'level-biome-strip';
      strip.setAttribute('aria-hidden', 'true');
      strip.style.background = `linear-gradient(90deg, ${biome.grass}, ${biome.sky})`;
      button.append(strip);
    }
    if (current && !locked) {
      const badge = document.createElement('span');
      badge.className = 'current-badge';
      badge.textContent = t('select.current');
      button.append(badge);
    }
    const number = document.createElement('span');
    number.className = 'level-index';
    number.textContent = locked ? '' : String(level.id).padStart(2, '0');
    button.append(number);
    if (locked) button.insertAdjacentHTML('beforeend', icon('lock', 'lock-icon'));
    const name = document.createElement('span');
    name.className = 'level-name';
    name.textContent = levelName(level.id);
    button.append(name);
    const starRow = document.createElement('span');
    starRow.className = 'level-stars';
    starRow.innerHTML = [1, 2, 3].map((value) => icon('star', value <= count ? 'earned' : '')).join('');
    button.append(starRow);
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    const status = locked
      ? `${level.id} — ${t('select.locked', { number: index })}`
      : `${done ? ` — ${t('select.completed')}` : ''} — ${t('select.stars', { count })}`;
    sr.textContent = status;
    button.append(sr);
    if (!locked) button.addEventListener('click', () => this.unlessLost('island', () => this.callbacks.onSelectLevel(index)));
    return button;
  }

  setLevel(level) {
    this.activeLevel = level || null;
    if (!level) return;
    this.elements['hud-level-number'].textContent = t('hud.island', { number: level.id });
    this.elements['hud-level-name'].textContent = levelName(level.id);
  }

  updateHUD(game, isEnemy) {
    let player = 0, enemy = 0, neutral = 0;
    const towers = game?.towers || [];
    for (const tower of towers) {
      if (tower.owner === 'player') player++;
      else if (isEnemy(tower.owner)) enemy++;
      else neutral++;
    }
    const total = towers.length || 1;
    document.getElementById('own-player').style.width = `${player / total * 100}%`;
    document.getElementById('own-enemy').style.width = `${enemy / total * 100}%`;
    document.getElementById('own-neutral').style.width = `${neutral / total * 100}%`;
    const track = document.getElementById('ownership-track');
    if (track) {
      const summary = t('hud.ownershipSummary', { player, enemy, neutral });
      if (track.getAttribute('aria-label') !== summary) track.setAttribute('aria-label', summary);
    }
    const scorePlayer = document.getElementById('score-player');
    const scoreEnemy = document.getElementById('score-enemy');
    if (scorePlayer) scorePlayer.textContent = String(player);
    if (scoreEnemy) scoreEnemy.textContent = String(enemy);
    this.fortsLeftCount = enemy;
    const label = this.elements['forts-left'];
    label.querySelector('span:last-child').textContent = String(enemy);
    label.setAttribute('aria-label', t('hud.fortsLeft', { count: enemy }));
  }

  coachPip() {
    return this.elements['coach-text']?.closest?.('.coach-card')?.querySelector?.('.pip-avatar');
  }

  setCoach(key, hint = false) {
    this.coachKey = key;
    const line = t(key);
    this.elements['coach-text'].textContent = line;
    if (key !== this.pipCoachKey) { this.pipCoachKey = key; this.callbacks.onPipSay?.(line); talkPip(this.coachPip()); }
    const card = this.elements['coach-text'].closest('.coach-card');
    if (card) card.classList.toggle('coach-hint', Boolean(hint));
    restPip(this.coachPip(), hint ? 'point' : 'idle'); // a hint: Pip points up at the board
  }

  setSound(muted) {
    const label = t(muted ? 'hud.soundOff' : 'hud.soundOn');
    for (const id of ['menu-sound', 'game-sound']) {
      const button = document.getElementById(id);
      button.querySelector('use').setAttribute('href', muted ? '#icon-mute' : '#icon-sound');
      button.setAttribute('aria-label', label);
      button.title = label;
      button.setAttribute('aria-pressed', String(!muted));
    }
  }

  setDemoPaused(paused) {
    this.demoPaused = Boolean(paused);
    const button = document.getElementById('menu-demo-pause');
    if (!button) return;
    const label = t(this.demoPaused ? 'menu.demoResume' : 'menu.demoPause');
    button.querySelector('use')?.setAttribute('href', this.demoPaused ? '#icon-play' : '#icon-pause');
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-pressed', String(this.demoPaused));
  }

  /**
   * One-time friendly invitation to turn sound on (sound is off by default).
   * Never plays anything by itself: the sound only starts when the child taps.
   */
  maybeInviteSound() {
    if (this.store.soundChosen || this.store.soundInvited || this.inviteEl) return;
    const anchor = document.getElementById('menu-sound');
    const rect = anchor.getBoundingClientRect();
    if (!rect.width) return;
    const bubble = document.createElement('button');
    bubble.type = 'button';
    bubble.className = 'sound-invite';
    bubble.innerHTML = `${icon('sound')}<span>${t('soundInvite.text')}</span>`;
    bubble.onclick = () => this.callbacks.onToggleSound();
    this.elements.menu.append(bubble);
    this.inviteEl = bubble;
    this.placeSoundInvite();
    // The top bar re-flows when the install / album buttons appear, so keep the tail on the speaker.
    if (typeof ResizeObserver === 'function') {
      this.inviteObserver = new ResizeObserver(() => this.placeSoundInvite());
      this.inviteObserver.observe(document.querySelector('.topbar-actions') || anchor);
    }
    window.addEventListener('resize', this.onInviteResize = () => this.placeSoundInvite());
    anchor.classList.add('invite-wiggle');
    this.inviteTimer = setTimeout(() => this.hideSoundInvite(), 15000);
    this.callbacks.onSetting('soundInvited', true);
  }

  /** Put the invitation under the speaker button with its tail pointing at it. */
  placeSoundInvite() {
    const bubble = this.inviteEl;
    const rect = document.getElementById('menu-sound')?.getBoundingClientRect();
    if (!bubble || !rect || !rect.width) return;
    const width = bubble.offsetWidth;
    const top = rect.bottom + 16;
    let left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width + 8));
    // A short screen puts the headline right under the top bar: move beside it
    // when there is room and the tail can still reach the speaker.
    const headline = this.elements.menu?.querySelector?.('h1')?.getBoundingClientRect?.();
    if (headline && top + bubble.offsetHeight > headline.top && left < headline.right) {
      const beside = headline.right + 8;
      if (beside + width <= window.innerWidth - 8 && beside <= rect.left + rect.width / 2 - 18) left = beside;
    }
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
    bubble.style.setProperty('--tail', `${Math.max(18, Math.min(width - 18, rect.left + rect.width / 2 - left))}px`);
  }

  hideSoundInvite() {
    clearTimeout(this.inviteTimer);
    this.inviteObserver?.disconnect();
    this.inviteObserver = null;
    if (this.onInviteResize) window.removeEventListener('resize', this.onInviteResize);
    this.onInviteResize = null;
    this.inviteEl?.remove();
    this.inviteEl = null;
    document.getElementById('menu-sound')?.classList.remove('invite-wiggle');
  }

  setInstallHandler(handler) {
    this.installHandler = handler || null;
    const button = this.elements['install-button'];
    button.classList.toggle('is-hidden', !handler);
    this.placeSoundInvite();
    button.onclick = this.installHandler;
    if (this.modalType === 'settings' || this.modalType === 'grownups' || this.modalType === 'volume') this.renderModal(false);
  }

  showToast(text, duration = 1800, tone = 'info') {
    const toast = this.elements.toast;
    clearTimeout(this.toastTimer);
    toast.textContent = text;
    if (tone === 'success' || tone === 'lost') this.callbacks.onPipSay?.(text, tone === 'success' ? 'cheer' : 'calm'); // Pip's own cheers
    if (tone === 'success') reactPip(this.coachPip(), 'cheer', 2600);
    else if (tone === 'lost') reactPip(this.coachPip(), 'oops', 3200);
    toast.classList.remove('toast--capture', 'toast--lost', 'toast--success');
    if (tone === 'capture') toast.classList.add('toast--capture');
    else if (tone === 'lost') toast.classList.add('toast--lost');
    else if (tone === 'success') toast.classList.add('toast--success');
    toast.classList.remove('is-hidden');
    requestAnimationFrame(() => toast.classList.add('show'));
    this.toastTimer = setTimeout(() => {
      toast.classList.remove('show');
      this.toastTimer = setTimeout(() => toast.classList.add('is-hidden'), 200);
    }, duration);
  }

  /** Take the notice away at once. */
  hideToast() {
    clearTimeout(this.toastTimer);
    this.elements.toast.classList.remove('show');
    this.elements.toast.classList.add('is-hidden');
  }

  /**
   * Show the "new version" banner. It is only visible on the menu/map screens
   * (CSS), so a child is never interrupted in the middle of a level.
   *
   * @param {() => void} apply - Reloads into the new version.
   */
  showUpdate(apply) {
    const banner = this.elements['update-banner'];
    const button = this.elements['update-button'];
    let applying = false;
    button.disabled = false;
    button.onclick = () => {
      if (applying) return; // a double tap must not reload twice
      applying = true;
      button.disabled = true;
      banner.classList.add('is-hidden');
      apply();
    };
    banner.classList.remove('is-hidden');
  }

  /**
   * Invite a grown-up to turn on crash reports after the game hit an error
   * while they are off. Never covers a running match: it waits until the
   * player is back on a menu screen.
   * @param {{ onOpen: () => void, onDismiss: () => void }} handlers
   */
  showCrashPrompt({ onOpen, onDismiss }) {
    if (this.crashPrompt || typeof document === 'undefined') return;
    const banner = document.createElement('div');
    banner.id = 'crash-prompt';
    banner.className = 'update-banner crash-prompt is-hidden';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.innerHTML = `${icon('warn')}<span>${t('crash.prompt')}</span><button type="button" class="update-button crash-open">${t('crash.open')}</button><button type="button" class="crash-close" aria-label="${t('crash.dismiss')}">${icon('close')}</button>`;
    document.body.append(banner);
    this.crashPrompt = banner;
    const close = () => { observer?.disconnect(); banner.remove(); };
    banner.querySelector('.crash-open').onclick = () => { close(); onOpen(); };
    banner.querySelector('.crash-close').onclick = () => { close(); onDismiss(); };
    const sync = () => banner.classList.toggle('is-hidden', document.body.dataset.screen === 'game');
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(sync) : null;
    observer?.observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
    sync();
  }

  /** Open the grown-ups corner (behind the gate) on the About section. */
  openCrashSettings() {
    this.gateInput = '';
    this.openModal('gate', { next: 'grownups', back: null, section: 'about', challenge: this.gateQuestion() });
  }

  flashCapture() {
    const vignette = this.elements['capture-vignette'];
    vignette.classList.remove('flash');
    void vignette.offsetWidth;
    vignette.classList.add('flash');
  }

  clearModalStack() {
    const entries = this.modalStack.splice(0);
    for (let i = entries.length - 1; i >= 0; i--) {
      entries[i].unregister?.();
    }
  }

  pushModalBackEntry(type, data, { replace = false } = {}) {
    const entry = { type, data, unregister: null };
    const onBack = () => this.handleModalBack(entry);
    if (replace && this.modalStack.length) {
      this.modalStack[this.modalStack.length - 1] = entry;
      entry.unregister = this.backNav?.replaceTop(`modal:${type}`, onBack) || null;
    } else {
      this.modalStack.push(entry);
      entry.unregister = this.backNav?.push(`modal:${type}`, onBack) || null;
    }
  }

  handleModalBack(entry) {
    const index = this.modalStack.indexOf(entry);
    if (index === -1) return;
    this.modalStack.splice(index);
    if (entry.type === 'result') {
      this.callbacks.onEscape('result');
      return;
    }
    const prev = this.modalStack.length ? this.modalStack[this.modalStack.length - 1] : null;
    const explicitBack = entry.data?.back;
    if (entry.type === 'grownups' && prev && !GATED_MODALS.has(prev.type)) {
      this.gateOpen = false;
    }
    const target = explicitBack
      ? { type: explicitBack.type, data: explicitBack.data || {} }
      : (prev ? { type: prev.type, data: prev.data || {} } : null);
    if (!target) {
      this.closeModal();
      return;
    }
    // Enforce the parental gate on every popstate transition so back/forward
    // never re-opens grown-ups pages after gateOpen resets to false.
    if (GATED_MODALS.has(target.type) && !this.gateOpen) {
      this.closeModal();
      return;
    }
    clearInterval(this.gateTimer);
    this.modalType = target.type;
    this.modalData = target.data;
    this.renderModal();
  }

  stepBackModal(fallbackType, fallbackData = {}) {
    if (this.modalStack.length > 1) {
      const popped = this.modalStack.pop();
      popped.unregister?.();
      const top = this.modalStack[this.modalStack.length - 1];
      if (fallbackType) {
        top.type = fallbackType;
        top.data = fallbackData;
      }
      clearInterval(this.gateTimer);
      this.modalType = top.type;
      this.modalData = top.data;
      this.renderModal();
      return;
    }
    if (fallbackType) this.goto(fallbackType, fallbackData, { replace: true });
    else this.closeModal();
  }

  syncViewportHeight() {
    const vv = window.visualViewport;
    if (!vv) return;
    const modal = this.elements.modal;
    const height = Math.round(vv.height);
    modal.style.setProperty('--vvh', `${height}px`);
    // When the iOS keyboard pans the page, keep the modal on the visible part.
    modal.style.setProperty('--vvtop', `${Math.round(vv.offsetTop || 0)}px`);
    modal.classList.toggle('vv-short', height <= 520);
    const active = document.activeElement;
    const card = this.elements['modal-card'];
    if (active && card.contains(active) && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  attachViewportListener() {
    const vv = window.visualViewport;
    if (!vv) return;
    this.syncViewportHeight();
    if (this.onViewportResize) return;
    this.onViewportResize = () => this.syncViewportHeight();
    vv.addEventListener('resize', this.onViewportResize);
    vv.addEventListener('scroll', this.onViewportResize);
  }

  detachViewportListener() {
    const vv = window.visualViewport;
    if (vv && this.onViewportResize) {
      vv.removeEventListener('resize', this.onViewportResize);
      vv.removeEventListener('scroll', this.onViewportResize);
    }
    this.onViewportResize = null;
    this.elements.modal.style.removeProperty('--vvh');
    this.elements.modal.style.removeProperty('--vvtop');
    this.elements.modal.classList.remove('vv-short');
  }

  openModal(type, data = {}) {
    clearTimeout(this.toastTimer);
    this.elements.toast.classList.remove('show');
    this.elements.toast.classList.add('is-hidden');
    this.clearModalStack();
    this.lastFocus = document.activeElement;
    this.modalType = type;
    this.modalData = data;
    this.pushModalBackEntry(type, data);
    this.elements.modal.classList.remove('is-hidden');
    this.attachViewportListener();
    this.renderModal();
    this.callbacks.onModalOpened?.(type);
  }

  hideModal(restoreFocus = true) {
    this.elements.modal.classList.add('is-hidden');
    this.detachViewportListener();
    this.modalType = null;
    this.modalData = null;
    this.gateOpen = false; // leaving the modal always closes the grown-ups corner
    this.gateInput = '';
    clearInterval(this.gateTimer);
    this.renderedType = null;
    this.clearModalStack();
    if (restoreFocus && this.lastFocus?.isConnected) this.lastFocus.focus();
  }

  closeModal() {
    const type = this.modalType;
    this.hideModal();
    this.callbacks.onModalClosed(type);
  }

  /**
   * A half-played battle is not thrown away by one tap: ask first. Nothing played yet, nothing to ask.
   * @param {'restart'|'menu'|'island'} kind what was tapped @param {() => void} go does it
   */
  unlessLost(kind, go) {
    if (!this.callbacks.halfPlayed?.()) { go(); return; }
    const data = { kind, go, back: this.modalType === 'pause' ? { type: 'pause', data: {} } : null };
    if (this.modalType) this.goto('leave', data);
    else this.openModal('leave', data);
  }

  /** A picture of what was tapped, playing on as the big button, and the way out under it. */
  renderLeave(card, close) {
    const { kind, go } = this.modalData;
    const mark = { restart: 'restart', menu: 'home', island: 'map' }[kind];
    const label = t({ restart: 'pause.restart', menu: 'pause.menu', island: 'pause.askIsland' }[kind]);
    // For starting again the heading is what was tapped: "stop" and "gone" would say one thing twice.
    const title = kind === 'restart' ? label : t('pause.askTitle');
    card.innerHTML = `${close}<div class="leave-picture" aria-hidden="true"><svg class="leave-fort"><use href="#fort-mark"/></svg><span class="leave-badge">${icon(mark)}</span></div><h2 id="modal-title">${title}</h2><p>${t('pause.askText')}</p><div class="modal-actions"><button id="leave-stay" class="primary-button" type="button">${icon('play')}${t('pause.resume')}</button><button id="leave-go" class="secondary-button" type="button">${icon(mark)}${label}</button></div>`;
    card.querySelector('#leave-stay').onclick = () => {
      this.closeModal();
      // From the map, playing on goes back to the battle.
      if (kind === 'island') this.callbacks.onMapBack();
    };
    card.querySelector('#leave-go').onclick = go;
  }

  showHow() { this.openModal('how'); }
  showPause() { this.openModal('pause'); }
  showSettings() { this.openModal('settings'); }
  showResult(data) {
    this.openModal('result', data);
    this.settle.come(this.elements['modal-card'], () => this.modalType === 'result');
    this.callbacks.onPipSay?.(t(data.won ? 'result.winSubtitle' : 'result.loseSubtitle'), data.won ? 'cheer' : 'calm');
  }
  showInstallGuide() { this.openModal('install-guide'); }

  /** Language sheet; from the settings card it returns there, from the menu it just closes. */
  showLanguage() {
    if (this.modalType === 'settings') this.goto('language', { back: { type: 'settings', data: {} } });
    else this.openModal('language', {});
  }

  /** Top-bar entry: current language in its own script + an accessible name. */
  syncLanguageEntry() {
    const button = document.getElementById('menu-language');
    if (!button) return;
    const name = button.querySelector('.lang-entry-name');
    const locale = getLocale();
    name.textContent = endonym(locale);
    name.lang = locale;
    name.dir = localeDir(locale);
    button.setAttribute('aria-label', t('language.button', { name: endonym(locale) }));
    button.title = t('menu.language');
  }

  /** Hide every read-aloud control while the device has no voice for this language. */
  setReadAvailable(available) {
    this.readAvailable = Boolean(available);
    document.body.classList.toggle('no-voice', !this.readAvailable);
  }

  /** Three big sliders (all sound, music, effects); icons first so non-readers find them. */
  renderVolume(card, close) {
    const back = this.modalData?.back;
    const vol = this.store.volumes || { master: 10, music: 10, sfx: 8 };
    const row = (key, iconName) => `<div class="vol-row"><label class="vol-label" for="vol-${key}">${icon(iconName, 'vol-icon')}<span>${t(`settings.vol_${key}`)}</span></label><input id="vol-${key}" class="vol-slider" type="range" min="0" max="10" step="1" value="${vol[key]}" data-vol="${key}" aria-valuetext="${vol[key] * 10}%"><output class="vol-value" for="vol-${key}">${vol[key] * 10}%</output></div>`;
    card.innerHTML = `${close}<span class="modal-kicker">${icon('sound', 'small')}${t('settings.soundGroup')}</span><h2 id="modal-title">${t('settings.volumeTitle')}</h2>
      ${this.store.muted ? `<div class="vol-muted"><p>${t('settings.volMuted')}</p><button id="vol-unmute" class="secondary-button" type="button">${icon('sound')}${t('settings.volTurnOn')}</button></div>` : ''}
      <div class="vol-list">${row('master', 'sound')}${row('music', 'music')}${row('sfx', 'spark')}</div>
      <div class="modal-actions"><button id="volume-back" class="${back ? 'secondary-button' : 'primary-button'}" type="button">${back ? `${icon('back')}${t('common.back')}` : t('settings.close')}</button></div>`;
    card.querySelectorAll('.vol-slider').forEach((input) => {
      input.addEventListener('input', () => {
        const step = Number(input.value);
        input.setAttribute('aria-valuetext', `${step * 10}%`);
        input.nextElementSibling.textContent = `${step * 10}%`;
        input.style.setProperty('--fill', `${step * 10}%`);
        this.callbacks.onVolume?.(input.dataset.vol, step);
      });
      input.style.setProperty('--fill', `${Number(input.value) * 10}%`);
    });
    card.querySelector('#vol-unmute')?.addEventListener('click', () => this.callbacks.onToggleSound());
    card.querySelector('#volume-back').onclick = () => (back ? this.stepBackModal(back.type, back.data) : this.closeModal());
  }

  renderLanguage(card, close) {
    const back = this.modalData?.back;
    card.innerHTML = `${close}<span class="modal-kicker lang-kicker">${icon('globe', 'small')}${t('menu.language')}</span><h2 id="modal-title">${t('language.title')}</h2>
      ${languageGridHtml(getLocale(), { chosenLabel: t('language.current'), check: icon('check') })}
      ${back ? `<div class="modal-actions"><button id="language-back" class="secondary-button" type="button">${icon('back')}${t('common.back')}</button></div>` : ''}`;
    const leave = () => (back ? this.stepBackModal(back.type, back.data) : this.closeModal());
    bindLanguageGrid(card, async (id) => {
      if (id !== getLocale()) await this.callbacks.onLocale(id);
      if (this.modalType === 'language') leave();
    });
    card.querySelector('#language-back')?.addEventListener('click', leave);
  }
  /** Kind "Pip is tired" screen shown instead of starting an island once today's limit is used up. */
  showRest() { this.openModal('rest', { origin: 'start' }); }

  /** Switch the open modal to another page without closing it. */
  goto(type, data = {}, { replace = false } = {}) {
    clearInterval(this.gateTimer);
    this.modalType = type;
    this.modalData = data;
    this.pushModalBackEntry(type, data, { replace });
    this.renderModal();
  }

  /** Ask the grown-up check; `next` is 'grownups' | 'reset' | 'extend'. */
  openGate(next, back = null) {
    this.gateInput = '';
    this.goto('gate', { next, back, challenge: this.gateQuestion() });
  }

  /** The same sum until it is answered, so closing and opening again brings no easier one. */
  gateQuestion() {
    this.challenge ||= makeChallenge();
    return this.challenge;
  }

  renderModal(restoreFocus = true) {
    if (!this.modalType) return;
    const card = this.elements['modal-card'];
    const keepScroll = this.renderedType === this.modalType ? card.scrollTop : 0;
    const active = document.activeElement;
    const focusKey = card.contains(active) ? (active.id || active.dataset?.fk || '') : '';
    if (this.modalType !== 'gate') clearInterval(this.gateTimer);
    if (this.gateOpen === false && ['grownups', 'about', 'reset'].includes(this.modalType)) {
      this.modalType = 'gate';
      this.modalData = { next: 'grownups', back: null, challenge: this.gateQuestion() };
    }
    card.classList.toggle('how-card-sheet', this.modalType === 'how');
    card.classList.toggle('corner-card', this.modalType === 'grownups');
    card.classList.toggle('gate-card', this.modalType === 'gate');
    card.classList.toggle('result-card', this.modalType === 'result');
    card.classList.toggle('pause-card', this.modalType === 'pause');
    card.classList.toggle('lang-card', this.modalType === 'language');
    const close = `<button class="icon-button modal-close" type="button" data-modal-close aria-label="${t('common.close')}">${icon('close')}</button>`;
    if (this.modalType === 'how') {
      card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">Pip’s Pocket Forts</span><h2 id="modal-title">${t('how.title')}</h2><ol class="how-list">${[1, 2, 3].map((step) => `<li class="how-card"><div class="how-frame">${howAnimation(step, t(`how.alt${step}`))}</div><div class="how-caption"><span class="step-number" aria-hidden="true">${step}</span><span>${t(`how.anim${step}`)}</span></div></li>`).join('')}</ol><div class="how-note">${t('how.stop')}</div><div class="modal-actions"><button id="how-read" class="secondary-button" type="button">${icon('read')}${t('menu.read')}</button><button id="how-done" class="primary-button" type="button">${t('how.gotIt')}${icon('arrow', 'button-arrow')}</button></div>`;
      card.querySelector('#how-done').onclick = () => this.closeModal();
      card.querySelector('#how-read').onclick = () => this.callbacks.onRead();
      if (!this.store.readAloud) card.querySelector('#how-read').classList.add('is-hidden');
    } else if (this.modalType === 'leave') {
      this.renderLeave(card, close);
    } else if (this.modalType === 'pause') {
      card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">Pip’s Pocket Forts</span><h2 id="modal-title">${t('pause.title')}</h2><p>${t('pause.subtitle')}</p><div class="modal-actions"><button id="pause-resume" class="primary-button" type="button">${icon('play')}${t('pause.resume')}</button><button id="pause-settings" class="secondary-button" type="button">${icon('settings')}${t('hud.settings')}</button><button id="pause-restart" class="secondary-button" type="button">${icon('restart')}${t('pause.restart')}</button><button id="pause-map" class="secondary-button" type="button">${icon('map')}${t('pause.map')}</button><button id="pause-menu" class="secondary-button" type="button">${icon('home')}${t('pause.menu')}</button></div>`;
      card.querySelector('#pause-resume').onclick = () => this.closeModal();
      card.querySelector('#pause-settings').onclick = () => this.goto('settings', { back: { type: 'pause', data: {} } });
      card.querySelector('#pause-restart').onclick = () => this.unlessLost('restart', () => this.callbacks.onRestart());
      card.querySelector('#pause-map').onclick = () => this.callbacks.onMap('game');
      card.querySelector('#pause-menu').onclick = () => this.unlessLost('menu', () => this.callbacks.onMenu());
    } else if (this.modalType === 'settings') {
      this.renderSettings(card, close);
    } else if (this.modalType === 'result') {
      this.renderResult(card);
    } else if (this.modalType === 'gate') {
      this.renderGate(card, close);
    } else if (this.modalType === 'grownups') {
      this.renderGrownups(card, close);
    } else if (this.modalType === 'about') {
      this.renderAbout(card);
    } else if (this.modalType === 'reset') {
      this.renderReset(card);
    } else if (this.modalType === 'rest') {
      this.renderRest(card);
    } else if (this.modalType === 'language') {
      this.renderLanguage(card, close);
    } else if (this.modalType === 'volume') {
      this.renderVolume(card, close);
    } else if (this.modalType === 'install-guide') {
      card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">${t('installGuide.kicker')}</span><h2 id="modal-title">${t('installGuide.title')}</h2><p>${t('installGuide.subtitle')}</p><div class="how-steps"><div class="how-step"><span class="step-number">1</span><div><h3>${t('installGuide.step1Title')}</h3><p>${t('installGuide.step1Text')}</p></div></div><div class="how-step"><span class="step-number">2</span><div><h3>${t('installGuide.step2Title')}</h3><p>${t('installGuide.step2Text')}</p></div></div></div><p class="install-keep">${t('installGuide.keepNote')}</p><div class="modal-actions"><button id="install-guide-done" class="primary-button" type="button">${t('installGuide.gotIt')}${icon('check', 'button-arrow')}</button></div>`;
      card.querySelector('#install-guide-done').onclick = () => this.closeModal();
    }
    enlivenPips(card);
    card.querySelectorAll('[data-modal-close]').forEach((button) => { button.onclick = () => this.closeModal(); });
    this.renderedType = this.modalType;
    card.scrollTop = keepScroll;
    if (restoreFocus) requestAnimationFrame(() => {
      // Long pages (grown-ups corner) start at the top: focus the first control, not the last button.
      const target = this.modalType === 'grownups' ? card.querySelector('.modal-close')
        : this.modalType === 'language' ? card.querySelector('.lang-tile.is-current')
          : this.modalType === 'gate' ? card.querySelector('.gate-question')
          : (card.querySelector('.primary-button') || card.querySelector('button'));
      target?.focus({ preventScroll: true });
    });
    else if (focusKey) {
      const again = card.querySelector(`[id="${focusKey}"], [data-fk="${focusKey}"]`);
      again?.focus({ preventScroll: true });
    }
  }

  /** Quick settings for everyone: three icon-first cards. Grown-up things live behind the gate. */
  renderSettings(card, close) {
    const languageEntry = languageEntryHtml(getLocale(), {
      id: 'settings-language', className: 'lang-entry--card', label: t('language.button', { name: endonym(getLocale()) }),
      globe: icon('globe', 'lang-entry-globe'), chevron: icon('chevron', 'lang-entry-chevron'),
    });
    const noVoice = !this.readAvailable;
    // `fixed`: the device asks for this itself, so the switch shows that and cannot be turned off here.
    const tile = (id, iconName, label, on, fixed = false) => `<button id="${id}" class="tile-switch${fixed ? ' tile-switch--device' : ''}" type="button" role="switch" aria-checked="${on || fixed}" aria-label="${fixed ? `${label}: ${t('settings.device')}` : label}"${fixed ? ' disabled' : ''}>${icon(iconName, 'tile-icon')}<span class="tile-label">${label}</span><span class="tile-state" aria-hidden="true">${t(fixed ? 'settings.device' : on ? 'settings.on' : 'settings.off')}</span></button>`;
    card.innerHTML = `${close}<span class="modal-kicker">Pip’s Pocket Forts</span><h2 id="modal-title">${t('settings.title')}</h2><div class="settings-cards">
      <section class="set-card" aria-labelledby="sc-sound"><h3 id="sc-sound">${t('settings.soundGroup')}</h3><div class="tile-row tile-row--3">
        ${tile('sound-switch', this.store.muted ? 'mute' : 'sound', t('settings.sound'), !this.store.muted)}
        ${tile('read-switch', 'read', t('grownups.readAloud'), this.store.readAloud && !noVoice)}
        <button id="settings-volume" class="tile-switch tile-switch--nav" type="button" aria-haspopup="dialog">${icon('sliders', 'tile-icon')}<span class="tile-label">${t('settings.volume')}</span><span class="tile-state" aria-hidden="true">${icon('chevron', 'small')}</span></button>
      </div>${noVoice ? `<p class="set-note" id="read-note">${t('settings.noVoice')}</p>` : ''}</section>
      <section class="set-card" aria-labelledby="sc-comfort"><h3 id="sc-comfort">${t('settings.comfortGroup')}</h3><div class="tile-row">
        ${tile('motion-switch', 'motion', t('settings.motion'), this.store.reducedMotion, deviceAsksCalm())}
        ${tile('left-switch', 'hand', t('settings.leftHand'), this.store.leftHanded)}
      </div></section>
      <section class="set-card" aria-labelledby="sc-lang"><h3 id="sc-lang">${icon('globe', 'small')}${t('settings.language')}</h3>${languageEntry}</section>
      </div><button id="open-grownups" class="grownups-entry" type="button">${icon('lock')}<span><strong>${t('settings.grownups')}</strong><small>${t('settings.grownupsHelp')}</small></span></button>
      <div class="modal-actions"><button id="settings-done" class="primary-button" type="button">${t('settings.close')}${icon('check', 'button-arrow')}</button></div>`;
    card.querySelector('#settings-language').onclick = () => this.showLanguage();
    card.querySelector('#settings-volume').onclick = () => this.goto('volume', { back: { type: 'settings', data: {} } });
    if (noVoice) {
      const read = card.querySelector('#read-switch');
      read.disabled = true;
      read.setAttribute('aria-describedby', 'read-note');
    }
    card.querySelector('#motion-switch').onclick = () => this.callbacks.onReducedMotion(!this.store.reducedMotion);
    card.querySelector('#sound-switch').onclick = () => this.callbacks.onToggleSound();
    card.querySelector('#read-switch').onclick = () => this.callbacks.onSetting('readAloud', !this.store.readAloud);
    card.querySelector('#left-switch').onclick = () => this.callbacks.onSetting('leftHanded', !this.store.leftHanded);
    card.querySelector('#open-grownups').onclick = () => this.openGate('grownups', { type: 'settings', data: {} });
    card.querySelector('#settings-done').onclick = () => this.closeModal();
  }

  /** Parental gate: a randomised sum or times-table question in words, with a 44px+ keypad. */
  renderGate(card, close) {
    const data = this.modalData;
    const { words } = challengeWords(data.challenge, getLocale());
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'erase', 0, 'ok'].map((key) => {
      if (key === 'erase') return `<button type="button" class="gate-key gate-key--erase" data-gate="erase" aria-label="${t('gate.erase')}">${icon('back')}</button>`;
      if (key === 'ok') return `<button type="button" class="gate-key gate-key--ok" data-gate="ok" aria-label="${t('gate.ok')}">${icon('check')}</button>`;
      return `<button type="button" class="gate-key" data-gate="${key}">${key}</button>`;
    }).join('');
    card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">${t('grownups.title')}</span><h2 id="modal-title">${t('gate.title')}</h2><p>${t('gate.hint')}</p>
      <div id="gate-question" class="gate-question" tabindex="-1"><small>${t('gate.askMath')}</small><strong>${words} = ?</strong></div>
      <div id="gate-display" class="gate-display" role="status" aria-label="${t('gate.answer')}" aria-live="polite"></div>
      <div class="gate-pad" role="group" aria-label="${t('gate.answer')}">${keys}</div>
      <p id="gate-message" class="gate-message" role="alert"></p>
      <div class="modal-actions"><button id="gate-cancel" class="secondary-button" type="button">${icon('back')}${t('gate.cancel')}</button></div>`;
    card.querySelectorAll('[data-gate]').forEach((button) => {
      button.onclick = (event) => {
        this.gatePress(button.dataset.gate);
        // After a tap or click, a keyboard's Enter sends the answer instead of pressing this key again.
        if (event.detail > 0 && button.isConnected) card.querySelector('.gate-question')?.focus({ preventScroll: true });
      };
    });
    card.querySelector('#gate-cancel').onclick = () => {
      if (data.back) this.stepBackModal(data.back.type, data.back.data);
      else this.closeModal();
    };
    this.updateGateDisplay();
    this.syncGateLock();
  }

  updateGateDisplay() {
    const display = document.getElementById('gate-display');
    if (display) display.textContent = this.gateInput || '?';
  }

  /** Disable the keypad and show a countdown while the cooldown runs. */
  syncGateLock() {
    clearInterval(this.gateTimer);
    const card = this.elements['modal-card'];
    const message = card.querySelector('#gate-message');
    if (!message) return;
    const apply = () => {
      const left = lockSecondsLeft(this.gate, Date.now());
      card.querySelectorAll('[data-gate]').forEach((button) => { button.disabled = left > 0; });
      if (left > 0) message.textContent = t('gate.locked', { seconds: left });
      else if (message.dataset.locked === '1') { message.textContent = ''; message.dataset.locked = ''; }
      message.dataset.locked = left > 0 ? '1' : '';
      if (left <= 0) clearInterval(this.gateTimer);
    };
    apply();
    if (lockSecondsLeft(this.gate, Date.now()) > 0) this.gateTimer = setInterval(apply, 500);
  }

  gatePress(key) {
    if (this.modalType !== 'gate' || lockSecondsLeft(this.gate, Date.now()) > 0) return;
    if (key === 'erase') this.gateInput = this.gateInput.slice(0, -1);
    else if (key === 'ok') { this.gateSubmit(); return; }
    else if (this.gateInput.length < GATE_MAX_DIGITS) this.gateInput += key;
    this.updateGateDisplay();
  }

  gateSubmit() {
    const data = this.modalData;
    if (!this.gateInput) return;
    const ok = isCorrect(data.challenge, this.gateInput);
    const result = registerAttempt(this.gate, ok, Date.now());
    this.gate = result.state;
    if (ok) {
      this.gateOpen = true;
      this.gateInput = '';
      this.challenge = null;
      if (data.next === 'extend') {
        this.callbacks.onExtendTime();
        this.showToast(t('rest.added', { count: EXTRA_MINUTES }), 2600, 'success');
        if (data.back?.type === 'result') this.stepBackModal('result', { ...data.back.data, rest: null });
        else this.closeModal();
      } else if (data.next === 'reset') this.goto('reset', {}, { replace: true });
      else { this.cornerSection = data.section || 'time'; this.goto('grownups', {}, { replace: true }); }
      return;
    }
    // Calm failure: a new question, no scolding, short cooldown after three misses.
    this.gateInput = '';
    this.challenge = null;
    this.modalData = { ...data, challenge: this.gateQuestion() };
    const lockedNow = result.locked;
    this.renderModal(false);
    const message = this.elements['modal-card'].querySelector('#gate-message');
    if (message && !lockedNow) message.textContent = t('gate.wrong', { count: result.triesLeft });
    else this.syncGateLock();
  }

  /** "App on this device": the install button, or where to look without one, and whether it works offline. */
  appRowHtml() {
    const { installed, offline } = this.callbacks.getAppState?.() ?? {};
    const lines = [
      this.installHandler || installed ? '' : `<p class="setting-help">${t('grownups.installMenu')}</p>`,
      offline ? `<p class="setting-help">${t('toast.offlineReady')}</p>` : '',
    ].join('');
    const button = this.installHandler ? `<button id="settings-install" class="secondary-button compact" type="button">${icon('install')}${t('menu.install')}</button>` : '';
    return button || lines ? `<div class="setting-row"><span class="setting-label">${t('grownups.installApp')}</span>${button}${lines}</div>` : '';
  }

  renderGrownups(card, close) {
    const p = this.store.parental || { limitMin: 0, breakEvery: 0 };
    const seg = (group, choices, current, label, action) => `<div class="segmented">${choices.map((value) => `<button type="button" data-fk="${group}-${value}" data-${action}="${value}" class="${current === value ? 'active' : ''}" aria-pressed="${current === value}">${label(value)}</button>`).join('')}</div>`;
    const aiButtons = [['auto', 'settings.auto'], ['relaxed', 'settings.relaxed'], ['tactician', 'settings.tactician']].map(([mode, key]) => `<button type="button" data-fk="ai-${mode}" data-ai-mode="${mode}" class="${this.store.aiMode === mode ? 'active' : ''}" aria-pressed="${this.store.aiMode === mode}">${t(key)}</button>`).join('');
    const qualityButtons = [['auto', 'settings.auto'], ['high', 'settings.high'], ['balanced', 'settings.balanced'], ['battery', 'settings.battery']].map(([mode, key]) => `<button type="button" data-fk="q-${mode}" data-quality-mode="${mode}" class="${this.store.qualityMode === mode ? 'active' : ''}" aria-pressed="${this.store.qualityMode === mode}">${t(key)}</button>`).join('');
    const stats = this.callbacks.getQualityStats();
    const sw = (id, label, on, help = '', fixed = false) => `<div class="setting-row setting-row--switch"><div class="setting-text"><span class="setting-label">${label}</span>${help ? `<p id="${id}-help" class="setting-help">${help}</p>` : ''}</div><button id="${id}" class="switch" type="button" role="switch" aria-checked="${on || fixed}" aria-label="${fixed ? `${label}: ${t('settings.device')}` : label}"${help ? ` aria-describedby="${id}-help"` : ''}${fixed ? ' disabled' : ''}></button></div>`;
    const noVoice = !this.readAvailable;
    const readHelp = noVoice ? `${t('grownups.readAloudHelp')} ${t('settings.noVoice')}` : t('grownups.readAloudHelp');
    const sections = [['time', 'clock', t('grownups.time')], ['game', 'spark', t('grownups.game')], ['saves', 'save', t('grownups.saves')], ['access', 'person', t('grownups.access')], ['about', 'info', t('grownups.secAbout')]];
    if (!sections.some(([id]) => id === this.cornerSection)) this.cornerSection = 'time';
    const cur = this.cornerSection;
    const nav = sections.map(([id, ic, label]) => `<button type="button" id="corner-tab-${id}" role="tab" class="corner-tab${cur === id ? ' active' : ''}" data-corner-tab="${id}" data-fk="tab-${id}" aria-selected="${cur === id}" aria-controls="pane-${id}" tabindex="${cur === id ? '0' : '-1'}">${icon(ic)}<span>${label}</span></button>`).join('');
    const pane = (id, title, body) => `<section id="pane-${id}" role="tabpanel" class="corner-pane${cur === id ? ' active' : ''}" aria-labelledby="corner-tab-${id}"${cur === id ? '' : ' hidden'}><h3 id="gs-${id}" class="corner-pane-title">${title}</h3>${body}</section>`;
    this.callbacks.onSave?.();
    const sessionOnly = (this.callbacks.getStorageHealth?.() ?? getStorageHealth()) === 'sessionOnly';
    const storageNoticeHtml = sessionOnly
      ? `<div id="storage-status-note" class="storage-notice" role="status">${icon('warn')}<span>${t('grownups.storageSessionOnly')}</span></div>`
      : '';
    card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">${t('grownups.title')}</span><h2 id="modal-title">${t('grownups.title')}</h2><p>${t('grownups.intro')}</p>
      <div class="corner-shell"><div class="corner-nav" role="tablist" aria-label="${t('grownups.sections')}">${nav}</div><div class="corner-panes">
      ${pane('time', t('grownups.time'), `<div class="setting-row"><span class="setting-label">${t('grownups.limit')}</span>${seg('limit', LIMIT_CHOICES, p.limitMin, (v) => (v ? t('grownups.minutes', { count: v }) : t('grownups.off')), 'limit')}<p class="setting-help">${t('grownups.limitHelp', { extra: EXTRA_MINUTES })} ${t('grownups.today', { count: minutesToday(this.store) })}</p></div>
        <div class="setting-row"><span class="setting-label">${t('grownups.breakEvery')}</span>${seg('break', BREAK_CHOICES, p.breakEvery, (v) => (v ? t('grownups.every', { count: v }) : t('grownups.off')), 'break')}<p class="setting-help">${t('grownups.breakHelp')}</p></div>`)}
      ${pane('game', t('grownups.game'), `<div class="setting-row"><span class="setting-label">${t('settings.ai')}</span><div class="segmented">${aiButtons}</div><p class="setting-help">${t('settings.aiHelp')}</p></div>
        <div class="setting-row"><span class="setting-label">${t('settings.quality')}</span><div class="segmented">${qualityButtons}</div><span class="performance-badge">${t('settings.performance', { quality: t(`quality.${stats.tier}`), fps: stats.fps })}</span></div>
        ${this.appRowHtml()}`)}
      ${pane('saves', t('grownups.saves'), `${storageNoticeHtml}<div class="setting-row"><span class="setting-label">${t('grownups.exportTitle')}</span><textarea id="export-text" class="save-text" readonly rows="3" aria-label="${t('grownups.exportTitle')}"></textarea><p class="setting-help">${t('grownups.exportHelp')}</p><p id="export-message" class="setting-help" role="status"></p><button id="export-copy" class="secondary-button compact" type="button">${t('grownups.copy')}</button></div>
        <div class="setting-row"><span class="setting-label">${t('grownups.importTitle')}</span><textarea id="import-text" class="save-text" rows="3" aria-label="${t('grownups.importTitle')}" placeholder="${t('grownups.importHelp')}"></textarea><p id="import-message" class="setting-help" role="status"></p><button id="import-go" class="secondary-button compact" type="button">${t('grownups.importButton')}</button></div>
        <div class="danger-zone"><h4>${icon('warn')}${t('grownups.danger')}</h4><p class="setting-help">${t('grownups.dangerHelp')} ${t('grownups.resetHelp')}</p><button id="reset-go" class="secondary-button compact danger" type="button">${icon('restart')}${t('grownups.reset')}</button></div>`)}
      ${pane('access', t('grownups.access'), `<p class="setting-help setting-help--lead">${t('grownups.accessHelp')}</p>${sw('sound-switch', t('settings.sound'), !this.store.muted)}${sw('read-switch', t('grownups.readAloud'), this.store.readAloud && !noVoice, readHelp)}${sw('motion-switch', t('settings.motion'), this.store.reducedMotion, deviceAsksCalm() ? `${t('settings.motionHelp')} ${t('settings.device')}.` : t('settings.motionHelp'), deviceAsksCalm())}${sw('left-switch', t('settings.leftHand'), this.store.leftHanded, t('settings.leftHandHelp'))}`)}
      ${pane('about', t('grownups.secAbout'), `<div class="setting-row"><button id="about-go" class="secondary-button compact" type="button">${icon('book')}${t('grownups.about')}</button></div>
        ${this.callbacks.crashReportsAvailable?.() ? sw('crash-switch', t('grownups.crashReports'), Boolean(this.store.crashReports), t('grownups.crashReportsHelp')) : ''}
        <div class="setting-row">${privacyLink()}</div>
        <div class="setting-row support-row"><span class="setting-label">${t('grownups.support')}</span><p class="setting-help">${t('grownups.supportHelp')}</p><a class="secondary-button compact support-link" href="${SUPPORT_URL}" target="_blank" rel="noopener noreferrer">☕ ${t('grownups.supportButton')}</a></div>`)}
      </div></div>
      <div class="modal-actions"><button id="grownups-done" class="primary-button" type="button">${t('grownups.done')}${icon('check', 'button-arrow')}</button></div>`;
    card.querySelector('#export-text').value = exportSave(this.store);
    if (noVoice) card.querySelector('#read-switch').disabled = true;
    bindTablist(card.querySelector('.corner-nav'), {
      onSelect: (tab) => {
        const next = tab.dataset.cornerTab;
        this.cornerSection = next;
        card.querySelectorAll('.corner-pane').forEach((paneEl) => {
          const active = paneEl.id === `pane-${next}`;
          paneEl.classList.toggle('active', active);
          paneEl.hidden = !active;
        });
      },
    });
    card.querySelectorAll('[data-limit]').forEach((button) => { button.onclick = () => this.callbacks.onSetting('limitMin', Number(button.dataset.limit)); });
    card.querySelectorAll('[data-break]').forEach((button) => { button.onclick = () => this.callbacks.onSetting('breakEvery', Number(button.dataset.break)); });
    card.querySelectorAll('[data-ai-mode]').forEach((button) => { button.onclick = () => this.callbacks.onAIMode(button.dataset.aiMode); });
    card.querySelectorAll('[data-quality-mode]').forEach((button) => { button.onclick = () => this.callbacks.onQualityMode(button.dataset.qualityMode); });
    card.querySelector('#sound-switch').onclick = () => this.callbacks.onToggleSound();
    card.querySelector('#read-switch').onclick = () => this.callbacks.onSetting('readAloud', !this.store.readAloud);
    card.querySelector('#motion-switch').onclick = () => this.callbacks.onReducedMotion(!this.store.reducedMotion);
    card.querySelector('#left-switch').onclick = () => this.callbacks.onSetting('leftHanded', !this.store.leftHanded);
    const crash = card.querySelector('#crash-switch');
    if (crash) crash.onclick = () => this.callbacks.onSetting('crashReports', !this.store.crashReports);
    const install = card.querySelector('#settings-install');
    if (install) install.onclick = () => this.installHandler?.();
    card.querySelector('#export-copy').onclick = async (event) => {
      const button = event.currentTarget;
      const area = card.querySelector('#export-text');
      const message = card.querySelector('#export-message');
      area.focus();
      area.select();
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(area.value); copied = true; }
      } catch { copied = false; }
      if (!copied) {
        try { copied = Boolean(document.execCommand?.('copy')); } catch { copied = false; }
      }
      if (copied) {
        button.textContent = t('grownups.copied');
        if (message) message.textContent = t('grownups.copied');
      } else {
        area.focus();
        area.select();
        if (message) message.textContent = t('grownups.copyManual');
      }
    };
    card.querySelector('#import-go').onclick = (event) => {
      const button = event.currentTarget;
      const message = card.querySelector('#import-message');
      const result = importSaveDetailed(card.querySelector('#import-text').value.trim());
      if (result.status === 'ok') {
        button.disabled = true;
        this.callbacks.onBeforeRestoreReload?.();
        message.textContent = t('grownups.importOk');
        setTimeout(() => window.location.reload(), 900);
      } else if (result.status === 'storage_failed') {
        message.textContent = t('grownups.importStorageFailed');
      } else {
        message.textContent = t('grownups.importBad');
      }
    };
    card.querySelector('#reset-go').onclick = () => this.openGate('reset', { type: 'grownups', data: {} });
    card.querySelector('#about-go').onclick = () => this.goto('about');
    card.querySelector('#grownups-done').onclick = () => this.closeModal();
  }

  /** In-app "About & licences" page: short summary, privacy note, full text on demand. No exits for kids. */
  renderAbout(card) {
    card.innerHTML = `<button class="icon-button modal-close" type="button" id="about-back" aria-label="${t('grownups.back')}">${icon('back')}</button>${pip('modal-hero')}<span class="modal-kicker">Pip’s Pocket Forts</span><h2 id="modal-title">${t('about.title')}</h2><p>${t('about.made')}</p>
      <section class="corner-section"><h3>${t('about.privacyTitle')}</h3><ul class="about-list"><li>${t('about.p1')}</li><li>${t('about.p2')}</li><li>${t('about.p3')}</li></ul>${privacyLink()}</section>
      <section class="corner-section"><h3>${t('about.licences')}</h3><p class="setting-help">${t('about.licencesText')}</p><button id="licence-show" class="secondary-button compact" type="button">${t('about.showFull')}</button><pre id="licence-text" class="licence-text is-hidden" tabindex="0"></pre></section>
      <div class="modal-actions"><button id="about-done" class="primary-button" type="button">${icon('back')}${t('grownups.back')}</button></div>`;
    const back = () => this.stepBackModal('grownups');
    card.querySelector('#about-back').onclick = back;
    card.querySelector('#about-done').onclick = back;
    card.querySelector('#licence-show').onclick = async (event) => {
      const box = card.querySelector('#licence-text');
      event.currentTarget.classList.add('is-hidden');
      box.classList.remove('is-hidden');
      box.textContent = t('about.loading');
      try {
        const response = await fetch('THIRD_PARTY_NOTICES.txt');
        if (!response.ok) throw new Error(String(response.status));
        box.textContent = await response.text();
      } catch {
        box.textContent = t('about.failed');
      }
    };
  }

  /** Second, deliberate confirmation before progress is deleted (the gate was the first). */
  renderReset(card) {
    card.innerHTML = `${pip('modal-hero')}<span class="modal-kicker">${t('grownups.title')}</span><h2 id="modal-title">${t('grownups.resetAsk')}</h2><p>${t('grownups.resetText')}</p>
      <div class="modal-actions"><button id="reset-no" class="primary-button" type="button">${t('grownups.resetNo')}</button><button id="reset-yes" class="secondary-button danger" type="button">${t('grownups.resetYes')}</button></div>`;
    card.querySelector('#reset-no').onclick = () => this.stepBackModal('grownups');
    card.querySelector('#reset-yes').onclick = () => {
      this.callbacks.onResetProgress();
      this.closeModal();
      this.showToast(t('grownups.resetDone'), 2400, 'success');
    };
  }

  /** "Pip is tired" screen: no shaming, a clear next step, a grown-up can add time. */
  renderRest(card) {
    card.innerHTML = `${pip('modal-hero pip-tired')}<span class="modal-kicker">Pip</span><h2 id="modal-title">${t('rest.title')}</h2><p>${t('rest.text')}</p>
      <div class="modal-actions"><button id="rest-menu" class="primary-button" type="button">${t('rest.menu')}</button><button id="rest-more" class="secondary-button" type="button">${icon('lock')}${t('rest.more')}</button></div>`;
    card.querySelector('#rest-menu').onclick = () => this.callbacks.onMenu();
    card.querySelector('#rest-more').onclick = () => this.openGate('extend', { type: 'rest', data: this.modalData });
  }

  renderResult(card) {
    const data = this.modalData;
    const won = data.won;
    const title = t(won ? 'result.winTitle' : 'result.loseTitle');
    const subtitle = t(won ? 'result.winSubtitle' : 'result.loseSubtitle');
    const note = data.skillDelta > 0 ? t('result.aiUp') : data.skillDelta < 0 ? t('result.aiDown') : '';
    const tip = won ? null : pickLoseTip(data);
    const tipHtml = tip ? `<div class="lose-tip"><span class="lose-tip-icon">${icon(tip.icon)}</span><div><strong>${t('result.tipTitle')}</strong><span>${t(`result.tip${cap(tip.id)}`)}</span></div></div>` : '';
    const stop = data.rest === 'limit';
    const restHtml = data.rest ? `<div class="rest-note">${pip()}<span>${t(stop ? 'result.restTired' : 'result.restBreak')}</span></div>` : '';
    const easier = !won && !stop && data.canEase ? `<button id="result-easier" class="secondary-button easier-button" type="button"><span><strong>${t('result.easier')}</strong><small>${t('result.easierHelp')}</small></span></button>` : '';
    // One big primary action; the rest are smaller side-by-side buttons (docs/research/result-screen.md).
    const nextHtml = won && data.hasNext ? `<button id="result-next" class="primary-button" type="button">${t('result.next')}${icon('arrow', 'button-arrow')}</button>` : '';
    const retryHtml = `<button id="result-retry" class="${nextHtml ? 'secondary-button' : 'primary-button'}" type="button">${icon('restart')}${t(won ? 'result.replay' : 'result.retry')}</button>`;
    const mapHtml = `<button id="result-map" class="secondary-button" type="button">${icon('map')}${t('result.map')}</button>`;
    const actions = stop
      ? `<button id="result-menu" class="primary-button" type="button">${t('rest.menu')}</button><div class="result-secondary"><button id="result-more" class="secondary-button" type="button">${icon('lock')}${t('result.restMore')}</button></div>`
      : nextHtml
        ? `${nextHtml}<div class="result-secondary">${retryHtml}${mapHtml}</div>`
        : `${retryHtml}${easier}<div class="result-secondary">${mapHtml}</div>`;
    const readHtml = this.store.readAloud ? `<button id="result-read" class="icon-button line-read" type="button" aria-label="${t('menu.read')}">${icon('sound')}</button>` : '';
    const statsHtml = `<div class="result-stats"><div class="result-stat"><small>${t('result.time')}</small><strong>${icon('clock', 'result-stat-icon')}${formatTime(data.time)}</strong></div><div class="result-stat"><small>${t('result.captures')}</small><strong>${FLAG_ICON}${data.captures}</strong></div></div>`;
    // `.result-rewards` is the compact strip that features fill (stickers, challenge medal, day stamp); empty = hidden.
    // Two halves: one under the other, and side by side on a phone on its side so the buttons stay in view.
    card.innerHTML = `<div class="result-col result-story"><div class="result-head">${pip(won ? 'modal-hero pip-cheer' : 'modal-hero pip-oops')}<div class="result-head-text"><span class="modal-kicker">${won ? '★ ★ ★' : 'Pip'}</span><h2 id="modal-title">${title}</h2><p class="result-subtitle">${subtitle}${readHtml}</p></div></div>${data.newBest ? `<div class="new-best">${t('result.newBest')}</div>` : ''}${won ? stars(data.stars) : ''}<div class="result-rewards"></div>${tipHtml}</div><div class="result-col result-do">${statsHtml}${note ? `<div class="ai-note">${pip()}<span>${note}</span></div>` : ''}${restHtml}<div class="modal-actions result-actions">${actions}</div></div>`;
    const on = (id, handler) => { const el = card.querySelector(id); if (el) el.onclick = handler; };
    on('#result-read', () => this.callbacks.onRead(`${title}. ${subtitle}`));
    on('#result-next', () => this.callbacks.onNext());
    on('#result-retry', () => this.callbacks.onRestart());
    on('#result-easier', () => this.callbacks.onEasierTry());
    on('#result-map', () => this.callbacks.onMap('result'));
    on('#result-menu', () => this.callbacks.onMenu());
    on('#result-more', () => this.openGate('extend', { type: 'result', data }));
  }

  finishLoading() {
    this.elements.loading.classList.add('done');
    setTimeout(() => this.elements.loading.classList.add('is-hidden'), 400);
  }

  showUnsupported() {
    this.elements.loading.classList.add('is-hidden');
    this.elements.unsupported.classList.remove('is-hidden');
    applyTranslations(document);
  }

  showContextRecovery({ timeoutMs = 5000, onReload = () => window.location.reload() } = {}) {
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    const overlay = this.elements['context-recovery'];
    if (!overlay) return;
    this.recoveryLastFocus = document.activeElement;
    const title = this.elements['recovery-title'];
    const text = this.elements['recovery-text'];
    const progress = this.elements['recovery-progress'];
    const actions = this.elements['recovery-actions'];
    const reloadBtn = this.elements['recovery-reload'];
    if (title) title.textContent = t('recovery.title');
    if (text) {
      text.dataset.i18n = 'recovery.text';
      text.textContent = t('recovery.text');
    }
    if (reloadBtn) {
      const label = reloadBtn.querySelector('span');
      if (label) label.textContent = t('recovery.reload');
      else reloadBtn.textContent = t('recovery.reload');
      reloadBtn.onclick = () => onReload();
    }
    progress?.classList.remove('is-hidden');
    actions?.classList.add('is-hidden');
    overlay.classList.remove('is-hidden');
    overlay.focus?.({ preventScroll: true });
    this.recoveryTimer = setTimeout(() => {
      this.recoveryTimer = null;
      if (text) {
        text.dataset.i18n = 'recovery.stalled';
        text.textContent = t('recovery.stalled');
      }
      progress?.classList.add('is-hidden');
      actions?.classList.remove('is-hidden');
      reloadBtn?.focus?.({ preventScroll: true });
    }, timeoutMs);
  }

  hideContextRecovery(restoreFocus = true) {
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    this.elements['context-recovery']?.classList.add('is-hidden');
    if (restoreFocus && this.recoveryLastFocus?.isConnected) {
      this.recoveryLastFocus.focus?.({ preventScroll: true });
    }
    this.recoveryLastFocus = null;
  }

  showBootError(onReload = () => window.location.reload()) {
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    this.elements.loading?.classList.add('done', 'is-hidden');
    this.elements['context-recovery']?.classList.add('is-hidden');
    applyTranslations(document);
    const overlay = this.elements['boot-error'];
    const reloadBtn = this.elements['boot-error-reload'];
    if (reloadBtn) reloadBtn.onclick = () => onReload();
    overlay?.classList.remove('is-hidden');
    (reloadBtn || overlay)?.focus?.({ preventScroll: true });
  }
}
