import { Raycaster, Vector2, Vector3 } from 'three';
import { toggleStream, towerById } from '../core/simulation.js';
import { isPageZoomed } from '../platform/page-zoom.js';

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
const TWO_FINGER_ROTATE_DEADZONE = 0.15; // radians (~8.6°) before two-finger twist engages rotation
const KEY_PAN_STEP = 0.9; // world units per key press
const KEY_ROTATE_STEP = 0.16; // radians per key press
const KEY_ZOOM_FACTOR = 1.18;

/**
 * Forgiving ray/sphere hit areas, drag OR tap-tap, keyboard target cycling and
 * a bounded camera rig (pan / orbit / zoom / reset) on touch, mouse and keyboard.
 * Fort gestures always win over camera gestures so streams never move the camera.
 */
export class GameInput {
  constructor({ canvas, engine, board, getGame, onAction, onInvalid, onSelection, onPause, interceptAttempt, onNotYours, onNothing }) {
    this.canvas = canvas;
    this.engine = engine;
    this.board = board;
    this.getGame = getGame;
    this.onAction = onAction || (() => {});
    this.onInvalid = onInvalid || (() => {});
    this.onSelection = onSelection || (() => {});
    this.onPause = onPause || (() => {});
    // A press that nothing on the board will answer, at its place in the window.
    this.onNothing = onNothing || (() => {});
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
    this._onPointerDown = (event) => this.pointerDown(event);
    this._onPointerMove = (event) => this.pointerMove(event);
    this._onPointerUp = (event) => this.pointerUp(event);
    this._onPointerCancel = (event) => this.pointerCancel(event);
    this._onContextMenu = (event) => event.preventDefault();
    // Except two fingers on a page that is zoomed in: those must zoom it out again.
    this._onTouchMove = (event) => { if (!(event.touches?.length > 1 && isPageZoomed())) event.preventDefault(); };
    this._onMouseDown = (event) => {
      if (event.button === 2 || event.button === 1) event.preventDefault();
    };
    this._onAuxClick = (event) => {
      if (event.button === 2 || event.button === 1) event.preventDefault();
    };
    this._onDragStart = (event) => event.preventDefault();
    this._onSelectStart = (event) => event.preventDefault();
    this._onWheel = (event) => this.wheel(event);
    this._onKeyDown = (event) => this.keyDown(event);
    this._onWindowBlur = () => {
      this.cancelGesture();
      this.pointers.clear();
    };

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerCancel);
    // If the browser or OS steals the pointer mid-gesture (capture lost without
    // pointerup/pointercancel), clean up so no gesture stays stuck.
    this.canvas.addEventListener('lostpointercapture', this._onPointerCancel);
    // Keep browser gestures off the game surface: no context menu, no native
    // drag-and-drop, no text selection starting from the canvas. DOM buttons
    // keep their native behaviour; only the canvas is guarded here.
    this.canvas.addEventListener('contextmenu', this._onContextMenu);
    // A quick swipe must not fling: touch-action:none does not stop Chromium
    // from using the next tap, on a button too, to end the fling.
    this.canvas.addEventListener('touchmove', this._onTouchMove, { passive: false });
    this.canvas.addEventListener('mousedown', this._onMouseDown);
    this.canvas.addEventListener('auxclick', this._onAuxClick);
    this.canvas.addEventListener('dragstart', this._onDragStart);
    this.canvas.addEventListener('selectstart', this._onSelectStart);
    // passive:false is required so wheel can be swallowed (see wheel()).
    // Note: OS/browser-level history swipes (e.g. macOS "Swipe between pages",
    // Windows touchpad edge swipes) are NOT cancelable by any web page; the
    // web-platform-controlled part is covered here plus overscroll-behavior
    // and touch-action in styles.css. No history trap is added, so the browser
    // Back button keeps working.
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    // Safari (macOS) reports trackpad pinch as non-standard gesture events,
    // not ctrl+wheel. Swallow them so the page never zooms, and zoom the
    // camera instead. Touch pinches (iOS) are already handled by pointers.
    this._gestureScale = 1;
    this._onGestureStart = (event) => { if (!isPageZoomed()) event.preventDefault(); this._gestureScale = 1; };
    this._onGestureChange = (event) => {
      if (isPageZoomed()) return; // The browser zooms the page back out.
      event.preventDefault();
      const scale = Number(event.scale) || 1;
      if (this.pointers.size === 0 && this.enabled && this.playing()) {
        const rect = this.engine?.canvasRect || this.engine?.updateCanvasRect?.() || this.canvas.getBoundingClientRect();
        this.board.zoomBy(Math.min(1.25, Math.max(0.8, scale / this._gestureScale)), event.clientX - rect.left, event.clientY - rect.top);
      }
      this._gestureScale = scale;
    };
    this.canvas.addEventListener('gesturestart', this._onGestureStart, { passive: false });
    this.canvas.addEventListener('gesturechange', this._onGestureChange, { passive: false });
    this.canvas.addEventListener('keydown', this._onKeyDown);
    this._window = typeof window !== 'undefined' ? window : null;
    if (this._window) this._window.addEventListener('blur', this._onWindowBlur);
  }

  destroy() {
    this.cancelGesture();
    this.pointers.clear();
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerCancel);
    this.canvas.removeEventListener('lostpointercapture', this._onPointerCancel);
    this.canvas.removeEventListener('contextmenu', this._onContextMenu);
    this.canvas.removeEventListener('touchmove', this._onTouchMove);
    this.canvas.removeEventListener('mousedown', this._onMouseDown);
    this.canvas.removeEventListener('auxclick', this._onAuxClick);
    this.canvas.removeEventListener('dragstart', this._onDragStart);
    this.canvas.removeEventListener('selectstart', this._onSelectStart);
    this.canvas.removeEventListener('wheel', this._onWheel);
    this.canvas.removeEventListener('gesturestart', this._onGestureStart);
    this.canvas.removeEventListener('gesturechange', this._onGestureChange);
    this.canvas.removeEventListener('keydown', this._onKeyDown);
    if (this._window) {
      this._window.removeEventListener('blur', this._onWindowBlur);
      this._window = null;
    }
  }

  setRay(event) {
    const rect = this.engine?.canvasRect || this.engine?.updateCanvasRect?.() || this.canvas.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.engine.camera);
  }

  hit(event) {
    this.setRay(event);
    return this.board.hitTest(this.raycaster);
  }

  /**
   * Touch-friendly pick: the fort nearest the finger on screen, within
   * TOUCH_RADIUS, owns the touch; it is returned only if it passes `accept`.
   * So a near miss never jumps to a farther fort past a closer one, while every
   * fort keeps the full forgiving radius (screen-space, any zoom or angle).
   */
  nearFort(event, accept) {
    const game = this.getGame();
    const project = typeof this.board.fortHitScreen === 'function'
      ? (id) => this.board.fortHitScreen(id)
      : typeof this.board.fortScreen === 'function'
        ? (id) => this.board.fortScreen(id)
        : null;
    if (!game || !project) return null;
    let nearest = null;
    let nearestDist = TOUCH_RADIUS;
    for (const tower of game.towers) {
      const p = project(tower.id);
      if (!p || !p.visible) continue;
      const d = Math.hypot(p.x - event.clientX, p.y - event.clientY);
      if (d < nearestDist) { nearestDist = d; nearest = tower; }
    }
    return nearest && accept(nearest) ? nearest.id : null;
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
    if (!this.enabled || !this.playing()) {
      if (!event.button) this.onNothing(event.clientX, event.clientY);
      return;
    }
    const touch = event.pointerType !== 'mouse';

    if (!touch) {
      if (this.gesture) return; // One gesture at a time (also ignores mouse button chords).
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
    } else {
      if (this.pointers.size >= 2) return;
      // A hand resting on the board is forgotten: the new finger drags.
      if (this.restsBeside(event)) {
        this.pointers.clear();
        this.gesture = null;
      }
      // A second touch finger starts a two-finger camera gesture, unless a fort
      // stream drag is in progress: a stream drag is never stolen by the camera.
      if (this.pointers.size === 1 && !this.pointers.has(event.pointerId)) {
        if (this.gesture?.type === 'stream') return;
        if (this.gesture && this.gesture.type !== 'pan' && this.gesture.type !== 'hold') return;
        this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        // Hand the first finger over without releasing its capture: a release
        // + recapture could fire lostpointercapture and drop that finger.
        this.gesture = null;
        this.board.setDrag(false);
        this.startTwoFinger();
        event.preventDefault();
        return;
      }
      if (this.gesture) return;
    }

    const game = this.getGame();
    let id = this.hit(event);
    if (touch && id == null) {
      // Near miss with a finger: a selected fort's valid target first (tap-tap),
      // then one of your own forts to drag from, then any fort (a neutral or
      // enemy fort becomes a 'hold': "not yours yet", never a surprise pan).
      const target = this.selectedId ? this.nearFort(event, (t) => t.id !== this.selectedId && this.validIds.includes(t.id)) : null;
      id = target || this.nearFort(event, (t) => t.owner === 'player') || this.nearFort(event, () => true);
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
      this.gesture = { type: 'stream', from: id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, snapId: null, slop: touch ? TOUCH_PAN_THRESHOLD : DRAG_THRESHOLD };
      if (touch) this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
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
      this.gesture = { type: 'hold', id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false, slop: touch ? TOUCH_PAN_THRESHOLD : DRAG_THRESHOLD };
      if (touch) this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.capture(event.pointerId);
      // With a fort selected, the tap answers by letting it go.
      if (!this.selectedId) this.onNothing(event.clientX, event.clientY);
    } else {
      // Empty ground: a press candidate that pans on drag and deselects on tap.
      // No preventDefault here so clicking the canvas still focuses it (keyboard controls).
      this.gesture = { type: 'pan', pointerId: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, slop: touch ? TOUCH_PAN_THRESHOLD : PAN_THRESHOLD };
      if (touch) this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.capture(event.pointerId);
      if (!this.selectedId) this.onNothing(event.clientX, event.clientY);
    }
  }

  /**
   * True when the one finger already down has not moved, holds no fort of yours,
   * and the new one lands on a fort of yours: the first is a resting palm.
   */
  restsBeside(event) {
    const first = this.gesture;
    if (this.pointers.size !== 1 || this.pointers.has(event.pointerId)) return false;
    if (!first || first.moved || (first.type !== 'pan' && first.type !== 'hold')) return false;
    const game = this.getGame();
    if (!game) return false;
    const id = this.hit(event) ?? this.nearFort(event, (t) => t.owner === 'player');
    return Boolean(id) && towerById(game, id)?.owner === 'player';
  }

  startTwoFinger() {
    const [idA, idB] = [...this.pointers.keys()];
    const a = this.pointers.get(idA);
    const b = this.pointers.get(idB);
    if (!a || !b) { this.gesture = null; return; }
    this.gesture = {
      type: 'two',
      ids: [idA, idB],
      confirmed: false, // child-safety gate: no camera motion until both fingers move deliberately
      rotateUnlocked: false,
      rotateAccum: 0,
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
      gesture.rotateUnlocked = false;
      gesture.rotateAccum = 0;
      gesture.midX = midX;
      gesture.midY = midY;
      gesture.dist = dist;
      gesture.angle = angle;
      gesture.startDist = dist;
      gesture.startZoom = this.board.rig?.zoom || 1;
      return;
    }
    const rect = this.engine?.canvasRect || this.engine?.updateCanvasRect?.() || this.canvas.getBoundingClientRect();
    if (midX !== gesture.midX || midY !== gesture.midY) this.board.panByScreen(midX - gesture.midX, midY - gesture.midY);
    if (dist !== gesture.dist) {
      // Zoom follows the finger spread since the gesture engaged (no per-event
      // clamp that loses part of a fast pinch); BoardScene clamps the limits.
      const current = this.board.rig?.zoom;
      const factor = current && gesture.startZoom ? (gesture.startZoom * dist / gesture.startDist) / current : dist / gesture.dist;
      if (Number.isFinite(factor) && factor > 0) this.board.zoomBy(factor, midX - rect.left, midY - rect.top);
    }
    const deltaAngle = Math.atan2(Math.sin(angle - gesture.angle), Math.cos(angle - gesture.angle));
    if (!gesture.rotateUnlocked) {
      gesture.rotateAccum += deltaAngle;
      if (Math.abs(gesture.rotateAccum) > TWO_FINGER_ROTATE_DEADZONE) {
        gesture.rotateUnlocked = true;
      }
    } else if (deltaAngle) {
      // Turn around the fingers' midpoint so the map stays under the hand.
      this.board.rotateBy(deltaAngle, 0, midX - rect.left, midY - rect.top);
    }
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
        // Touch uses the same 12px slop as panning: a child's wobbly tap on a
        // fort stays a tap (tap-tap select keeps working) instead of turning
        // into a "dragged back onto the source = cancel".
        const slop = gesture.slop || DRAG_THRESHOLD;
        if (fromStart > slop) gesture.moved = true;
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
        if (!snapId && event.pointerType !== 'mouse' && fromStart > slop) snapId = this.nearFort(event, (t) => t.id !== gesture.from && this.validIds.includes(t.id));
        gesture.snapId = snapId;
        if (point) this.board.setDrag(true, gesture.from, point, snapId);
        event.preventDefault();
        return;
      }
      if (gesture.type === 'hold') {
        if (fromStart > (gesture.slop || DRAG_THRESHOLD)) gesture.moved = true;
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
      if (!this.selectedId) {
        if (this.canvas.style.cursor !== 'grab') this.canvas.style.cursor = 'grab';
        return;
      }
      const id = this.hit(event);
      const isValidTarget = Boolean(id && id !== this.selectedId && this.validIds.includes(id));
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
        for (const id of gesture.ids) {
          this.pointers.delete(id);
          this.release(id);
        }
      }
      return;
    }
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    this.gesture = null;
    this.release(event.pointerId);
    this.canvas.style.cursor = 'default';
    if (gesture.type === 'stream') {
      if (!this.enabled || !this.playing()) { this.board.setDrag(false); return; }
      const hitId = this.hit(event);
      let id = null;
      if (gesture.moved) {
        if (hitId === gesture.from) {
          id = null; // released back on the source fort: cancel
        } else if (hitId && this.validIds.includes(hitId)) {
          id = hitId;
        } else if (gesture.snapId && gesture.snapId !== gesture.from && this.validIds.includes(gesture.snapId)) {
          id = gesture.snapId;
        } else if (event.pointerType !== 'mouse') {
          id = this.nearFort(event, (t) => t.id !== gesture.from && this.validIds.includes(t.id));
        }
        if (!id && hitId && hitId !== gesture.from) id = hitId;
      } else {
        id = hitId;
      }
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
        for (const id of gesture.ids) {
          this.pointers.delete(id);
          this.release(id);
        }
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
    const rect = this.engine?.canvasRect || this.engine?.updateCanvasRect?.() || this.canvas.getBoundingClientRect();
    const ax = event.clientX - rect.left;
    const ay = event.clientY - rect.top;
    if (event.ctrlKey) {
      // Trackpad pinch arrives as ctrl+wheel (Chrome/Edge/Firefox): scale is
      // ~exp(-deltaY/100). Zoom around the cursor like the touch pinch does.
      if (!event.deltaY) return;
      this.board.zoomBy(Math.min(1.25, Math.max(0.8, Math.exp(-event.deltaY * 0.01))), ax, ay);
      return;
    }
    if (event.deltaX && (!event.deltaY || (event.deltaMode === 0 && Math.abs(event.deltaX) > Math.abs(event.deltaY)))) {
      this.board.panByScreen(-event.deltaX, 0);
      return;
    }
    if (!event.deltaY) return;
    const scale = event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.0012;
    const factor = Math.min(2, Math.max(0.5, Math.exp(-event.deltaY * scale)));
    this.board.zoomBy(factor, ax, ay);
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
    if (!game || !this.selectedId) {
      this.validIds = [];
      // Keyboard roving focus over your own forts survives while nothing is selected.
      const focused = game && this.focusId ? towerById(game, this.focusId) : null;
      if (!focused || focused.owner !== 'player') this.focusId = null;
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
    if (this.focusId && !this.validIds.includes(this.focusId)) this.focusId = null;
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

  keyDown(event) {
    if (!this.enabled) return;
    if (event.key === 'Escape') {
      if (this.selectedId) this.clearSelection();
      else this.onPause();
      event.preventDefault();
      // The pause is open now: further on, this same press would close it again.
      event.stopPropagation();
      return;
    }
    if (this.cameraKey(event)) return; // WASD pan, Q/E rotate, +/- zoom, R reset.
    if (!this.selectedId) {
      // Keyboard-only start (from PR #50): arrows step through your own forts,
      // Enter/Space picks the highlighted one as the source.
      const game = this.getGame();
      if (!game || !this.playing()) return;
      const own = game.towers.filter((tower) => tower.owner === 'player').map((tower) => tower.id);
      if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) {
        if (!own.length) return;
        const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
        const at = own.indexOf(this.focusId);
        this.focusId = own[at < 0 ? (direction > 0 ? 0 : own.length - 1) : (at + direction + own.length) % own.length];
        this.emitSelection();
        event.preventDefault();
      } else if ((event.key === 'Enter' || event.key === ' ') && this.focusId && own.includes(this.focusId)) {
        this.selectedId = this.focusId;
        this.focusId = null;
        this.keyboardIndex = -1;
        this.emitSelection();
        event.preventDefault();
      }
      return;
    }
    if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) {
      this.updateValidTargets();
      if (!this.validIds.length) return;
      const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      this.keyboardIndex = (this.keyboardIndex + direction + this.validIds.length) % this.validIds.length;
      this.focusId = this.validIds[this.keyboardIndex];
      this.emitSelection();
      event.preventDefault();
    } else if ((event.key === 'Enter' || event.key === ' ') && this.focusId) {
      this.attempt(this.selectedId, this.focusId);
      event.preventDefault();
    }
  }

  get interaction() {
    return { selectedId: this.selectedId, validIds: this.validIds, focusId: this.focusId };
  }
}
