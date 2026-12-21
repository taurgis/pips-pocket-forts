# Path A/B proof — auto-generated summary

Run `node tools/path-ab-proof.mjs ... --merge` after all scenario chunks.
static modes: temporal std of luminance on the same buffer pixels across frames (fort animations included).
orbit/zoom modes: world-anchored sample std under camera motion (motion resampling dominates; reported separately).
dash = color-classified centerline continuity (matchFrac mean / transitionRate mean; lower transitions = more continuous).
overlay end = distance from the target fort center where overlay color last appears (platform top radius 0.91, base radius 1.02, contract inset 1.06).
platform px = overlay-colored pixels inside fort platform hulls (colored/total mask pixels).

| arm | level | biome | mode | CSS inner/DPR (* = requested only) | raw buffer @ renderer ratio | road std mean all/near/mid | overlay std mean | road dash match/trans | overlay dash match/trans | overlay end from target | platform px colored/total |
|-----|-------|-------|------|----------------------------|----------------------------|---------------------------|-----------------|------------------------|---------------------------|------------------------|---------------------------|
| after | 102 | neon | orbit | 1152x720@1 | 1440x900@1.25 | 10.314/13.9803/9.6095 | — | 0.519/0.0307 | 0.4998/0.0205 | 1.097 | 0/321 |
| after | 102 | neon | static | 1152x720@1 | 1440x900@1.25 | 2.0246/3.1379/1.7102 | 5.5601 | 0.5211/0.0327 | 0.5213/0.0285 | 1.097 | 0/321 |
| after | 102 | neon | zoom | 1152x720@1 | 1440x900@1.25 | 4.8656/7.0324/4.4604 | — | 0.5241/0.0345 | 0.5304/0.0241 | 1.097 | 0/321 |
| after | 29 | night | orbit | 1152x720@1 | 1440x900@1.25 | 9.9693/8.1579/10.7593 | — | 0.5407/0.05 | 0.2656/0.0326 | 1.079 | 0/326 |
| after | 29 | night | static | 1152x720@1 | 1440x900@1.25 | 0.8093/0.8624/0.7691 | 0.7698 | 0.549/0.0489 | 0.2593/0.0248 | 1.079 | 0/326 |
| after | 29 | night | zoom | 1152x720@1 | 1440x900@1.25 | 4.7465/5.3326/4.4646 | — | 0.5502/0.0493 | 0.2691/0.0273 | 1.079 | 0/326 |
| after | 37 | meadow | orbit | 1152x720@1 | 1440x900@1.25 | 10.2713/11.9801/9.5564 | — | 0.6393/0.0347 | 0.2656/0.0323 | 1.079 | 1/318 |
| after | 37 | meadow | static | 1152x720@1 | 1440x900@1.25 | 1.0423/1.901/0.4123 | 1.1655 | 0.6286/0.0323 | 0.2593/0.0248 | 1.079 | 1/318 |
| after | 37 | meadow | zoom | 1152x720@1 | 1440x900@1.25 | 3.0125/4.3328/2.3971 | — | 0.6265/0.0336 | 0.2627/0.0257 | 1.079 | 1/318 |
| after | 76 | winter | orbit | 1152x720@1 | 1440x900@1.25 | 9.9277/6.8657/10.2994 | — | 0.653/0.0273 | 0.5218/0.0205 | 1.097,1.077 | 27/602 |
| after | 76 | winter | static | 1152x720@1 | 1440x900@1.25 | 2.1779/0.3607/2.556 | 1.5551 | 0.6443/0.0242 | 0.516/0.0216 | 1.097,1.077 | 27/602 |
| after | 76 | winter | zoom | 1152x720@1 | 1440x900@1.25 | 4.8458/2.9918/5.061 | — | 0.6433/0.0242 | 0.5207/0.0216 | 1.097,1.077 | 27/602 |
| before | 102 | neon | orbit | 1152x720@1 | 1440x900@1.25 | 10.2829/13.9606/9.5762 | — | 0.5187/0.0307 | 0.5/0.0207 | 1.097 | 0/321 |
| before | 102 | neon | static | 1152x720@1 | 1440x900@1.25 | 2.5227/5.1746/1.7737 | 5.5267 | 0.5212/0.0327 | 0.5214/0.0289 | 1.097 | 0/321 |
| before | 102 | neon | zoom | 1152x720@1 | 1440x900@1.25 | 4.8928/6.9334/4.5112 | — | 0.524/0.0346 | 0.5302/0.0245 | 1.097 | 0/321 |
| before | 29 | night | orbit | 1152x720@1 | 1440x900@1.25 | 9.814/8.0218/10.5956 | — | 0.5416/0.0499 | 0.266/0.0326 | 1.079 | 0/326 |
| before | 29 | night | static | 1152x720@1 | 1440x900@1.25 | 2.3624/4.4733/0.7646 | 1.8289 | 0.5488/0.0491 | 0.2593/0.0248 | 1.079 | 0/326 |
| before | 29 | night | zoom | 1152x720@1 | 1440x900@1.25 | 4.729/5.3179/4.4458 | — | 0.5502/0.0494 | 0.2691/0.0273 | 1.079 | 0/326 |
| before | 37 | meadow | orbit | 1152x720@1 | 1440x900@1.25 | 10.2834/12.107/9.5203 | — | 0.6394/0.0345 | 0.2656/0.0323 | 1.079 | 1/318 |
| before | 37 | meadow | static | 1152x720@1 | 1440x900@1.25 | 1.5863/3.1823/0.4153 | 1.4209 | 0.6286/0.0323 | 0.2593/0.0248 | 1.079 | 1/318 |
| before | 37 | meadow | zoom | 1152x720@1 | 1440x900@1.25 | 2.9789/4.2702/2.3771 | — | 0.6268/0.0337 | 0.2627/0.0257 | 1.079 | 1/318 |
| before | 76 | winter | orbit | 1152x720@1 | 1440x900@1.25 | 9.9849/6.8255/10.3684 | — | 0.6524/0.0272 | 0.5218/0.0204 | 1.097,1.077 | 27/602 |
| before | 76 | winter | static | 1152x720@1 | 1440x900@1.25 | 2.4243/1.6279/2.59 | 1.5666 | 0.6436/0.0242 | 0.516/0.0216 | 1.097,1.077 | 27/602 |
| before | 76 | winter | zoom | 1152x720@1 | 1440x900@1.25 | 4.8389/3.0023/5.0521 | — | 0.6425/0.0241 | 0.5208/0.0216 | 1.097,1.077 | 27/602 |
