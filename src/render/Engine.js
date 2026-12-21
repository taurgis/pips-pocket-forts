/**
 * @file Core Three.js WebGL2 engine wrapper.
 *
 * Owns the renderer, orthographic camera, scene background/fog, resize observer,
 * visibility pause handling, and the single `requestAnimationFrame` loop.
 */

import {
  ACESFilmicToneMapping, CanvasTexture, Color, Fog, OrthographicCamera, PCFShadowMap,
  Scene, LinearFilter, SRGBColorSpace, WebGLRenderer,
} from 'three';
import { installToonShading } from './materials.js';

// Must run before the first material compiles: every MeshStandardMaterial in the
// game then uses the cheap soft-toy toon lighting model.
installToonShading();

/** Renderer, camera, resize lifecycle and the single requestAnimationFrame loop. */
export class Engine {
  /**
   * @param {HTMLCanvasElement} canvas - Target WebGL2 canvas element.
   * @param {{ onFrame?: (dt: number, elapsed: number) => void, onResize?: (width: number, height: number, aspect: number) => void, onSuspendChange?: (suspended: boolean) => void, renderer?: WebGLRenderer }} [callbacks]
   */
  constructor(canvas, { onFrame = () => {}, onResize = () => {}, onSuspendChange = () => {}, renderer = null } = {}) {
    this.canvas = canvas;
    this.onFrame = onFrame;
    this.onResize = onResize;
    this.onSuspendChange = onSuspendChange;
    this.renderer = renderer || new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.postFX = null;
    this.scene = new Scene();
    this.envColor = '#b9e3d7';
    this.skyGradient = false;
    this.scene.background = new Color(this.envColor);
    this.scene.fog = new Fog('#b9e3d7', 52, 115);
    this.camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
    this.camera.position.set(10, 16, 18);
    this.camera.lookAt(0, 0, 0);
    this.started = false;
    this.running = false;
    this.raf = 0;
    this.elapsed = 0;
    this.last = 0;
    this.targetFps = 60;
    this.minFrameIntervalMs = 0;
    this.suspendLocks = new Set();
    this.hidden = Boolean(document?.hidden);
    this.firstFrameAfterResume = false;
    this.frame = this.frame.bind(this);
    this.resize = this.resize.bind(this);
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(canvas.parentElement);
    this.visibilityChange = () => {
      const wasSuspended = this.isSuspended;
      this.hidden = Boolean(document.hidden);
      if (this.hidden) {
        this.pauseLoop();
      } else {
        this.last = performance.now();
        this.firstFrameAfterResume = true;
        if (this.started && this.suspendLocks.size === 0) this.startLoop();
      }
      if (wasSuspended !== this.isSuspended) this.onSuspendChange(this.isSuspended);
    };
    document.addEventListener('visibilitychange', this.visibilityChange);
    this.resize();
  }

  get isSuspended() {
    return this.suspendLocks.size > 0 || this.hidden;
  }

  setTargetFps(fps) {
    const next = Number.isFinite(fps) && fps > 0 ? fps : 60;
    this.targetFps = next;
    this.minFrameIntervalMs = next >= 60 ? 0 : 1000 / next;
  }

  startLoop() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  pauseLoop() {
    this.running = false;
    if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  setEnvironment(color) {
    this.envColor = color;
    this.scene.fog.color.set(color);
    this.applyBackground();
  }

  /** Soft sky gradient behind the island (medium/high tiers); low keeps a flat colour (no extra draw). */
  setSkyGradient(enabled) {
    if (this.skyGradient === enabled) return;
    this.skyGradient = enabled;
    this.applyBackground();
  }

  applyBackground() {
    const color = this.envColor || '#b9e3d7';
    this.skyTexture?.dispose();
    this.skyTexture = null;
    if (!this.skyGradient) {
      this.scene.background = new Color(color);
      return;
    }
    // 1x64 vertical ramp: warm-lightened horizon glow at the top, the biome colour in the
    // middle (matches the fog so distant things melt in) and a slightly deeper tone below.
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const base = new Color(color);
    const top = base.clone().lerp(new Color('#fff6e0'), 0.38);
    const bottom = base.clone().multiplyScalar(0.9).lerp(new Color('#8fa6d8'), 0.12);
    const gradient = ctx.createLinearGradient(0, 0, 0, 64);
    gradient.addColorStop(0, `#${top.getHexString()}`);
    gradient.addColorStop(0.5, `#${base.getHexString()}`);
    gradient.addColorStop(1, `#${bottom.getHexString()}`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2, 64);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    this.skyTexture = texture;
    this.scene.background = texture;
  }

  start() {
    this.started = true;
    if (this.isSuspended) return;
    this.startLoop();
  }

  stop() {
    this.started = false;
    this.pauseLoop();
  }

  suspend(reason = 'app') {
    const wasSuspended = this.isSuspended;
    this.suspendLocks.add(reason);
    this.pauseLoop();
    if (!wasSuspended && this.isSuspended) this.onSuspendChange(true);
  }

  resume(reason = 'app') {
    const wasSuspended = this.isSuspended;
    this.suspendLocks.delete(reason);
    if (!this.isSuspended) {
      this.last = performance.now();
      this.firstFrameAfterResume = true;
      if (this.started) this.startLoop();
    }
    if (wasSuspended && !this.isSuspended) this.onSuspendChange(false);
  }

  renderOnce() {
    if (this.hidden) return;
    this.renderer.info.reset();
    this.onFrame(0, this.elapsed);
    this.render(0);
  }

  frame(now) {
    if (!this.running) return;
    if (now < this.last) this.last = now;
    const elapsedMs = now - this.last;
    if (this.minFrameIntervalMs > 0 && elapsedMs < this.minFrameIntervalMs) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    let dt = Math.min(0.1, Math.max(0, elapsedMs / 1000));
    if (this.firstFrameAfterResume) {
      dt = Math.min(1 / 60, dt);
      this.firstFrameAfterResume = false;
    }
    this.last = now;
    this.elapsed += dt;
    this.renderer.info.reset();
    this.onFrame(dt, this.elapsed);
    this.render(dt);
    if (this.running) this.raf = requestAnimationFrame(this.frame);
  }

  render(dt) {
    if (this.postFX?.enabled) this.postFX.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  /** Diagnostics only; not called in the render loop. */
  getRenderInfo() {
    const gl = this.renderer.getContext();
    return {
      render: { ...this.renderer.info.render },
      memory: { ...this.renderer.info.memory },
      postFX: Boolean(this.postFX?.enabled),
      postFXPasses: this.postFX?.composer?.passes?.filter((pass) => pass.enabled).length || 0,
      pixelRatio: this.renderer.getPixelRatio(),
      drawingBuffer: { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight },
    };
  }

  resize() {
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent.clientWidth);
    const height = Math.max(1, parent.clientHeight);
    this.renderer.setSize(width, height, false);
    this.onResize(width, height, width / height);
    this.postFX?.setSize(width, height);
    if (this.suspendLocks.size > 0 && !this.hidden) this.renderOnce();
  }

  dispose() {
    this.stop();
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.visibilityChange);
    this.postFX?.dispose();
    this.postFX = null;
    this.skyTexture?.dispose();
    this.renderer.dispose();
  }
}
