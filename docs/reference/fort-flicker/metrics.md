# FortBatch A/B — derived final metrics

Generated from the final 172 `result.json` scenario records in this directory; this file is a reporting index, not independent evidence. Static entries are temporal luminance std on the same raw-buffer pixels over 40 frames: **mean / max / percentage of mask pixels with std > 12** (8-bit luminance units). Moving entries are world-anchored std **mean / max** and are motion-resampling dominated. Before → after always compares the immutable pre-FortBatch-fix arm with the immutable fixed arm; both use identical current PathBatch code.

The complete per-scenario values, mask definitions, hot pixels, matrices, viewports and screenshots remain in each condition's `result.json`, `scenarios/` and `shots/`. Integrity: [`integrity.json`](./integrity.json) (v3 PASS).

## Controlled static ablations

| condition | level / biome | road before → after: mean / max / %>12 | overlay before → after: mean / max / %>12 | after mask n road / overlay |
|---|---|---:|---:|---:|
| diagnostic-no-weather-no-capture-selection | L29 night | 1.6296 / 81.1375 / 3.50% → **0.0670 / 3.1874 / 0.00%** | 1.1777 / 51.3771 / 2.28% → **0.1050 / 0.4544 / 0.00%** | 6404 / 219 |
| diagnostic-no-weather-no-capture-selection | L37 meadow | 0.6544 / 50.2802 / 1.96% → **0.0693 / 4.8066 / 0.00%** | 0.4085 / 6.7654 / 0.00% → **0.1123 / 1.3961 / 0.00%** | 6628 / 220 |
| diagnostic-no-weather-no-capture-selection | L76 winter | 0.3858 / 40.5871 / 1.03% → **0.0772 / 4.9777 / 0.00%** | 0.1339 / 2.7625 / 0.00% → **0.1223 / 2.0089 / 0.00%** | 15159 / 853 |
| diagnostic-no-weather-no-capture-selection | L102 neon | 0.5635 / 60.1726 / 1.64% → **0.0703 / 6.5450 / 0.00%** | 0.1759 / 7.8123 / 0.00% → **0.1081 / 0.4176 / 0.00%** | 11406 / 546 |
| diagnostic-no-weather-no-capture-no-selection | L29 night | 0.3942 / 59.9220 / 0.80% → **0.0603 / 3.0443 / 0.00%** | 0.1009 / 0.3512 / 0.00% → **0.0978 / 0.3512 / 0.00%** | 6404 / 219 |
| diagnostic-no-weather-no-capture-no-selection | L37 meadow | 0.2296 / 39.1968 / 0.56% → **0.0593 / 0.3585 / 0.00%** | 0.1024 / 1.1637 / 0.00% → **0.1012 / 0.9222 / 0.00%** | 6628 / 220 |
| diagnostic-no-weather-no-capture-no-selection | L76 winter | 0.1515 / 36.0233 / 0.24% → **0.0683 / 0.4010 / 0.00%** | 0.1183 / 1.2034 / 0.00% → **0.1136 / 0.3232 / 0.00%** | 15159 / 853 |
| diagnostic-no-weather-no-capture-no-selection | L102 neon | 0.1312 / 24.3797 / 0.29% → **0.0667 / 4.8522 / 0.00%** | 0.1056 / 0.3176 / 0.00% → **0.1056 / 0.3176 / 0.00%** | 11406 / 546 |
| high-fixed-clock-no-capture-no-selection | L29 night | 0.0595 / 0.3512 / 0.00% → **0.0591 / 0.3512 / 0.00%** | 0.0981 / 0.3512 / 0.00% → **0.0978 / 0.3512 / 0.00%** | 6404 / 219 |
| high-fixed-clock-no-capture-no-selection | L37 meadow | 0.0591 / 0.3585 / 0.00% → **0.0593 / 0.3585 / 0.00%** | 0.0976 / 0.3585 / 0.00% → **0.0976 / 0.3585 / 0.00%** | 6628 / 220 |
| high-fixed-clock-no-capture-no-selection | L76 winter | 0.0677 / 0.3232 / 0.00% → **0.0683 / 0.3232 / 0.00%** | 0.1141 / 0.3232 / 0.00% → **0.1136 / 0.3232 / 0.00%** | 15159 / 853 |
| high-fixed-clock-no-capture-no-selection | L102 neon | 0.0558 / 0.3050 / 0.00% → **0.0556 / 0.3050 / 0.00%** | 0.1033 / 0.3050 / 0.00% → **0.1033 / 0.3050 / 0.00%** | 11406 / 546 |
| high-fixed-clock-no-capture-selection | L37 meadow | 0.0592 / 0.3585 / 0.00% → **0.0592 / 0.3585 / 0.00%** | 0.0965 / 0.3585 / 0.00% → **0.0965 / 0.3585 / 0.00%** | 6628 / 220 |
| high-reduced-motion | L37 meadow | 0.0593 / 0.3585 / 0.00% → **0.0592 / 0.3585 / 0.00%** | 0.0969 / 0.3585 / 0.00% → **0.0959 / 0.3585 / 0.00%** | 6628 / 220 |

## All-on static: 1152x720 high and true 1280x800 high

| condition | level / biome | road before → after: mean / max / %>12 | overlay before → after: mean / max / %>12 | after mask n road / overlay |
|---|---|---:|---:|---:|
| high-all-on | L29 night | 2.3624 / 80.4882 / 5.62% → **0.8093 / 50.0392 / 2.22%** | 1.8289 / 53.4017 / 2.74% → **0.7698 / 15.8706 / 0.91%** | 6404 / 219 |
| high-all-on | L37 meadow | 1.5863 / 50.2381 / 5.49% → **1.0423 / 38.5464 / 3.41%** | 1.4209 / 13.2821 / 1.82% → **1.1655 / 13.2821 / 1.82%** | 6628 / 220 |
| high-all-on | L76 winter | 2.4243 / 63.5236 / 7.32% → **2.1779 / 63.5236 / 6.52%** | 1.5666 / 31.7340 / 4.22% → **1.5551 / 31.7323 / 4.22%** | 15159 / 853 |
| high-all-on | L102 neon | 2.5227 / 59.0455 / 8.26% → **2.0246 / 58.9500 / 6.74%** | 5.5267 / 49.0119 / 16.48% → **5.5601 / 49.3148 / 16.12%** | 11406 / 546 |
| desktop-1280-high-all-on | L29 night | 2.2507 / 81.4683 / 5.25% → **0.7706 / 52.4594 / 2.11%** | 1.2708 / 15.7620 / 1.22% → **0.7775 / 15.4874 / 0.81%** | 7691 / 246 |
| desktop-1280-high-all-on | L37 meadow | 1.5106 / 52.1153 / 5.26% → **0.8845 / 38.5780 / 2.79%** | 1.2186 / 12.4534 / 0.40% → **0.9602 / 10.9331 / 0.00%** | 7951 / 247 |
| desktop-1280-high-all-on | L76 winter | 2.2214 / 64.7293 / 6.56% → **1.9641 / 64.7293 / 5.67%** | 1.4695 / 34.5297 / 4.12% → **1.4588 / 34.5297 / 4.12%** | 18219 / 971 |
| desktop-1280-high-all-on | L102 neon | 3.4241 / 61.0999 / 11.10% → **2.9436 / 61.9472 / 9.89%** | 9.0483 / 60.3598 / 21.63% → **8.9967 / 61.9472 / 21.30%** | 13716 / 615 |

## All-on static: quality tiers and emulated mobile

| condition | level / biome | road before → after: mean / max / %>12 | overlay before → after: mean / max / %>12 | after mask n road / overlay |
|---|---|---:|---:|---:|
| balanced-all-on | L37 meadow | 2.7924 / 101.2255 / 7.02% → **2.0025 / 97.1111 / 4.31%** | 1.6120 / 21.9139 / 5.99% → **1.0562 / 14.8591 / 2.99%** | 4529 / 167 |
| balanced-all-on | L76 winter | 3.1483 / 92.3108 / 8.00% → **2.8041 / 92.3108 / 6.79%** | 2.5332 / 87.3425 / 6.51% → **2.4827 / 87.3577 / 6.51%** | 10336 / 661 |
| battery-all-on | L37 meadow | 2.6665 / 101.2335 / 6.36% → **1.8804 / 97.0946 / 3.69%** | 0.6393 / 22.9389 / 1.80% → **0.1824 / 2.0377 / 0.00%** | 4529 / 167 |
| battery-all-on | L76 winter | 3.0909 / 92.3108 / 8.09% → **2.7665 / 92.3108 / 6.95%** | 2.2378 / 87.3571 / 5.45% → **2.1950 / 87.3425 / 5.45%** | 10336 / 661 |
| mobile-high-all-on | L84 crystal | 2.3132 / 88.8275 / 6.18% → **2.2627 / 88.7959 / 6.02%** | 1.5930 / 46.8167 / 4.20% → **1.5328 / 47.0643 / 4.20%** | 24403 / 880 |
| mobile-balanced-all-on | L84 crystal | 3.4691 / 112.2716 / 7.22% → **3.3974 / 112.2716 / 6.91%** | 3.1440 / 90.9060 / 6.06% → **3.1440 / 90.9662 / 6.06%** | 15172 / 578 |
| mobile-battery-all-on | L84 crystal | 3.4478 / 111.7804 / 7.21% → **3.2788 / 111.7813 / 6.68%** | 3.3664 / 83.0907 / 8.24% → **2.9497 / 83.1402 / 5.85%** | 8206 / 376 |

## Capture/selection ablations with weather live

| condition | level / biome | road before → after: mean / max / %>12 | overlay before → after: mean / max / %>12 | after mask n road / overlay |
|---|---|---:|---:|---:|
| high-no-capture-selection | L29 night | 1.7840 / 79.7392 / 3.98% → **0.2255 / 51.5419 / 0.48%** | 1.2753 / 55.1045 / 2.28% → **0.1061 / 0.4597 / 0.00%** | 6404 / 219 |
| high-no-capture-selection | L37 meadow | 0.6544 / 50.2802 / 1.96% → **0.0694 / 5.1063 / 0.00%** | 0.4085 / 6.7654 / 0.00% → **0.1132 / 1.5821 / 0.00%** | 6628 / 220 |
| high-no-capture-selection | L76 winter | 0.5859 / 40.5871 / 1.39% → **0.2777 / 19.8883 / 0.37%** | 0.8526 / 14.7114 / 2.46% → **0.8423 / 14.7177 / 2.46%** | 15159 / 853 |
| high-no-capture-selection | L102 neon | 0.6718 / 60.1726 / 1.92% → **0.2138 / 34.1705 / 0.38%** | 0.1761 / 7.8123 / 0.00% → **0.1084 / 0.4174 / 0.00%** | 11406 / 546 |
| high-no-capture-no-selection | L29 night | 0.5520 / 59.2027 / 1.26% → **0.2151 / 50.0392 / 0.45%** | 0.1010 / 0.3512 / 0.00% → **0.0978 / 0.3512 / 0.00%** | 6404 / 219 |
| high-no-capture-no-selection | L37 meadow | 0.2296 / 39.1968 / 0.56% → **0.0593 / 0.3585 / 0.00%** | 0.1024 / 1.1637 / 0.00% → **0.1012 / 0.9222 / 0.00%** | 6628 / 220 |
| high-no-capture-no-selection | L76 winter | 0.3529 / 36.6599 / 0.61% → **0.2701 / 19.8883 / 0.37%** | 0.8335 / 14.7114 / 2.46% → **0.8338 / 14.7177 / 2.46%** | 15159 / 853 |
| high-no-capture-no-selection | L102 neon | 0.2736 / 32.0395 / 0.66% → **0.2105 / 32.0395 / 0.38%** | 0.1058 / 0.3255 / 0.00% → **0.1058 / 0.3255 / 0.00%** | 11406 / 546 |
| high-all-on-no-selection | L29 night | 1.1488 / 59.9220 / 3.04% → **0.8132 / 50.8034 / 2.17%** | 0.8071 / 15.8706 / 0.91% → **0.8029 / 15.8706 / 0.91%** | 6404 / 219 |
| high-all-on-no-selection | L37 meadow | 1.2035 / 38.9696 / 4.10% → **1.0673 / 39.4744 / 3.46%** | 1.2031 / 13.2821 / 1.82% → **1.2037 / 13.2783 / 1.82%** | 6628 / 220 |
| high-all-on-no-selection | L76 winter | 2.1899 / 63.5278 / 6.54% → **2.1711 / 63.5236 / 6.52%** | 1.5530 / 31.7329 / 4.22% → **1.5490 / 31.7314 / 4.22%** | 15159 / 853 |
| high-all-on-no-selection | L102 neon | 2.0864 / 57.2888 / 6.83% → **2.0204 / 58.9418 / 6.64%** | 5.4671 / 48.7705 / 16.30% → **5.6797 / 51.4984 / 16.67%** | 11406 / 546 |

## Moving camera: high desktop and emulated mobile

| condition | level | mode | coverage before / after | world-anchored std before → after: mean / max |
|---|---:|---|---:|---:|
| high-all-on | L29 | orbit | 0.290 / 0.290 | 9.8140 / 47.0399 → **9.9693 / 46.9148** |
| high-all-on | L29 | zoom | 0.278 / 0.278 | 4.7290 / 55.2947 → **4.7465 / 56.8268** |
| high-all-on | L37 | orbit | 0.298 / 0.298 | 10.2834 / 60.7991 → **10.2713 / 60.7991** |
| high-all-on | L37 | zoom | 0.285 / 0.285 | 2.9789 / 79.2924 → **3.0125 / 79.2924** |
| high-all-on | L76 | orbit | 0.501 / 0.501 | 9.9849 / 77.9859 → **9.9277 / 77.9859** |
| high-all-on | L76 | zoom | 0.494 / 0.494 | 4.8389 / 69.1828 → **4.8458 / 69.1828** |
| high-all-on | L102 | orbit | 0.444 / 0.444 | 10.2829 / 76.6525 → **10.3140 / 76.6525** |
| high-all-on | L102 | zoom | 0.443 / 0.443 | 4.8928 / 64.6559 → **4.8656 / 64.6559** |
| desktop-1280-high-all-on | L29 | orbit | 0.290 / 0.290 | 9.6344 / 46.0309 → **9.7950 / 49.1154** |
| desktop-1280-high-all-on | L29 | zoom | 0.278 / 0.278 | 4.3620 / 56.8223 → **4.3587 / 57.6248** |
| desktop-1280-high-all-on | L37 | orbit | 0.298 / 0.298 | 9.6276 / 60.3661 → **9.5871 / 60.3661** |
| desktop-1280-high-all-on | L37 | zoom | 0.286 / 0.286 | 2.4534 / 83.0368 → **2.4436 / 83.0368** |
| desktop-1280-high-all-on | L76 | orbit | 0.500 / 0.500 | 9.4570 / 77.8995 → **9.3851 / 77.8995** |
| desktop-1280-high-all-on | L76 | zoom | 0.493 / 0.493 | 5.5988 / 82.4266 → **5.6123 / 82.4266** |
| desktop-1280-high-all-on | L102 | orbit | 0.444 / 0.444 | 12.4615 / 79.0042 → **12.4257 / 79.0042** |
| desktop-1280-high-all-on | L102 | zoom | 0.443 / 0.443 | 7.2952 / 75.1609 → **7.2011 / 75.1609** |
| mobile-high-all-on | L84 | orbit | 0.565 / 0.565 | 9.0252 / 78.2566 → **8.9935 / 78.2566** |
| mobile-high-all-on | L84 | zoom | 0.566 / 0.566 | 6.9088 / 77.3186 → **7.0248 / 77.7103** |

## Moving camera: balanced/battery tiers

| condition | level | mode | coverage before / after | world-anchored std before → after: mean / max |
|---|---:|---|---:|---:|
| balanced-all-on | L37 | orbit | 0.298 / 0.298 | 11.3395 / 75.3437 → **11.3991 / 75.3227** |
| balanced-all-on | L76 | orbit | 0.501 / 0.501 | 13.3738 / 95.0128 → **13.3593 / 95.0128** |
| battery-all-on | L37 | orbit | 0.298 / 0.298 | 9.9257 / 75.3437 → **9.9593 / 75.3247** |
| battery-all-on | L76 | orbit | 0.501 / 0.501 | 13.4958 / 95.0128 → **13.4618 / 95.0128** |
| mobile-balanced-all-on | L84 | orbit | 0.566 / 0.566 | 14.4929 / 93.2342 → **14.4719 / 93.2342** |
| mobile-battery-all-on | L84 | orbit | 0.566 / 0.566 | 14.8893 / 94.8218 → **14.8704 / 94.8218** |

## Viewports

| requested CSS / DPR | measured inner CSS / DPR | raw WebGL buffer @ renderer ratio | PNG capture | scenarios | conditions |
|---|---|---|---|---:|---|
| 390x844 @ 2 | 390x844 @ 2 | 390x844 @ 1 | 780x1688 | 4 | mobile-battery-all-on |
| 390x844 @ 2 | 390x844 @ 2 | 585x1266 @ 1.5 | 780x1688 | 4 | mobile-balanced-all-on |
| 390x844 @ 2 | 390x844 @ 2 | 780x1688 @ 2 | 780x1688 | 8 | geometry-contract-mobile-high-all-on, mobile-high-all-on |
| 1152x720 @ 1 | 1152x720 @ 1 | 1152x720 @ 1 | 1152x720 | 16 | balanced-all-on, battery-all-on |
| 1152x720 @ 1 | 1152x720 @ 1 | 1440x900 @ 1.25 | 1152x720 | 116 | diagnostic-no-weather-no-capture-no-selection, diagnostic-no-weather-no-capture-selection, geometry-contract-high-all-on, geometry-contract-high-all-on-no-selection, high-all-on, high-all-on-no-selection, high-fixed-clock-no-capture-no-selection, high-fixed-clock-no-capture-selection, high-no-capture-no-selection, high-no-capture-selection, high-reduced-motion |
| 1280x800 @ 1 | 1280x800 @ 1 | 1600x1000 @ 1.25 | 1280x800 | 24 | desktop-1280-high-all-on |

## Stream setup

- Active streams per scenario: minimum 1; all scenarios have at least one.
- Real drag methods across scenario records: 230 successful, 34 severed, 0 noop; explicitly flagged debug-push fallbacks: 34.
- Fallback cases: desktop-1280-high-all-on/L102/after, desktop-1280-high-all-on/L102/before, diagnostic-no-weather-no-capture-no-selection/L102/after, diagnostic-no-weather-no-capture-no-selection/L102/before, diagnostic-no-weather-no-capture-selection/L102/after, diagnostic-no-weather-no-capture-selection/L102/before, geometry-contract-high-all-on-no-selection/L102/after, geometry-contract-high-all-on-no-selection/L102/before, geometry-contract-high-all-on/L102/after, geometry-contract-high-all-on/L102/before, high-all-on-no-selection/L102/after, high-all-on-no-selection/L102/before, high-all-on/L102/after, high-all-on/L102/before, high-fixed-clock-no-capture-no-selection/L102/after, high-fixed-clock-no-capture-no-selection/L102/before, high-no-capture-no-selection/L102/after, high-no-capture-no-selection/L102/before, high-no-capture-selection/L102/after, high-no-capture-selection/L102/before.

## Direct geometry totals

| kind | frame records | link records | expected / actual instances | expected / actual segments | missing | unassigned | max matrix deviation | split link records / max segments per link | endpoint min..max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| road | 344 | 5188 | 5188 / 5188 | 5188 / 5188 | 0 | 0 | 0 | 0 / 1 | 0.88..0.88 |
| overlay | 344 | 460 | 460 / 460 | 460 / 460 | 0 | 0 | 0 | 0 / 1 | 1.06..1.06 |

L102 q->e1 crossing records checked: 68; bad: 0.


## Color-classifier diagnostics (not geometry pass/fail)

- before road: matchFrac 0.5212..0.7085; transitionMean 0.0211..0.0497 across 15 static all-on records.
- before overlay: matchFrac 0.2593..0.5261; transitionMean 0.0215..0.0490 across 15 static all-on records.
- after road: matchFrac 0.5211..0.7093; transitionMean 0.0212..0.0497 across 15 static all-on records.
- after overlay: matchFrac 0.2593..0.5261; transitionMean 0.0215..0.0490 across 15 static all-on records.

| arm | condition | level | overlay color end from target | platform-hull colored / total |
|---|---|---:|---:|---:|
| after | high-all-on | L102 | 1.097 | 0 / 321 |
| after | high-all-on | L29 | 1.079 | 0 / 326 |
| after | high-all-on | L37 | 1.079 | 1 / 318 |
| after | high-all-on | L76 | 1.097, 1.077 | 27 / 602 |
| before | high-all-on | L102 | 1.097 | 0 / 321 |
| before | high-all-on | L29 | 1.079 | 0 / 326 |
| before | high-all-on | L37 | 1.079 | 1 / 318 |
| before | high-all-on | L76 | 1.097, 1.077 | 27 / 602 |
| after | desktop-1280-high-all-on | L102 | 1.077 | 0 / 362 |
| after | desktop-1280-high-all-on | L29 | 1.079 | 1 / 360 |
| after | desktop-1280-high-all-on | L37 | 1.079 | 0 / 361 |
| after | desktop-1280-high-all-on | L76 | 1.077, 1.077 | 35 / 673 |
| before | desktop-1280-high-all-on | L102 | 1.077 | 0 / 362 |
| before | desktop-1280-high-all-on | L29 | 1.079 | 1 / 360 |
| before | desktop-1280-high-all-on | L37 | 1.079 | 0 / 361 |
| before | desktop-1280-high-all-on | L76 | 1.077, 1.077 | 35 / 673 |
| after | mobile-high-all-on | L84 | 1.078, 1.08 | 27 / 717 |
| before | mobile-high-all-on | L84 | 1.078, 1.08 | 27 / 717 |
| after | mobile-balanced-all-on | L84 | 1.078, 1.08 | 19 / 458 |
| before | mobile-balanced-all-on | L84 | 1.078, 1.08 | 19 / 458 |
| after | mobile-battery-all-on | L84 | 1.078, 1.08 | 10 / 302 |
| before | mobile-battery-all-on | L84 | 1.078, 1.08 | 10 / 302 |
| after | balanced-all-on | L37 | 1.079 | 3 / 250 |
| after | balanced-all-on | L76 | 1.097, 1.097 | 19 / 458 |
| before | balanced-all-on | L37 | 1.079 | 3 / 250 |
| before | balanced-all-on | L76 | 1.097, 1.097 | 19 / 458 |
| after | battery-all-on | L37 | 1.079 | 2 / 250 |
| after | battery-all-on | L76 | 1.097, 1.097 | 19 / 458 |
| before | battery-all-on | L37 | 1.079 | 2 / 250 |
| before | battery-all-on | L76 | 1.097, 1.097 | 19 / 458 |
