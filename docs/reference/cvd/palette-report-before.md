# CVD palette report

Simulation: Machado et al. 2009 (severity 1.0). ΔE = CIEDE2000. Targets: ΔE ≥ 15 per owner pair, icon contrast ≥ 3:1.

Minimum pair ΔE: **3.6** (arrows/flight wake (light), player vs neutral, protanopia). Failing pairs: 17.
Minimum icon contrast: **2.05:1** (player, protanopia). Failing: 9.

## Owner pairs (fill colour), ΔE2000

| pair | normal | protanopia | deuteranopia | tritanopia |
|---|---|---|---|---|
| player / enemy | 66.6 | 33.1 | 41.5 | 64.8 |
| player / enemy2 | 33.9 | 15.4 | **8.9** ✗ | 28.7 |
| player / enemy3 | 46.0 | 43.3 | 49.2 | 47.1 |
| player / neutral | 19.1 | 17.8 | 18.3 | 18.3 |
| enemy / enemy2 | 36.6 | 42.6 | 49.6 | 30.4 |
| enemy / enemy3 | 39.4 | 23.2 | **13.3** ✗ | 21.2 |
| enemy / neutral | 38.2 | **14.2** ✗ | 22.0 | 40.8 |
| enemy2 / enemy3 | 61.8 | 58.8 | 58.7 | 27.9 |
| enemy2 / neutral | 28.5 | 25.9 | 23.3 | 15.8 |
| enemy3 / neutral | 33.2 | 29.5 | 31.9 | 37.2 |

## Light tint (arrows, flight wake), ΔE2000

| pair | normal | protanopia | deuteranopia | tritanopia |
|---|---|---|---|---|
| player / enemy | 34.5 | 12.6 | 19.3 | 41.7 |
| player / enemy2 | 28.3 | 13.2 | 8.2 | 24.8 |
| player / enemy3 | 25.7 | 21.3 | 26.8 | 31.9 |
| player / neutral | 13.8 | 3.6 | 8.0 | 16.6 |
| enemy / enemy2 | 23.2 | 25.2 | 28.0 | 16.5 |
| enemy / enemy3 | 20.7 | 12.0 | 8.9 | 10.9 |
| enemy / neutral | 21.9 | 9.3 | 11.1 | 24.9 |
| enemy2 / enemy3 | 39.8 | 36.1 | 36.0 | 11.0 |
| enemy2 / neutral | 21.0 | 17.1 | 16.1 | 8.7 |
| enemy3 / neutral | 18.2 | 17.7 | 17.9 | 15.0 |

## Icon/number contrast on chip fill

| owner | icon | normal | protanopia | deuteranopia | tritanopia |
|---|---|---|---|---|---|
| player | #fffaf0 | 2.29 | 2.05 | 2.48 | 2.11 |
| enemy | #fffaf0 | 2.62 | 3.35 | 2.30 | 2.99 |
| enemy2 | #fffaf0 | 3.14 | 3.08 | 3.16 | 3.04 |
| enemy3 | #173f45 | 7.30 | 6.42 | 7.88 | 6.86 |
| neutral | #fffaf0 | 3.01 | 2.93 | 3.08 | 3.00 |

Shape + icon redundancy (LabelBatch OWNER_LABEL_STYLES): player pill+star, enemy tag+triangle, enemy2 square+square, enemy3 hexagon+sun, neutral cloud+diamond.
