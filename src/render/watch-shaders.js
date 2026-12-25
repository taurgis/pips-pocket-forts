/**
 * @file A graphics chip that refuses a shader: Three.js then leaves out whatever uses it, without a word. Here it is
 * said: `paintfailed` on the canvas, once (ui/draw-failed.js shows it to a grown-up).
 */

/** @param {import('three').WebGLRenderer} renderer @param {EventTarget} canvas */
export function watchShaders(renderer, canvas) {
  let told = false;
  renderer.debug.onShaderError = (gl, program, ...shaders) => {
    const why = [...shaders.map((shader) => gl.getShaderInfoLog(shader)), gl.getProgramInfoLog(program)].join(' ');
    console.error('A shader was refused:', why);
    if (told) return;
    told = true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const chip = (info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || 'unknown chip';
    const detail = `${why.replace(/\s+/g, ' ').trim().slice(0, 160)} · ${chip}`;
    canvas.dispatchEvent(new CustomEvent('paintfailed', { detail }));
  };
}
