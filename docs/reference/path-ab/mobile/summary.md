# Path A/B proof — auto-generated summary

Run `node tools/path-ab-proof.mjs ... --merge` after all scenario chunks.
static modes: temporal std of luminance on the same buffer pixels across frames (fort animations included).
orbit/zoom modes: world-anchored sample std under camera motion (motion resampling dominates; reported separately).
dash = color-classified centerline continuity (matchFrac mean / transitionRate mean; lower transitions = more continuous).
overlay end = distance from the target fort center where overlay color last appears (platform top radius 0.91, base radius 1.02, contract inset 1.06).
platform px = overlay-colored pixels inside fort platform hulls (colored/total mask pixels).

| arm | level | biome | mode | viewport | road std mean all/near/mid | overlay std mean | road dash match/trans | overlay dash match/trans | overlay end from target | platform px colored/total |
|-----|-------|-------|------|----------|---------------------------|-----------------|------------------------|---------------------------|------------------------|---------------------------|
| after | 84 | crystal | orbit | 780x1688@2 | 6.4267/2.0382/6.755 | — | 0.7018/0.0309 | 0.4224/0.0267 | 1.078,1.08 | 24/621 |
| after | 84 | crystal | static | 780x1688@2 | 0.6757/0.0782/0.7449 | 2.0373 | 0.7035/0.0235 | 0.4251/0.0298 | 1.078,1.08 | 24/621 |
| after | 84 | crystal | zoom | 780x1688@2 | 7.177/4.1091/7.4134 | — | 0.7206/0.0232 | 0.4201/0.0249 | 1.078,1.08 | 24/621 |
| before | 84 | crystal | orbit | 780x1688@2 | 6.2695/1.7672/6.6062 | — | 0.6885/0.0242 | 0.5003/0.0258 | 0.878,0.9 | 91/717 |
| before | 84 | crystal | static | 780x1688@2 | 0.6754/0.0774/0.7447 | 1.8372 | 0.6868/0.0349 | 0.5/0.0246 | 0.878,0.9 | 91/718 |
| before | 84 | crystal | zoom | 780x1688@2 | 7.482/5.5515/7.6307 | — | 0.7043/0.0317 | 0.487/0.0245 | 0.878,0.9 | 91/717 |
