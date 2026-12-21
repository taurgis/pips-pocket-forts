/**
 * @file DOM screen, HUD, island-map, modal, and toast controller.
 *
 * Keeps all UI rendering decoupled from the Three.js scene and simulation loop.
 */

import { applyTranslations, getLocale, levelName, t, formatTime, LOCALES } from './i18n.js';
import { LEVELS, CHAPTER_COUNT, DIFFICULTY_MAX, chapterOf, levelsOfChapter } from '../levels/index.js';
import { biomeForLevel } from '../render/biomes/biome-variants.js';

const icon = (name, className = '') => `<svg class="icon ${className}" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
const pip = (className = '') => `<svg class="pip-avatar ${className}" aria-hidden="true"><use href="#pip-fox"/></svg>`;
const stars = (count, className = '') => `<div class="result-stars ${className}" aria-label="${t('result.stars')}: ${count}">${[1, 2, 3].map((value) => icon('star', value <= count ? 'earned' : '')).join('')}</div>`;
const howIllustration = (step) => {
  if (step === 1) {
    return `<svg class="how-step-visual" viewBox="0 0 56 40" width="56" height="40" aria-hidden="true"><circle cx="28" cy="22" r="16" fill="#19b8d0" opacity=".2"/><circle cx="28" cy="22" r="11" fill="#19b8d0" opacity=".32"/><ellipse cx="28" cy="34" rx="14" ry="4" fill="#83cfa0" stroke="#173f45" stroke-width="1.8"/><rect x="20" y="19" width="16" height="14" rx="2" fill="#fff3d6" stroke="#173f45" stroke-width="1.8"/><path d="m17 20 11-9 11 9z" fill="#19b8d0" stroke="#173f45" stroke-width="1.8" stroke-linejoin="round"/><path d="M25.5 33v-6a2.5 2.5 0 0 1 5 0v6" fill="#173f45"/><path d="m42 5 1.4 3.4 3.6.3-2.7 2.4.8 3.5-3.1-1.9-3.1 1.9.8-3.5L37 8.7l3.6-.3z" fill="#f6c94c" stroke="#173f45" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
  }
  if (step === 2) {
    return `<svg class="how-step-visual" viewBox="0 0 56 40" width="56" height="40" aria-hidden="true"><ellipse cx="12" cy="33" rx="9" ry="3" fill="#83cfa0" stroke="#173f45" stroke-width="1.5"/><rect x="6" y="21" width="12" height="11" rx="1.5" fill="#fff3d6" stroke="#173f45" stroke-width="1.5"/><path d="m4 22 8-7 8 7z" fill="#19b8d0" stroke="#173f45" stroke-width="1.5" stroke-linejoin="round"/><ellipse cx="44" cy="33" rx="9" ry="3" fill="#dce4df" stroke="#173f45" stroke-width="1.5"/><rect x="38" y="21" width="12" height="11" rx="1.5" fill="#fff3d6" stroke="#173f45" stroke-width="1.5"/><path d="m36 22 8-7 8 7z" fill="#a7b8b4" stroke="#173f45" stroke-width="1.5" stroke-linejoin="round"/><path d="M16 14Q28 3 39 13" fill="none" stroke="#173f45" stroke-width="4.5" stroke-linecap="round"/><path d="M16 14Q28 3 39 13" fill="none" stroke="#f6c94c" stroke-width="2.4" stroke-dasharray="4 3" stroke-linecap="round"/><path d="m36 8 5.5 6.2-8-.7z" fill="#19b8d0" stroke="#173f45" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
  }
  return `<svg class="how-step-visual" viewBox="0 0 56 40" width="56" height="40" aria-hidden="true"><ellipse cx="28" cy="35" rx="15" ry="4" fill="#83cfa0" stroke="#173f45" stroke-width="1.8"/><rect x="20" y="22" width="16" height="12" rx="2" fill="#fff3d6" stroke="#173f45" stroke-width="1.8"/><path d="m17 23 11-8 11 8z" fill="#19b8d0" stroke="#173f45" stroke-width="1.8" stroke-linejoin="round"/><path d="M28 15v-4m0 .5 6 2-6 2" fill="#f6c94c" stroke="#173f45" stroke-width="1.3" stroke-linejoin="round"/><path d="m14 9 1.2 2.7 3 .2-2.3 2 .7 2.9-2.6-1.5-2.6 1.5.7-2.9-2.3-2 3-.2z" fill="#f6c94c" stroke="#173f45" stroke-width="1.1" stroke-linejoin="round"/><path d="m28 2 1.4 3.2 3.5.3-2.6 2.3.8 3.4-3.1-1.8-3.1 1.8.8-3.4-2.6-2.3 3.5-.3z" fill="#f6c94c" stroke="#173f45" stroke-width="1.1" stroke-linejoin="round"/><path d="m42 9 1.2 2.7 3 .2-2.3 2 .7 2.9-2.6-1.5-2.6 1.5.7-2.9-2.3-2 3-.2z" fill="#f6c94c" stroke="#173f45" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
};

export class UI {
  constructor(store, callbacks) {
    this.store = store;
    this.callbacks = callbacks;
    this.modalType = null;
    this.modalData = null;
    this.lastFocus = null;
    this.toastTimer = null;
    this.coachKey = 'coach.drag';
    this.activeChapter = null;
    this.elements = {};
    const elementIds = [
      'menu', 'level-select', 'game-hud', 'game-bottom',
      'modal', 'modal-card', 'level-grid', 'level-dots',
      'play-subtitle', 'menu-level-name', 'menu-level-number',
      'hud-level-number', 'hud-level-name', 'coach-text',
      'forts-left', 'toast', 'capture-vignette', 'install-button',
      'map-progress', 'loading', 'unsupported', 'update-banner', 'update-button',
    ];
    for (const id of elementIds) {
      this.elements[id] = document.getElementById(id);
    }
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
    on('restart-button', 'click', () => this.callbacks.onRestart());
    on('settings-button', 'click', () => this.callbacks.onSettings());
    on('menu-settings', 'click', () => this.callbacks.onSettings());
    on('menu-sound', 'click', () => this.callbacks.onToggleSound());
    on('game-sound', 'click', () => this.callbacks.onToggleSound());
    on('menu-read', 'click', () => this.callbacks.onRead());
    on('coach-read', 'click', () => this.callbacks.onRead());
    document.querySelectorAll('[data-locale]').forEach((button) => button.addEventListener('click', () => this.callbacks.onLocale(button.dataset.locale)));
    document.addEventListener('keydown', (event) => this.keyDown(event));
  }

  keyDown(event) {
    if (!this.modalType) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.callbacks.onEscape(this.modalType);
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...this.elements['modal-card'].querySelectorAll('button:not(:disabled), [href], [tabindex="0"]')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { last.focus(); event.preventDefault(); }
    else if (!event.shiftKey && document.activeElement === last) { first.focus(); event.preventDefault(); }
  }

  refresh() {
    applyTranslations(document);
    document.querySelectorAll('[data-locale]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.locale === getLocale())));
    this.setSound(this.store.muted);
    document.querySelectorAll('[data-camera], .hud-button, .icon-button:not(.labeled)').forEach((button) => {
      const label = button.getAttribute('aria-label');
      if (label) button.title = label;
    });
    this.elements['coach-text'].textContent = t(this.coachKey);
    if (!this.elements.menu.classList.contains('is-hidden')) this.updateMenu();
    if (!this.elements['level-select'].classList.contains('is-hidden')) this.renderLevelGrid();
    if (this.modalType) this.renderModal(false);
  }

  updateMenu() {
    const index = Math.min(this.store.unlocked, LEVELS.length) - 1;
    const level = LEVELS[index];
    this.elements['play-subtitle'].textContent = t(this.store.beaten.length ? 'menu.continue' : 'menu.newGame', { number: index + 1 });
    this.elements['menu-level-name'].textContent = levelName(level.id);
    this.elements['menu-level-number'].textContent = String(level.id).padStart(2, '0');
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
      const ids = levelsOfChapter(chapter).map((item) => item.id);
      if (ids.every((id) => this.store.beaten.includes(id))) dot.className = 'done';
      if (chapterOf(level.id) === chapter) dot.className = 'current';
      this.elements['level-dots'].append(dot);
    }
  }

  showMenu() {
    this.hideModal(false);
    this.elements.menu.classList.remove('is-hidden');
    this.elements['level-select'].classList.add('is-hidden');
    this.elements['game-hud'].classList.add('is-hidden');
    this.elements['game-bottom'].classList.add('is-hidden');
    document.body.dataset.screen = 'menu';
    this.updateMenu();
  }

  showGame(level) {
    this.hideModal(false);
    this.elements.menu.classList.add('is-hidden');
    this.elements['level-select'].classList.add('is-hidden');
    this.elements['game-hud'].classList.remove('is-hidden');
    this.elements['game-bottom'].classList.remove('is-hidden');
    document.body.dataset.screen = 'game';
    this.setLevel(level);
    this.setCoach('coach.drag');
  }

  showLevelSelect() {
    this.hideModal(false);
    this.elements.menu.classList.add('is-hidden');
    this.elements['game-hud'].classList.add('is-hidden');
    this.elements['game-bottom'].classList.add('is-hidden');
    this.elements['level-select'].classList.remove('is-hidden');
    document.body.dataset.screen = 'map';
    // Open the map on the chapter holding the next playable level.
    const currentIndex = Math.min(this.store.unlocked, LEVELS.length) - 1;
    this.activeChapter = chapterOf(LEVELS[currentIndex].id);
    this.renderLevelGrid();
  }

  renderLevelGrid() {
    const grid = this.elements['level-grid'];
    grid.replaceChildren();
    // The 120 levels are grouped into six chapters of 20. Chapters stack
    // vertically; each chapter reuses the responsive .level-grid CSS class.
    grid.style.display = 'block';
    const currentIndex = Math.min(this.store.unlocked, LEVELS.length) - 1;
    if (!this.activeChapter) this.activeChapter = chapterOf(LEVELS[currentIndex].id);
    const chapter = this.activeChapter;
    const levels = levelsOfChapter(chapter);

    grid.append(this.renderChapterTabs());

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:18px 2px 0;';
    const title = document.createElement('h3');
    title.style.cssText = 'margin:0;font-family:var(--display);font-size:22px;font-weight:850;';
    title.textContent = `${chapter}. ${t(`chapters.${chapter}`)}`;
    const range = document.createElement('span');
    range.style.cssText = 'font-size:12px;font-weight:700;opacity:.7;';
    range.textContent = t('select.chapterRange', { first: levels[0].id, last: levels[levels.length - 1].id });
    header.append(title, range);
    grid.append(header);

    const chapterGrid = document.createElement('div');
    chapterGrid.className = 'level-grid';
    chapterGrid.style.marginTop = '14px';
    for (const level of levels) chapterGrid.append(this.renderLevelButton(level, currentIndex));
    grid.append(chapterGrid);

    this.elements['map-progress'].textContent = `${this.store.beaten.length} / ${LEVELS.length}`;
  }

  // Six chapter chips with per-chapter progress and stars; the active chip shows its grid.
  renderChapterTabs() {
    const tabs = document.createElement('div');
    tabs.className = 'chapter-tabs';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', t('select.title'));
    for (let chapter = 1; chapter <= CHAPTER_COUNT; chapter++) {
      const levels = levelsOfChapter(chapter);
      const done = levels.filter((level) => this.store.beaten.includes(level.id)).length;
      const earnedStars = levels.reduce((sum, level) => sum + Math.max(0, Math.min(3, Number(this.store.stars[level.id]) || 0)), 0);
      const active = chapter === this.activeChapter;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `chapter-tab${active ? ' active' : ''}`;
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', `${t('select.chapterTab', { number: chapter, name: t(`chapters.${chapter}`) })} (${done}/${levels.length})`);
      button.textContent = String(chapter);
      const progress = document.createElement('small');
      progress.textContent = earnedStars > 0 ? `${done}/${levels.length} · ★${earnedStars}` : `${done}/${levels.length}`;
      button.append(progress);
      button.addEventListener('click', () => {
        this.activeChapter = chapter;
        this.renderLevelGrid();
      });
      tabs.append(button);
    }
    return tabs;
  }

  renderLevelButton(level, currentIndex) {
    // LEVELS is ordered by id 1..120, so the global index is id - 1.
    const index = level.id - 1;
    const locked = index + 1 > this.store.unlocked;
    const done = this.store.beaten.includes(level.id);
    const current = index === currentIndex;
    const count = Math.max(0, Math.min(3, Number(this.store.stars[level.id]) || 0));
    const familyLabel = t(`families.${level.family}`);
    const difficultyLabel = t('select.difficulty', { level: level.difficulty, max: DIFFICULTY_MAX });
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `level-button${locked ? ' locked' : ''}${done ? ' done' : ''}${current && !locked ? ' current' : ''}`;
    button.disabled = locked;
    button.title = `${familyLabel} · ${difficultyLabel}`;
    button.setAttribute('aria-label', `${level.id}. ${levelName(level.id)} — ${familyLabel} — ${difficultyLabel}${locked ? ` — ${t('select.locked', { number: index })}` : done ? ` — ${t('select.completed')}` : ''}`);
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
    if (!locked) {
      // One compact meta row: localized family caption plus a difficulty meter
      // of DIFFICULTY_MAX pips (filled count = difficulty). The exact value is
      // always in the aria-label; the pips are a glanceable, color-independent
      // shape cue so the grid stays calm for children.
      const meta = document.createElement('span');
      meta.style.cssText = 'width:100%;display:flex;align-items:center;justify-content:space-between;gap:4px;';
      const family = document.createElement('span');
      family.style.cssText = 'font-size:8px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      family.textContent = familyLabel;
      const meter = document.createElement('span');
      meter.setAttribute('role', 'img');
      meter.setAttribute('aria-label', difficultyLabel);
      meter.style.cssText = 'display:inline-flex;gap:2px;flex:none;';
      for (let pip = 1; pip <= DIFFICULTY_MAX; pip++) {
        const dot = document.createElement('i');
        dot.style.cssText = `width:4px;height:4px;border-radius:50%;background:${pip <= level.difficulty ? 'var(--teal-dark)' : 'rgba(23,63,69,.18)'};`;
        meter.append(dot);
      }
      meta.append(family, meter);
      button.append(meta);
    }
    const starRow = document.createElement('span');
    starRow.className = 'level-stars';
    starRow.innerHTML = [1, 2, 3].map((value) => icon('star', value <= count ? 'earned' : '')).join('');
    button.append(starRow);
    if (!locked) button.addEventListener('click', () => this.callbacks.onSelectLevel(index));
    return button;
  }

  setLevel(level) {
    this.elements['hud-level-number'].textContent = t('hud.island', { number: level.id });
    this.elements['hud-level-name'].textContent = levelName(level.id);
  }

  updateHUD(game, isEnemy) {
    let player = 0, enemy = 0, neutral = 0;
    for (const tower of game.towers) {
      if (tower.owner === 'player') player++;
      else if (isEnemy(tower.owner)) enemy++;
      else neutral++;
    }
    const total = game.towers.length || 1;
    document.getElementById('own-player').style.width = `${player / total * 100}%`;
    document.getElementById('own-enemy').style.width = `${enemy / total * 100}%`;
    document.getElementById('own-neutral').style.width = `${neutral / total * 100}%`;
    const scorePlayer = document.getElementById('score-player');
    const scoreEnemy = document.getElementById('score-enemy');
    if (scorePlayer) scorePlayer.textContent = String(player);
    if (scoreEnemy) scoreEnemy.textContent = String(enemy);
    const label = this.elements['forts-left'];
    label.querySelector('span:last-child').textContent = String(enemy);
    label.setAttribute('aria-label', t('hud.fortsLeft', { count: enemy }));
  }

  setCoach(key, hint = false) {
    this.coachKey = key;
    this.elements['coach-text'].textContent = t(key);
    const card = this.elements['coach-text'].closest('.coach-card');
    if (card) card.classList.toggle('coach-hint', Boolean(hint));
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

  setInstallHandler(handler) {
    this.installHandler = handler || null;
    const button = this.elements['install-button'];
    button.classList.toggle('is-hidden', !handler);
    button.onclick = this.installHandler;
    if (this.modalType === 'settings') this.renderModal(false);
  }

  showToast(text, duration = 1800, tone = 'info') {
    const toast = this.elements.toast;
    clearTimeout(this.toastTimer);
    toast.textContent = text;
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

  /**
   * Show the "new version" banner. It is only visible on the menu/map screens
   * (CSS), so a child is never interrupted in the middle of a level.
   *
   * @param {() => void} apply - Reloads into the new version.
   */
  showUpdate(apply) {
    const banner = this.elements['update-banner'];
    this.elements['update-button'].onclick = () => {
      banner.classList.add('is-hidden');
      apply();
    };
    banner.classList.remove('is-hidden');
  }

  flashCapture() {
    const vignette = this.elements['capture-vignette'];
    vignette.classList.remove('flash');
    void vignette.offsetWidth;
    vignette.classList.add('flash');
  }

  openModal(type, data = {}) {
    clearTimeout(this.toastTimer);
    this.elements.toast.classList.remove('show');
    this.elements.toast.classList.add('is-hidden');
    this.lastFocus = document.activeElement;
    this.modalType = type;
    this.modalData = data;
    this.elements.modal.classList.remove('is-hidden');
    this.renderModal();
  }

  hideModal(restoreFocus = true) {
    this.elements.modal.classList.add('is-hidden');
    this.modalType = null;
    this.modalData = null;
    if (restoreFocus && this.lastFocus?.isConnected) this.lastFocus.focus();
  }

  closeModal() {
    const type = this.modalType;
    this.hideModal();
    this.callbacks.onModalClosed(type);
  }

  showHow() { this.openModal('how'); }
  showPause() { this.openModal('pause'); }
  showSettings() { this.openModal('settings'); }
  showResult(data) { this.openModal('result', data); }
  showInstallGuide() { this.openModal('install-guide'); }

  renderModal(restoreFocus = true) {
    if (!this.modalType) return;
    const card = this.elements['modal-card'];
    const close = `<button class="icon-button modal-close" type="button" data-modal-close aria-label="${t('common.close')}">${icon('close')}</button>`;
    if (this.modalType === 'how') {
      card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">Pip’s Pocket Forts</span><h2 id="modal-title">${t('how.title')}</h2><div class="how-steps">${[1, 2, 3].map((step) => `<div class="how-step has-visual"><span class="step-number">${step}</span><div><h3>${t(`how.step${step}Title`)}</h3><p>${t(`how.step${step}Text`)}</p></div>${howIllustration(step)}</div>`).join('')}</div><div class="how-note">${t('how.stop')}</div><div class="modal-actions"><button id="how-read" class="secondary-button" type="button">${icon('book')}${t('menu.read')}</button><button id="how-done" class="primary-button" type="button">${t('how.gotIt')}${icon('arrow', 'button-arrow')}</button></div>`;
      card.querySelector('#how-done').onclick = () => this.closeModal();
      card.querySelector('#how-read').onclick = () => this.callbacks.onRead();
    } else if (this.modalType === 'pause') {
      card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">Pip’s Pocket Forts</span><h2 id="modal-title">${t('pause.title')}</h2><p>${t('pause.subtitle')}</p><div class="modal-actions"><button id="pause-resume" class="primary-button" type="button">${icon('play')}${t('pause.resume')}</button><button id="pause-settings" class="secondary-button" type="button">${icon('settings')}${t('hud.settings')}</button><button id="pause-restart" class="secondary-button" type="button">${icon('restart')}${t('pause.restart')}</button><button id="pause-map" class="secondary-button" type="button">${icon('map')}${t('pause.map')}</button><button id="pause-menu" class="secondary-button" type="button">${t('pause.menu')}</button></div>`;
      card.querySelector('#pause-resume').onclick = () => this.closeModal();
      card.querySelector('#pause-settings').onclick = () => { this.modalType = 'settings'; this.renderModal(); };
      card.querySelector('#pause-restart').onclick = () => this.callbacks.onRestart();
      card.querySelector('#pause-map').onclick = () => this.callbacks.onMap('game');
      card.querySelector('#pause-menu').onclick = () => this.callbacks.onMenu();
    } else if (this.modalType === 'settings') {
      this.renderSettings(card, close);
    } else if (this.modalType === 'result') {
      this.renderResult(card);
    } else if (this.modalType === 'install-guide') {
      card.innerHTML = `${close}${pip('modal-hero')}<span class="modal-kicker">PWA</span><h2 id="modal-title">${t('installGuide.title')}</h2><p>${t('installGuide.subtitle')}</p><div class="how-steps"><div class="how-step"><span class="step-number">1</span><div><h3>${t('installGuide.step1Title')}</h3><p>${t('installGuide.step1Text')}</p></div></div><div class="how-step"><span class="step-number">2</span><div><h3>${t('installGuide.step2Title')}</h3><p>${t('installGuide.step2Text')}</p></div></div></div><div class="modal-actions"><button id="install-guide-done" class="primary-button" type="button">${t('installGuide.gotIt')}${icon('check', 'button-arrow')}</button></div>`;
      card.querySelector('#install-guide-done').onclick = () => this.closeModal();
    }
    card.querySelectorAll('[data-modal-close]').forEach((button) => { button.onclick = () => this.closeModal(); });
    if (restoreFocus) requestAnimationFrame(() => {
      const target = card.querySelector('.primary-button') || card.querySelector('button');
      target?.focus();
    });
  }

  renderSettings(card, close) {
    const stats = this.callbacks.getQualityStats();
    const localeButtons = LOCALES.map((locale) => `<button type="button" data-setting-locale="${locale.id}" class="${getLocale() === locale.id ? 'active' : ''}" aria-pressed="${getLocale() === locale.id}">${locale.name}</button>`).join('');
    const aiButtons = [['auto', 'settings.auto'], ['relaxed', 'settings.relaxed'], ['tactician', 'settings.tactician']].map(([mode, key]) => `<button type="button" data-ai-mode="${mode}" class="${this.store.aiMode === mode ? 'active' : ''}" aria-pressed="${this.store.aiMode === mode}">${t(key)}</button>`).join('');
    const qualityButtons = [['auto', 'settings.auto'], ['high', 'settings.high'], ['balanced', 'settings.balanced'], ['battery', 'settings.battery']].map(([mode, key]) => `<button type="button" data-quality-mode="${mode}" class="${this.store.qualityMode === mode ? 'active' : ''}" aria-pressed="${this.store.qualityMode === mode}">${t(key)}</button>`).join('');
    card.innerHTML = `${close}<span class="modal-kicker">Pip’s Pocket Forts</span><h2 id="modal-title">${t('settings.title')}</h2><div class="settings-list">
      <div class="setting-row"><span class="setting-label">${t('settings.language')}</span><div class="segmented">${localeButtons}</div></div>
      ${this.installHandler ? `<div class="setting-row"><span class="setting-label">PWA</span><button id="settings-install" class="secondary-button" type="button">${icon('install')}${t('menu.install')}</button></div>` : ''}
      <div class="setting-row"><span class="setting-label">${t('settings.ai')}</span><div class="segmented">${aiButtons}</div><p class="setting-help">${t('settings.aiHelp')}</p></div>
      <div class="setting-row"><span class="setting-label">${t('settings.quality')}</span><div class="segmented">${qualityButtons}</div><span class="performance-badge">${t('settings.performance', { quality: t(`quality.${stats.tier}`), fps: stats.fps })}</span></div>
      <div class="setting-row"><span class="setting-label">${t('settings.motion')}</span><button id="motion-switch" class="switch" type="button" role="switch" aria-checked="${this.store.reducedMotion}" aria-label="${t('settings.motion')}"></button><p class="setting-help">${t('settings.motionHelp')}</p></div>
      <div class="setting-row"><span class="setting-label">${t('settings.sound')}</span><button id="sound-switch" class="switch" type="button" role="switch" aria-checked="${!this.store.muted}" aria-label="${t('settings.sound')}"></button></div>
      </div><p class="setting-help settings-credits"><a href="THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener">${t('settings.credits')}</a></p><div class="modal-actions"><button id="settings-done" class="primary-button" type="button">${t('settings.close')}${icon('check', 'button-arrow')}</button></div>`;
    card.querySelectorAll('[data-setting-locale]').forEach((button) => { button.onclick = () => this.callbacks.onLocale(button.dataset.settingLocale); });
    card.querySelectorAll('[data-ai-mode]').forEach((button) => { button.onclick = () => this.callbacks.onAIMode(button.dataset.aiMode); });
    card.querySelectorAll('[data-quality-mode]').forEach((button) => { button.onclick = () => this.callbacks.onQualityMode(button.dataset.qualityMode); });
    card.querySelector('#motion-switch').onclick = () => this.callbacks.onReducedMotion(!this.store.reducedMotion);
    card.querySelector('#sound-switch').onclick = () => this.callbacks.onToggleSound();
    const install = card.querySelector('#settings-install');
    if (install) install.onclick = () => this.installHandler?.();
    card.querySelector('#settings-done').onclick = () => this.closeModal();
  }

  renderResult(card) {
    const data = this.modalData;
    const title = t(data.won ? 'result.winTitle' : 'result.loseTitle');
    const subtitle = t(data.won ? 'result.winSubtitle' : 'result.loseSubtitle');
    const note = data.skillDelta > 0 ? t('result.aiUp') : data.skillDelta < 0 ? t('result.aiDown') : '';
    card.innerHTML = `${pip('modal-hero')}<span class="modal-kicker">${data.won ? '★ ★ ★' : 'Pip'}</span><h2 id="modal-title">${title}</h2><p>${subtitle}</p>${data.newBest ? `<div class="new-best">${t('result.newBest')}</div>` : ''}${stars(data.stars)}<div class="result-stats"><div class="result-stat"><small>${t('result.time')}</small><strong>${formatTime(data.time)}</strong></div><div class="result-stat"><small>${t('result.captures')}</small><strong>${data.captures}</strong></div></div>${note ? `<div class="ai-note">${pip()}<span>${note}</span></div>` : ''}<div class="modal-actions">${data.won && data.hasNext ? `<button id="result-next" class="primary-button" type="button">${t('result.next')}${icon('arrow', 'button-arrow')}</button>` : ''}<button id="result-retry" class="${data.won && data.hasNext ? 'secondary-button' : 'primary-button'}" type="button">${icon('restart')}${t(data.won ? 'result.replay' : 'result.retry')}</button><button id="result-map" class="secondary-button" type="button">${icon('map')}${t('result.map')}</button></div>`;
    const next = card.querySelector('#result-next');
    if (next) next.onclick = () => this.callbacks.onNext();
    card.querySelector('#result-retry').onclick = () => this.callbacks.onRestart();
    card.querySelector('#result-map').onclick = () => this.callbacks.onMap('result');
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
}
