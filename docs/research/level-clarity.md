# Level clarity — fewer roads, no crossings, three choices

**Problem.** Night-level screenshot: forts with 5–6 roads and many crossing roads. Kids (~7+) get choice overload and the map is unreadable.

## Measured before (200 levels)

- 26 levels had a fort with degree ≥ 5 (12, 29, 37 had degree 6).
- 108 levels had straight-chord crossings; 99 of those had none covered by a bridge/tunnel.
- links/forts up to 1.8; up to 6 direct first moves; balloon levels up to 14 first moves (164, 165, 174).

## Why these thresholds

- **Working memory.** Children around 7 hold roughly 3 items (Cowan 2001: ~4 for adults, fewer for children; Gathercole et al. 2004 on child working memory). Budget: ≈ 3 visible choices.
- **Hick's law** (Hick 1952; Hyman 1953): decision time grows with the log of the number of equally likely options. Fewer simultaneous options → faster, calmer decisions.
- **Edge crossings are the strongest graph-readability cost** (Purchase 1997/2002, "Which aesthetic has the greatest effect on human understanding?"; Ware et al. 2002 on path following). Planar maps win.
- **Progressive disclosure** (Nielsen; Tower-War-style mobile games): introduce one new thing at a time, small first levels of a new mechanic (~6 forts, 5–6 roads).

## Rules (enforced for all 200 levels by `tests/level-clarity.test.js`)

| # | Rule |
|---|------|
| R1 | Max fort degree ≤ 3 in chapters 1–2, ≤ 4 from chapter 3 (a 5th road only if it is a bridge/tunnel, chapter 7+). |
| R2 | 0.75 ≤ links/forts ≤ 1.40. |
| R3 | Direct first moves (player fort → non-player fort over a link) ≤ 3. Chapters 1–2 ship at ≤ 2. |
| R4 | Chapters 1–6: zero crossings between straight chords. Chapters 7–10: at most 2, each involving a bridge/tunnel link. The shipped campaign has 0 everywhere. |
| R5 | At most 1 balloon fort. A player-owned balloon needs ≤ 8 forts and (n−1) + direct moves ≤ 9. |
| R6 | Graph connected; every level has a player and an enemy fort. |

Test failures list `level id: rule: offending links`. Metrics live in `tests/helpers/level-graph-metrics.mjs`; `node tools/level-clarity-report.mjs [--root <dir>]` prints the per-chapter table.

## How the levels were fixed

- **Generator (41–200).** `src/levels/clarity.js` (`clarifyLinks`) thins the pattern links after geometry validation: drop the link with most crossings (longest first), cap degree at 3, cap direct first moves at 3 (dropping a direct road to a foe another player fort also touches first, so every enemy keeps one front), cap links/forts at 1.3, always keep the graph connected (repair with the shortest non-crossing link). Towers never move, so all spacing/clearance rules still hold. Chapters 7–10 reuse the same graphs, so they are planar too and bridges/tunnels are pure speed shortcuts, not crossing covers.
- **Second start `q`.** It used to get a spoke to every enemy (fan-out + crossings). It now keeps ≥ 1 direct front and a road path to every enemy.
- **Balloons (ch 9–10).** One launchpad fort. The second start `q` is the launchpad only on small islands (≤ 8 forts, ≤ 9 first moves); otherwise the neutral fort nearest the player's start, so the child sees one clear goal instead of 10–14 sky-drops at once.
- **Authored 1–40.** 28 levels got 1–4 roads removed (or one re-pointed), hand-tuned where the automatic result broke balance (5, 10, 12, 14, 23, 24, 28, 29, 31, 36, 37). Names, ids, troops and chapter themes are unchanged; only `links` changed.

## Bigger later islands

The owner allows larger late islands. Coordinates are normalized 0..1 and the camera fits the whole board, so more forts or wider spacing means smaller forts/labels on portrait phones. This pass keeps fort counts as they were (≤ 10, spacing ≥ 0.24 between linked forts) and spends the freed visual space on clarity instead. Growing to 10–12 forts is compatible with R1–R6 (growth by space, not density) but needs a camera-pan check on mobile portrait first — not done here.

## Balance after the pass

See the before/after tables in the commit message / report: all levels remain winnable at live parity; chapters 1–2 are ~15–20 % slower on average (fewer shortcuts), later chapters 0–30 %. Residual non-win cells at battle 0: L33 (casual), L34 (careful), L36 (casual) — the baseline already had L32/L33 residuals; levels 41–120 stay all-win on default and holdout generator seeds (`tests/levels-extra.test.js`).
