# CVD palette report

Simulation: Machado et al. 2009 (severity 1.0). ΔE = CIEDE2000. Targets: ΔE ≥ 15 per owner pair, icon contrast ≥ 3:1.

Minimum pair ΔE: **16.0** (arrows/flight wake (light), player vs neutral, protanopia). Failing pairs: 0.
Minimum icon contrast: **3.03:1** (enemy, protanopia). Failing: 0.

## Owner pairs (fill colour), ΔE2000

| pair | normal | protanopia | deuteranopia | tritanopia |
|---|---|---|---|---|
| player / enemy | 66.5 | 34.1 | 42.1 | 65.0 |
| player / enemy2 | 36.0 | 21.9 | 16.5 | 27.9 |
| player / enemy3 | 47.9 | 45.4 | 51.4 | 45.6 |
| player / neutral | 18.2 | 16.6 | 17.1 | 17.4 |
| enemy / enemy2 | 40.3 | 46.8 | 55.4 | 36.6 |
| enemy / enemy3 | 42.1 | 26.2 | 16.4 | 23.2 |
| enemy / neutral | 37.9 | 16.1 | 23.4 | 42.5 |
| enemy2 / enemy3 | 71.2 | 67.0 | 67.7 | 35.8 |
| enemy2 / neutral | 30.2 | 28.2 | 26.7 | 16.5 |
| enemy3 / neutral | 35.8 | 32.4 | 35.1 | 37.5 |

## Light tint (arrows, flight wake), ΔE2000

| pair | normal | protanopia | deuteranopia | tritanopia |
|---|---|---|---|---|
| player / enemy | 36.0 | 22.6 | 25.2 | 45.3 |
| player / enemy2 | 27.5 | 19.4 | 16.0 | 22.2 |
| player / enemy3 | 31.1 | 30.0 | 33.3 | 33.8 |
| player / neutral | 17.4 | 16.0 | 18.6 | 18.8 |
| enemy / enemy2 | 30.3 | 33.1 | 35.5 | 26.3 |
| enemy / enemy3 | 25.6 | 19.3 | 16.5 | 16.3 |
| enemy / neutral | 29.0 | 17.8 | 16.0 | 31.0 |
| enemy2 / enemy3 | 53.1 | 48.8 | 48.7 | 21.6 |
| enemy2 / neutral | 36.1 | 35.7 | 34.5 | 17.4 |
| enemy3 / neutral | 16.6 | 16.1 | 16.0 | 16.6 |

## Icon/number contrast on chip fill

| owner | icon | normal | protanopia | deuteranopia | tritanopia |
|---|---|---|---|---|---|
| player | #173f45 | 4.80 | 5.09 | 4.61 | 5.10 |
| enemy | #173f45 | 4.10 | 3.03 | 4.86 | 3.56 |
| enemy2 | #fffaf0 | 4.03 | 3.90 | 4.12 | 3.82 |
| enemy3 | #173f45 | 7.81 | 6.83 | 8.51 | 7.15 |
| neutral | #173f45 | 3.70 | 3.59 | 3.77 | 3.66 |

Shape + icon redundancy (LabelBatch OWNER_LABEL_STYLES): player pill+star, enemy tag+triangle, enemy2 square+square, enemy3 hexagon+sun, neutral cloud+diamond.
