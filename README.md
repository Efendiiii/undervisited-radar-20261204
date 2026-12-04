[![make.fun](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/competitions/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Efendiiii/undervisited-radar-20261204/rank.svg)](https://make.fun/competitions/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/Efendiiii/undervisited-radar-20261204/reward.svg)](https://make.fun/competitions/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

# Undervisited Radar

Offline, deterministic ranker for the next Roblox breakout. Reads one
snapshot (`.in`) of undervisited games (total visits < 25,000) and writes
a ranked shortlist of game ids to `<id>.out`.

## How it ranks

- Fading-spike trap: a game whose biggest day dwarfs its baseline and is
  already decaying is projected flat from its baseline, not from the spike.
- Otherwise a robust Theil–Sen trend on log daily visits (non-zero days)
  is extrapolated 30 days out (rate capped at 0.20/day). Young launches
  (< 7 non-zero days) use a fixed 0.05/day rate — the launch ramp is
  never extrapolated.
- A quality multiplier nudges the projection by favorites rate and
  average session length.
- A breakout-free week is detected from platform drift (last-day /
  first-day total visits) and the median second-half / first-half ratio;
  in such a week the output is an empty ranking.
- Pick count adapts to the estimated number of breakouts:
  `min(10, max(2, count(proj ≥ 180,000) − 1))`, ordered by projection
  desc, ties by game id asc.

## Run

`node main.ts` with `MAKEFUN_INPUT_DIR` (default `/input`) holding one
`.in` snapshot and `MAKEFUN_OUTPUT_DIR` (default `/output`) for the
`<id>.out` result. Node standard library only; no network, no randomness,
no dates — running twice on the same input is byte-identical. The ranked
shortlist holds 2–10 game ids, fewest when few games clear the bar.
