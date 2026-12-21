// SPDX-License-Identifier: MIT
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, saturation: { value: 1.09 }, vignette: { value: 0.085 } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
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

/** High-tier only: tone/output conversion, a restrained matte grade and final FXAA. */
export class PostFX {
  constructor(engine) {
    this.engine = engine;
    this.enabled = true;
    const renderer = engine.renderer;
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(engine.scene, engine.camera));
    // The legacy bloom was pixel-identical to a bypass in the frozen neon A/B.
    // Keep the matte display grade and FXAA, without paying for invisible glow.
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);
    this.setSize(engine.canvas.parentElement.clientWidth, engine.canvas.parentElement.clientHeight);
    // Warm every pass during the loading overlay instead of on a gameplay frame.
    this.composer.render(0.016);
  }

  setSize(width, height) {
    const ratio = this.engine.renderer.getPixelRatio();
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(safeWidth, safeHeight);
    this.fxaa.material.uniforms.resolution.value.set(1 / (safeWidth * ratio), 1 / (safeHeight * ratio));
  }

  render(dt) { if (this.enabled) this.composer.render(dt); }
  dispose() {
    this.enabled = false;
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
  }
}
