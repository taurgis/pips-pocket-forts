# Habitat Design Directions — Five Full Animal Homes

Part of the [research index](../research.md). Scope: replace the current five too-small, same-fort-variation habitats with five **full, architecturally distinct animal homes**. This document is design research + original design direction only — **no source files are touched** (`animal-variants` owns those). Companion board: [`../reference/habitat-design-directions.svg`](../reference/habitat-design-directions.svg).

Marking: **[opened]** = page actually retrieved and read during this research · **[snippet]** = only search-result snippet available (page blocked/walled) · **[Rec]** = our original design decision. Nothing below copies assets, models, textures, or protected character/object design — only high-level architectural principles are borrowed.

## Hard constraints (from visual-direction.md + research/performance.md + research/child-ux.md)

- **Age 7**: silhouette-first readability, huge touch targets, no reading required.
- **Matte materials only**: roughness 1.0, metalness 0.0, no gloss/env reflections; navy ink outlines + soft shadows as in the diorama board.
- **Owner-color readability**: player turquoise `#2EC4B6` / enemy coral `#FF6F61` must read instantly at small size, on every habitat, without recoloring the whole building.
- **Touch/zoom**: whole habitat tappable (≥ 88px at min zoom), entrance separately tappable (≥ 64px), silhouette must survive min zoom on a 390px-wide screen.
- **Budgets**: ≤ ~550 triangles and ≤ 7 draw calls per habitat (static parts merged, props instanced); LOD swap to a ≤ 150-tri silhouette mesh at min zoom.
- **No clipping**: props inside bounds, attachments embedded, no z-fighting, no floating geometry (per-habitat checklist below).
- **Zero network**: all geometry procedural/in-repo — no downloaded models or textures (pwa.md constraint).

## Research log — what was actually opened vs. snippet-only

| # | Source | URL | Access | What we take from it |
|---|--------|-----|--------|----------------------|
| 1 | Woodland Trust — *Squirrel nests* blog | https://www.woodlandtrust.org.uk/blog/2025/09/squirrel-nests/ | **Blocked**: reader hit cookie wall; agent-browser got "Service unavailable" | **[snippet]** drey = rough ball of twigs/leaves/bark in a tree fork, ~football-sized, moss/grass-lined, high in canopy |
| 2 | The Wildlife Trusts — *Red squirrel* | https://www.wildlifetrusts.org/wildlife-explorer/mammals/red-squirrel | **Blocked**: reader HTTP 500; agent-browser hit Cloudflare "Just a moment" | **[snippet]** same drey facts; conifer woodland preference |
| 3 | Wikipedia — *Squirrel* | https://en.wikipedia.org/wiki/Squirrel | **[opened]** (reader) | general nest notes; drey construction detail not in retrieved portion |
| 4 | Wikipedia — *Tree house* | https://en.wikipedia.org/wiki/Tree_house | **[opened]** | tree house = platform/building among trunk or branches **above ground**; **ladders/staircases** to platforms; construction starts from a **rigid platform leaning on branches** |
| 5 | RSPB — *Build a hedgehog house* | https://www.rspb.org.uk/helping-nature/what-you-can-do/activities/build-a-hedgehog-house | **[opened]** | chamber lined with **dry leaves**; **removable roof**; **ventilation pipe**; siting in **shady, quiet** spot with **entrance out of the wind**; **cover exterior** with cuttings/leaves/soil keeping entrance + vent clear; **garden fence openings** for hedgehog highways |
| 6 | Wikipedia — *Thatch* | https://en.wikipedia.org/wiki/Thatch | **[opened]** | roof of **layered dry vegetation** (straw, reed, sedge, rush, heather) that sheds water and insulates — basis for cottage roof shape/material |
| 7 | Wikipedia — *Red fox* | https://en.wikipedia.org/wiki/Red_fox | **[opened]**, but retrieved portion lacked the den section | **[snippet]** earths: **multiple entrances**, main entrance slopes down ~40–45°, side tunnels branch off, 0.5–2.5 m deep, dug in **well-drained soil** |
| 8 | Wikipedia — *Warren (burrow)* | https://en.wikipedia.org/wiki/Warren_(burrow) | **[opened]** | warren = **network of interconnected burrows** dug by rabbits |
| 9 | Wikipedia — *European rabbit* | https://en.wikipedia.org/wiki/European_rabbit | **[opened]** | rabbits spend most time in **warrens**, use **vegetation as cover**, live in social groups; **[snippet]** warrens have **many entrances** (escape routes) with **small spoil mounds** of excavated soil |
| 10 | Barn Owl Trust — *Owl boxes for trees* | https://www.barnowltrust.org.uk/barn-owl-nestbox/owl-boxes-for-trees/ | **[opened]** | ideal tree = **mature thick trunk, high canopy, few/no low branches**, box **≥ 3 m up**, **hole visible from a distance**; "owls are interested in **holes rather than boxes**"; face hole toward **open ground**; **450 mm internal depth** reduces owlet falls; **[snippet]** entrance hole ~100–150 mm |
| 11 | Townscaper — official site | https://www.townscapergame.com/ | **[opened]** | blocks auto-resolve into **houses, arches, stairways, bridges, backyards**; **palette-driven** color; "more a **toy** than a game"; curvy island towns — principle: chunky modular forms + strong color coding |
| 12 | Dorfromantik — official (Toukana Interactive) | https://www.toukana.com/dorfromantik | **[opened]** | peaceful tile-laying **village builder**, colorful biomes, quests — principle: cozy readable building language |
| 13 | A Short Hike — official site | https://ashorthike.com/ | **[opened]** (minimal page) | peaceful mountainside exploration; **[snippet]** stylized low-poly art style — principle: simple readable nature silhouettes |
| 14 | ArtStation — *Stylized Treehouse* (M. Gilmour) | https://www.artstation.com/artwork/PXOdR3 | **Opened but login-walled**, no artwork content retrieved | **[snippet]** only; **not used** for any specific form — listed for completeness |

**Honesty note:** sources 1, 2 and 14 could not be read in full (bot protection / login wall) despite attempts with both the reader and agent-browser; every fact drawn from them is marked **[snippet]** and used only as high-level inspiration. All five habitat designs below are **original** — no reference image was traced, sampled, or reproduced.

## Shared design system [Rec]

**Nature-material palette extension** (controlled addition to the core palette; all matte, warm, harmonize with cream `#FFF4E3` + navy ink `#1C2B4A`):

| Material | Base | Dark shade | Used for |
|----------|------|-----------|----------|
| Bark | `#B08954` | `#8A6A3F` | trunks, roots, ladders, fences, platforms |
| Leaf | `#A8C686` | `#7FA35F` | canopies, grass caps, bushes, garden |
| Earth | `#C9A97E` | `#A98A5F` | mounds, burrow rims, terraces |
| Stone | `#B8B3A7` | `#98937F` | chimneys, entrance stones, steps |
| Thatch | `#E3C98F` | `#C9A96A` | cottage roof, nest lining |

**Owner kit — identical positions on all five habitats** so ownership reads before the animal type does:
1. **Flag/banner at the highest point** (player: turquoise star flag; enemy: coral stripe pennant — shape coding retained from visual-direction.md §1).
2. **Entrance frame/trim** in owner color.
3. **One prop accent** in owner color (sign, lantern, gate, ribbon).

Owner colors stay the **only saturated hues** on a habitat; nature materials stay matte and muted. This guarantees owner-color readability at min zoom without turning each home into a color variant of a fort.

## The five original designs [Rec]

### 1. Squirrel Treehouse — "Drey Perch"
*Inspiration: drey ball in a canopy fork [snippet #1/#2] + real treehouse platform/ladder logic [opened #4] + chunky modular toy language [opened #11].*

- **Silhouette**: tall tapered trunk, round mid-height platform wrapping the trunk, blob leaf-canopy crown with a twig **drey ball** tucked in the fork — a vertical "lollipop with a deck" shape no other habitat has.
- **Parts**: trunk (tapered, bark) · round platform with plank lines + skirt · post-and-rail **railing** with a gap at the ladder · **ladder** (two rails + rungs, flush to deck edge) · striped **awning** over half the deck · **leaf canopy** (overlapping blobs) · **drey ball** (twig-textured sphere in the fork) · arched **trunk door** at deck level · props: acorn bucket, hanging nut sign, rope coil.
- **Entrance**: ladder → deck gap → arched trunk door with owner-color frame.
- **Owner kit**: star flag on canopy top · turquoise door frame · turquoise awning stripe.
- **Small-screen read**: trunk + deck + ball canopy reads at min zoom; flag is the highest point.
- **Budget**: ≈ 450 tris · 6 draw calls (trunk+deck merged · railing posts instanced · ladder merged · canopy blobs instanced · awning · props instanced).
- **No clipping**: ladder flush to deck edge (no gap); railing ≥ cadet height; canopy clearance above awning; drey ball fully inside canopy volume; door arch recessed into trunk.

### 2. Hedgehog Cottage — "Hogloo Cottage"
*Inspiration: RSPB hedgehog house [opened #5] + layered thatch roofing [opened #6] + cozy village language [opened #12].*

- **Silhouette**: low round-walled cottage dominated by a **big steep thatched roof** with deep eaves, short stone chimney with smoke puffs, small fenced garden — roof-heavy profile, distinct from every other habitat.
- **Parts**: rounded plaster **walls** + stone base strip · **thatched roof** (thick layered straw, rounded ridge, deep overhanging eaves) · **chimney** (stone stack + cap + smoke) · low wide **arched door** with **porch hood** (wind protection, RSPB) · two **round windows** with **flower boxes** · **garden** (fenced patch: leaf pile, mushrooms, veg rows) · rear **ventilation pipe** detail (RSPB) · doorstep stone.
- **Entrance**: low hedgehog-scale arch under the porch hood, owner-color frame.
- **Owner kit**: star flag on chimney · turquoise door frame · turquoise flower boxes.
- **Small-screen read**: roof triangle + chimney smoke reads instantly; door arch is the tap target.
- **Budget**: ≈ 520 tris · 7 draw calls (walls+base merged · roof merged · chimney+smoke · door+hood · windows instanced · garden props instanced · fence instanced).
- **No clipping**: eaves overhang ≥ wall thickness (roof never intersects windows); chimney clear of ridge; hood clears door arch; all garden props inside fence line.

### 3. Fox Den — "Earth Den"
*Inspiration: fox earths with multiple entrances and sloping main tunnel [snippet #7] + mound/cover logic from warren research [opened #8/#9].*

- **Silhouette**: broad low **earth mound** with grass cap, big dark **arched entrance mouth**, roots crawling over the mound, stone ring at the entrance, bushes on top, plus a **second smaller bolt-hole** on the flank — a horizontal hill shape, distinct from vertical habitats.
- **Parts**: earth **mound** (aardwal) with **grass cap** · **main arched entrance** (dark recessed interior + earth rim) · **side bolt-hole** (smaller arch) · **roots** (thick bark-tone tubes snaking over the mound) · **stones** (instanced rounded rocks ringing the entrance) · **vegetation** (bushes/ferns on the mound top) · props: paw-print sign stone, mushroom ring, owner **banner** strung between two root posts above the main entrance.
- **Entrance**: main arch (largest tap target, dark interior = readable "inside"); bolt-hole secondary.
- **Owner kit**: turquoise banner over main entrance · turquoise paw sign · star flag on mound top.
- **Small-screen read**: dark arch mouth + banner reads at min zoom; mound silhouette unique.
- **Budget**: ≈ 380 tris · 6 draw calls (mound+grass merged · arches merged · roots merged · stones instanced · vegetation instanced · props/banner).
- **No clipping**: roots offset from mound surface (no z-fight); arch interiors recessed ≥ rim thickness; bolt-hole fully on mound flank; banner posts rooted into mound.

### 4. Rabbit Burrow — "Warren Hill"
*Inspiration: warrens = interconnected burrow networks with many entrance holes and spoil mounds [opened #8/#9 + snippet] + garden cozy language [opened #12].*

- **Silhouette**: soft wide **grassy hill** with **three round entrance holes** with raised earth rims and little spoil mounds, a **vegetable garden terrace** cut into the flank, low fence — a wide dome with polka-dot holes, unique among the five.
- **Parts**: hill (flattened dome, **grass top** + earth sides) · **three entrance holes** (dark discs, raised **earth rims**, different sizes) · **spoil mounds** beside holes · **garden terrace** (carrot rows, cabbages) · post-and-rail **fence** · props: carrot crate, watering can, **burrow sign** with rabbit icon, flowers.
- **Entrance**: main hole largest (tap target); two side holes smaller but ≥ 48px.
- **Owner kit**: star flag on hill top · turquoise fence **gate** · turquoise sign frame.
- **Small-screen read**: dome + three dark dots reads at min zoom; flag highest point.
- **Budget**: ≈ 340 tris · 6 draw calls (hill merged · holes+rims merged · spoil instanced · garden instanced · fence instanced · props/sign).
- **No clipping**: holes inset into hill surface with rim torus around (no z-fight); garden on a flat terrace cut (no floating props); fence follows terrace edge; sign post planted in hill.

### 5. Owl Nest — "Hollow Perch"
*Inspiration: Barn Owl Trust tree-box guidance — hole in a mature thick trunk, high up, visible from afar, deep interior [opened #10] + treehouse verticality [opened #4].*

- **Silhouette**: tall **hollow broken-top trunk** with a **big round entrance hole** high up, a wide **perch branch** below the hole, nest bowl visible inside the hole, canopy tuft on top — vertical trunk + horizontal branch cross shape.
- **Parts**: **hollow trunk** (tapered, broken-top rim, dark inner top) · **round entrance hole** (dark, bark rim, deep interior; hole ≈ ⅓ trunk width per barn-owl proportions) · **nest bowl** (twig torus + soft thatch lining visible in the hole) · **perch branch** (thick horizontal branch with twigs, embedded into trunk) · **canopy tuft** · props: hanging **lantern** (sunflower glow), feather bunch, moon sign · owner **ribbon** around trunk below the hole.
- **Entrance**: the round hole itself (tap target ≥ 64px at min zoom).
- **Owner kit**: star flag on canopy tuft · turquoise **trunk ribbon** · turquoise lantern.
- **Small-screen read**: trunk + branch cross + glowing hole reads at min zoom.
- **Budget**: ≈ 400 tris · 6 draw calls (trunk merged · hole+rim merged · branch merged · canopy instanced · nest+props · ribbon/lantern).
- **No clipping**: branch end embedded inside trunk; nest bowl inside trunk cavity (no poke-through); hole rim flush with trunk surface; lantern hangs clear of branch.

## What we explicitly do NOT take

- No ripped/downloaded models, textures, or images (zero-network rule + originality rule).
- No replicas of Townscaper / Dorfromantik / A Short Hike / ArtStation pieces — only principles (modular chunky forms, palette-driven ownership, cozy readable silhouettes).
- No protected character designs (e.g. Beatrix Potter-style rabbits); our animals stay in the existing Pip's Pocket Forts cadet language.
- No realistic predator/prey gore or harsh imagery (visual-direction.md hard don'ts).

## Verification checklist (implementation phase, owned by animal-variants)

- [ ] Each habitat hits ≤ ~550 tris / ≤ 7 draw calls in `renderer.info`; LOD silhouette ≤ 150 tris at min zoom.
- [ ] Owner kit visible at min zoom on 390px screen in both turquoise and coral variants; colorblind sim pass (shape coding intact).
- [ ] Tap targets: whole habitat ≥ 88px, entrance ≥ 64px at min zoom; no interactive prop < 44px.
- [ ] No-clipping checklist per habitat passes in dev overlay bounds check; no z-fighting on roots/rims/holes.
- [ ] Matte check: roughness 1.0 / metalness 0.0 on all habitat materials; palette matches table above.
- [ ] Zero new network requests (all geometry procedural, in-repo).
- [ ] Playtest with 7-year-olds: each habitat identified by silhouette alone within 5 seconds.
