# Roads, curves and crossings (bridges and tunnels)

Status: implemented (Dec 2026). Code: `src/render/board/road-curves.js` (`buildRoadNetwork`),
`road-solver.js`, `road-grade.js`, `road-geometry.js`, `road-mesh.js`, `PathBatch.js`; animals follow road
height in `src/render/animals/CadetBatch.js`. Tests: `tests/road-grade.test.js`, `tests/road-following.test.js`.

## Owner requirements
- Animals must walk exactly on the drawn roads (root cause earlier: `ArticulatedCadetBatch` lacked `setRoadCurves`).
- Bigger, more fun curves; later levels with tunnels and bridges.
- Overlapping roads must use a bridge or tunnel, and at a crossing only ONE road is lifted or sunk.
- Tunnels sit against a hill/house with a clear entrance and exit; no road drawn between portals; animals
  reappear only after the real travel time. Bridges only over real water. (Correction round in progress.)

## Design
- One `RoadCurve` per link is the single source of truth (polyline, arc-length table, tangents, height profile, 3 lanes).
- Seeded bold curves: per-level amplitude 0.8–1.3, per-link 0.72–1.28; links < 3.2 stay straight; constraints for bounds, turn radius, fort/road clearance, crossing penalty.
- Grade separation: greedy plan, bridges preferred, ~14% tunnels, min height gap 0.5; deterministic seeds.
- One merged road mesh (true normal offsets), biome road styles, bridge rails/arch, tunnel portals with mound.
- Performance: network p50 ~4.4 ms / p95 ~10.5 ms; mesh p50 ~1.2 ms; same draw calls as before.

## Interaction with level clarity
After the level rework (level-clarity.md) the 200 levels are planar, so road crossings are rare; tests use an
X-crossing fixture to exercise bridges and tunnels.
