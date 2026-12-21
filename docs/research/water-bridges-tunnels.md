# Rivers, waterfalls, real bridges, tunnel hills and balloon forts

Status: implemented (Dec 2026). Code: `src/render/biomes/river.js` (seeded creek planner), `water-mesh.js`,
`island-shape.js` (creek-aware terrain), `src/render/board/road-grade.js` / `road-mesh.js` (water bridges,
hidden tunnel spans), `src/render/animals/CadetBatch.js` (tunnel hiding by distance),
`src/render/board/BalloonFort.js`. Tests: `tests/river.test.js`, `tests/road-grade.test.js`.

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

## Open points
- The tunnel hill reads as a green tube; portals are small (next improvement: natural rocky hill with trees,
  dark arched mouths, optional dust trail).
- Forced-river success ~75–90% per chapter; river never gets a tunnel underneath.
