/**
 * @file The High tier's finish: a matte grade over the finished frame.
 *
 * The board is drawn to the canvas, as on every other tier, so each material
 * decides for itself whether it is tone mapped: numbers, roads and everything
 * else with `toneMapped: false` keep their own colours. The frame is then
 * copied and laid back through the grade. Smooth edges come from the canvas.
 */

import {
  FramebufferTexture, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, ShaderMaterial, Vector2,
} from 'three';

const GradeShader = {
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
      color.rgb = mix(vec3(luma), color.rgb, saturation);
      color.rgb = (color.rgb - 0.5) * 1.03 + 0.5;
      // Storybook split-tone: shadows lean cool lavender, mid-tones stay true so owner
      // colours (blue / coral / berry / sunny) keep their hue.
      color.rgb = mix(color.rgb * vec3(0.93, 0.96, 1.06), color.rgb, smoothstep(0.08, 0.55, luma));
      // Subtle sunlit warmth in highlights without washing out shadows.
      color.rgb += vec3(0.012, 0.008, -0.006) * smoothstep(0.45, 0.95, luma);
      float edge = smoothstep(0.44, 0.92, distance(vUv, vec2(0.5)));
      color.rgb *= mix(vec3(1.0), vec3(0.96, 0.92, 0.9), edge * vignette * 2.0);
      color.rgb *= 1.0 - edge * vignette;
      gl_FragColor = color;
    }
  `,
};

/** High-tier only: a restrained matte grade. */
export class PostFX {
  constructor(engine) {
    this.engine = engine;
    this.enabled = true;
    this.picture = null;
    this.size = new Vector2();
    this.camera = new OrthographicCamera();
    this.sheet = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      ...GradeShader,
      uniforms: { tDiffuse: { value: null }, saturation: { value: 1.09 }, vignette: { value: 0.085 } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
    this.sheet.frustumCulled = false;
    // Warm the pass during the loading overlay instead of on a gameplay frame.
    this.render();
  }

  /** The picture of the frame follows the canvas; the next frame makes a new one. */
  setSize() {
    this.picture?.dispose();
    this.picture = null;
  }

  render() {
    if (!this.enabled) return;
    const { renderer, scene, camera } = this.engine;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
    renderer.getDrawingBufferSize(this.size);
    if (!this.picture || this.picture.image.width !== this.size.x || this.picture.image.height !== this.size.y) {
      this.setSize();
      this.picture = new FramebufferTexture(this.size.x, this.size.y);
      this.picture.minFilter = NearestFilter;
      this.picture.magFilter = NearestFilter;
    }
    renderer.copyFramebufferToTexture(this.picture);
    this.sheet.material.uniforms.tDiffuse.value = this.picture;
    renderer.render(this.sheet, this.camera);
  }

  dispose() {
    this.enabled = false;
    this.setSize();
    this.sheet.geometry.dispose();
    this.sheet.material.dispose();
  }
}
