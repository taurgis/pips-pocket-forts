# Air routes: balloon treehouses and hot-air balloon flights

Status: implemented (Dec 2026). Code: `src/render/animals/balloon-flight.js` (pure flight maths),
`src/render/animals/BalloonFlightBatch.js` (renderer), `src/levels/master-levels.js` (`pickBalloonFort`).
Tests: `tests/balloon-flight.test.js`, `tests/levels-master.test.js`.

## Problem
Animals sent from a balloon fort floated in a loose cluster just above the ground. It did not read as
"flying" and looked like animals walking off the road.

## Research (how games make air transport readable)
Sources found:
- itch.io / Reddit r/RealTimeStrategy discussions: a ground shadow under a flyer helps players judge altitude and landing spot.
- gamedeveloper.com, "How to reduce visual confusion in your game"; Practical Game Design, "Maintaining visual clarity" (keep the ground darker than units); gamedeveloper.com Sable readability article.

From general game-design knowledge (not sourced):
- Air reads as air with four cues: a vehicle that is clearly not a walker, an arcing path with altitude,
  a ground shadow that shrinks/fades with height, and a take-off + landing event (puff).
- A dashed arc during planning shows the route exists without drawing a road.
- Keep air visually different from roads in shape, height and timing; keep trails thin and light.

## Design decisions
- One striped balloon (owner colour) with a basket and animal heads per air group; caps 20/12/8 balloons (high/medium/low).
- Eased arc, apex 2.6–5.4 units growing with distance; gentle sway/bob (off with calm motion).
- Soft ground shadow, 5-particle puffs at take-off and landing, dashed owner-coloured sky trail (not on low).
- Drag preview from a balloon fort: yellow dashed arc instead of the straight ground guide.
- Draw calls: +3 low, +4 medium, +5 high (outline hull on high only).

## Rule: a balloon fort is never a starting fort (owner decision)
A balloon fort is an extra tactical option that must be won first. It is always a **neutral** fort: the
neutral fort fewest road hops from the player, then the lowest garrison. Guarded by a test; all 200 levels
stay winnable (`tools/verify-levels.mjs`).

## Open points
- Shadow contrast on dark biomes; the static treehouse balloon is not visually tied to the flying one.
- Own fort design for balloon treehouses (landing pad / windsock / floating castle) is in progress.
