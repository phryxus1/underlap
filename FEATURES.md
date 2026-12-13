# Feature backlog

What the paid and free FPL tools offer, and where each feature lands in
Underlap. Compiled 17 Nov 2026 from the public feature pages of Solio
Analytics, FPL Review, LiveFPL, fpl.team, Fantasy Football Hub, FPL Copilot,
Fantasy Football Fix / Scout and fpl.page. Underlap takes the ideas, not the
names, layouts or data of those sites.

Status: **done**, **M2** / **M3** / **M4** (planned milestone), or **no** (cannot be done for free).

## Projections

| Feature | Seen on | Status | Notes |
| --- | --- | --- | --- |
| Expected points per player, to GW38 (first 10 weeks marked reliable) | Solio, FPL Review, Copilot, FFHub | **done** (M1) | `pipeline/model/`, backtested |
| Expected minutes and start probability | Solio, FPL Review, fpl.team | **done** (M1) | from recent games, flags and news |
| Team goal, clean-sheet and win probabilities per fixture | fpl.page, Scout | **done** (M1 data), page in M3 | `projections.json` → `team_fixtures` |
| Points breakdown (where a player's xPts come from) | Solio | **done** (tooltip), fuller view M3 | |
| Edit a player's expected minutes or points yourself | Solio, FPL Review | M2 | overrides stored with the plan; planner and solver use them |
| Edit team strength | Solio | M3 | multiplier per team, re-projected in the browser |
| Move a fixture to another gameweek (blank/double what-if) | Solio | M2 | planner re-sums per-fixture xPts |
| Adjustable penalty takers | Solio | M3 | API gives `penalties_order`; model currently learns pens through xG share |
| Projections from bookmaker odds | Solio, FPL Review | **no** | odds feeds need paid plans or API keys |

## Planner and optimiser

| Feature | Seen on | Status | Notes |
| --- | --- | --- | --- |
| Pitch view, gameweek tabs, manual transfers, bank, free transfers, hits, selling prices | all planners | M2 | |
| Chips per gameweek, Free Hit reverting | all planners | M2 | chip list and windows come from the API |
| Multi-gameweek transfer solver (horizon, hits, value of a saved transfer, decay, lock/ban) | Solio, FPL Review, Copilot, fpl.team | M2 | HiGHS in the browser |
| Alternative transfer paths | Copilot, FPL Review | M2 | re-solve excluding the previous answer |
| Wildcard / Free Hit squad builder | all | M2 | |
| Several named drafts, compared side by side | fpl.team, LiveFPL, Fix | M2 | saved in the browser, export/import as a file |
| Plan summary (every planned move in one list) | LiveFPL | M2 | |
| Watchlist | fpl.team | M2 | |
| Rate my team (score and weak spots) | Copilot, FFHub, Scout | M2 | score out of 100 against the best possible squad for the same budget |
| Chip timing helper (best gameweek for each chip) | Copilot, FFHub | **done** for BB/TC; WC/FH to do | Chip timing panel in the planner |
| Captain picker | FFHub, Scout | M2 | top options by xPts, with ownership once the top-1K sample exists |
| Bench and rotation helper (pairs of cheap players whose fixtures alternate) | Fix, Scout, FFHub | **done** | Rotation finder on the Fixtures page |
| Robustness check (does the plan survive if projections are a bit wrong?) | Solio, FPL Review | M3 | re-solve with randomly nudged projections, report how often each move appears |
| "Decision tree" over uncertain events | Solio | M3 | simplified: compare plans under two scenarios |

## Stats pages

| Feature | Seen on | Status | Notes |
| --- | --- | --- | --- |
| Fixture ticker, own ratings, attack/defence split, sort by easiest run, custom gameweek range | fpl.page, Scout, LiveFPL, FPL Focal | **done** | any range to GW38 |
| Blank and double gameweek overview | FFHub | M3 | `gameweeks.json` already has blank/double teams |
| Player database with per-90 stats and 2-4 player comparison | FFHub, Fix | M3 | |
| Set-piece takers | FFHub | M3 | API fields `penalties_order` etc. |
| Likely line-ups (start probability per team) | fpl.team, FFHub, Fix | M3 | model-based only: no human team-news desk |
| Price change predictor with progress towards a rise/fall | LiveFPL, Fix, FFHub | M3 | from daily snapshots plus the API's new `price_change_*` fields; labelled an estimate |
| Bonus points, BPS and defensive contributions for the current gameweek | fpl.page, LiveFPL | M3 | as of the last refresh |
| My team history (points, rank, value) | all | M3 | |
| Season review: luck and decision quality (actual vs expected points, captain, bench and transfer calls) | FPL Review | M3 | uses each gameweek's xG to compute "deserved" points |
| Mini-league table, rival comparison, differentials | LiveFPL, FFHub, Fix | M3 | |
| Mini-league awards (best/worst transfer, captain, bench) | FFHub, Scout | M3 | |
| Template team and effective ownership from a top-1K sample | LiveFPL, Fix, FPL Review | M3 | optional once-a-day background job |
| Threats and differentials (who can hurt or help your rank) | LiveFPL | M3 | your squad vs sample ownership |
| Rank-tier stats (average score, captains, chips) | LiveFPL, Fix | M3 | for the sampled tier only |
| Follow chosen managers ("elite" teams) | FPL Review, Fix, Scout | M3 | list of team IDs in `config.json` |
| Opta heatmaps and detailed event stats | FFHub, Fix | **no** | licensed data |
| Human predicted line-ups, articles, expert reveals | FFHub, Scout | **no** | out of scope |
| AI chat assistant | Copilot, fpl.team, FFHub | **no** | needs a paid API; out of scope |
| Live rank during matches | LiveFPL and others | **no** | excluded by the brief |

## Look and feel

| Feature | Status | Notes |
| --- | --- | --- |
| Switchable colour themes | **done** | five themes; add your own in `site/css/themes.css` |
| Page transitions, counters, skeletons, micro-interactions | M4 | |
