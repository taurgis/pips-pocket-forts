/**
 * @file What lies far behind the board costs little while the camera stands
 * still: it is drawn once and kept as a picture, which every frame lays behind
 * everything solid. While the camera moves (and until the picture is made) the
 * mesh itself is drawn in the scene, so a moving finger costs no picture at all
 * and no old picture is ever seen.
 *
 * The picture is a copy of the canvas, taken just before the frame is drawn
 * over it: smooth edges come from the canvas itself, and it takes width x
 * height x 4 bytes, no more.
 *
 * The mesh's colours are screen colours, so both ways look the same. Its
 * material has a `uLinear` uniform: behind the filters of the high tier the
 * frame is in linear light.
 */

import {
  Color, FramebufferTexture, Matrix4, Mesh, NearestFilter, PlaneGeometry, ShaderMaterial, Vector2,
} from 'three';

/** Frames the camera has to stand still before the picture is made. */
const STILL = 8;
/** After everything solid: where the island stands, nothing of it is worked out. */
const ORDER = 50;

export class Backdrop {
  /**
   * @param {import('three').WebGLRenderer} renderer
   * @param {import('three').Scene} scene - the scene of the board
   */
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.mesh = null;
    this.picture = null;
    this.sheet = null;
    this.current = false;
    this.still = 0;
    this.seen = new Matrix4();
    this.now = new Matrix4();
    this.size = new Vector2();
    this.drawn = new Vector2();
    this.sky = new Color();
    this.kept = new Color();
  }

  /** Puts `mesh` (or nothing) behind the board; `sky` shows where it ends. */
  set(mesh, sky) {
    if (this.mesh) this.scene.remove(this.mesh);
    this.mesh = mesh;
    this.current = false;
    this.still = 0;
    if (mesh) {
      this.sky.set(sky);
      mesh.renderOrder = ORDER;
      mesh.visible = true;
      this.scene.add(mesh);
    } else this.release();
    if (this.sheet) this.sheet.visible = false;
  }

  /** Call before every drawn frame. */
  draw(camera, linear) {
    if (!this.mesh) return;
    camera.updateMatrixWorld();
    this.now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.renderer.getDrawingBufferSize(this.size);
    const moved = !this.now.equals(this.seen) || !this.size.equals(this.drawn);
    if (moved) {
      this.seen.copy(this.now);
      this.drawn.copy(this.size);
      this.current = false;
      this.still = 0;
    } else if (!this.current) {
      this.still += 1;
      if (this.still >= STILL) this.take(camera);
    }
    this.mesh.visible = !this.current;
    this.mesh.material.uniforms.uLinear.value = linear;
    if (this.sheet) {
      this.sheet.visible = this.current;
      this.sheet.material.uniforms.uLinear.value = linear;
    }
  }

  take(camera) {
    const { renderer } = this;
    if (!this.picture || this.picture.image.width !== this.size.x || this.picture.image.height !== this.size.y) {
      this.picture?.dispose();
      this.picture = new FramebufferTexture(this.size.x, this.size.y);
      this.picture.minFilter = NearestFilter;
      this.picture.magFilter = NearestFilter;
    }
    if (!this.sheet) this.sheet = this.createSheet();
    this.sheet.material.uniforms.uPicture.value = this.picture;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.kept);
    renderer.setRenderTarget(null);
    renderer.setClearColor(this.sky, 1);
    this.mesh.visible = true;
    this.mesh.material.uniforms.uLinear.value = false;
    renderer.clear();
    renderer.render(this.mesh, camera);
    renderer.copyFramebufferToTexture(this.picture);
    renderer.setClearColor(this.kept, alpha);
    this.current = true;
  }

  createSheet() {
    const sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: { uPicture: { value: null }, uLinear: { value: false } },
      vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4( position.xy, 1.0, 1.0 ); }',
      fragmentShader: `uniform sampler2D uPicture; uniform bool uLinear; varying vec2 vAt;
        void main() {
          gl_FragColor = vec4( texture2D( uPicture, vAt ).rgb, 1.0 );
          if ( uLinear ) gl_FragColor = sRGBTransferEOTF( gl_FragColor );
        }`,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }));
    sheet.frustumCulled = false;
    sheet.renderOrder = ORDER;
    sheet.name = 'World below, picture';
    this.scene.add(sheet);
    return sheet;
  }

  /** Frees the picture (background, lost canvas); it is made again when needed. */
  release() {
    this.picture?.dispose();
    this.picture = null;
    this.current = false;
    this.still = 0;
  }

  dispose() {
    this.set(null);
    if (!this.sheet) return;
    this.scene.remove(this.sheet);
    this.sheet.geometry.dispose();
    this.sheet.material.dispose();
    this.sheet = null;
  }
}
