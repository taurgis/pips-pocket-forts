# Soft-toy look and animals v2

Status: implemented (Dec 2026). Code: `src/render/materials.js` (toon shading, ink outlines),
`src/render/animals/animal-geo.js`, `animal-models.js`, `animal-rig.js`, `ArticulatedCadetBatch.js`.

## Owner decisions
Style "soft toy" (toon shading, AO, ink outline); procedural animals (no glTF); more detail; performance on iPad Air 2.

## Soft-toy look
- Toon lighting by patching three's `lights_physical_pars_fragment`; sky gradient; vertex AO; cool shadow grade.
- Inverted-hull ink outlines, gated per tier (forts medium+, animals high). Low tier: draw calls/triangles unchanged.
- Owner feedback "the black line is a bit too thick": outlines halved (forts 0.026, animals 0.032, balloons 0.016)
  and a softer teal ink (`#2e5a5f`) so they read as seams.

## Animals v2
- Five species (squirrel, hedgehog, fox, rabbit, owl) from deformed spheres with smooth normals, muzzles, big
  eyes with catch-lights, blush, vertex-colour painting, owner-colour scarf/hat accents.
- Same rig/pivots/leg lengths, 2 draw calls per variant.
- Triangles per animal: low ~580–720, medium ~1350–1430, high ~2570–2860.
- Render tier → animal tessellation one step cheaper (low/medium → low, high → medium) to protect iPad Air 2.

## Open points
Squirrel/fox tails enlarge the clearance envelope; accents are plain white; not profiled on a real device.
