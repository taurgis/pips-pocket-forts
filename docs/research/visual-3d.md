# Visual 3D — Storybook-Toy Glow-Up (WebGL)

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact · **[Rec]** = our recommendation. Source IDs S1–S16 live in the [master registry](../research.md); S17–S25 are declared in §10 of this file (proposed for merge into the registry — this file's maintainer owns only this file).

**Baseline (current build):** ~31–38 scene draw calls, 17–22k triangles, 60fps in desktop Chrome; medium mobile tier caps DPR at 1.5 ([visual direction](../visual-direction.md) §8, [performance.md](performance.md) §3).
**Goal:** a dramatic but tasteful storybook-toy glow-up — richer light, ink outlines, glow accents — with **no fill-rate regression** on mobile.

Related: [performance.md](performance.md) (frame budget, DPR tiers, draw-call budgets, pooling, disposal) · [child-ux.md](child-ux.md) (readability, owner encoding, reduced motion) · [fun.md](fun.md) (clear feedback, readable progress) · [visual direction](../visual-direction.md) (palette, shape language, tier table) · [pwa.md](pwa.md) (zero-network precache).

## 1. Art direction

### Sourced facts

- The official toon example builds cel shading from `MeshToonMaterial` + a `gradientMap` that is a 1×N `DataTexture` (`RedFormat`); `DataTexture` defaults to `NearestFilter` for min and mag and `generateMipmaps = false` — which is what makes the shading steps crisp. [S19]
- `MeshToonMaterial` supports `emissive`, `emissiveIntensity`, and `emissiveMap` — emissive is "essentially a solid color unaffected by other lighting". [S19]
- The official `OutlineEffect` addon implements outlines as an **inverted hull**: its outline material "is always rendered with `BackSide`", and its vertex shader offsets vertices along the normal by `thickness * pos.w` — constant screen-space thickness (default `0.003`, default color black). Its `render()` nulls the scene background, disables `shadowMap`, and calls `renderer.render()` again — the scene is rendered (at least) twice per frame. [S19]
- The official contact-shadow example (`webgl_shadow_contact`) renders a depth material from an orthographic camera into a 512×512 render target, blurs it with horizontal + vertical blur shaders, and maps the result onto a ground plane with `transparent: true, depthWrite: false` and `renderOrder = 1`. [S24]
- Our design system already fixes the look these techniques must serve: thick soft **navy ink outlines** (3–4px at 2×), shadows in **navy at 12–18% alpha, never pure black**, warm cream world, turquoise player / coral enemy. ([visual direction](../visual-direction.md) §1, §3 — internal design doc, not an external source.)

### Recommendations [Rec]

- **Chunky readable silhouettes first.** Outlines and glow only pay off on bold, convex-ish shapes. Keep forts, cadets, and the balloon chunky and rounded; never outline terrain, roads, water, or motes — silhouette noise destroys the "readable at arm's length" pillar ([child-ux.md](child-ux.md) §3, [fun.md](fun.md) B3).
- **Restrained inverted-hull outlines, instanced.** Implement hulls as `BackSide` copies sharing the base meshes' instance matrices (one extra `InstancedMesh` for bodies, one for roofs = **+2 draw calls**), using the normal-offset trick from `OutlineEffect` for constant pixel thickness [S19]. Deep navy `#1C2B4A`, ~2–3px equivalent. Do **not** adopt `OutlineEffect` itself — it re-renders the whole scene [S19], roughly doubling our 31–38 draw calls. Skip outlines on the low tier (budget ≤ 40, [performance.md](performance.md) §4). Caution: hulls self-intersect on concave geometry — hero props only, and keep outlined props a small share of the 17–22k triangle budget.
- **Warm/cool lighting.** A warm key light (sunflower-tinted directional) plus a cool sky fill (lavender/navy hemisphere) gives the storybook-toy modeling; keep the split subtle so owner colors stay true — turquoise vs coral must remain distinguishable ([child-ux.md](child-ux.md) §4).
- **Contact shadows as radial gradient planes.** One instanced quad mesh with a procedurally generated radial-gradient `CanvasTexture` (zero network, [pwa.md](pwa.md) §3), `depthWrite: false`, fixed `renderOrder` after the ground, slight y-offset or `polygonOffset` against z-fighting, navy 12–18% alpha. Far cheaper than the official render-target + blur approach [S24] and than SSAO (§2), and art-directable (soft blob under each prop).
- **Owner-colored emissive accents.** Give owned forts/cadets a small `emissive` tint in owner color (turquoise/coral) [S19] plus an additive glow quad (§4). Emissive is what the bloom threshold picks up on the high tier (§2). Ownership must never be color-only — shape + icon redundancy stays primary ([child-ux.md](child-ux.md) §4); glow is reinforcement, not signal.

## 2. Selective/subtle bloom & color grading

### Sourced facts

- The official unreal-bloom example chains **`RenderPass → UnrealBloomPass → OutputPass`**, with `antialias: true` and `ACESFilmicToneMapping` on the renderer; the pass is constructed as `new UnrealBloomPass(resolution, strength, radius, threshold)` — the example uses `1.5, 0.4, 0.85` and exposes GUI ranges threshold 0–1, strength 0–3, radius 0–1. [S17]
- `UnrealBloomPass` internals: **nMips = 5**; render targets start at **half the given resolution** and halve per mip, all `HalfFloatType` with `depthBuffer: false`; a luminosity high-pass (threshold + `smoothWidth 0.01`) feeds **5 mips × 2 separable blur passes** (kernels 6/10/14/18/22) plus a composite — roughly a dozen extra passes per frame, all in half-float. [S17]
- `EffectComposer` creates **two full-drawing-buffer-size `HalfFloatType` render targets** by default. [S25]
- `OutputPass` "is responsible for including tone mapping and color space conversion into your pass chain. In most cases, this pass should be included at the end of each pass chain. **If a pass requires sRGB input (e.g. like FXAA), the pass must follow `OutputPass`**." It supports ACESFilmic, AgX, Neutral, and other tone mappings. [S22]
- The official **selective** bloom example uses a `THREE.Layers` bloom layer plus a black `darkMaterial` swapped onto every non-bloom object during a **separate bloom render of the scene**. [S23]
- The official SSAO example chains `RenderPass → SSAOPass(scene, camera, w, h) → OutputPass`; `SSAOPass` takes the scene and camera because it re-renders depth/normals internally, and exposes output modes Default / SSAO / SSAO+Blur / Depth / Normal with `kernelRadius` 0–32. [S18]

### Recommendations [Rec]

- **Subtle, threshold-selective bloom, high tier only:** threshold **0.85–0.95** (only emissive accents exceed it), strength **0.2–0.4**, radius **0.3–0.5**, and pass a **half-size resolution** vector to the constructor. Selectivity comes from the threshold — no layer trick needed.
- **Avoid layer-based selective bloom** [S23] on mobile: it needs an extra full scene render with dark materials swapped in — doubling scene cost to save a threshold tweak.
- **Skip SSAO on all tiers** [S18]. It re-renders the scene for depth/normals plus multiple full-screen passes; radial contact shadows (§1) deliver the grounding cue at ~1 draw call.
- **Color grade + vignette as one small `ShaderPass`**, placed **after `OutputPass`** (display/sRGB domain) and **before FXAA** — see §3. Keep the vignette gentle (≤ ~15% corner darkening) and warm; never crush the navy-ink contrast readability depends on ([visual direction](../visual-direction.md) §1, [child-ux.md](child-ux.md) §3).
- **Over-bloom is a readability bug, not a style choice** (§8): a low threshold makes the whole cream world glow, washing out silhouettes, owner colors, and contrast for a 7-year-old ([child-ux.md](child-ux.md) §3–4, [fun.md](fun.md) B3).

## 3. FXAA versus MSAA in postprocessing

### Sourced facts

- `antialias` is a **context-creation option** (renderer source defaults: `antialias = false`, `powerPreference = 'default'`) — decided once at boot. [S25][S2]
- Render targets default to **`samples = 0`** ("The MSAA samples count") — composer buffers get **no MSAA** unless `samples > 0` is set; multisampled targets carry resolve/store options where disabling storage "saves memory bandwidth". [S25]
- The official FXAA example creates the renderer **without** `antialias` and chains `RenderPass → OutputPass → FXAAPass`, with the source comment: **"FXAA is engineered to be applied towards the end of engine post processing after conversion to low dynamic range and conversion to the sRGB color space for display."** `FXAAPass` extends `ShaderPass`; its `setSize()` writes the `resolution` uniform as `1/width, 1/height`. [S22]
- MDN recommends **"consider rendering to a smaller back buffer"** and upscaling as a standard quality-for-speed trade. [S21]

### Recommendations [Rec]

- **Don't pay for both.** Boot the context with `antialias: true` — it benefits the direct-render medium/low path ([performance.md](performance.md) §3); the high-tier composer renders into non-MSAA targets [S25], so the high tier gets **FXAA** instead. MSAA on composer targets (`samples = 4`, WebGL2) is possible but costs resolve bandwidth on mobile tile-based GPUs ([S21], §8) — not recommended.
- **High-tier pass order:** `RenderPass → UnrealBloomPass → OutputPass → grade/vignette → FXAAPass`. FXAA (and any sRGB-domain grade) must follow `OutputPass` [S22]. The plan's original order (grade before OutputPass, FXAA last) is only correct if the grade shader is written for linear HDR input — display-space grading after OutputPass is easier to reason about and matches the official FXAA example.
- FXAA slightly blurs fine detail; all text lives in the DOM HUD, so canvas FXAA never softens readability-critical type ([visual direction](../visual-direction.md) §2).
- On older three.js without `FXAAPass`, use `ShaderPass(FXAAShader)` and set its `resolution` uniform on every resize (composer `setSize` forwards to passes [S22][S25]).

## 4. Particles — pooling & instancing

### Sourced facts

- MDN: **batching draw calls into fewer, larger draw calls generally improves performance** — 1000 sprites should become a single `drawArrays`/`drawElements`; texture atlasing merges batches further. [S21]
- MDN: do work in the **vertex shader rather than the fragment shader** — fragment shaders run many more times per draw call. [S21]
- Official examples draw 100 objects as one `InstancedMesh` with per-instance color (`setColorAt`) — in both the SSAO and FXAA examples; `webgl_instancing_performance` demonstrates the instancing win. [S18][S22][S3]

### Recommendations [Rec]

- **32 motes = 1 draw call**: a pooled `InstancedMesh` (or `Points`) of tiny camera-facing quads, additive blending, `depthWrite: false`, per-instance color (turquoise/coral/sunflower/lavender). Preallocate at boot and recycle — never spawn/dispose during play ([performance.md](performance.md) §5). 32 matrix writes per frame is negligible; keep per-frame work in the vertex shader where possible [S21].
- **Additive blending is order-independent**, so motes and owner glows never visibly sort against each other; **alpha-blended** contact shadows do sort — keep them in a single instanced mesh with fixed `renderOrder` and `depthWrite: false` (§8).
- Pool sizes scale per tier (motes 32/16/0; glow quads per owned fort) so the low tier stays inside its ≤ 40 draw-call budget ([performance.md](performance.md) §4; [visual direction](../visual-direction.md) §8).

## 5. Decorative ambient motion & reduced motion

### Sourced facts

- web.dev: **maintain 60fps whenever you are animating** — less results in noticeable stutter. [S7]
- WCAG 2.2 SC 2.3.3: interaction-triggered motion must be disable-able; `prefers-reduced-motion` (CSS C39 / JS SCR40) or a user toggle are sufficient techniques; color/blur/opacity changes that don't alter perceived size, shape, or position are **not** "motion animation". (Summarized in [child-ux.md](child-ux.md) §7 [S12].)
- Our motion spec: islands bob ±4px at ~0.2Hz, flags flutter, clouds drift; reduced motion disables these while opacity fades ≤ 150ms remain ([visual direction](../visual-direction.md) §6).

### Recommendations [Rec]

- Mote drift and the balloon's bob/drift are **decorative ambient motion**: gate them behind `matchMedia('(prefers-reduced-motion: reduce)')` **and** the in-game motion toggle ([child-ux.md](child-ux.md) §7). Under reduced motion: freeze motes mid-air or fade them out ≤ 150ms, park the balloon static; essential state motion (cadet marches) stays, with shortened non-overshooting paths.
- Canvas ambient motion is **JS-driven every frame** — unlike CSS transform/opacity animations it does not run on the compositor thread [S7] — so it interacts with render-on-demand ([performance.md](performance.md) §1): on the low tier, pause ambient motion when the board is idle and render on state change only.
- **One procedural hot-air balloon**: low-poly (~300–800 tris), 1–2 draw calls, slow bob + lateral drift high above the board; never overlaps touch targets or the HUD ([child-ux.md](child-ux.md) §1, §6); high/medium tiers only, static-or-absent on low; static under reduced motion.

## 6. Adaptive quality — high-only composer, direct renderer on medium/low

### Sourced facts

- DPR tiers and boot probe: cap pixel ratio 2.0 / 1.5 / 1.0 with manual DPR math and an absolute pixel cap; `antialias`/`powerPreference` are boot-time context options ([performance.md](performance.md) §3 [S1][S2]); runtime tier changes use FPS hysteresis ([performance.md](performance.md) §3; [visual direction](../visual-direction.md) §8).
- MDN: **"offer different graphics quality settings"** when resources are constrained; handle `webglcontextlost`; mobile GPUs are commonly **tiled-rendering** — call `invalidateFramebuffer` when done with attachments (depth/stencil/multisample are prime candidates). [S21]
- MDN: `KHR_parallel_shader_compile` provides a **non-blocking** completion query — prefer it; checking `COMPILE_STATUS`/`LINK_STATUS` **blocks** until compilation finishes, and `getShader/ProgramParameter` polled early causes flush + compile + round-trip; `getError`/`getParameter` cause synchronous stalls. [S21]
- The three.js manual's **Cleanup** article: three.js **cannot automatically free GPU resources** — call `dispose()` on textures, geometries, materials (a 1024×1024 texture ≈ 4–6MB); it demonstrates a `ResourceTracker` class to centralize disposal. [S20]
- `UnrealBloomPass.dispose()` releases its render targets and blur materials; `EffectComposer` disposes/recreates its two buffers on `reset()`. [S17][S25]

### Recommendations [Rec]

- **Composer is high-tier only.** Medium/low call `renderer.render(scene, camera)` directly — zero postprocessing fill cost on the DPR-1.5 mobile path. The high tier dynamically `import()`s the composer chunk.
- **Dynamic import at boot, never mid-game**: import + parse + first-render shader compiles would otherwise hitch gameplay (long-task budget, [performance.md](performance.md) §1 [S8]). The chunk must be in the service-worker precache — zero network after first load ([research.md](../research.md) hard constraint; [pwa.md](pwa.md) §3).
- **Shader compilation hitches**: every new material/pass compiles on first use. Warm up during the loading screen (one hidden render with every material visible, or `renderer.compile()`), let `KHR_parallel_shader_compile` work where available [S21], and never create materials mid-play. Pre-create tier materials at boot, not on first capture.
- **Tier switches dispose explicitly**: composer, passes, render targets, hull/glow/mote meshes — then verify `renderer.info.memory` returns to baseline ([performance.md](performance.md) §6; [S20]). Consider a `ResourceTracker`-style registry [S20] for all glow-up resources.
- **Fill-rate guard**: at DPR 1.5 a 390×844 phone draws ≈ 0.74MP; the composer adds two full-res half-float buffers [S25] plus bloom's ~12 half-res passes [S17] plus grade + FXAA — several MP of fill per frame. Keep the composer on boot-probe-approved high devices only, and consider capping DPR at 1.5 even on high-tier phones while the composer is active (MDN's smaller-back-buffer trade [S21]).

## 7. Evaluation of the proposed plan

Baseline: 31–38 draw calls / 17–22k tris. The additions below sum to **≈ +6–8 draw calls** → ~37–46 total: inside **High ≤ 80 / Medium ≤ 60**, but **Low ≤ 40 requires dropping most additions** ([performance.md](performance.md) §4). Triangles grow mainly where hulls duplicate hero-prop geometry — keep outlined props a small share of the budget.

| Plan item | Verdict | Added cost | Conditions |
|---|---|---|---|
| Instanced inverted-hull body/roof outlines | **Approve with constraints** | +2 draw calls; hulls duplicate hero-prop vertices; small silhouette fill | `BackSide` hulls sharing instance matrices, normal-offset thickness [S19]; navy `#1C2B4A`; hero props only (concave geometry self-intersects); off on low tier |
| Radial contact-shadow planes | **Approve** | +1 draw call; modest overdraw | Procedural radial `CanvasTexture`; `depthWrite: false` + fixed `renderOrder` + `polygonOffset`/y-offset vs z-fighting; navy 12–18% alpha; replaces SSAO [S18] and RT-blur shadows [S24] |
| Additive owner glow | **Approve, keep subtle** | +1 draw call (instanced); overdraw if quads are large | Additive = order-independent; `depthWrite: false`; pair with emissive tint [S19] so the bloom threshold catches it; never the sole owner signal ([child-ux.md](child-ux.md) §4) |
| 32 instanced motes | **Approve** | +1 draw call; 32 matrix updates/frame | Pooled `InstancedMesh`/`Points`, additive, tiny quads [S21]; reduced-motion gate (§5); 32/16/0 per tier |
| One procedural hot-air balloon | **Approve with constraints** | +1–2 draw calls; ~0.3–0.8k tris | Ambient only; clear of touch targets/HUD; static under reduced motion; absent on low tier |
| Dynamically imported high-tier `EffectComposer` (RenderPass + subtle UnrealBloomPass + color-grade/vignette + OutputPass + FXAA) | **Approve with changes** | High tier only: 2 full-res half-float buffers [S25] + ~12 half-res bloom passes [S17] + grade + FXAA | **Change pass order** to RenderPass → Bloom → **OutputPass → grade/vignette → FXAAPass** [S22]; import at boot + SW precache; shader warm-up [S21]; dispose on tier switch [S20]; medium/low render direct |

**Overall:** the plan is sound and fits the draw-call budgets **if every addition is tier-gated**. The dominant risks are not draw calls but **fill-rate and bandwidth** (composer + bloom on mobile), **over-bloom** (readability), **transparency overdraw/sorting**, **first-use shader-compile hitches**, and **mobile GPU costs** (§8).

## 8. Risks & warnings

- **Fill-rate.** Every full-screen pass costs a full screen of fragment work; bloom alone is ~12 passes (half-res, half-float) [S17] on top of two full-res half-float composer buffers [S25]. Fragment work dominates on mobile (MDN: prefer vertex-shader work; smaller-back-buffer trade [S21]). Mitigations: high-only composer, half-res bloom resolution, DPR re-check when the composer is active, measure on real mid-tier Android.
- **Over-bloom.** Threshold too low → the whole cream world blooms → washed-out silhouettes, owner colors, and contrast — a direct hit to age-7 readability ([child-ux.md](child-ux.md) §3–4, [fun.md](fun.md) B3). Keep threshold 0.85–0.95, strength ≤ 0.4; review on the smallest screen in every locale.
- **Transparency sorting & overdraw.** Alpha-blended quads (contact shadows) are sorted per frame and z-fight with coplanar ground — use `depthWrite: false`, fixed `renderOrder`, `polygonOffset`/small y-offset. Additive quads (glow, motes) are order-independent but still cost overdraw — keep them small and few; large overlapping glows are a silent fill-rate regression on tile-based mobile GPUs [S21].
- **Shader compilation hitches.** First render with each new material/pass (hulls, glow, motes, balloon, bloom chain, grade, FXAA) compiles + links synchronously unless `KHR_parallel_shader_compile` is used; polling compile status early blocks [S21]. Warm up at boot behind the loading screen; never compile mid-game; dynamic-import the composer at boot only.
- **Mobile GPU costs.** Half-float buffers cost more bandwidth than 8-bit [S25][S17]; MSAA (context or `samples > 0` targets) adds resolve bandwidth on tiled GPUs [S21][S25]; texture memory is precious on mobile [S21] — generate radial shadow/glow textures procedurally at small sizes (64–128px) instead of shipping big PNGs; dispose aggressively on tier change [S20]; handle `webglcontextlost` [S21].

## 9. Verification checklist

- [ ] `renderer.info` draw calls within ≤ 80 / 60 / 40 per tier after the glow-up ([performance.md](performance.md) §4).
- [ ] Rolling-FPS hysteresis still downgrades a struggling device after ~3s < 45fps — including with the composer forced on ([performance.md](performance.md) §3).
- [ ] Memory counters return to baseline after 10 restarts and every tier switch, composer included ([performance.md](performance.md) §6; [S20]).
- [ ] No long task > 50ms during boot warm-up or first capture ([performance.md](performance.md) §1 [S8]).
- [ ] `prefers-reduced-motion` + in-game toggle: motes/balloon/bob/flutter disabled, fades ≤ 150ms ([child-ux.md](child-ux.md) §7).
- [ ] Colorblind simulation: owner glow never the sole ownership cue ([child-ux.md](child-ux.md) §4).
- [ ] Zero network requests after first load, composer chunk included, all four locales ([pwa.md](pwa.md) §4).
- [ ] Real devices: mid-tier Android thermals, iPhone SE-class, iPad — portrait + landscape ([performance.md](performance.md) §8).

## 10. Sources

Reused from the [master registry](../research.md): **S1** [three.js manual — Responsive Design](https://threejs.org/manual/pages/responsive.html) · **S2** [three.js docs — WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) · **S3** [three.js example — webgl_instancing_performance](https://threejs.org/examples/webgl_instancing_performance.html) · **S7** [web.dev — Animations and performance](https://web.dev/articles/animations-and-performance) · **S8** [web.dev — Optimize long tasks](https://web.dev/articles/optimize-long-tasks) · **S12** [W3C WCAG 2.2 — SC 2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html).

Declared here (proposed additions to the master registry; this file's maintainer owns only this file):

| ID | Source | Access note |
|----|--------|-------------|
| S17 | [three.js example — webgl_postprocessing_unreal_bloom](https://threejs.org/examples/webgl_postprocessing_unreal_bloom.html) + `UnrealBloomPass.js` source (mrdoob/three.js `dev`) | Live page returns title/overlay only; **full example + addon source retrieved** via raw.githubusercontent.com |
| S18 | [three.js example — webgl_postprocessing_ssao](https://threejs.org/examples/webgl_postprocessing_ssao.html) | Full example source retrieved via raw GitHub |
| S19 | [three.js example — webgl_materials_variations_toon](https://threejs.org/examples/webgl_materials_variations_toon.html) ⚠️ + [webgl_materials_toon](https://threejs.org/examples/webgl_materials_toon.html) + `OutlineEffect.js`, `DataTexture.js`, `MeshToonMaterial.js` sources | **The variations_toon URL returns 404** on threejs.org and is absent from the dev examples index (`examples/files.json`); the current toon + outline example is `webgl_materials_toon.html` — full sources retrieved via raw GitHub |
| S20 | [three.js manual — Cleanup](https://threejs.org/manual/pages/cleanup.html) | Full text retrieved (repo source `manual/pages/cleanup.html`) |
| S21 | [MDN — WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) | Full text retrieved (page last modified 2026-10-31) |
| S22 | [three.js example — webgl_postprocessing_fxaa](https://threejs.org/examples/webgl_postprocessing_fxaa.html) + `FXAAPass.js`, `OutputPass.js` sources | Full sources retrieved via raw GitHub |
| S23 | [three.js example — webgl_postprocessing_unreal_bloom_selective](https://threejs.org/examples/webgl_postprocessing_unreal_bloom_selective.html) | Full example source retrieved via raw GitHub |
| S24 | [three.js example — webgl_shadow_contact](https://threejs.org/examples/webgl_shadow_contact.html) | Full example source retrieved via raw GitHub |
| S25 | three.js core/addon sources: `EffectComposer.js`, `RenderTarget.js`, `WebGLRenderer.js` (mrdoob/three.js `dev`) | Full sources retrieved via raw GitHub |
