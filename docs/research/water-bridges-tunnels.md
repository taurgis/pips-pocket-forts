# Rivers, waterfalls, real bridges, tunnel hills and balloon forts

Status: implemented (Dec 2026). Code: `src/render/biomes/river.js` (seeded creek planner), `water-mesh.js`,
`island-shape.js` (creek-aware terrain), `src/render/board/road-grade.js` / `road-mesh.js` (water bridges,
hidden tunnel spans), `src/render/board/tunnel-hill.js` (hill + portal geometry, palette, scatter sites),
`src/render/animals/CadetBatch.js` (tunnel hiding by distance),
`src/render/board/BalloonFort.js`. Tests: `tests/river.test.js`, `tests/road-grade.test.js`, `tests/tunnel-hill.test.js`.

## Owner requirements
- No bridge over an isolated strip of "water that goes nowhere": bridges only over real, continuous water.
- Islands may have waterways; where they cross the island edge, a waterfall, sometimes with a rainbow.
- Every road–water crossing gets a bridge (or tunnel); at any crossing only one of the two is lifted/sunk.
- Tunnels against a hill/house with a clear entrance and exit; no road drawn between portals; animals reappear
  only after the real travel time.
- Balloon forts get their own recognisable design.

## Design
- One seeded creek per island from a spring pond to the coast, `FORT_CLEAR` 2.45 from forts; forced on bridge
  levels, ~46% elsewhere, never on levels 1–3 or volcano. If a forced level cannot get a crossing: no river and no bridge.
- Roads crossing the river get a low `water: true` bridge; the river stays at ground level.
- Water ribbon + pond + waterfall sheet in one merged mesh with scrolling flow; mist + rainbow (35%, not
  night/neon/volcano/crystal) only on medium/high.
- Tunnel portals against a grassy hill, no road between them; animals hidden for the full hidden span.
- Balloon fort: tethered balloon with basket, ropes, mooring posts, windsock; gold when neutral, owner colour when owned.

## Tunnel hill redesign (Dec 2026)
Problem: the hill read as a long smooth green tube with tiny grey gates, sometimes hidden by trees.
- Hill (`tunnel-hill.js`): irregular height field along the span, 2-3 humps (never below the portal-face height
  1.3, so always taller than a walking animal), wavering half-width (1.4 wanted, never below 0.8), lumpy centre line,
  boxy shoulders at the mouths, rounded crown between them. Grass tone patches via `aRoad.z`, steep faces turn to
  rock, base darkened (AO) so it sits in the ground. Boulders at the foot and flanking each mouth, bushes and one tree
  on the tallest hump, all merged into the road buffer (no extra draw call).
- Portal: stone arch (stilted round arch, 0.92 wide, 0.84 tall opening, keystone, lanterns), rocky facade built from the
  end row of the hill, near-black tube with a depth gradient. The arch front stands exactly at the span start, so the road
  ends where the arch begins. Mouths that would face away from / edge-on to the default camera twist (up to 55 degrees)
  toward it over the last metre of the hill (`portalSkew`); animals still walk straight in and are hidden for the full span.
- Scatter: `tunnelSites()` feeds `generateIsland({ sites })`; trees, rocks, ground cover and accents are kept out of a
  widening cone in front of each mouth, the strip between a mouth and the default camera, and the hill footprint.
- Biomes: `hillPalette()` (snow cap on winter, sandstone rock + olive leaves in the desert, dark basalt on volcano,
  pink foliage on candy, ...) -> `uRock/uLeaf/uSnow/uDust` uniforms of the road shader.
- Underground cue (medium/high only): hill grass vertices ripple (vertex shader, `uWobble`, active roads only, off with
  reduced motion). No allocation, no extra geometry.
- Tier detail (`hillDetail`): low 11 columns / 0.2 row step / 1 bush / 3 boulders; medium 13 / 0.15 / 3 / 5; high 15 / 0.12 / 4 / 7.
  Road buffer of level 141: 5667 / 6011 / 6398 vertices (low / medium / high), same draw calls as before.
- Screenshots: `docs/screenshots/tunnels/` (before-* and after-*, desktop 1280x800 and mobile 390x844).

## Open points
- Mouths that face away from the default camera are twisted toward it; if the player rotates the board they can face
  away again (still a visible stone arch from the side).
- Dip tunnels (a road dipping under a crossing road) share the portal but only exist in fixtures, not in the 200 levels.
- The wobble marks "road active", not "an animal is exactly inside the hill".
- Forced-river success ~75-90% per chapter; river never gets a tunnel underneath.
