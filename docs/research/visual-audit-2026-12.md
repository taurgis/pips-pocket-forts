# Visual audit of all 200 levels (December 2026)

The owner's request: check every level by eye. Nothing should clip, every item should look right, and there should be no glitches.
The scope is the 3D board (`src/render/**`). The settings and grown-ups UI was left alone because it is being redesigned in parallel.

## Method

1. **Screenshots in the browser.** We ran `vite` on port 5225 with `?pip-proof=1` and drove it with agent-browser.
   - The store was unlocked up to level 200 and the goal card was dismissed.
   - All 200 levels were captured at 1280×800, both before and after the fixes.
   - Every 5th level from 5 to 120, plus every level from 121 to 200, was captured at 390×844 and 1024×768. Levels 121–200 cover every bridge link, secret burrow and balloon level.
2. **In-browser HUD/label audit** (`hud-audit.js`) at all 3 sizes for every level. For each fort and each label it checks:
   - Is it off-screen?
   - Does it sit under `#game-hud`, `#game-bottom`, `#camera-controls` or the hourglass button?
   - Do labels overlap each other?
3. **Geometric audit in Node.** A DOM stub lets `BoardScene` build every level in Node, at about 70 ms per level.
   - Each world-space vertex of island dressing is checked against the island's analytic fields: `inset`, `mask.roadDistance`, `mask.fortDistance` and `riverDistance`.
   - This catches props that hang off the coast, float, or stand on a fort, a road or in the creek.
   - The audit is kept as `tests/visual-audit.test.js`.

Screenshots (downscaled JPEGs) are in `docs/screenshots/audit-2026-12/`:
- `before-after-L{002,007,042,141}.jpg`, `volcano-after.jpg`
- `desktop-after-*.jpg`
- `mobile-after-sample.jpg`
- `tablet-after-141-200.jpg`

## Issues found

Severity: **H** = clearly visible glitch, **M** = visible on a closer look, **L** = cosmetic.

| # | Issue | Levels (examples) | Sev | Status |
|---|-------|-------------------|-----|--------|
| 1 | A dark root-bridge plank floats off the coast (the "black plank"). | Forest: 9, 21, 33, 45, 57, 69, 81, 93, 105, 117, 129, **141**, … (up to 2.1 units off) | H | Fixed |
| 2 | Pasture fence posts hang up to 5.4 off the coast. One post stood at the world origin, mid-board, because a matrix index was wrong. | Meadow/sunrise: 2, 14, 26, 38, 50, 62, 74, 110, 146, 170 | H | Fixed |
| 3 | Energy conduits hang off the island (up to 6.6) and cross roads, forts and the creek. | Tech: 6, 18, 30, 42, 54, 78, 90, … | H | Fixed |
| 4 | Frosting drips float in mid-air on the old rectangular board edge (up to 6.4). | Candy: 8, 20, 32, 44, … | H | Fixed |
| 5 | The volcano smoke plume sits over the mid-board vent prop and covers forts. | 19, 31, 43, 55, 163, 175 | H | Fixed (smoke rises from the back-coast crater) |
| 6 | The lava channel is a straight strip that cannot follow the organic coast. Its basalt banks hang over the lip as loose black bars, and it sometimes lies on a road. | Volcano: 7, 31, 43, 55, 79, 103, 115, 127, 151 | H | Fixed (two coast-aligned lava pools in basalt rims) |
| 7 | Focal trees stand in the creek. | 11, 29, 30, 52, 61, 64, 76, 88, 96, 126, 132, 138, 161, 173 (18 levels) | M | Fixed |
| 8 | Tech pylons and volcano pillars stand on forts. | 174, 198 (pylons); 115, 163 (pillars) | M | Fixed |
| 9 | Circuit stack overhangs the coast or lies on a road. | 162, 174 (17 levels affected) | M | Fixed (fitted and scaled) |
| 10 | Crop rows overhang the coast (≤ 1.1) and cross each other, reading as dropped planks. | 2, 14, 26, … (31 levels) | M | Fixed |
| 11 | Tumbleweed rolls off the island through mid-air and through huts. | Desert, e.g. 82 | M | Fixed |
| 12 | Desert antiquity landmark and sand ripples overhang the coast. | 106, 118, 142 | M | Fixed |
| 13 | Skyline towers float with cut-off bottoms. | Tech | M | Fixed (floating-rock base) |
| 14 | The tech grid ground cover crosses the creek. | 42 | L | Fixed |
| 15 | Frozen pond overhangs the coast (≤ 0.7). | Winter | L | Fixed |
| 16 | Rocks look like black holes on dark biomes. | Night/neon/boss rock tints | L | Fixed (very dark tints lifted toward the grass colour) |
| 17 | Fort labels sit under the persistent hourglass ("think") button at 390×844. | 42, 81, 96, 179 | M | Fixed (the button is now a label obstacle) |
| 18 | The goal card covers the top badges for 5 s at level start. | All | L | By design: it is transient and dismissable |
| 19 | The big rootstack tree and the stone arch on 141. | 141 | — | Intended props. The canopy only overhangs in the air. |

Checked with no problems found:
- Forts or badges cut off at any of the 3 sizes: none.
- Label-to-label overlaps: none.
- Roads crossing without a bridge or burrow: none. Every crossing is a bridge feature or a secret-burrow link.
- Rivers and waterfalls: they read correctly. The creek stays clear of dressing after fix 7.
- Stale geometry after switching levels: none.
  - The audit loads all 200 levels into one `BoardScene`, and the per-level mesh count is stable.
  - Captures taken right after a level switch show no leftovers.

## What was fixed (root causes)

- **`biome-geometry.js`** gained shared placement helpers:
  - `dressingClear` and `DRESSING_CLEAR` test one point against the coast, roads, forts and the creek.
  - `clearOffset` finds a clear lateral offset.
  - `fitLandmark` scales and insets a landmark until its footprint disc is clear.

  Pylons, pillars, the desert landmark and the ripples now use these helpers.
- **`biome-features.js`**: the coast features that were still written for the old rectangular board now follow the procedural island.
  - Fence: two coast-following runs. This also fixes the stray post at the origin.
  - Conduits, crop rows, frosting, frozen pond and tumbleweed are now placed on the island.
  - Root bridges: two coast-seated root arches replace the plank.
  - Lava: pools replace the channel.
  - Skyline towers have rock bases.
  - `anchorToIsland` fits footprint landmarks and shrinks strips until they are clear.
- **`BoardScene.js`**:
  - Focal trees respect the creek mask.
  - The grid ground cover skips the creek.
  - Dark rock tints are lifted.
  - Volcano smoke rises from the crater.
  - Scenery meshes are now named, for debugging.
- **`LabelBatch.js`**: elements matching `.pip-think.is-ready` or `[data-label-obstacle]` count as screen-space obstacles in label placement. They are also part of the layout cache key.

**Performance** (sum over all 200 levels, environment only):
- Before: 3785 meshes, 5,256,701 vertices.
- After: 3784 meshes, 5,266,522 vertices (+0.19 %, from the tower rock bases and the root arches).

Draw calls are the same or lower. Every new piece is merged into an existing mesh or an instanced mesh.

## New tests

`tests/visual-audit.test.js` builds every level once in Node (about 14 s) and checks four things:
1. Island dressing never sits more than 0.6 beyond the coast at ground level.
2. Island dressing never stands on a fort (0.95), a road (0.36) or the creek (0.45).
3. Volcano smoke stays within 2.5 of the back-coast crater.
4. No fence post sits at the origin or below the ground.

## What remains

- At 390×844, the volcano smoke at the back of the island can drift near the top-row forts on a few volcano levels (for example 127). It is thin and moving, and it no longer sits mid-board. **L**
- Leader lines move some labels away from their forts on crowded levels. This is by design (see `LabelBatch`).
- A few volcano levels keep only one lava pool, or none, when the coast has no clear spot. That is acceptable: no channel is better than a clipping one.
