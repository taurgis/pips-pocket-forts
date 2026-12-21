/**
 * @file Shared "soft toy" look: cel/toon shading and ink outlines.
 *
 * Two pieces, both deliberately cheap enough for an iPad Air 2 (A8, WebGL2):
 *
 * 1. `installToonShading()` swaps the lighting model that every
 *    `MeshStandardMaterial` in the game uses for a toon model. The PBR specular
 *    lobe, multi-scattering and IBL are dropped (a net GPU saving) and the
 *    directional light is quantised into a soft 3-step ramp. A subtle cool rim
 *    term lifts silhouettes. No texture lookup is needed for the ramp — it is
 *    three constants in the shader — so there is no extra sampler on low-end
 *    GPUs. The patch is global, so existing materials, the articulated animal
 *    shader patch and vertex-colour materials all pick it up without edits.
 * 2. `createOutlineMaterial()` / `createOutlineHull()` build inverted-hull ink
 *    outlines (back faces pushed out along the normal) that share the source
 *    mesh's geometry and instance matrices — so they follow instanced forts and
 *    articulated animals exactly, for one extra draw call per outlined mesh.
 */

import { InstancedMesh, ShaderMaterial, BackSide, ShaderChunk, Color } from 'three';

/** Soft teal ink for outlines: a shade lighter than the palette ink so the line reads as a seam, not a heavy stroke. */
const OUTLINE_INK = '#2e5a5f';

/** Lighting ramp: [shadow, mid, lit] strengths and the dot(N, L) thresholds between them. */
const TOON_RAMP = Object.freeze({ levels: [0.0, 0.52, 1.0], edges: [0.16, 0.58], softness: 0.05 });

const toonGlsl = /* glsl */`
// ---- Soft-toy toon lighting (installed by src/render/materials.js) ----
#undef RE_Direct
#undef RE_IndirectDiffuse
#undef RE_IndirectSpecular

float toonRamp( const in float x ) {
	float s = ${TOON_RAMP.softness.toFixed(3)};
	float a = smoothstep( ${TOON_RAMP.edges[0].toFixed(3)} - s, ${TOON_RAMP.edges[0].toFixed(3)} + s, x );
	float b = smoothstep( ${TOON_RAMP.edges[1].toFixed(3)} - s, ${TOON_RAMP.edges[1].toFixed(3)} + s, x );
	return ${TOON_RAMP.levels[1].toFixed(3)} * a + ( ${TOON_RAMP.levels[2].toFixed(3)} - ${TOON_RAMP.levels[1].toFixed(3)} ) * b;
}

void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = toonRamp( dotNL ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );
}

void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution );
	// Subtle cool rim: soft toys catch a little sky light on their silhouettes.
	float rim = smoothstep( 0.58, 0.92, 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ) );
	reflectedLight.indirectDiffuse += ( material.diffuseContribution * 0.35 + vec3( 0.10, 0.14, 0.2 ) ) * rim * 0.45;
}

void RE_IndirectSpecular_Toon( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {}

#define RE_Direct RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon
#define RE_IndirectSpecular RE_IndirectSpecular_Toon
`;

/**
 * Inline storybook color grade matching GradeShader in src/render/PostFX.js.
 * Runs in sRGB display space right after linearToOutputTexel(), guarded by
 * TONE_MAPPING so it applies on direct renders (medium/low, or high fallback
 * without EXT_color_buffer_half_float) and is automatically bypassed during
 * EffectComposer's offscreen RenderPass on high (where toneMapping=NoToneMapping)
 * to prevent double grading. Zero extra texture samplers or render targets.
 */
const inlineStorybookGradeGlsl = /* glsl */`
#if defined( TONE_MAPPING )
{
	float sbLuma = dot( gl_FragColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
	gl_FragColor.rgb = mix( vec3( sbLuma ), gl_FragColor.rgb, 1.09 );
	gl_FragColor.rgb = ( gl_FragColor.rgb - 0.5 ) * 1.03 + 0.5;
	gl_FragColor.rgb = mix( gl_FragColor.rgb * vec3( 0.93, 0.96, 1.06 ), gl_FragColor.rgb, smoothstep( 0.08, 0.55, sbLuma ) );
	gl_FragColor.rgb += vec3( 0.012, 0.008, -0.006 ) * smoothstep( 0.45, 0.95, sbLuma );
}
#endif
`;

let installed = false;

/** Idempotently replaces the PBR direct/indirect lighting functions with the toon model and installs inline storybook grading. */
export function installToonShading() {
  if (installed) return;
  const chunk = ShaderChunk.lights_physical_pars_fragment;
  if (typeof chunk !== 'string' || !chunk.includes('#define RE_IndirectSpecular')) {
    console.warn('[materials] lights_physical_pars_fragment not as expected; toon shading skipped');
    return;
  }
  ShaderChunk.lights_physical_pars_fragment = chunk + toonGlsl;
  const csChunk = ShaderChunk.colorspace_fragment;
  if (typeof csChunk === 'string' && !csChunk.includes('sbLuma')) {
    ShaderChunk.colorspace_fragment = csChunk + inlineStorybookGradeGlsl;
  }
  installed = true;
}

/**
 * Ink outline material (inverted hull). Constant world-space thickness along the
 * smoothed normal; renders back faces only in flat ink colour.
 *
 * @param {{ thickness?: number, color?: string, patch?: (material: ShaderMaterial) => ShaderMaterial }} [options]
 *   `patch` lets articulated rigs inject their per-instance part transform.
 * @returns {ShaderMaterial}
 */
export function createOutlineMaterial({ thickness = 0.03, color = OUTLINE_INK, patch = null } = {}) {
  const material = new ShaderMaterial({
    uniforms: { uThickness: { value: thickness }, uInk: { value: new Color(color) } },
    vertexShader: /* glsl */`
      #include <common>
      uniform float uThickness;
      void main() {
        #include <beginnormal_vertex>
        #include <begin_vertex>
        transformed += normalize( objectNormal ) * uThickness;
        #include <project_vertex>
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uInk;
      void main() {
        gl_FragColor = vec4( uInk, 1.0 );
        #include <colorspace_fragment>
      }
    `,
    side: BackSide,
    fog: false,
    toneMapped: false,
  });
  material.name = 'ink outline';
  return patch ? patch(material) : material;
}

/**
 * Builds an outline hull for an `InstancedMesh`: shares its geometry AND its
 * instance matrix buffer, and mirrors its live `count` / visibility each frame
 * (via `onBeforeRender`, so the owner of the source mesh needs no extra wiring).
 * The hull starts hidden; toggle `hull.visible` per quality tier.
 *
 * @param {InstancedMesh} source
 * @param {ShaderMaterial} material - from `createOutlineMaterial`
 * @returns {InstancedMesh}
 */
export function createOutlineHull(source, material) {
  const hull = new InstancedMesh(source.geometry, material, source.instanceMatrix.count);
  hull.instanceMatrix = source.instanceMatrix;
  hull.frustumCulled = false;
  hull.castShadow = false;
  hull.receiveShadow = false;
  hull.visible = false;
  hull.name = `${source.name || 'mesh'} outline`;
  hull.renderOrder = source.renderOrder;
  hull.count = 0;
  hull.onBeforeRender = () => {
    // Zero-instance draws are skipped by three, so a hidden source costs nothing.
    hull.count = source.visible && source.parent?.visible !== false ? source.count : 0;
  };
  // Never dispose the shared geometry/buffer through the hull.
  hull.dispose = () => {};
  return hull;
}
