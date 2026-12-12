[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Hambaliii/token-radar-01-v4/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Hambaliii/token-radar-01-v4/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Launch Radar

Token Launch Radar ranks tokenless DeFi protocols by expected value: expected value = launch odds × implied value, where implied value = TVL × the winsorized median market-cap/TVL ratio of traded peers in the same category, shrunk toward the global ratio when a category has few peers. Three candidate adjustment terms — momentum, seasoning, and breadth — were each tested by held-out ablation on two independent splits (walk-forward and leave-one-category-out), and a term ships only if removing it worsens held-out error on both tests; seasoning survived (A=0.5, tau=450) while momentum and breadth were dropped, with their deltas printed in the dashboard. Launch odds are scored out of sample (held-out Brier and AUC, plus a leave-one-out calibration table), and every rank ships with a range from a seeded bootstrap of 60 replicates.

## Run

```sh
node main.ts --input <snapshot-dir-or-file> --output <output-dir>
```

Requires Node 24. There are no dependencies to install: the program uses only the Node standard library, reads a DefiLlama-style snapshot (a directory of snapshot files or a single snapshot file), and writes everything into the output directory:

- `board.json` — the full ranked board with every intermediate figure (comp ratio, factors, odds, expected value, equation, peers, farm plan, bootstrap rank range).
- `dashboard/` — a static, self-contained dashboard (`index.html` plus the generated `zdata.js` payload) that renders the integrity strip, held-out evidence, validation, odds calibration, top five, filterable board, and per-protocol detail panels.
- `screenshots/` — captured dashboard states for review.
- `dossier.json` — the evidence dossier: lane census, model coefficients, ablation deltas, validation splits, and calibration bins behind the printed board.

## Method

- **Lanes.** Every scanned protocol lands in exactly one lane: board (tokenless, priced and ranked), traded (already has a token and market cap — the ground truth), or set aside with a recorded reason (excluded category, superseded version, wrapped/staked form, or exchange product).
- **Comp table.** For each category, the comp ratio is the winsorized median mcap/TVL of its traded peers, shrunk toward the global ratio in proportion to peer count, so thin categories borrow strength instead of producing wild ratios.
- **Two-test terms.** Momentum (7-day TVL change), seasoning (protocol age), and breadth (chain count) each had to survive ablation on both the walk-forward split and the leave-one-category-out split; only seasoning did, so the shipped implied value is TVL × comp × seasoning factor.
- **Odds cohort.** Launch odds come from a cohort model over protocol features, evaluated strictly out of sample: held-out Brier score and AUC are printed on the dashboard, and the 10-bin calibration table is leave-one-out so no protocol grades its own forecast.
- **Bootstrap.** Rank ranges come from 60 seeded bootstrap replicates (seed 20261213) that resample the ground-truth set and reprice the whole board each time; the printed range is the spread of ranks a protocol takes across replicates.
- **Farm plan.** Each board row carries a six-step farm plan with a deposit band, per-chain gas expectations, setup and weekly minutes over a fixed horizon, and an EV/hour figure that assumes a 3% farmer share of the expected value.

## Deliverables

- `main.ts` — the Node 24 program: snapshot loading, lane assignment, comp table, term ablation, odds cohort, bootstrap, farm plans, and all output writers.
- `dashboard/index.html` — the static dashboard shell.
- `dashboard/app.css` — dashboard styling.
- `dashboard/app.js` — the dashboard renderer (board, lanes, filters, detail panels, peer scatter, calibration highlighting).
- `README.md` — this file.

<sub>Entered on [make.fun](https://make.fun/?ref=jjjfbbvm&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
