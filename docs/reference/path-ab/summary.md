# Path A/B proof — auto-generated summary

Run `node tools/path-ab-proof.mjs ... --merge` after all scenario chunks.
static modes: temporal std of luminance on the same buffer pixels across frames (fort animations included).
orbit/zoom modes: world-anchored sample std under camera motion (motion resampling dominates; reported separately).
dash = color-classified centerline continuity (matchFrac mean / transitionRate mean; lower transitions = more continuous).
overlay end = distance from the target fort center where overlay color last appears (platform top radius 0.91, base radius 1.02, contract inset 1.06).
platform px = overlay-colored pixels inside fort platform hulls (colored/total mask pixels).

| arm | level | biome | mode | viewport | road std mean all/near/mid | overlay std mean | road dash match/trans | overlay dash match/trans | overlay end from target | platform px colored/total |
|-----|-------|-------|------|----------|---------------------------|-----------------|------------------------|---------------------------|------------------------|---------------------------|
| after | 102 | neon | orbit | 1440x900@1.25 | 10.4174/14.0712/9.7153 | — | 0.5186/0.031 | 0.5003/0.022 | 1.097 | 0/321 |
| after | 102 | neon | static | 1440x900@1.25 | 2.006/3.0782/1.7032 | 5.6687 | 0.5236/0.0342 | 0.5229/0.0285 | 1.097 | 0/321 |
| after | 102 | neon | zoom | 1440x900@1.25 | 4.8872/7.1612/4.462 | — | 0.5265/0.0354 | 0.5298/0.0246 | 1.097 | 6/321 |
| after | 29 | night | orbit | 1440x900@1.25 | 10.1673/7.8586/11.1742 | — | 0.5411/0.0491 | 0.264/0.0335 | 1.079 | 0/326 |
| after | 29 | night | static | 1440x900@1.25 | 0.9473/1.2553/0.7142 | 0.8072 | 0.5465/0.0501 | 0.2593/0.0248 | 1.079 | 0/326 |
| after | 29 | night | zoom | 1440x900@1.25 | 4.5949/5.0835/4.3599 | — | 0.5514/0.0485 | 0.2691/0.0273 | 1.079 | 0/326 |
| after | 37 | meadow | orbit | 1440x900@1.25 | 9.4886/10.2757/9.1593 | — | 0.6405/0.0345 | 0.2637/0.0326 | 1.079 | 1/318 |
| after | 37 | meadow | static | 1440x900@1.25 | 1.2172/2.0845/0.5808 | 1.2039 | 0.6289/0.0327 | 0.2593/0.0248 | 1.079 | 1/318 |
| after | 37 | meadow | zoom | 1440x900@1.25 | 2.9957/4.2187/2.4257 | — | 0.6265/0.0341 | 0.2627/0.0257 | 1.079 | 1/318 |
| after | 76 | winter | orbit | 1440x900@1.25 | 9.9326/6.8698/10.3043 | — | 0.652/0.0274 | 0.5219/0.0207 | 1.097,1.077 | 27/602 |
| after | 76 | winter | static | 1440x900@1.25 | 2.3934/0.6763/2.7507 | 1.3681 | 0.6439/0.0238 | 0.517/0.0205 | 1.097,1.077 | 27/602 |
| after | 76 | winter | zoom | 1440x900@1.25 | 4.9184/3.4863/5.0847 | — | 0.6443/0.0248 | 0.5208/0.0207 | 1.097,1.077 | 27/602 |
| before | 102 | neon | orbit | 1440x900@1.25 | 10.1741/13.6372/9.5087 | — | 0.5178/0.0311 | 0.5599/0.0248 | 0.878 | 29/322 |
| before | 102 | neon | static | 1440x900@1.25 | 2.0082/3.0773/1.7063 | 5.1026 | 0.5237/0.0348 | 0.6053/0.0209 | 0.878 | 26/322 |
| before | 102 | neon | zoom | 1440x900@1.25 | 4.6848/6.8181/4.2859 | — | 0.5253/0.0351 | 0.6127/0.0192 | 0.878 | 27/322 |
| before | 29 | night | orbit | 1440x900@1.25 | 9.5738/7.3909/10.5354 | — | 0.5495/0.0462 | 0.4307/0.0317 | 0.819 | 43/317 |
| before | 29 | night | static | 1440x900@1.25 | 0.9456/1.2593/0.7081 | 0.1889 | 0.5497/0.0476 | 0.4309/0.0257 | 0.819 | 43/317 |
| before | 29 | night | zoom | 1440x900@1.25 | 4.5094/4.9772/4.2844 | — | 0.5571/0.0466 | 0.4363/0.0279 | 0.819 | 43/317 |
| before | 37 | meadow | orbit | 1440x900@1.25 | 9.06/9.1333/9.029 | — | 0.6413/0.0342 | 0.4356/0.032 | 0.819 | 43/315 |
| before | 37 | meadow | static | 1440x900@1.25 | 1.1916/2.0413/0.5681 | 0.1969 | 0.6281/0.0344 | 0.4396/0.0382 | 0.819 | 43/315 |
| before | 37 | meadow | zoom | 1440x900@1.25 | 2.7818/3.7692/2.3217 | — | 0.6265/0.0364 | 0.44/0.0292 | 0.819 | 43/315 |
| before | 76 | winter | orbit | 1440x900@1.25 | 10.3469/6.339/10.8327 | — | 0.6453/0.0354 | 0.5909/0.0229 | 0.898,0.858 | 84/587 |
| before | 76 | winter | static | 1440x900@1.25 | 2.3877/0.6732/2.7446 | 1.4029 | 0.6432/0.0237 | 0.6001/0.0208 | 0.898,0.858 | 84/587 |
| before | 76 | winter | zoom | 1440x900@1.25 | 4.8511/2.9046/5.0795 | — | 0.6439/0.0244 | 0.6004/0.0222 | 0.898,0.858 | 84/587 |
