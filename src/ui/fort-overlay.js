/**
 * @file Semantic DOM fort overlay synced with BoardScene and GameInput.
 *
 * Renders one native <button> per fort inside #scene-wrap so keyboard and
 * screen-reader users can explore forts with roving tabindex + arrow keys,
 * inspect owner/troop state, select player forts, and launch or stop troop
 * streams without a pointer.
 */

const LABEL_THROTTLE_S = 1;

/**
 * Localized owner description for a fort.
 *
 * @param {string} owner
 * @param {(key: string, vars?: object) => string} t
 * @param {(owner: string) => boolean} isEnemy
 * @returns {string}
 */
export function fortOwnerLabel(owner, t, isEnemy) {
  if (owner === 'player') return t('board.ownerPlayer');
  if (isEnemy(owner)) return t('board.ownerEnemy');
  return t('board.ownerNeutral');
}

/**
 * Localized accessible label for a fort button.
 *
 * @param {object} tower
 * @param {number} index - 1-based fort index on the island.
 * @param {(key: string, vars?: object) => string} t
 * @param {(owner: string) => boolean} isEnemy
 * @returns {string}
 */
export function fortAccessibleLabel(tower, index, t, isEnemy) {
  const owner = fortOwnerLabel(tower.owner, t, isEnemy);
  const base = t('board.fortLabel', { index, owner, troops: Math.floor(tower.troops) });
  return tower.special === 'balloon' ? `${base}, ${t('board.balloon')}` : base;
}

export class FortOverlay {
  constructor({ container, getGame, fortScreen, input, t, isEnemy }) {
    this.container = container;
    this.getGame = getGame;
    this.fortScreen = fortScreen;
    this.input = input;
    this.t = t;
    this.isEnemy = isEnemy;
    this.buttons = new Map();
    this.order = [];
    this.rovingId = null;
    this.labelAccumulator = 0;
    this.lastSnapshot = new Map();
    this.bind();
  }

  bind() {
    if (!this.container) return;
    this.container.addEventListener('keydown', (event) => this.onKeyDown(event));
    this.container.addEventListener('focusout', (event) => {
      if (!this.container.contains(event.relatedTarget)) {
        this.input?.focusFort?.(null);
      }
    });
  }

  /** Rebuild buttons for the active level. */
  load(game) {
    if (!this.container) return;
    this.container.replaceChildren();
    this.buttons.clear();
    this.lastSnapshot.clear();
    this.order = [];
    this.labelAccumulator = 0;
    if (!game?.towers?.length) {
      this.rovingId = null;
      this.container.classList.add('is-hidden');
      return;
    }
    const firstPlayer = game.towers.find((tower) => tower.owner === 'player');
    this.rovingId = firstPlayer ? firstPlayer.id : game.towers[0].id;
    const doc = this.container.ownerDocument;
    game.towers.forEach((tower, i) => {
      const index = i + 1;
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'fort-button';
      button.dataset.fortId = tower.id;
      button.dataset.fortIndex = String(index);
      button.tabIndex = tower.id === this.rovingId ? 0 : -1;
      button.setAttribute('aria-pressed', 'false');
      this.writeLabel(button, tower, index);
      button.addEventListener('focus', () => this.onFocus(tower.id));
      button.addEventListener('click', () => this.input?.activateFort?.(tower.id));
      this.container.append(button);
      this.buttons.set(tower.id, { button, index });
      this.order.push(tower.id);
    });
    this.container.classList.remove('is-hidden');
    this.syncPositions();
  }

  /** Hide and clear fort buttons when leaving gameplay (menu, map, result). */
  clear() {
    if (!this.container) return;
    this.container.replaceChildren();
    this.container.classList.add('is-hidden');
    this.buttons.clear();
    this.lastSnapshot.clear();
    this.order = [];
    this.rovingId = null;
    this.labelAccumulator = 0;
  }

  writeLabel(button, tower, index) {
    const troops = Math.floor(tower.troops);
    const label = fortAccessibleLabel(tower, index, this.t, this.isEnemy);
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
    this.lastSnapshot.set(tower.id, { owner: tower.owner, troops });
  }

  setRoving(id) {
    if (!this.buttons.has(id)) return;
    this.rovingId = id;
    for (const [towerId, entry] of this.buttons) {
      entry.button.tabIndex = towerId === id ? 0 : -1;
    }
  }

  onFocus(towerId) {
    this.setRoving(towerId);
    const game = this.getGame();
    const tower = game?.towers?.find((item) => item.id === towerId);
    const entry = this.buttons.get(towerId);
    if (tower && entry) this.writeLabel(entry.button, tower, entry.index);
    this.syncPositions();
    this.input?.focusFort?.(towerId);
  }

  onKeyDown(event) {
    if (!this.order.length) return;
    if (this.input?.cameraKey?.(event)) return;
    const targetId = event.target?.dataset?.fortId;
    const currentIndex = targetId ? this.order.indexOf(targetId) : this.order.indexOf(this.rovingId);
    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = currentIndex >= 0 ? (currentIndex + 1) % this.order.length : 0;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = currentIndex >= 0 ? (currentIndex - 1 + this.order.length) % this.order.length : this.order.length - 1;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = this.order.length - 1;
    }
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextId = this.order[nextIndex];
    this.setRoving(nextId);
    this.buttons.get(nextId)?.button.focus({ preventScroll: true });
  }

  /** Sync selection (`aria-pressed`), valid target styling, and roving tabindex with GameInput. */
  syncSelection(selectedId, validIds = [], focusId = null) {
    const validSet = new Set(validIds);
    for (const [towerId, { button }] of this.buttons) {
      const pressed = towerId === selectedId;
      button.setAttribute('aria-pressed', String(pressed));
      button.classList.toggle('is-selected', pressed);
      button.classList.toggle('is-target', Boolean(selectedId) && validSet.has(towerId));
    }
    if (focusId && this.buttons.has(focusId)) this.setRoving(focusId);
    else if (selectedId && this.buttons.has(selectedId)) this.setRoving(selectedId);
  }

  /** Refresh all labels immediately (e.g. after locale switch or capture). */
  refreshLabels(force = false) {
    const game = this.getGame();
    if (!game?.towers?.length) return;
    for (const tower of game.towers) {
      const entry = this.buttons.get(tower.id);
      if (!entry) continue;
      const prev = this.lastSnapshot.get(tower.id);
      const troops = Math.floor(tower.troops);
      if (force || !prev || prev.owner !== tower.owner || prev.troops !== troops) {
        this.writeLabel(entry.button, tower, entry.index);
      }
    }
  }

  /** Position fort buttons over projected 3D coordinates from BoardScene.fortScreen(). */
  syncPositions() {
    if (!this.container || !this.buttons.size || typeof this.fortScreen !== 'function') return;
    for (const [towerId, { button }] of this.buttons) {
      const pos = this.fortScreen(towerId);
      if (!pos) continue;
      button.style.transform = `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0) translate(-50%, -50%)`;
      button.classList.toggle('is-offscreen', !pos.visible);
    }
  }

  /** True when keyboard focus currently sits inside the semantic fort overlay. */
  hasFocus() {
    const active = this.container?.ownerDocument?.activeElement;
    return Boolean(this.container && active && this.container.contains(active));
  }

  /** Per-frame sync: positions update only while keyboard focus is active; labels throttle at 1 Hz. */
  update(dt) {
    if (!this.buttons.size) return;
    if (this.hasFocus()) this.syncPositions();
    this.labelAccumulator += dt;
    if (this.labelAccumulator >= LABEL_THROTTLE_S) {
      this.labelAccumulator = 0;
      this.refreshLabels(false);
    }
  }
}
