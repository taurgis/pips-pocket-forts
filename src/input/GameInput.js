import { Raycaster, Vector2, Vector3 } from 'three';
import { toggleStream, towerById } from '../core/simulation.js';

const DRAG_THRESHOLD = 7; // px before a fort press becomes a stream drag
const PAN_THRESHOLD = 5; // px before an empty-ground or non-player press pans the camera
// Touch: fingers are blunt and cover what they press (docs/research/touch.md).
// A finger landing within TOUCH_RADIUS css px of a fort's centre counts as that
// fort even when the 3D ray misses the building (~2 cm wide on an iPad, the
// size recommended for young children). Touch also needs a larger slop before
// a press becomes a camera pan, so a wobbly finger never drags the map.
const TOUCH_RADIUS = 56;
const TOUCH_PAN_THRESHOLD = 12;
const ROTATE_THRESHOLD = 4; // px before a rotate press orbits the camera
const ROTATE_YAW_PER_PX = 0.005;
const ROTATE_PITCH_PER_PX = 0.0035;
// Child-safety gate (audit M4/R7): a two-finger camera gesture only engages
// once BOTH fingers have deliberately travelled this far from where they
// landed. An accidental second finger or a resting thumb never moves the
// camera; the on-screen camera buttons and keyboard remain the easy path.
const TWO_FINGER_CONFIRM_PX = 12;
const KEY_PAN_STEP = 0.9; // world units per key press
const KEY_ROTATE_STEP = 0.16; // radians per key press
const KEY_ZOOM_FACTOR = 1.18;

/**
 * Forgiving ray/sphere hit areas, drag OR tap-tap, keyboard target cycling and
 * a bounded camera rig (pan / orbit / zoom / reset) on touch, mouse and keyboard.
 * Fort gestures always win over camera gestures so streams never move the camera.
 */
export class GameInput {
  constructor({ canvas, doc, engine, board, getGame, onAction, onInvalid, onSelection, onPause, isModalOpen, interceptAttempt, onNotYours }) {
    this.canvas = canvas;
    const rawDoc = doc !== undefined ? doc : (canvas?.ownerDocument ?? (typeof document !== 'undefined' ? document : null));
    this.doc = typeof rawDoc?.addEventListener === 'function' ? rawDoc : null;
    this.engine = engine;
    this.board = board;
    this.getGame = getGame;
    this.onAction = onAction || (() => {});
    this.onInvalid = onInvalid || (() => {});
    this.onSelection = onSelection || (() => {});
    this.onPause = onPause || (() => {});
    this.isModalOpen = isModalOpen || (() => false);
    // A drag that starts on a fort that is not blue (yet): friendly hint, never a pan.
    this.onNotYours = onNotYours || (() => {});
    // Optional: lets "think time" queue a move instead of opening the stream now.
    this.interceptAttempt = interceptAttempt || (() => null);
    this.enabled = false;
    this.raycaster = new Raycaster();
    this.pointer = new Vector2();
    this.ground = new Vector3();
    this.selectedId = null;
    this.focusId = null;
    this.validIds = [];
    this.gesture = null;
    this.pointers = new Map();
    this.keyboardIndex = 0;
    this.bind();
  }

  bind() {
    this.canvas.addEventListener('pointerdown', (event) => this.pointerDown(event));
    this.canvas.addEventListener('pointermove', (event) => this.pointerMove(event));
    this.canvas.addEventListener('pointerup', (event) => this.pointerUp(event));
    this.canvas.addEventListener('pointercancel', (event) => this.pointerCancel(event));
    // If the browser or OS steals the pointer mid-gesture (capture lost without
    // pointerup/pointercancel), clean up so no gesture stays stuck.
    this.canvas.addEventListener('lostpointercapture', (event) => this.pointerCancel(event));
    // Keep browser gestures off the game surface: no context menu, no native
    // drag-and-drop, no text selection starting from the canvas. DOM buttons
    // keep their native behaviour; only the canvas is guarded here.
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    this.canvas.addEventListener('mousedown', (event) => {
      if (event.button === 2 || event.button === 1) event.preventDefault();
    });
    this.canvas.addEventListener('auxclick', (event) => {
      if (event.button === 2 || event.button === 1) event.preventDefault();
    });
    this.canvas.addEventListener('dragstart', (event) => event.preventDefault());
    this.canvas.addEventListener('selectstart', (event) => event.preventDefault());
    // passive:false is required so wheel can be swallowed (see wheel()).
    // Note: OS/browser-level history swipes (e.g. macOS "Swipe between pages",
    // Windows touchpad edge swipes) are NOT cancelable by any web page; the
    // web-platform-controlled part is covered here plus overscroll-behavior
    // and touch-action in styles.css. No history trap is added, so the browser
    // Back button keeps working.
    this.canvas.addEventListener('wheel', (event) => this.wheel(event), { passive: false });
    this.canvas.addEventListener('keydown', (event) => this.keyDown(event));
    this.doc?.addEventListener('keydown', (event) => this.documentKeyDown(event));
  }

  setRay(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.engine.camera);
  }

  hit(event) {
    this.setRay(event);
    return this.board.hitTest(this.raycaster);
  }

  /**
   * Touch-friendly pick: the nearest fort on screen within TOUCH_RADIUS that
   * passes `accept` (screen-space, so it works at any zoom or camera angle).
   */
  nearFort(event, accept) {
    const game = this.getGame();
    if (!game || typeof this.board.fortScreen !== 'function') return null;
    let best = null;
    let bestDist = TOUCH_RADIUS;
    for (const tower of game.towers) {
      if (!accept(tower)) continue;
      const p = this.board.fortScreen(tower.id);
      if (!p.visible) continue;
      const d = Math.hypot(p.x - event.clientX, p.y - event.clientY);
      if (d < bestDist) { bestDist = d; best = tower.id; }
    }
    return best;
  }

  capture(pointerId) {
    try { this.canvas.setPointerCapture(pointerId); } catch { /* Pointer already released. */ }
  }

  release(pointerId) {
    try {
      if (this.canvas.hasPointerCapture(pointerId)) this.canvas.releasePointerCapture(pointerId);
    } catch { /* Pointer already released. */ }
  }

  playing() {
    const game = this.getGame();
    return Boolean(game && game.phase === 'playing');
  }

  pointerDown(event) {
    if (!this.enabled || !this.playing()) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    // A second touch finger starts a two-finger camera gesture, unless a fort
    // stream drag is in progress: a stream drag is never stolen by the camera.
    if (event.pointerType !== 'mouse' && this.pointers.size === 2) {
      if (this.gesture?.type === 'stream') {
        this.pointers.delete(event.pointerId);
        return;
      }
      this.cancelGesture();
      this.startTwoFinger();
      event.preventDefault();
      return;
    }
    if (this.pointers.size > 2 || this.gesture) return; // One gesture at a time (also ignores mouse button chords).

    if (event.pointerType === 'mouse') {
      if (event.button === 2 || (event.button === 0 && (event.shiftKey || event.altKey))) {
        this.gesture = { type: 'rotate', pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
        this.capture(event.pointerId);
        this.canvas.style.cursor = 'move';
        event.preventDefault();
        return;
      }
      if (event.button === 1) {
        this.gesture = { type: 'pan', pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
        this.capture(event.pointerId);
        this.canvas.style.cursor = 'grabbing';
        event.preventDefault(); // Avoid middle-click autoscroll.
        return;
      }
      if (event.button !== 0) return;
    }

    const game = this.getGame();
    const touch = event.pointerType !== 'mouse';
    let id = this.hit(event);
    if (touch && towerById(game, id)?.owner !== 'player') {
      // Near miss with a finger: a selected fort's valid target first (tap-tap),
      // then one of your own forts to drag from; anything else stays a pan.
      const target = this.selectedId ? this.nearFort(event, (t) => t.id !== this.selectedId && this.validIds.includes(t.id)) : null;
      id = target || this.nearFort(event, (t) => t.owner === 'player') || id || this.nearFort(event, () => true);
    }
    if (this.selectedId && id && id !== this.selectedId) {
      const source = towerById(game, this.selectedId);
      if (source?.owner === 'player') {
        this.attempt(this.selectedId, id);
        return;
      }
    }
    const tower = id ? towerById(game, id) : null;
    if (tower?.owner === 'player') {
      this.selectedId = id;
      this.focusId = null;
      this.keyboardIndex = 0;
      this.gesture = { type: 'stream', from: id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, snapId: null };
      this.capture(event.pointerId);
      this.canvas.style.cursor = 'grabbing';
      this.updateValidTargets();
      this.board.setDrag(true, id, this.board.groundPoint(this.raycaster, this.ground));
      this.emitSelection();
      event.preventDefault();
    } else if (tower) {
      // A fort that is not yours (yet). Players often press it a moment too early,
      // while it is still being captured: the map must not slide away. A drag
      // gets a friendly "not yours yet" hint instead; a tap simply deselects.
      this.gesture = { type: 'hold', id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
      this.capture(event.pointerId);
    } else {
      // Empty ground: a press candidate that pans on drag and deselects on tap.
      // No preventDefault here so clicking the canvas still focuses it (keyboard controls).
      this.gesture = { type: 'pan', pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, slop: touch ? TOUCH_PAN_THRESHOLD : PAN_THRESHOLD };
      this.capture(event.pointerId);
    }
  }

  startTwoFinger() {
    const [idA, idB] = [...this.pointers.keys()];
    const a = this.pointers.get(idA);
    const b = this.pointers.get(idB);
    this.gesture = {
      type: 'two',
      ids: [idA, idB],
      confirmed: false, // child-safety gate: no camera motion until both fingers move deliberately
      start: { ax: a.x, ay: a.y, bx: b.x, by: b.y },
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
    this.board.setDrag(false);
    this.canvas.style.cursor = 'default';
    this.capture(idA);
    this.capture(idB);
  }

  moveTwoFinger() {
    const gesture = this.gesture;
    const a = this.pointers.get(gesture.ids[0]);
    const b = this.pointers.get(gesture.ids[1]);
    if (!a || !b) return;
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (!gesture.confirmed) {
      // Child-safety gate: an accidental second finger, a resting thumb or a
      // two-finger tap must not pan/zoom/rotate the board. Only when BOTH
      // fingers have deliberately travelled past TWO_FINGER_CONFIRM_PX does
      // the camera follow. The confirming movement is re-based (not applied),
      // so engaging the gesture never produces a catch-up jump.
      const aMoved = Math.hypot(a.x - gesture.start.ax, a.y - gesture.start.ay);
      const bMoved = Math.hypot(b.x - gesture.start.bx, b.y - gesture.start.by);
      if (Math.min(aMoved, bMoved) < TWO_FINGER_CONFIRM_PX) return;
      gesture.confirmed = true;
      gesture.midX = midX;
      gesture.midY = midY;
      gesture.dist = dist;
      gesture.angle = angle;
      return;
    }
    if (midX !== gesture.midX || midY !== gesture.midY) this.board.panByScreen(midX - gesture.midX, midY - gesture.midY);
    if (dist !== gesture.dist) this.board.zoomBy(Math.min(1.25, Math.max(0.8, dist / gesture.dist)));
    const deltaAngle = Math.atan2(Math.sin(angle - gesture.angle), Math.cos(angle - gesture.angle));
    if (deltaAngle) this.board.rotateBy(deltaAngle, 0);
    gesture.midX = midX;
    gesture.midY = midY;
    gesture.dist = dist;
    gesture.angle = angle;
  }

  pointerMove(event) {
    if (!this.enabled) return;
    const tracked = this.pointers.get(event.pointerId);
    if (tracked) { tracked.x = event.clientX; tracked.y = event.clientY; }
    const gesture = this.gesture;
    if (gesture?.type === 'two') {
      if (!gesture.ids.includes(event.pointerId)) return;
      this.moveTwoFinger();
      event.preventDefault();
      return;
    }
    if (gesture && event.pointerId === gesture.pointerId) {
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      const fromStart = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
      if (gesture.type === 'stream') {
        if (fromStart > DRAG_THRESHOLD) gesture.moved = true;
        this.setRay(event);
        const point = this.board.groundPoint(this.raycaster, this.ground);
        let snapId = null;
        if (point && this.board.positions && this.validIds.length) {
          let bestDist = 1.45;
          for (const candidateId of this.validIds) {
            const pos = this.board.positions.get(candidateId);
            if (!pos) continue;
            const d = Math.hypot(point.x - pos.x, point.z - pos.z);
            if (d < bestDist) {
              bestDist = d;
              snapId = candidateId;
            }
          }
        }
        if (!snapId && event.pointerType !== 'mouse' && fromStart > DRAG_THRESHOLD) snapId = this.nearFort(event, (t) => t.id !== gesture.from && this.validIds.includes(t.id));
        gesture.snapId = snapId;
        if (point) this.board.setDrag(true, gesture.from, point, snapId);
        event.preventDefault();
        return;
      }
      if (gesture.type === 'hold') {
        if (fromStart > DRAG_THRESHOLD) gesture.moved = true;
        event.preventDefault();
        return;
      }
      if (gesture.type === 'pan') {
        if (!gesture.moved) {
          if (fromStart > (gesture.slop || PAN_THRESHOLD)) {
            gesture.moved = true;
            gesture.x = event.clientX;
            gesture.y = event.clientY;
            this.canvas.style.cursor = 'grabbing';
          }
        } else {
          this.board.panByScreen(dx, dy);
          gesture.x = event.clientX;
          gesture.y = event.clientY;
          this.canvas.style.cursor = 'grabbing';
        }
        event.preventDefault();
        return;
      }
      if (gesture.type === 'rotate') {
        // Orbit is real-time: every pointer delta rotates the camera immediately
        // so the view tracks the pointer 1:1 from the first pixel. The threshold
        // only marks the press as a drag; rotate has no click action, so no delta
        // is ever held back or applied late as a catch-up jump.
        if (!gesture.moved && fromStart > ROTATE_THRESHOLD) gesture.moved = true;
        this.board.rotateBy(dx * ROTATE_YAW_PER_PX, dy * ROTATE_PITCH_PER_PX);
        gesture.x = event.clientX;
        gesture.y = event.clientY;
        event.preventDefault();
        return;
      }
    }
    if (event.pointerType === 'mouse' && !gesture) {
      const id = this.hit(event);
      const isValidTarget = Boolean(this.selectedId && id && id !== this.selectedId && this.validIds.includes(id));
      const cursor = isValidTarget ? 'pointer' : 'grab';
      if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
    }
  }

  pointerUp(event) {
    this.pointers.delete(event.pointerId);
    const gesture = this.gesture;
    if (gesture?.type === 'two') {
      if (gesture.ids.includes(event.pointerId)) {
        // Either finger lifting ends the gesture; the remaining finger must press again.
        this.gesture = null;
        for (const id of gesture.ids) this.release(id);
      }
      return;
    }
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    this.gesture = null;
    this.release(event.pointerId);
    this.canvas.style.cursor = 'default';
    if (gesture.type === 'stream') {
      if (!this.enabled || !this.playing()) { this.board.setDrag(false); return; }
      let hitId = this.hit(event);
      if (!hitId && event.pointerType !== 'mouse' && gesture.moved) hitId = this.nearFort(event, (t) => t.id !== gesture.from && this.validIds.includes(t.id));
      const id = hitId ?? (gesture.moved && gesture.snapId && this.validIds.includes(gesture.snapId) ? gesture.snapId : null);
      this.board.setDrag(false);
      if (id && id !== gesture.from) this.attempt(gesture.from, id);
      else if (gesture.moved) this.clearSelection();
      else this.emitSelection(); // A simple tap keeps the source selected for tap-tap.
    } else if (gesture.type === 'hold' && this.enabled) {
      this.clearSelection();
      if (gesture.moved && this.playing()) this.onNotYours(gesture.id);
    } else if (gesture.type === 'pan' && !gesture.moved && this.enabled) {
      this.clearSelection(); // A tap on empty ground deselects.
    }
  }

  pointerCancel(event) {
    this.pointers.delete(event.pointerId);
    const gesture = this.gesture;
    if (!gesture) return;
    if (gesture.type === 'two') {
      if (gesture.ids.includes(event.pointerId)) {
        this.gesture = null;
        for (const id of gesture.ids) this.release(id);
      }
      return;
    }
    if (event.pointerId === gesture.pointerId) this.cancelGesture();
  }

  wheel(event) {
    // The canvas is a game surface, never a scroll surface: always swallow the
    // wheel (the listener is passive:false) so trackpad flicks and wheel
    // scrolling cannot chain into page overscroll or browser back/forward
    // navigation, in every app state. Zoom itself only applies during play.
    event.preventDefault();
    if (!this.enabled || !this.playing()) return;
    if (event.deltaX && !event.deltaY) {
      this.board.panByScreen(-event.deltaX, 0);
      return;
    }
    if (!event.deltaY) return;
    const scale = event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.0012;
    const factor = Math.min(2, Math.max(0.5, Math.exp(-event.deltaY * scale)));
    this.board.zoomBy(factor);
  }

  // On-screen camera buttons share the keyboard step sizes.
  cameraAction(action) {
    if (!this.enabled || !this.playing()) return;
    if (action === 'rotate-left') this.board.rotateBy(-KEY_ROTATE_STEP, 0);
    else if (action === 'rotate-right') this.board.rotateBy(KEY_ROTATE_STEP, 0);
    else if (action === 'zoom-in') this.board.zoomBy(KEY_ZOOM_FACTOR);
    else if (action === 'zoom-out') this.board.zoomBy(1 / KEY_ZOOM_FACTOR);
    else if (action === 'reset') this.board.resetCamera(true);
  }

  cameraKey(event) {
    if (!this.playing()) return false;
    const key = event.key.toLowerCase();
    let handled = true;
    if (key === 'w') this.board.panWorld(0, KEY_PAN_STEP);
    else if (key === 's') this.board.panWorld(0, -KEY_PAN_STEP);
    else if (key === 'a') this.board.panWorld(-KEY_PAN_STEP, 0);
    else if (key === 'd') this.board.panWorld(KEY_PAN_STEP, 0);
    else if (key === 'q') this.board.rotateBy(-KEY_ROTATE_STEP, 0);
    else if (key === 'e') this.board.rotateBy(KEY_ROTATE_STEP, 0);
    else if (key === 'r') this.board.resetCamera(true);
    else if (key === '+' || key === '=') this.board.zoomBy(KEY_ZOOM_FACTOR);
    else if (key === '-' || key === '_') this.board.zoomBy(1 / KEY_ZOOM_FACTOR);
    else handled = false;
    if (handled) event.preventDefault();
    return handled;
  }

  attempt(from, to) {
    const game = this.getGame();
    const planned = this.interceptAttempt(from, to);
    if (planned) {
      const ok = planned === 'queued' || planned === 'unqueued';
      if (!ok) this.onInvalid(from, to);
      this.clearSelection();
      return ok;
    }
    const result = toggleStream(game, from, to, 'player');
    if (!result) {
      this.onInvalid(from, to);
      this.clearSelection();
      return false;
    }
    this.onAction(result, from, to);
    this.clearSelection();
    return true;
  }

  updateValidTargets() {
    const game = this.getGame();
    if (!game) {
      this.validIds = [];
      this.focusId = null;
      return;
    }
    if (!this.selectedId) {
      this.validIds = [];
      if (this.focusId && !towerById(game, this.focusId)) this.focusId = null;
      return;
    }
    const source = towerById(game, this.selectedId);
    if (source?.special === 'balloon') {
      // Balloon Treehouses can launch troops over the whole island to any other fort.
      this.validIds = game.towers.filter((tower) => tower.id !== this.selectedId).map((tower) => tower.id);
    } else {
      this.validIds = game.links
        .filter((link) => link.a === this.selectedId || link.b === this.selectedId)
        .map((link) => link.a === this.selectedId ? link.b : link.a);
    }
    if (this.focusId && this.selectedId && !this.validIds.includes(this.focusId) && this.focusId !== this.selectedId) {
      // Keep focusId if it is a valid tower on the board (e.g. roving focus in FortOverlay).
      if (!towerById(game, this.focusId)) this.focusId = null;
    }
  }

  /** Select a player-owned fort from keyboard or semantic overlay without requiring pointerDown(). */
  selectFort(id) {
    if (!this.enabled || !this.playing()) return false;
    const game = this.getGame();
    const tower = id ? towerById(game, id) : null;
    if (!tower) return false;
    if (tower.owner !== 'player') {
      this.onNotYours(id);
      return false;
    }
    this.selectedId = id;
    this.keyboardIndex = 0;
    this.updateValidTargets();
    this.emitSelection();
    return true;
  }

  /** Sync keyboard/overlay focus with the 3D highlight ring in BoardScene. */
  focusFort(id) {
    const game = this.getGame();
    const next = id && game && towerById(game, id) ? id : null;
    if (this.focusId === next) return;
    this.focusId = next;
    this.emitSelection();
  }

  /** Activate a fort from keyboard/overlay: select owned fort, deselect same fort, or toggle stream to target. */
  activateFort(id) {
    if (!this.enabled || !this.playing()) return false;
    if (!id) return false;
    if (!this.selectedId) return this.selectFort(id);
    if (this.selectedId === id) {
      this.clearSelection();
      return true;
    }
    const game = this.getGame();
    const source = towerById(game, this.selectedId);
    if (source?.owner !== 'player') {
      this.clearSelection();
      return this.selectFort(id);
    }
    return this.attempt(this.selectedId, id);
  }

  emitSelection() {
    this.updateValidTargets();
    this.onSelection(this.selectedId, this.validIds, this.focusId);
  }

  clearSelection() {
    this.selectedId = null;
    this.focusId = null;
    this.validIds = [];
    this.board.setDrag(false);
    this.emitSelection();
  }

  cancelGesture() {
    const gesture = this.gesture;
    this.gesture = null;
    if (!gesture) return;
    if (gesture.type === 'stream') this.board.setDrag(false);
    if (gesture.pointerId != null) this.release(gesture.pointerId);
    if (gesture.ids) for (const id of gesture.ids) this.release(id);
    this.canvas.style.cursor = 'default';
  }

  reset() {
    this.cancelGesture();
    this.pointers.clear();
    this.clearSelection();
  }

  handleEscape(event) {
    if (event.defaultPrevented || !this.enabled || !this.playing() || this.isModalOpen()) return false;
    if (this.selectedId) this.clearSelection();
    else this.onPause();
    event.preventDefault();
    return true;
  }

  documentKeyDown(event) {
    if (event.key === 'Escape') this.handleEscape(event);
  }

  keyDown(event) {
    if (!this.enabled) return;
    if (event.key === 'Escape') {
      // When doc is absent (e.g. headless canvas-only unit tests), handle Escape here.
      if (!this.doc) this.handleEscape(event);
      return;
    }
    if (this.cameraKey(event)) return; // WASD pan, Q/E rotate, +/- zoom, R reset.
    if (!this.playing()) return;
    const game = this.getGame();
    if (!game?.towers?.length) return;
    const isArrow = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key);
    if (isArrow) {
      const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      if (this.selectedId) {
        this.updateValidTargets();
        if (!this.validIds.length) return;
        const currentIndex = this.focusId ? this.validIds.indexOf(this.focusId) : -1;
        this.keyboardIndex = currentIndex >= 0
          ? (currentIndex + direction + this.validIds.length) % this.validIds.length
          : (direction > 0 ? 0 : this.validIds.length - 1);
        this.focusId = this.validIds[this.keyboardIndex];
        this.emitSelection();
      } else {
        const ids = game.towers.map((tower) => tower.id);
        const currentIndex = this.focusId ? ids.indexOf(this.focusId) : -1;
        if (currentIndex < 0) {
          const firstPlayer = game.towers.find((tower) => tower.owner === 'player');
          this.focusId = firstPlayer ? firstPlayer.id : ids[0];
        } else {
          const nextIndex = (currentIndex + direction + ids.length) % ids.length;
          this.focusId = ids[nextIndex];
        }
        this.emitSelection();
      }
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (this.selectedId && this.focusId) {
        this.activateFort(this.focusId);
        event.preventDefault();
      } else if (!this.selectedId) {
        const targetId = this.focusId || game.towers.find((tower) => tower.owner === 'player')?.id;
        if (targetId) {
          this.activateFort(targetId);
          event.preventDefault();
        }
      }
    }
  }

  get interaction() {
    return { selectedId: this.selectedId, validIds: this.validIds, focusId: this.focusId };
  }
}
