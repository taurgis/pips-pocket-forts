# Procedural per-level islands

Status: implemented (Dec 2026). Code: `src/render/biomes/island-shape.js` (pure), `island-mesh.js`,
integration in `src/render/board/BoardScene.js` (`buildIsland`, `buildIslandLayer`). Tests:
`tests/island-shape.test.js`, `tests/camera-fit.test.js`.

## Owner decisions
Procedural island shape per level; keep the 200 level graphs; soft-toy style; performance on iPad Air 2 (iOS 15).

## Design
- Seeded coastline (96 points) around the board, clamped to enclose every fort (margin 2.6) and road sample (2.1).
- A play mask keeps height exactly flat (`PLAY_Y` 0.13) in a corridor around forts and roads; hills/beach only outside.
- Satellite islets; Poisson-disc scatter for trees, rocks, ground cover with the existing road/fort clearances.
- 7 terrain styles are parameter sets (hills, beach, cliff, islets, foam, sand colour, scatter mix).
- Camera fit uses the coast outline (+1.4 padding).
- The island gets the baked road polyline downsampled to 17 points (cost scales with point count).

## Performance
Generation median ~12 ms locally (budget 30 ms; checked locally only, CI runners are too noisy).
Triangles (max): low 1176, medium 4268, high 9068; 3 draw calls (shell, foam, accents).

## Open points
Landmark anchors need tuning on odd coasts; volcano island is dark; on-device FPS not measured.
Larger islands for later levels were deferred: normalized coordinates + camera fit would shrink forts on portrait phones (see level-clarity.md).
