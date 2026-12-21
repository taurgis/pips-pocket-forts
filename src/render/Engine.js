/**
 * @file Core Three.js WebGL2 engine wrapper.
 *
 * Owns the renderer, orthographic camera, scene background/fog, resize observer,
 * visibility pause handling, and the single `requestAnimationFrame` loop.
 */

import {
  ACESFilmicToneMapping, Color, Fog, OrthographicCamera, PCFShadowMap,
  Scene, SRGBColorSpace, WebGLRenderer,
} from 'three';

/** Renderer, camera, resize lifecycle and the single requestAnimationFrame loop. */
export class Engine {
  /**
   * @param {HTMLCanvasElement} canvas - Target WebGL2 canvas element.
   * @param {{ onFrame?: (dt: number, elapsed: number) => void, onResize?: (width: number, height: number, aspect: number) => void }} [callbacks]
   */
  constructor(canvas, { onFrame = () => {}, onResize = () => {} } = {}) {
    this.canvas = canvas;
    this.onFrame = onFrame;
    this.onResize = onResize;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.postFX = null;
    this.scene = new Scene();
    this.scene.background = new Color('#b9e3d7');
    this.scene.fog = new Fog('#b9e3d7', 52, 115);
    this.camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 120);
    this.camera.position.set(10, 16, 18);
    this.camera.lookAt(0, 0, 0);
    this.running = false;
    this.elapsed = 0;
    this.last = 0;
    this.frame = this.frame.bind(this);
    this.resize = this.resize.bind(this);
    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(canvas.parentElement);
    this.visibilityChange = () => { this.last = performance.now(); };
    document.addEventListener('visibilitychange', this.visibilityChange);
    this.resize();
  }

  setEnvironment(color) {
    this.scene.background.set(color);
    this.scene.fog.color.set(color);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.elapsed += dt;
    this.renderer.info.reset();
    this.onFrame(dt, this.elapsed);
    this.render(dt);
    this.raf = requestAnimationFrame(this.frame);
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
  }

  dispose() {
    this.stop();
    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.visibilityChange);
    this.postFX?.dispose();
    this.postFX = null;
    this.renderer.dispose();
  }
}
