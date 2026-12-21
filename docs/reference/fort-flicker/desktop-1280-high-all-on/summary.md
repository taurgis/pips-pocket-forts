# Path A/B proof — auto-generated summary

Run `node tools/path-ab-proof.mjs ... --merge` after all scenario chunks.
static modes: temporal std of luminance on the same buffer pixels across frames (fort animations included).
orbit/zoom modes: world-anchored sample std under camera motion (motion resampling dominates; reported separately).
dash = color-classified centerline continuity (matchFrac mean / transitionRate mean; lower transitions = more continuous).
overlay end = distance from the target fort center where overlay color last appears (platform top radius 0.91, base radius 1.02, contract inset 1.06).
platform px = overlay-colored pixels inside fort platform hulls (colored/total mask pixels).

| arm | level | biome | mode | CSS inner/DPR (* = requested only) | raw buffer @ renderer ratio | road std mean all/near/mid | overlay std mean | road dash match/trans | overlay dash match/trans | overlay end from target | platform px colored/total |
|-----|-------|-------|------|----------------------------|----------------------------|---------------------------|-----------------|------------------------|---------------------------|------------------------|---------------------------|
| after | 102 | neon | orbit | 1280x800@1 | 1600x1000@1.25 | 12.4257/13.9543/12.132 | — | 0.519/0.033 | 0.4584/0.0246 | 1.077 | 0/362 |
| after | 102 | neon | static | 1280x800@1 | 1600x1000@1.25 | 2.9436/3.6316/2.7534 | 8.9967 | 0.523/0.0355 | 0.4849/0.023 | 1.077 | 0/362 |
| after | 102 | neon | zoom | 1280x800@1 | 1600x1000@1.25 | 7.2011/8.9821/6.8729 | — | 0.5204/0.0346 | 0.5012/0.0269 | 1.077 | 0/362 |
| after | 29 | night | orbit | 1280x800@1 | 1600x1000@1.25 | 9.795/7.9014/10.6329 | — | 0.5403/0.0506 | 0.2568/0.0323 | 1.079 | 1/360 |
| after | 29 | night | static | 1280x800@1 | 1600x1000@1.25 | 0.7706/1.28/0.3877 | 0.7775 | 0.5508/0.0497 | 0.2778/0.0248 | 1.079 | 1/360 |
| after | 29 | night | zoom | 1280x800@1 | 1600x1000@1.25 | 4.3587/4.7956/4.1506 | — | 0.5501/0.0486 | 0.2671/0.0257 | 1.079 | 1/360 |
| after | 37 | meadow | orbit | 1280x800@1 | 1600x1000@1.25 | 9.5871/10.0139/9.4093 | — | 0.6346/0.0337 | 0.262/0.0285 | 1.079 | 0/361 |
| after | 37 | meadow | static | 1280x800@1 | 1600x1000@1.25 | 0.8845/1.5982/0.3638 | 0.9602 | 0.6207/0.0321 | 0.2654/0.0248 | 1.079 | 0/361 |
| after | 37 | meadow | zoom | 1280x800@1 | 1600x1000@1.25 | 2.4436/3.6705/1.8773 | — | 0.6195/0.0324 | 0.2602/0.0254 | 1.079 | 0/361 |
| after | 76 | winter | orbit | 1280x800@1 | 1600x1000@1.25 | 9.3851/6.4542/9.7445 | — | 0.6604/0.0272 | 0.5211/0.0211 | 1.077,1.077 | 35/673 |
| after | 76 | winter | static | 1280x800@1 | 1600x1000@1.25 | 1.9641/0.3287/2.2993 | 1.4588 | 0.6411/0.0242 | 0.5261/0.0215 | 1.077,1.077 | 35/673 |
| after | 76 | winter | zoom | 1280x800@1 | 1600x1000@1.25 | 5.6123/3.0538/5.9092 | — | 0.6383/0.025 | 0.5234/0.0217 | 1.077,1.077 | 35/673 |
| before | 102 | neon | orbit | 1280x800@1 | 1600x1000@1.25 | 12.4615/13.9472/12.176 | — | 0.5189/0.0331 | 0.459/0.0248 | 1.077 | 0/362 |
| before | 102 | neon | static | 1280x800@1 | 1600x1000@1.25 | 3.4241/5.5887/2.8259 | 9.0483 | 0.5229/0.0353 | 0.4831/0.023 | 1.077 | 0/362 |
| before | 102 | neon | zoom | 1280x800@1 | 1600x1000@1.25 | 7.2952/9.273/6.9306 | — | 0.52/0.0351 | 0.501/0.0269 | 1.077 | 0/362 |
| before | 29 | night | orbit | 1280x800@1 | 1600x1000@1.25 | 9.6344/7.7367/10.4741 | — | 0.5413/0.0506 | 0.2565/0.0326 | 1.079 | 1/360 |
| before | 29 | night | static | 1280x800@1 | 1600x1000@1.25 | 2.2507/4.7285/0.3884 | 1.2708 | 0.5507/0.0497 | 0.2775/0.0248 | 1.079 | 1/360 |
| before | 29 | night | zoom | 1280x800@1 | 1600x1000@1.25 | 4.362/4.8057/4.1507 | — | 0.5501/0.0487 | 0.2671/0.0257 | 1.079 | 1/360 |
| before | 37 | meadow | orbit | 1280x800@1 | 1600x1000@1.25 | 9.6276/10.2264/9.3781 | — | 0.6345/0.0338 | 0.262/0.0285 | 1.079 | 0/361 |
| before | 37 | meadow | static | 1280x800@1 | 1600x1000@1.25 | 1.5106/3.0699/0.3729 | 1.2186 | 0.6205/0.0325 | 0.2654/0.0248 | 1.079 | 0/361 |
| before | 37 | meadow | zoom | 1280x800@1 | 1600x1000@1.25 | 2.4534/3.7048/1.8758 | — | 0.6195/0.0326 | 0.2602/0.0254 | 1.079 | 0/361 |
| before | 76 | winter | orbit | 1280x800@1 | 1600x1000@1.25 | 9.457/6.4678/9.8235 | — | 0.6592/0.0271 | 0.5213/0.0209 | 1.077,1.077 | 35/673 |
| before | 76 | winter | static | 1280x800@1 | 1600x1000@1.25 | 2.2214/1.6367/2.3413 | 1.4695 | 0.6402/0.0242 | 0.5261/0.0215 | 1.077,1.077 | 35/673 |
| before | 76 | winter | zoom | 1280x800@1 | 1600x1000@1.25 | 5.5988/3.0597/5.8935 | — | 0.6375/0.025 | 0.5233/0.0218 | 1.077,1.077 | 35/673 |
