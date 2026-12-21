# Island Design Directions — Seven Full Worlds

Part of the [research index](../research.md). Scope: **read-only online design research + original direction** for seven architecturally distinct game islands, supplementing [habitat-design-directions.md](habitat-design-directions.md) (five animal homes) and [biome-variants.md](biome-variants.md) (eight cosmetic biome/weather variants). **No source files or tests are touched.** Companion board: [`../reference/island-design-directions.svg`](../reference/island-design-directions.svg).

Research date: **2026-12-20**. Method: `web_search` discovery plus read-only page retrieval.

Marking: **[opened]** = page text actually retrieved and read · **[opened-partial]** = usable text retrieved behind a login/cookie wall; no images used · **[snippet]** = search-result text only; not evidence for the designs · **[Rec]** = our original design decision. Reference games, artists, and asset packs are **analysis anchors only**: no assets, models, textures, images, layouts, logos, or protected characters are copied, traced, or downloaded.

## 1. Hard constraints and shared direction

### 1.1 Full worlds, not palette skins [Rec]

- A new island passes only if its **terrain silhouette, landmark, navigation shape, prop vocabulary, and weather behavior** all change. A new sky color or prop tint is explicitly insufficient. This goes beyond the existing cosmetic `neon`/`boss` variants in [biome-variants.md](biome-variants.md) and beyond the single-building focus of [habitat-design-directions.md](habitat-design-directions.md).
- **Silhouette swap test:** remove color, textures, and small props. A player must still distinguish all seven islands by their large shapes and route structure at minimum zoom on a 390px-wide screen.
- **One dominant landmark per island.** Background detail may support that landmark but may not create a second competing focal point.

### 1.2 Readability and ownership [Rec]

- Keep a consistent **gameplay layer** on every world: warm-cream paths/platforms `#FFFBF1`, deep-navy ink `#1C2B4A`, and large simple route shapes. World materials stay quieter than forts, cadets, coins, and owner markers.
- Use **at most three background value groups** per island. Interactive details must remain at least ~3px at minimum zoom; interactive props remain ≥64px and the whole island ≥88px, consistent with [child-ux.md](child-ux.md) §1 and the habitat research.
- Repeat the same **three-part owner kit** everywhere: (1) highest safe flag/banner — turquoise star vs coral stripe, so shape as well as color carries ownership; (2) owner-colored entrance/fort trim; (3) exactly one owner-colored prop accent. Never make ownership color-only ([child-ux.md](child-ux.md) §4).
- Keep landmarks and route-critical shapes clear of the HUD/safe-area regions ([child-ux.md](child-ux.md) §6).

### 1.3 Matte material rules [Rec]

- All world surfaces use **roughness 1.0 / metalness 0.0**, with no environment reflections, glossy water, refractive crystals, or realistic lava shaders. This extends the matte rule in [habitat-design-directions.md](habitat-design-directions.md).
- High-tech is **powder-coated toy-tech**, not chrome. Water is opaque matte ribbons. Lava is an opaque emissive inlay below crust banks. Crystals are frosted/opaque with small emissive cores. Holograms are flat emissive cards, not transparent full-screen effects.
- Emissive accents share materials wherever possible. No per-prop dynamic lights, real-time reflections, refraction, fluid simulation, or full-screen heat distortion.

### 1.4 Mobile budgets [Rec]

These are **net world-layer targets after retiring the default scenery they replace**, not permission to stack a new layer on top of everything. Absolute scene ceilings remain those in [visual-direction.md](../visual-direction.md) §8 and [performance.md](performance.md) §4.

| Tier | Net draw calls | Net triangles | Animated weather | Absolute scene draw-call ceiling |
|---|---:|---:|---:|---:|
| High | ≤ +12 | ≤ +6k | ≤ 180 particles, one instanced mesh | ≤ 80 |
| Medium | ≤ +8 | ≤ +3k | ≤ 90 particles, one instanced mesh | ≤ 60 |
| Low | ≤ +2 | ≤ +1k | **0 particles; static painted cue only** | ≤ 40 |

- The low-tier +2 is deliberate: the current base can already reach 38 calls, so low-tier worlds must merge/replace existing scenery rather than add a full new layer.
- At minimum zoom, collapse decorative layers into one merged/LOD mesh while preserving the landmark, gameplay platforms, routes, and owner kit.
- Batching and instancing follow the opened Unity guidance below; applying those engine-neutral principles to three.js is our recommendation, consistent with [performance.md](performance.md) §4–5.

### 1.5 Deterministic weather contract [Rec]

Follow the existing deterministic pattern documented in [biome-variants.md](biome-variants.md) §2 and the fixed-timestep guidance in [performance.md](performance.md) §2:

1. Seed from `level.id` (plus an explicit variant seed if needed); never use `Math.random()` or wall-clock time for layout or weather.
2. Advance weather on the fixed logic step; render time may interpolate only. A replay with the same seed and logic tick must produce identical positions and states.
3. Preallocate position/seed `Float32Array`s and one `InstancedMesh` per world weather system. Sample into the same buffers every frame with a cached dummy object; no per-frame allocation or particle spawning.
4. Weather is cosmetic only: it never changes movement, combat, capture, AI, or level outcomes.
5. Under `prefers-reduced-motion` and the in-game toggle, remove precipitation and zero drift/sway/twinkle; leave a static painted cue where needed ([child-ux.md](child-ux.md) §7).

### 1.6 General sources actually opened

- **[opened] [VSQUAD — Eduard Kolokolov on stylized environment art for mobile](https://vsquad.art/blog/articles/eduard-kolokolov-stylized-environment-art/):** mobile scenes may be seen for only a few seconds, making composition, color hierarchy, silhouette clarity, and focal points especially important; the interview also recommends simplifying shapes and controlling detail density.
- **[opened] [80.lv — Day & Night in Stylized Scenes](https://80.lv/articles/day-night-in-stylized-scenes):** clear silhouettes help objects read at a glance; excessive detail creates noise; exaggerated focal proportions can help stylization; a small number of firefly particles added coziness; night lighting still had to keep everything visible.
- **[opened] [Unity — Art optimization tips for mobile game developers, part 2](https://unity.com/how-to/mobile-game-optimization-tips-part-2):** batching reduces state changes/CPU rendering cost; GPU instancing batches identical objects; the article warns against too many dynamic lights and transparent overdraw, recommends disabling shadows where possible/fake blurred shadows, and keeping shaders simple. These are Unity-specific statements; our three.js budgets above are **[Rec]**.

---

## 2. Forest — “Rootstack Reach”

### References read

- **[opened] [A Short Hike — official site](https://ashorthike.com/):** a peaceful mountainside exploration game with marked trails, backcountry exploration, and a summit goal. Used only as a readable nature-exploration reference.
- **[opened] [Sketchbooks.org — Forest Floor to Canopy](https://sketchbooks.org/forest-floor-to-canopy/):** describes roots/mycelium, trunks and understory as climbing paths/shelters, and canopy sunlight/movement/open space. Its art prompts suggest a cross-section, darker base becoming lighter toward the canopy, and repeated leaf/bark motifs.
- **[opened] [Lake Wilderness Arboretum — From Forest Floor to Canopy](https://www.lakewildernessarboretum.org/gardens/woodland-garden-2/from-forest-floor-to-canopy-the-layers-of-the-forest/):** lists rhizosphere, forest floor (decaying leaves/twigs/fallen trees/moss), herb, shrub, understory (small trees/shelter/dim calm), and canopy (crowns exposed to sun/wind).
- **[opened] [Wikipedia — Stratification (vegetation)](https://en.wikipedia.org/wiki/Stratification_(vegetation)):** distinguishes forest-floor/root/moss, herb, shrub, understory, and canopy layers.

### Original shape principles [Rec]

- **Silhouette / landmark:** a three-stack “root–trunk–crown” island: broad buttressed base, narrow central trunk, three large canopy blobs. No other world uses this tall vertical stack.
- **Vertical layers:** make four readable bands — **root flare → forest floor → understory branches → canopy**. Put gameplay on the floor and one wide mid-branch terrace; the upper canopy is decorative and never hides a fort or route.
- **Roots:** 4–6 thick, rounded buttress arcs half-embedded in the island rim, plus two root bridges over a shallow gully. Avoid thin realistic root networks; roots must read as chunky toy tubes and never z-fight with the ground.
- **Canopy:** three overlapping matte leaf blobs with deliberate sky gaps, lighter on top and darker underneath. Use one instanced leaf-blob mesh; repeat a simple leaf motif rather than adding individual leaf cards.
- **Forest floor:** a flat cream play disc edged with moss, two fern clusters, and three mushroom caps. Fallen-log and leaf-litter shapes stay at the rim so the central route remains unobstructed.
- **Understory:** two short side branches with rounded shrub platforms form alternate routes; their silhouettes stay below the main canopy so the vertical hierarchy remains legible.
- **Owner kit / mobile:** star/stripe flag on the highest canopy blob, owner trim on the floor entrance, one owner-colored hanging lantern. At minimum zoom, trunk + root flare + three-blob crown must remain recognizable.
- **Deterministic weather:** seeded leaf drift **48/24/0** (High/Medium/Low). A rain state reuses the same mesh and buffer with different color/speed; it does not allocate a second system. Reduced motion freezes leaves or removes precipitation.
- **Budget / LOD:** target **+10/+7/+2 net calls** and **+5k/+2.5k/+1k triangles** (High/Medium/Low), including one weather mesh. Minimum zoom merges roots, floor props, and canopy into the landmark LOD.
- **Do not copy:** no A Short Hike terrain/layout, no Sketchbooks artwork, no downloaded tree models or leaf textures.

---

## 3. Desert — “Dune Step Mesa”

### References read

- **[opened] [Alto’s Odyssey — press kit](https://altosodyssey.com/press/):** describes procedural terrain, dynamic lighting/weather, windswept dunes, canyons, temple cities, sandstorms, shooting stars, hot-air balloons, and towering rock walls.
- **[opened] [Journey — official site](https://thatgamecompany.com/journey/):** describes miles of sprawling desert, a looming mountaintop goal, ruins, and sands. Used only for the “distant landmark gives direction” principle.
- **[opened] [NPS — White Sands Nature & Science](https://www.nps.gov/whsa/learn/nature/index.htm):** describes shimmering white dunes that shift and settle, the gypsum dunefield, and plants stabilizing dune edges.
- **[opened] [NPS — Cacti and Desert Succulents](https://www.nps.gov/whsa/learn/nature/cacti.htm):** cacti have spines instead of leaves, photosynthesize with green stems, store water in fleshy pads/stems, and can have bright flowers; the page notes they occur in brushy areas rather than shifting dune fields.
- **[opened] [NPS — Mojave Nature & Science](https://www.nps.gov/moja/learn/nature/index.htm):** lists mountain ranges, dry river beds, great mesas, towering sand dunes, cinder cones, domes, and lava flows, plus cactus gardens and Joshua trees.
- **[opened] [Wikipedia — Dune](https://en.wikipedia.org/wiki/Dune):** dunes are wind/water-driven sand mounds/ridges/hills, commonly with a longer stoss side and shorter slip face; dunes also occur along coasts.
- **[opened] [Wikipedia — Mesa](https://en.wikipedia.org/wiki/Mesa):** a mesa is an isolated flat-topped elevation bounded by steep escarpments, with a resistant caprock protecting the summit.

### Original shape principles [Rec]

- **Silhouette / landmark:** one wide flat-topped mesa rising behind two asymmetric dunes; a single distant “step mesa” is the navigation goal. The playable foreground stays low and open.
- **Dunes:** use two smooth asymmetric ridges — long gentle windward slope, short curved lee slope — with a broad trough between them. Dunes frame the board; they do not cover routes or touch targets.
- **Mesas:** one large flat caprock terrace plus one smaller eroded butte. Give the cap a thick rounded lip and 2–3 broad strata bands, not noisy rock detail. The main mesa top is a valid flat gameplay terrace.
- **Cacti:** three chunky column cacti with two rounded arms, blunt spine dots, and one sunflower/lavender flower each. Place them on stable brush patches at the island edge, not on shifting dune crests; avoid coral flowers so enemy ownership stays unambiguous.
- **Heat / sand:** heat is conveyed by **two or three opaque sand-colored mirage arcs** above the distant mesa, not by refraction. Sand ripples are broad merged curves; wind streaks are instanced short capsules.
- **Owner kit / mobile:** flag on the main mesa cap, owner trim on the foreground fort entrance, one owner-colored trail marker. Dune + mesa + cactus must read as a single silhouette at minimum zoom.
- **Deterministic weather:** seeded sand streaks **64/32/0**. A sandstorm state changes streak count/speed and fog color on a logic step; it reuses the same buffers. High tier may bob the mirage arcs with a seeded sine; Medium/Low keep them static. Reduced motion removes streaks and freezes the arcs; no full-screen heat shader on any tier.
- **Budget / LOD:** target **+8/+6/+2 net calls** and **+4k/+2k/+0.8k triangles**. Minimum zoom keeps mesa cap, two dune ridges, and one cactus cluster; strata and ripples disappear first.
- **Do not copy:** no Journey/Alto layouts, characters, balloons, temple designs, or downloaded desert assets.

---

## 4. High-tech — “Circuit Stack”

### References read

- **[opened] [ustwo — Monument Valley](https://www.ustwo.com/games/monument-valley):** describes surreal architecture, impossible geometry, optical illusions, architecture as the central character, and a complete game designed for mobile.
- **[opened] [Townscaper — official site](https://www.townscapergame.com/):** colored blocks placed block-by-block become houses, arches, stairways, bridges, and backyards; the site describes curvy island towns, sky cities on stilts, and “more of a toy than a game.”
- **[opened] [Mini Metro — official site](https://dinopoloclub.com/games/mini-metro/):** players draw subway lines between stations and redraw them as new stations open; used only for network/route readability.
- **[opened] [80.lv — Working on Modular Sci-Fi Environments](https://80.lv/articles/working-on-modular-sci-fi-environments-in-blender-and-ue4):** the artist planned modular-block count and overall scene shape before modeling, used a cross shape for a small modular environment, and used one blue point light for a central hologram. The article also warns that an overly strong grading LUT can make an image unreadable.
- **[opened] [80.lv — Sci-Fi Environment Production by Fredrik Maribo](https://80.lv/articles/sci-fi-environment-production-by-fredrik-maribo):** blockout work concentrated on primary shapes and composition; reference categories included cables/hoses, terminals, panels, pipes, and fusion reactors. Its semi-realistic style is **not** our style target.
- **[opened-partial] [ArtStation — Astro Bot Environment/Level Art & World Building, Andrew Lund III](https://www.artstation.com/artwork/elODR3):** retrieved article text describes breaking level blockouts into environment art/props/modular kits, connecting square/rectangular/quarter-round kit platforms, and reusing a sci-fi kit in ice/snow and fire/lava sections. Sign-in shells were present; **no images or assets were used**.

### Original shape principles [Rec]

- **Silhouette / landmark:** a stepped cross-shaped stack of three thick platforms with one offset tower — a readable “circuit tree,” not a realistic city.
- **Modular geometry:** build from three original rounded module families — square pad, rectangular bridge, quarter-round corner. Every module shares the same connection notch and navy rim so routes read before surface detail. Do not reproduce the referenced games’ kits or exact block counts.
- **Energy conduits:** thick rounded inlays running along platform edges between large circular nodes; pulses travel node-to-node on a fixed logic phase. Conduits are lavender/sunflower by default and become owner-colored only on owned nodes. Use one shared emissive material, not a light per conduit.
- **Holograms:** one flat, opaque emissive “map card” above a chunky projector, showing a huge icon (star, fort, or arrow), never small text. It has a solid navy backing so it reads on small screens. Reduced motion makes it static; there is no flicker.
- **Skyline:** three low-contrast stepped towers behind the playable stack, with rounded caps and large vertical gaps. The skyline frames the landmark but stays out of HUD safe areas and never resembles a real copyrighted building.
- **Matte / mobile:** powder-coated cream/lavender/navy modules, no chrome or environment map. Owner kit = flag on the highest pad, owner trim on the entrance lift, one owner-colored conduit node. **Zero additional dynamic lights for holograms/conduits**; the opened 80.lv article’s single hologram light is not our performance budget.
- **Deterministic weather:** seeded rising data motes **32/14/0** following fixed conduit paths. A “surge” state advances a shared emissive phase on the logic step; hologram content changes only on game-state changes. Reduced motion removes motes and freezes pulse/hologram motion.
- **Budget / LOD:** target **+12/+8/+2 net calls** and **+6k/+3k/+1k triangles**. Minimum zoom keeps the three pads, cross routes, tower, and one hologram icon; skyline and small nodes collapse first.
- **Do not copy:** no Monument Valley monuments, Townscaper houses, Mini Metro maps, Astro Bot kits, or 80.lv/ArtStation models, materials, images, or layouts.

---

## 5. Coast — “Crescent Tide”

### References read

- **[opened] [ABZÛ — official site](https://abzugame.com/):** describes a lush hidden ocean world, ancient secrets, majestic creatures, and fluid swimming. Used only as a serene ocean-exploration reference.
- **[opened] [Islanders — Steam page](https://store.steampowered.com/app/1046030/ISLANDERS/):** describes minimalist city building on colorful, procedurally generated islands, with placement rewarded by what surrounds a building.
- **[opened] [80.lv — A Low-Cost Solution for Stylized Oceans in Games](https://80.lv/articles/a-low-cost-solution-for-stylized-oceans-in-games):** describes a simple stylized ocean shader with lapping waves and notes a similar shader was used in *Alba: A Wildlife Adventure*. We do **not** copy that shader; our matte/performance choice is opaque geometry.
- **[opened] [Townscaper — official site](https://www.townscapergame.com/):** island towns, canal networks, bridges, and sky cities provide a high-level modular island-composition reference.

### Original shape principles [Rec]

- **Silhouette / landmark:** a crescent-shaped sand rim around a central green play disc, with one chunky lighthouse/dock tower on the outer arc. The crescent opening forms the main approach route.
- **Beach / tide pools:** two broad sand terraces and three round tidal pools cut into the rim; pools are opaque matte blue discs with cream rims, not transparent water.
- **Waves:** two or three thick cream/blue wave ribbons follow the crescent at fixed offsets. Their motion is a deterministic vertex translation, not a reflective/refractive water shader.
- **Dock / navigation:** one wide plank dock with large rounded piles and a single route branching to two small docks. Boats, if present, are simple matte toy hulls outside the play disc.
- **Owner kit / mobile:** flag on the lighthouse, owner trim on the main dock gate, one owner-colored buoy. At minimum zoom the crescent + tower + dock must remain distinct from every other island.
- **Deterministic weather:** seeded spray **48/24/0** plus two opaque tide ribbons. A three-state tide table (low/mid/high) is selected by level seed and logic tick; ribbon positions interpolate without allocation. Reduced motion freezes ribbons and removes spray.
- **Budget / LOD:** target **+10/+7/+2 net calls** and **+5k/+2.5k/+1k triangles**. Minimum zoom merges pools, dock piles, and wave ribbons; spray is already absent on Low.
- **Do not copy:** no ABZÛ creatures/ruins, Islanders maps/buildings, Alba shaders/assets, or Townscaper layouts.

---

## 6. Crystal — “Echo Geode”

### References read

- **[opened-partial] [Hollow Knight Wiki — Crystal Peak](https://hollowknight.wiki/w/Crystal_Peak):** retrieved article text describes a huge glittering mountain, extensive mine tunnels, crystals lining cavern tops/bottoms, and crystals that gleam/glow. Cookie text was present; no images, bosses, characters, or layouts are used.
- **[opened] [80.lv — Add Crystal Cave Dungeon to Your Stylized Unreal Engine Scenes](https://80.lv/articles/add-crystal-cave-dungeon-to-your-stylized-unreal-engine-environments):** describes modular cave/rock/crystal pieces, glowing mushrooms/bioluminescent flora, adjustable emissive/roughness, clean topology, and optimized LOD transitions. The commercial pack and its large textures are **not** used.
- **[opened] [80.lv — Stylized Cave: Sculpting Rocks and Setting Up a Master Material](https://80.lv/articles/stylized-cave-sculpting-rocks-and-setting-up-a-master-material-in-ue4):** the artist began with the landscape shape/composition and used a master material to control overall scene color. Only those high-level process principles are taken.

### Original shape principles [Rec]

- **Silhouette / landmark:** an open geode bowl with three large blunt crystal clusters rising from the rim and one central “echo arch” framing the play disc. It is an open toy cave, not a dark maze.
- **Crystal clusters:** rounded hexagonal prisms with beveled, blunt tips in three heights; no needle fields. Use one instanced crystal mesh with per-instance color/scale. Gameplay routes stay on broad stone terraces between clusters.
- **Cavern / tunnels:** two short, wide arch tunnels through the rim provide alternate routes; interiors are navy but entrances have thick cream rims so they read as safe openings, not threats.
- **Glow / materials:** frosted opaque lavender/blue crystals with a small shared emissive core; glowing mushrooms are three cap-and-stem instances. **No transmission, refraction, environment reflections, or per-crystal lights.**
- **Owner kit / mobile:** flag on the central echo arch, owner trim on the main tunnel entrance, one owner-colored crystal core. The geode bowl + three clusters + arch must read at minimum zoom.
- **Deterministic weather:** seeded shimmer motes **24/12/0** and a shared emissive pulse with fixed phase. Reduced motion removes motes and holds emissive intensity constant; there is no twinkling geometry or refractive effect.
- **Budget / LOD:** target **+11/+7/+2 net calls** and **+5.5k/+2.5k/+1k triangles**. Minimum zoom keeps the bowl, three clusters, and arch; mushrooms, small crystals, and tunnel interior detail collapse first.
- **Do not copy:** no Hollow Knight areas/characters/bosses, no Crystal Cave Dungeon meshes/textures, no 80.lv scene compositions or materials.

---

## 7. Volcano — “Basalt Kettle”

### References read

- **[opened] [Wikipedia — Cinder cone](https://en.wikipedia.org/wiki/Cinder_cone):** a steep conical landform of loose volcanic fragments around a vent, often with a nearly circular base, slopes around 30–40°, and a bowl-shaped summit crater.
- **[opened] [Wikipedia — Columnar jointing](https://en.wikipedia.org/wiki/Columnar_jointing):** cooling and contraction can form polygonal prism columns, commonly with six sides and varying diameter/height.
- **[opened] [Wikipedia — Lava](https://en.wikipedia.org/wiki/Lava):** a lava flow can develop a solid crust that insulates hotter material below. We take only the crust-over-channel shape idea, not a thermal simulation.
- **[opened] [NPS — Mojave Nature & Science](https://www.nps.gov/moja/learn/nature/index.htm):** lists cinder cones and lava flows among the preserve’s geological features.
- **[opened-partial] [ArtStation — Astro Bot Environment/Level Art](https://www.artstation.com/artwork/elODR3):** retrieved text notes a reusable sci-fi kit used in fire/lava sections; no images or level layouts are used.

### Original shape principles [Rec]

- **Silhouette / landmark:** a broad rounded cinder-cone “kettle” with a bowl crater at the back and a safe flat basalt terrace in front. The cone is softened and toy-like rather than a realistic disaster scene.
- **Basalt columns:** 6–12 blunt hexagonal columns form one clustered edge and two safe stepping terraces; columns are instanced and never become narrow precision-platforming routes for a 7-year-old.
- **Lava channel:** one thick sunflower/orange emissive ribbon sits **below** the playable surface, bordered by wide dark crust banks. Solid crust islands visually float above the channel; there is no fluid simulation, spray, or full-screen heat effect.
- **Crater / smoke:** the crater contains a matte dark bowl and three to six rounded smoke puffs. Smoke and embers share one weather atlas mesh so the system stays within one draw call.
- **Owner kit / mobile:** flag on the safe front terrace (not inside the crater), owner trim on the terrace entrance, one owner-colored cooling vent. Cone + crater + basalt cluster + lava ribbon must read at minimum zoom.
- **Deterministic weather:** seeded embers/smoke **64/32/0** on fixed looping paths; an “ash veil” state changes shared color/count on a logic step. Reduced motion removes embers, freezes smoke, and holds lava emissive constant.
- **Budget / LOD:** target **+12/+8/+2 net calls** and **+6k/+3k/+1k triangles**. Minimum zoom keeps cone, crater, terrace, and lava ribbon; individual columns and smoke detail collapse first.
- **Do not copy:** no real eruption footage as an asset, no Astro Bot level/kit, no copied volcano layout, and no harsh destruction imagery ([visual-direction.md](../visual-direction.md) §9).

---

## 8. Night — “Firefly Constellation”

### References read

- **[opened] [Sky: Children of the Light — official site](https://www.thatskygame.com/):** describes a peaceful, beautifully animated kingdom across seven realms on mobile and other platforms. Used only for celestial realm readability and gentle tone.
- **[opened] [Wikipedia — Firefly](https://en.wikipedia.org/wiki/Firefly):** fireflies are light-emitting beetles whose conspicuous light occurs mainly around twilight; many live in marshes or wet, wooded areas.
- **[opened] [Wikipedia — Bioluminescence](https://en.wikipedia.org/wiki/Bioluminescence):** bioluminescence is light produced by an organism through a chemical reaction and occurs in organisms including fireflies, some fungi, and marine organisms.
- **[opened] [80.lv — Growing Fairy Forests in UE4](https://80.lv/articles/growing-fairy-forests-in-ue4):** the artist describes a quiet/mysterious night, soft moonlight and shadows, and how a few moving glowing firefly particles changed the atmosphere.
- **[opened] [80.lv — Day & Night in Stylized Scenes](https://80.lv/articles/day-night-in-stylized-scenes):** clear silhouettes, restrained detail, exaggerated focal shapes, small firefly-particle accents, and enough night light to keep everything visible.

### Original shape principles [Rec]

- **Silhouette / landmark:** a crescent-moon-shaped island with a three-node constellation arch above it and two low firefly meadow terraces. Night is a **new route/silhouette system**, not a dark recolor of Forest.
- **Constellation arch:** three large star nodes connected by thick navy/lavender lines form a walkable-looking but decorative arch; only the central node carries the owner flag. Lines are geometry/inlays, not a postprocess effect.
- **Paths / gameplay:** moonlit cream paths and platforms retain strong navy outlines. Forts, cadets, coins, and owner markers never use dark-on-dark materials; the HUD remains unchanged.
- **Fireflies / fungi:** small sunflower/lavender emissive dots drift over two meadow terraces; three matte glowing mushroom caps provide static landmarks. No real-time light per firefly.
- **Owner kit / mobile:** flag on the central constellation node, owner trim on the meadow entrance, one owner-colored lantern. Crescent + arch + two terraces must read at minimum zoom and in colorblind simulation.
- **Deterministic weather:** seeded fireflies **32/14/0** with fixed blink phases and loop paths. A cloud-veil state changes only shared fog/opacity on a logic step; there is no real-time clock-driven day/night cycle. Reduced motion removes drift/blink and leaves static stars or hides fireflies.
- **Budget / LOD:** target **+9/+6/+2 net calls** and **+4.5k/+2k/+0.8k triangles**. Minimum zoom keeps crescent, arch, and terraces; constellation minor stars and fungi collapse first.
- **Do not copy:** no Sky realms/characters/constellations, no 80.lv scene composition, no firefly photographs/textures, and no frightening night imagery.

---

## 9. Attempted pages and snippet-only leads — not used as opened evidence

| URL | Access result | Treatment |
|---|---|---|
| https://tinykin.com/ | Network failure during retrieval | **[snippet]** discovery lead only; not used for Forest facts |
| https://islandersgame.com/ | Network failure during retrieval | **[snippet]**; the opened Steam page above is used instead |
| https://www.monumentvalleygame.com/ | Returned only a JavaScript “Loading…” shell | **[snippet]**; the opened ustwo page above is used instead |
| https://www.playstation.com/en-us/games/astro-bot/ | Access Denied | **[snippet]** search results mentioned a lava-tower level, but this is not used as an opened fact or design basis |
| https://pubs.usgs.gov/gip/volc/types.html | Search snippets available; article body not retrieved | **[snippet]**; opened Wikipedia/NPS pages are used instead |
| https://volcanoes.usgs.gov/vsc/glossary/cinder_cone.html | Search snippets available; article body not retrieved | **[snippet]**; opened Wikipedia/NPS pages are used instead |

**Honesty note:** search-result summaries can be incomplete or inaccurate. Only the opened/opened-partial passages quoted or paraphrased above inform the source signals. Every layout, palette extension, budget, weather rule, and SVG shape below is original **[Rec]** work.

## 10. What we explicitly do not take

- No ripped/downloaded models, textures, images, shaders, audio, fonts, or asset-pack contents; all runtime geometry/textures must remain procedural or in-repo under the zero-network rule ([pwa.md](pwa.md) §3).
- No replicas of reference-game levels, maps, buildings, characters, creatures, logos, UI, or exact modular kits.
- No tracing or sampling of ArtStation/80.lv/Sketchbooks images. Those pages informed high-level process and shape language only.
- No realistic weapons, gore, eruption destruction, frightening cave imagery, or dark-on-dark gameplay ([visual-direction.md](../visual-direction.md) §9).
- No new runtime biome IDs or integration changes are proposed here; working titles are design labels only. Implementation and any data-module changes belong to their owning tasks.

## 11. Verification checklist

### Design and child readability

- [ ] Grayscale/no-prop silhouette swap test at 390px and minimum zoom: all seven worlds remain distinguishable.
- [ ] Playtest with real 7-year-olds: each world and its main route are understood within 5 seconds, without reading.
- [ ] Owner kit is visible in turquoise and coral at minimum zoom; shape + icon redundancy survives colorblind simulation ([child-ux.md](child-ux.md) §4).
- [ ] Whole island ≥88px, interactive props ≥64px, route-critical detail ≥~3px, and landmarks avoid HUD/safe areas.

### Material and performance

- [ ] Every world material passes roughness 1.0 / metalness 0.0; no environment reflections, refraction, fluid simulation, or per-prop dynamic lights.
- [ ] `renderer.info` stays within absolute ≤80/60/40 draw calls and the net world-layer budgets in §1.4; memory counters return to baseline after level and tier changes ([performance.md](performance.md) §4, §6).
- [ ] Minimum-zoom LOD preserves landmark, routes, gameplay platforms, and owner kit while merging decorative detail.
- [ ] Real mid-tier Android and iPhone SE-class devices hold the frame budget without thermal downgrade oscillation ([performance.md](performance.md) §3, §8).

### Deterministic weather and originality

- [ ] Same level seed + same logic tick produces identical weather positions/state on replay; source scan finds no `Math.random()` or wall-clock reads in weather layout/update.
- [ ] One preallocated weather mesh per world, no per-frame allocations/spawning, and counts within tier caps.
- [ ] Reduced motion removes precipitation and freezes drift/sway/twinkle while preserving static readability cues ([child-ux.md](child-ux.md) §7).
- [ ] Weather remains cosmetic and cannot alter game rules or AI.
- [ ] Zero new network requests; manual asset review confirms no downloaded/traced third-party assets ([pwa.md](pwa.md) §4).

## 12. Research-file verification actually run

- [x] `island-design-directions.svg` parses as well-formed XML (`viewBox="0 0 1840 1120"`, 433 elements).
- [x] All eight cards (seven worlds + shared rules) occur exactly once; the SVG contains no `<image>`, `<script>`, external `href`, `@import`, or `url(http…)` reference.
- [x] The board was rendered in Chromium with `agent-browser` at 1840×1120 and visually inspected through four preview iterations; label contrast, unintended filled leader paths, and subtitle/budget collisions found in previews were corrected.
- [x] Exact source URLs and **[opened] / [opened-partial] / [snippet]** access markers are inline per world; blocked and search-only leads are separated in §9.
- [ ] Game implementation, device playtests, and the game test suite remain unrun: this task produced documentation and original reference art only, and did not edit game source or tests.
