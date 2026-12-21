# Path A/B proof — auto-generated summary

Run `node tools/path-ab-proof.mjs ... --merge` after all scenario chunks.
static modes: temporal std of luminance on the same buffer pixels across frames (fort animations included).
orbit/zoom modes: world-anchored sample std under camera motion (motion resampling dominates; reported separately).
dash = color-classified centerline continuity (matchFrac mean / transitionRate mean; lower transitions = more continuous).
overlay end = distance from the target fort center where overlay color last appears (platform top radius 0.91, base radius 1.02, contract inset 1.06).
platform px = overlay-colored pixels inside fort platform hulls (colored/total mask pixels).

| arm | level | biome | mode | CSS inner/DPR (* = requested only) | raw buffer @ renderer ratio | road std mean all/near/mid | overlay std mean | road dash match/trans | overlay dash match/trans | overlay end from target | platform px colored/total |
|-----|-------|-------|------|----------------------------|----------------------------|---------------------------|-----------------|------------------------|---------------------------|------------------------|---------------------------|
| after | 84 | crystal | orbit | 390x844@2 | 780x1688@2 | 8.9935/2.1996/9.5017 | — | 0.7052/0.0281 | 0.3959/0.0267 | 1.078,1.08 | 27/717 |
| after | 84 | crystal | static | 390x844@2 | 780x1688@2 | 2.2627/0.132/2.5041 | 1.5328 | 0.7093/0.0212 | 0.4269/0.0246 | 1.078,1.08 | 27/717 |
| after | 84 | crystal | zoom | 390x844@2 | 780x1688@2 | 7.0248/6.0621/7.0989 | — | 0.7151/0.0241 | 0.4213/0.0241 | 1.078,1.08 | 27/717 |
| before | 84 | crystal | orbit | 390x844@2 | 780x1688@2 | 9.0252/2.1996/9.5358 | — | 0.7043/0.0284 | 0.3959/0.0267 | 1.078,1.08 | 27/717 |
| before | 84 | crystal | static | 390x844@2 | 780x1688@2 | 2.3132/0.481/2.5209 | 1.593 | 0.7085/0.0211 | 0.4269/0.0246 | 1.078,1.08 | 27/717 |
| before | 84 | crystal | zoom | 390x844@2 | 780x1688@2 | 6.9088/5.2684/7.0352 | — | 0.7152/0.024 | 0.4248/0.0243 | 1.078,1.08 | 27/717 |
