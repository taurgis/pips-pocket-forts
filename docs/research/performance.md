# Performance — Mobile WebGL Rendering

Part of the [research index](../research.md). Marking: **[S#]** = sourced fact · **[Rec]** = our recommendation.

## 1. Frame budgeting

**Sourced facts**

- Animations should maintain **60fps**; less results in noticeable stutter. Avoid animating properties that trigger **layout or paint** — those force main-thread work that dwarfs the animation's own cost. [S7]
- The main thread processes **one task at a time**; any task **> 50ms is a "long task"** and blocks interactions — the UI feels unresponsive or broken. JavaScript runs **run-to-completion**: a task runs until finished. [S8]
- Breaking work into smaller tasks lets the browser run higher-priority work — including user input — sooner; interaction latency is measured as **INP** (Interaction to Next Paint). [S8]
- You can **yield to the main thread**: `setTimeout` defers to a separate task (but goes to the *end* of the queue and is clamped after ~5 nested calls); **`scheduler.yield()`** returns a promise whose continuation is *prioritized*, with a feature-detect + `setTimeout` fallback pattern recommended for cross-browser support. [S8]
- The three.js manual's Tips section includes an official **"Rendering On Demand"** article — i.e. rendering only when something changes is an established three.js technique. (Article body not retrievable; see registry note.) [S4]

**Recommendations [Rec]**

- Budget per 16.6ms frame: **≤ 6–8ms JS update + scene-graph work**, remainder for render; measure with `performance.now()` deltas and a dev overlay.
- **Render on demand** where possible: our board is turn-based and mostly static between interactions — render continuously only during animations (cadet marches, coin pops, camera drags); otherwise render one frame on state change. Large battery/thermal win on phones.
- Level construction (geometry merge, instanced-mesh rebuilds) is heavy: build **incrementally across frames** or behind a "Pip is setting up the table…" moment, yielding with `scheduler.yield()` (fallback `setTimeout`) between chunks so the UI never blocks > 50ms. [S8]
- Never run game logic inside long loops on the main thread during input handling; defer non-critical work (save-to-IndexedDB, audio decode) until after the visual response.

## 2. Fixed timesteps

**Sourced facts**

- A **fixed delta time** (e.g. 1/60s) is ideal *if* it matches the display refresh rate and the update takes less than one frame — otherwise the simulation runs faster/slower than intended. [S15]
- **Variable delta time is unsafe**: simulation behavior depends on the dt passed in — spring simulations can explode, fast objects tunnel through walls. It is unrealistic to expect a simulation to handle *any* dt. [S15]
- A **semi-fixed timestep** (subdivide frame time into steps of at most dt) upper-bounds dt but can cause the **"spiral of death"** when the simulation can't keep up with the steps requested; the fix is **headroom** (simulate X seconds in significantly less than X seconds of real time) or **clamping** frame time. [S15]

**Recommendations [Rec]**

- Our game is turn-based with short real-time flourishes (marching cadets, coin arcs): run **logic at a fixed 60Hz step with an accumulator**, clamp frame time (e.g. max 100ms) and cap catch-up steps per frame (e.g. 5) to prevent the spiral of death. [S15]
- Render-side motion (cadet bobbing, flag flutter) uses render time with interpolation between logic steps; gameplay outcomes (moves, battles) are computed in discrete logic steps only — never from variable frame dt.
- Pause the accumulator when the tab is hidden; on resume, clamp the first frame time so nothing "fast-forwards".

## 3. Adaptive DPR & responsive HD-DPI

**Sourced facts**

- A canvas has two sizes: CSS display size and drawing-buffer size. **CSS should own display size**; read `canvas.clientWidth/clientHeight` and call `renderer.setSize(w, h, false)` **only when the size changed** (`false` = don't let three.js override CSS); update `camera.aspect` + `updateProjectionMatrix()` only on resize. [S1]
- Flagship phones reach **devicePixelRatio 3 = 9× the pixels** of 1×, while mobile GPUs are less powerful than desktop — full-DPR rendering commonly tanks mobile framerates. [S1]
- The manual **strongly recommends against `renderer.setPixelRatio(devicePixelRatio)`**; multiplying client size by the pixel ratio manually is "objectively better" because the drawing-buffer size is then always exactly what you asked (post-processing, `gl_FragCoord`, screenshots, GPU picking). [S1]
- Fractional OS scaling (e.g. 150%) can break the `size × DPR` assumption → excessive GPU load/power; mitigation: **cap total pixel count** with `renderScale = sqrt(maxPixelCount / pixelCount)`. [S1]
- `antialias` and `powerPreference` are **context-creation options** — decided once at boot. [S2]

**Recommendations [Rec]**

- Manual DPR math in a `resizeRendererToDisplaySize()`-style function; **no `setPixelRatio`**. [S1]
- **Adaptive DPR tiers**: cap pixel ratio at 2.0 (High) / 1.5 (Medium) / 1.0 (Low), plus an absolute drawing-buffer cap (~2.5MP on phones) using the manual's `sqrt` scale-down. [S1]
- Runtime adaptation: rolling 2s average FPS; downgrade tier after 3s < 45fps, upgrade after 10s > 57fps, max one change per 30s (hysteresis prevents oscillation). Tier change = resize buffer + rebuild instanced meshes + explicit disposal (see §6).
- Boot probe (DPR, `hardwareConcurrency`, `deviceMemory` where exposed, WebGL renderer string) picks the initial tier and the `antialias`/`powerPreference: 'high-performance'` context options. [S2]

## 4. Draw-call reduction & instancing

**Sourced facts**

- The official `webgl_instancing_performance` example demonstrates the performance difference between many individual meshes and a single **InstancedMesh** for repeated objects, with an on-screen performance readout. [S3]
- `renderer.info` exposes `render.calls`, `render.triangles`, `memory.geometries`, `memory.textures` — the built-in counters for verifying draw-call reduction and leaks. [S2]
- The three.js manual's Optimization section contains official articles **"Optimizing Lots of Objects"**, **"Optimizing Lots of Objects Animated"**, and **"Using OffscreenCanvas in a Web Worker"** (bodies not retrievable — techniques below are our recommendations informed by these topics). [S4]

**Recommendations [Rec]**

- **InstancedMesh per repeated prop type**: trees, rocks, cadets, coins, fort blocks, road tiles, flags; per-instance color for player-turquoise vs enemy-coral variants of the same prop.
- **Merge static geometry** per island (terrain, roads, walls) once at level load — e.g. `BufferGeometryUtils.mergeGeometries` — so each island's statics cost ~1 draw call per material.
- Draw-call budgets per tier: **≤ 80 / 60 / 40 calls per frame** (High/Medium/Low); dev overlay shows `renderer.info`; CI smoke test asserts budgets and flat memory counters.
- Keep material count low (shared palette materials); avoid per-frame material/geometry creation.

## 5. Object pooling

**Sourced facts**

- None retrieved — the canonical reference (Game Programming Patterns, *Object Pool* [S16]) blocked automated access. Everything in this section is therefore **[Rec]**.

**Recommendations [Rec]**

- **Pool every per-play spawn**: cadets, coins, confetti particles, flag waves. Preallocate at level load; "despawn" = hide + return to pool, never `new`/`dispose` during play.
- Pools sized per quality tier (e.g. cadets 30/20/12); growing a pool mid-play triggers a tier-aware rebuild during a natural pause.
- Pooling pairs with instancing: pooled cadets write matrices into a single InstancedMesh instead of owning meshes.

## 6. Disposal

**Sourced facts**

- `WebGLRenderer` exposes `dispose()` and `forceContextLoss()`; `renderer.info.memory.geometries/textures` reveal whether GPU resources are released. [S2]
- The three.js manual lists dedicated guidance: **"How to dispose of Objects"** (Next Steps) and **"Freeing Resources"** (Solutions) — bodies not retrievable; our policy below is **[Rec]**. [S4]

**Recommendations [Rec]**

- **Explicit disposal policy**: on level teardown, tier change, or restart — traverse the scene, `dispose()` every geometry, material, texture, and render target, remove objects from the graph, clear pools.
- Never rely on GC for GPU resources; textures/geometries live in GPU memory until disposed.
- Test: memory counters must return to baseline after 10 level restarts and after every tier switch; failures block release.

## 7. Transform/opacity UI motion

**Sourced facts**

- Stick to animating **`transform` and `opacity`** — modern browsers optimize these heavily; animating `width`/`height`/layout-triggering properties causes layout + paint on the main thread. [S7]
- CSS/Web Animations of transform/opacity typically run on the **compositor thread**, independent of main-thread jank; any animation triggering paint/layout needs the main thread. [S7]
- **`will-change`** hints the browser ahead of time — use it when an animation may start within ~200ms, and **don't overuse it** (wasted resources). [S7]

**Recommendations [Rec]**

- All HUD/UI motion (pill pops, button press, star fills, panel transitions, number tick-rolls) animates **transform/opacity only** — no `top/left/width/height` animations.
- `will-change: transform` on primary buttons and the drag layer only, removed after interaction.
- Number changes animate via transform-based roll/fade, not layout reflow.

## 8. Real-device testing

**Sourced facts**

- MDN: test across **browsers, operating systems, and devices**; use feature detection and progressive enhancement so core functionality works everywhere. [S6]
- Apple HIG: **preview on multiple devices, size classes, localizations, and text sizes** — test largest and smallest layouts first; even orientation-locked games must resize gracefully. [S10]

**Recommendations [Rec]**

- Device lab: **low/mid-tier Android** (thermal throttling exposes tier logic), **iPhone SE-class small screen** (longest-string locale test), recent iPhone (notch/Dynamic Island safe areas), iPad (landscape rail layout). Simulators are not sufficient for GPU perf or safe areas.
- Remote-debug real devices (Safari Web Inspector, Chrome DevTools); capture FPS, draw calls, and memory counters during 20-minute sessions to catch thermal throttling.
- Test airplane mode + first-load-on-slow-3G (service worker precache behavior), and orientation changes mid-drag.
- Playtest with **real 7-year-olds** on real devices — motor accuracy and reading load can't be simulated.
