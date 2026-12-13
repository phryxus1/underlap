# Decisions

Newest milestone last. Each entry: what was chosen, and why.

## M0 (v0.1.0, 17 Nov 2026)

**Name and look.** The project is called *Underlap* (an underlapping run: the
inside run a full-back makes while the winger holds the width). The logo is
that run drawn as a tactics-board arrow. Palette: deep petrol green "night
pitch" surfaces, chalk-white text and hairlines, one floodlight amber accent.
Type: Big Shoulders (condensed, scoreboard feel) for headings and big numbers,
Hanken Grotesk for everything else, both vendored as variable fonts so the
site works offline. No purple/green/cyan, to stay clear of FPL's own identity.

**Python dependencies: one (`certifi`).** Everything uses the standard library
(`urllib`, `http.server`, `unittest`). `certifi` is included because Python
from python.org on macOS cannot verify HTTPS certificates out of the box, which
would make the very first fetch fail for a beginner. It is optional at runtime:
if it is missing the default certificates are used.

**Dependencies go in a project-local `.venv/`.** `run.py` creates it and
re-launches itself inside it. Installing into the system Python fails on
Homebrew/Linux Pythons ("externally managed environment") and can clash with
other projects. If the environment cannot be created, the app carries on
without it.

**Tests use `unittest`, not pytest.** No extra dependency, and
`python -m unittest discover -s pipeline/tests -t .` works on any Python.

**Raw API replies are cached in `history/cache/`, and the build reads only the
cache.** This gives "fall back to the last good data" for free: a failed
download leaves the old file in place. It also makes `--sample` trivial: the
test fixtures folder uses the same file names as the cache.

**Finished gameweeks are downloaded once.** `event/{gw}/live/` and past picks
are skipped when the gameweek is `finished` and `data_checked` and the file
exists. First run: about 30 requests. Later runs: about 8.

**If `bootstrap-static` fails, the fetch stops immediately.** The API is almost
certainly down or unreachable, and trying 30 more endpoints with retries would
only slow the user down and hammer a struggling server.

**Fetch runs before the server starts.** Simpler than serving first and
filling in data afterwards, and the first screen the user sees has real data.
The in-app Refresh button uses a background thread with progress via
`/api/status`.

**Snapshots: one file per UTC day**, overwritten by later runs the same day.
FPL prices change once a day, so finer detail adds nothing. About 25 KB per day.

**Packed tables for large lists** (`players`, `fixtures`, `live`):
`{"fields": [...], "rows": [[...]]}`. `players.json` is about 205 KB instead of
about 650 KB as objects, and unpacking is one small function.

**Field names match the FPL API.** Only types are changed (numeric strings to
numbers). A future maintainer can use any FPL API reference without a mapping
table.

**The league table is computed from fixtures.** This season the API's team
`played/win/points` fields are all zero.

**Two rule values come from `config.json` because the API does not publish
them:** the 4-point cost of an extra transfer and the defensive-contribution
thresholds (10 for defenders, 12 for midfielders and forwards). Everything else
in `rules.json` is read from `bootstrap-static`. `rules.from_config` lists the
exceptions.

**Free transfers are estimated from history** (`estimate_free_transfers`):
+1 per gameweek, capped at `1 + max_extra_free_transfers`, unchanged in
Wildcard and Free Hit weeks. Checked against the user's real history: the rule
reproduces every hit taken (only gameweek 10, one extra transfer). The value is
flagged `estimated` because FPL occasionally grants one-off top-ups.

**Front end: Preact + htm, vendored as one 13 KB file.** Components without a
build step. All imports go through `site/js/lib/preact.js` so the vendored file
can be swapped in one place. Routing uses the URL hash (`#/players`) so it
needs no server configuration and works on static hosting.

**Local server hardening.** Binds to `127.0.0.1` only. Requests with a foreign
`Host` header are refused (DNS rebinding), and `POST /api/refresh` is refused
if its `Origin` is another website. All responses are `Cache-Control: no-store`
so a refresh is always visible.

**Port conflicts.** If our own server is already on the port, `run.py` just
opens the browser. If something else holds it, the next free port up to +9 is
used and printed.

**The site ships with sample data in `site/data/`.** Unzip, start with no
internet, and the site still opens (with a banner saying it is sample data).

**Player table shows FPL's own `ep_next` as "FPL xP"** until M1 replaces it.
Labelled as FPL's estimate so it is not mistaken for our model.

**Shirt images load from the official FPL image server with a fallback badge.**
Address templates live in `config.json` so they can be fixed without touching
code if the CDN changes.

**`tools/screenshot.py` added** (not in the original folder plan): a
headless-browser script used to check pages at desktop, light and phone sizes.
Needs Playwright and Chrome, which are *not* in `requirements.txt` because the
user never needs them.

## M1 (v0.2.0, 17 Nov 2026)

**Model structure.** Five small steps, one module each in `pipeline/model/`:
team ratings, expected minutes, player rates, points per fixture, and the
projection loop. Pure Python, no numpy: 672 players by 10 gameweeks takes about
0.1 s, and the full walk-forward backtest about 0.5 s, so both run on every refresh.

**Team ratings** are multiplicative attack/defence ratings fitted by iteration
on each match's performance (70% xG, 30% actual goals), recency-weighted
(half-life 10 matches) and shrunk towards a prior (weight 4 matches). The prior
comes from FPL's `strength_overall_home/away`, the only strength fields that
are filled in this season. The backtest liked a strong prior slope (0.40), which
says FPL's own ratings carry real information early in a season.

**Team xG per match is the sum of player xG** from the live gameweek files,
linked to fixtures through `explain[].fixture`. A player's current club is
assumed for past matches; mid-season movers are skipped for team sums.

**Expected minutes** look at the team's last 6 matches with weights 1, 0.45,
0.2... The backtest clearly preferred fast decay (0.45 over 0.7): last week's
line-up is the best guide to this week's. A flagged player's most recent
absences are ignored when measuring how much he plays when fit.

**Availability** uses FPL's `chance_of_playing_next_round` for the next
gameweek without exception, then a return date parsed from the news text
("Expected back 29 Nov"), or a gradual recovery curve when no date is given.

**Player shares, not raw rates.** Goals = share of team xG while on the pitch x
the team's expected goals in that fixture, so fixture difficulty flows through
automatically. Shares are shrunk towards a prior fitted by position and
**season-start price** (not current price, which would leak recent form).
Penalties are not modelled separately: takers' xG shares already include them.

**Assists are scaled** by the league-wide ratio of FPL assists to xA (FPL awards
assists that xA does not count).

**Clean sheets:** Poisson `exp(-expected goals against)` times 1.1. Plain
Poisson predicted about 17% too few clean sheets in the backtest, a known
weakness of independent Poisson scores at 0.

**Defensive contribution:** probability of reaching the threshold from the
player's per-90 rate using an over-dispersed count (variance 1.5 x mean),
blended 50/50 with how often he has actually reached it in 60+ minute games.
Plain Poisson under-predicted these points by about 20%.

**Bonus:** per-90 rate shrunk to a position-and-price prior, nudged by fixture
quality. Simple, and calibrated within about 10% (slightly high).

**Three rule constants are in `params.py`, not the API:** -1 per 2 goals
conceded, +1 per 3 saves, 60 minutes for the second appearance point. The API
gives the point values but not these divisors. Defensive-contribution
thresholds (10 / 12) were confirmed against the real data: every award in
gameweeks 1-10 had at least 10 (defenders) or 12 (others) actions.

**The ten real gameweeks are now the test fixtures** (`pipeline/tests/fixtures/`,
6.6 MB unzipped, about 1 MB in the zip). Sample mode therefore shows realistic
projections, and the tests assert that the model beats the baseline on real data.

**Model runs before the site build** in `refresh.py`, so `meta.files` can list
`projections`. A model failure is reported in `status.json` and never blocks
the rest of the refresh.

**Players page defaults to sorting by xPts over the next 5 gameweeks.** The
two rarely-used columns PPG and Bonus were dropped to make room for xPts, xPts
next 5 and xMins.

**Themes.** Colours moved from `tokens.css` to `themes.css`, one block per
theme, selected by `<html data-theme>`. Five ship: Floodlight (default), Chalk,
Midnight, Claret, Programme. The picker's swatches carry `data-theme`
themselves, so each preview reads its own block and adding a theme needs only
a CSS block and one line in `js/lib/theme.js`. Default theme is in
`config.json` (`appearance.theme`); the user's pick in the browser overrides it.

**Feature research.** `FEATURES.md` lists what Solio, FPL Review, LiveFPL,
fpl.team, Fantasy Football Hub, FPL Copilot and others offer and maps each
item to a milestone or marks it not possible for free (bookmaker odds, Opta
event data, human line-up predictions, AI chat).

## M2 (in progress)

**Selling prices** are rebuilt from the gameweek-1 squad at start prices plus
every transfer in time order, skipping Free Hit weeks. Selling price = purchase
+ floor(profit x (1 - `sell_on_fee`)). Future price changes are not modelled:
a player bought in the plan sells for what he cost.

**Free transfers in chip weeks:** a Wildcard or Free Hit week leaves the saved
count unchanged (no +1). This is the only rule that reproduces the user's real
GW10 hit, so the planner and `estimate_free_transfers` both use it.

**One planner engine** (`site/js/lib/plan.js`), pure and tested under node,
used by the page and (next) by the solver to check every result. The
legality checker is `squadProblems()` there rather than a separate file.

**Best XI is greedy** (fill each position's minimum with its best players,
then the best of the rest within the maximums), which is optimal for FPL's
formation rules. Bench order: goalkeeper first, then by projected points.
Captain defaults to the highest projected starter unless the user picks one.

**Plans live in the browser's localStorage** (key `underlap.plans`) with
export/import as JSON files for backup or moving between browsers.

**Solver: HiGHS in the browser, CPLEX LP text.** One model over the horizon
with squad, line-up, captain, buy and sell binaries per player per week, plus
integer free transfers, hits and unused transfers. "A hit is only possible when
no free transfer is left unused" is enforced with one binary per week, so the
solver cannot pay a hit to bank a transfer. Free Hit weeks use a separate
one-week squad bounded by the main squad's selling value plus bank.
The objective subtracts `ftValue` per free transfer used (default 1.5): a
transfer has to gain more than that to be made rather than saved.

**Pool pruning:** current squad + locked + per position the top N by horizon
points (8 GK, 22 DEF, 24 MID, 14 FWD) and the top third of that by points per
£. About 100-110 players: a 5-week solve takes about 4 s in node, 5-6 s in Chrome.

**Alternative paths:** re-solve with a constraint that the first week's
purchases must differ from every earlier answer.

**Line-up and captain after a solve are chosen by the planner engine**, not
taken from the solver, so they are exactly optimal for the final squad and
stay correct if the user edits the plan. (The solver's 0.5% optimality gap
otherwise produced the odd sub-optimal captain in later weeks.)

**Rate my team** = 100 x unchanged squad's points / best squad's points over
the next 5 gameweeks (wildcard solve, same budget). 93 for the user's squad on
17 Nov. It is a relative score, not a probability.

## M3 (in progress, v0.4.0)

**Charts are hand-drawn SVG** (`site/js/components/line-chart.js`, ~40 lines)
instead of a library: no download, themes apply through CSS variables, and it
covers everything needed so far. Rank uses a log scale, inverted.

**Fixture colours** use Underlap's numbers when projections exist: expected
goals scored (attack) or clean-sheet chance (defence), cut into five bands so
the existing FDR colours can be reused. FPL's own 1-5 rating is a third view.

**Routes** use short words (`#/matches`, `#/season`) while the flag and page
ids keep the names from the brief (`projections`, `history`).

**Price changes use FPL's own new fields** (`price_change_percent`,
`price_change_projections`) rather than a home-made predictor. Meaning
inferred from the 17 Nov data: values run -99 to +98, projections cross ±100
when a change is expected (e.g. Gomez 100.6 two nights ahead, likelihood 5).
Not yet confirmed against an observed overnight change: check with two days of
snapshots and adjust the page text if the reading is wrong. Snapshot-based
history only exists in live mode (sample mode has no snapshots).

## Backtest results

Walk-forward on the user's real data, gameweeks 4-10 of 2026/27 (2,686
player-gameweeks; players with minutes in any of the previous 3 gameweeks).
Each gameweek is predicted using only earlier gameweeks, with injury flags
switched off (historical flags are not available). Baseline = mean points over
the previous 4 gameweeks ("form").

| | Model | Form baseline |
| --- | --- | --- |
| MAE, active players | **1.828** | 2.031 |
| RMSE, active players | **2.640** | 2.923 |
| MAE, all players | **1.101** | 1.221 |

The model is 10.0% better on MAE and wins in every one of the seven gameweeks.
Mean bias is +0.03 points per player.

Points per active player per gameweek by source, predicted vs actual:
appearance 1.33 / 1.28, goals 0.32 / 0.31, assists 0.16 / 0.18, clean sheets
0.38 / 0.39, goals conceded -0.12 / -0.11, saves 0.03 / 0.03, bonus 0.18 / 0.16,
defensive contribution 0.17 / 0.19, cards -0.11 / -0.12. Appearance runs high
because the backtest cannot see who was injured.

Parameter sensitivity was checked one at a time (halve / double each). Only
minutes decay and the strength-prior slope moved MAE by more than 0.01; the
rest are flat, so the defaults are not finely tuned to these seven gameweeks.
Reproduce with `python -m pipeline.model.backtest`.

### Backtest re-run on real data to GW14 (13 Dec 2026, v0.10.0)

GW15 was still in progress, so the walk-forward test covers GW4–14 (11 weeks,
4,177 predictions). No parameters were changed.

| | Model | Form baseline |
| --- | --- | --- |
| MAE, active players | **1.872** | 2.042 |
| RMSE, active players | **2.699** | 2.953 |
| MAE, all players | **1.110** | 1.208 |

8.3% better on MAE (was 10.0% on GW4–10) and the model wins all 11 weeks. The
lead is smaller in GW11–14 (1.94–2.05 vs 1.99–2.13) than in GW4–10; worth a
look at the minutes decay if GW15–18 narrow it further. Bias +0.05 points.
Per source, predicted vs actual: appearance 1.34 / 1.30, goals 0.33 / 0.32,
assists 0.17 / 0.19, clean sheets 0.38 / 0.38, bonus 0.19 / 0.16, defensive
contribution 0.18 / 0.19.

**Free-transfer estimate checked against real hits to GW15.** The user's
history: GW10 2 transfers (-4), GW11 1, GW12 0, GW13 2 (no hit), GW14 1, GW15 0.
The rule (+1 a week, cap 5, WC/FH weeks unchanged) gives 1, 1, 2, 1, 1 free
transfers for GW11–15: every week matches, and it predicts 2 for GW16.

## Hosting (v0.10.0, 13 Dec 2026)

**One Cloudflare Worker with static assets, not Cloudflare Pages.** The brief
suggested Pages. A Worker serves the same `site/` folder for free and adds four
things Pages would need extra parts for: the privacy check runs in front of every
file (`run_worker_first`), the `/api/*` endpoints live in the same place, an
hourly cron trigger is built in, and Cloudflare's own docs now steer new projects
to Workers. The site is at `https://underlap.<subdomain>.workers.dev`.

**Deployed from GitHub Actions with `wrangler deploy`, not Cloudflare's Git
integration.** Pages' Git builds are capped at 500 a month; a data refresh every
3 hours plus deadline days would get close. Direct deploys have no such cap and
only upload changed files.

**Fetched data is not committed.** Committing `bootstrap-static` (1.8 MB) on every
run would add over half a gigabyte of history a month. The workflow keeps
`history/cache`, `history/snapshots` and `site/data/top1k.json` in the Actions
cache (restored at the start of each run, saved at the end). Price snapshots are
the only history that can't be re-downloaded, so the daily run also commits
`history/snapshots/` to the repo. If the Actions cache is evicted, the next run
simply downloads every gameweek again (64 requests, about 30 seconds).

**FPL answers GitHub's runners.** Confirmed on the first run (13 Dec 2026): 64
requests, no refusals. The Worker-as-fetcher and laptop-push fallbacks were not
needed.

**Schedule and budget.** GitHub cron every 3 hours (`10 */3 * * *`), plus the
Worker's hourly cron asking for an extra run in the 24 hours before a deadline
(skipping hours GitHub already covers), plus one daily run at 05:25 UTC with the
top-1K sample (after FPL's overnight price changes, so that day's snapshot has
the new prices). A normal run takes about 1 minute of runner time (billed 1–2),
the daily one about 10. Estimate per month: 240 × 2 + ~80 deadline runs × 2 +
30 × 10 ≈ 950 of the 2,000 free minutes. Each run writes its numbers to the job
summary, so it's easy to check.

**Privacy: a password first, Cloudflare Access optional.** Access needs a Zero
Trust organisation, and Cloudflare may ask for a payment card to create one
even on the free plan; the brief says no paid anything and Anish is new to all
of this. So the Worker asks for a password (HTTP Basic auth, any user name,
compared in constant time) stored as a Worker secret. If `ACCESS_TEAM_DOMAIN`
is set, a valid Access token (signature checked against the team's published
keys, issuer, expiry, optional email list) also lets you in. With neither set,
the Worker refuses everything (fails closed). Every response also carries
`X-Robots-Tag: noindex` and the page already has a `noindex` meta tag.

**Refresh button = `workflow_dispatch` through the Worker.** The GitHub token
(fine-grained, this repo only, Actions + Contents read/write) is a Worker
secret; the browser never sees it. `/api/status` reports the latest run and the
step it's on, so the button shows real progress. POSTs must come from the
site's own origin.

**Saved plans sync through the repo.** `GET/PUT /api/plans` reads and writes
`plans/plans.json` in the private repo with the same token (commit message has
`[skip ci]`, and `plans/**` is excluded from the push trigger). Each plan has
`savedAt`; the newer copy wins and deletions leave a tombstone. Considered a
private Gist: it would need a second token scope for no gain. Cloudflare KV
would also work but adds another thing to set up.

**One-time setup is in `SETUP_WEBSITE.md`**: four GitHub secrets
(`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `DISPATCH_TOKEN`,
`SITE_PASSWORD`) and one manual run. Until the Cloudflare secrets exist, the
workflow still fetches and checks the data and skips the deploy with a warning.

**Debug data branch.** Running the workflow with `share_data` ticked force-pushes
the downloaded cache and built `site/data` to an orphan `ci-data` branch. That's
how a build workspace that can't reach FPL gets real data.

**Change, same day: the site is open to view (user's decision).** Anish said the
site holds nothing personal and the address won't be shared, so viewing needs no
password or Access. `SITE_PASSWORD` and Access still work if set later (the guide
keeps them as an optional section), but with neither set the Worker now serves
everyone instead of failing closed. `noindex` stays (meta tag + `X-Robots-Tag`).
What stays protected are the actions that use the GitHub token: Refresh / top-1K
(`workflow_dispatch`) and saving plans (`PUT /api/plans`). They need the
`EDIT_KEY` secret, sent as `X-Underlap-Key`; the browser asks for it once per
device (`apiWrite` in `js/lib/data.js`, kept in localStorage). Reasons: an open
dispatch endpoint could burn the free Actions minutes, and an open PUT could wipe
saved plans. Manual refreshes also have a 5-minute cooldown after the last run,
key or no key. If `EDIT_KEY` is left unset, those actions are open too (the
workflow prints a notice).

## 38-gameweek planner (v0.11.0, 13 Dec 2026)

**Projections run to GW38** (`params.horizon = 38`). The model already computes
every fixture from the club ratings, so far weeks use exactly the same formula
the Fixtures page used for its ratings-only weeks; nothing new was needed in the
maths. Cost: about 1 s for the whole refresh, `projections.json` 114 KB → 204 KB
(weeks after the 10th are rounded to 0.1).

**"Reliable" = the first 10 weeks** (`params.reliable_horizon`, written as
`reliable_events`). Later tabs (planner, Matches) are faded with dashed borders,
and the week panel says the numbers are rough. Ten matches the old horizon, where
the backtest was done.

**Solver horizon max 12, default stays 6.** Measured on the real GW16 data: 6
weeks 4.0 s, 8 weeks 4.1 s, 12 weeks 4.9 s (the pool pruning keeps it small), so
12 is affordable. Manual planning, totals, bank and free transfers run across
every week to GW38 (the engine already replayed every week in `ctx.events`).

**Replacement list sorts by the next 10 weeks**, not to GW38: with 23 weeks left,
"to the end of the season" would favour long-term holds over the transfer the
user is actually making.

**Second chip set.** Chip windows come from `rules.chips` (API: first set
GW1/2–19, second GW20–38). `availableChips` already checked windows, so a
first-set Wildcard doesn't use the second; a node test now proves it with the
real windows, plus a full plan with all four second-set chips to GW38. The
planner flags GW20 "Chips reset" and explains it in the week panel.

## Hosting, revised: public repo + GitHub Pages first (v0.12.0, 13 Dec 2026)

**Anish's decision:** no Cloudflare for now. The repo is made public and the
workflow publishes `site/` to GitHub Pages at https://phryxus1.github.io/underlap/.
The Cloudflare Worker hosting stays in the repo, working and documented as an
optional later step in `SETUP_WEBSITE.md`; the workflow still deploys there too
whenever the `CLOUDFLARE_*` secrets exist.

- **Why it's acceptable:** the site holds only public FPL data, and Anish won't
  share the address. GitHub Pages for private repos needs a paid plan.
- **Checked before going public:** every commit and file was scanned for tokens,
  keys and email addresses; there were none (only the guide's text "starts with
  `github_pat_`"). Commit author is Claude's noreply address. The data files do
  carry names that FPL itself publishes (Anish's manager name, mini-league
  members), the same as anyone can see on the FPL site.
- **Visibility and the Pages source can't be changed from the build workspace**
  (GitHub settings writes are blocked there), so they are the user's three clicks
  in `SETUP_WEBSITE.md`.
- **Hourly refresh.** Public repos have unlimited Actions minutes, so the cron is
  now every hour (`10 * * * *`) and the Worker's deadline-day extra runs switch
  themselves off (`GITHUB_SCHEDULE_EVERY_H = 1`). About 35 FPL requests an hour.
  The daily top-1K sample keeps running.
- **No Refresh button on Pages.** There is no server, so `/api/status` 404s and
  the button hides itself (existing behaviour). The top bar reads "Updated X ago ·
  refreshes every hour", from `meta.refresh_schedule`, which the workflow sets
  through the `UNDERLAP_SCHEDULE` environment variable.
- **Plans stay in localStorage** with export/import on Pages (`syncPlans()` sees no
  `/api/plans` and does nothing).
- **noindex on Pages:** the page's meta tag plus a `robots.txt` that disallows
  everything (Pages can't send headers).
- **Pages artifact** is a copy of `site/` without `js/tests` (`_site/`, with
  `.nojekyll`), deployed by a second job with `actions/deploy-pages`.

## Wildcard / Free Hit timing (v0.12.0)

`site/js/lib/solver/timing.js` + the "Wildcard and Free Hit timing" panel in the
planner. For one chip window at a time: candidates are the next (up to 5) weeks
from the selected tab where the chip is still playable; solve once without the
chip, once per candidate; score every answer with the planner engine over the
SAME weeks (from the tab to the last candidate + 3, max 12), undecayed, so
gains are comparable. The +3 tail lets a late Wildcard's new squad pay off; a
chip's option value beyond that isn't counted (the panel says so). The solver
settings for hits and saved-transfer value are reused; decay is forced to 1.
Solves run one after another in the Web Worker with a progress bar. First real
run (GW16 data, 13 Dec): Wildcard GW16 +7.8, GW17 +4.3, GW19 +1.4, GW18 -0.5
over GW16–22, 4 solves + baseline in about 15 s.

Plan sync now asks `/api/status` for `plans_sync` before touching `/api/plans`,
so the laptop server and GitHub Pages make no failing requests.

## Editable projections (v0.13.0)

Overrides live in the plan (`plan.overrides[id] = {xpts: {"<event>": n}, mins}`),
keyed by gameweek rather than by position in the projections array, so they
stay on the right week when the projections roll forward after a deadline.
`makeContext` applies them, so the planner, the transfer suggester, chip timing
and Rate my team all use them (the Web Worker gets the already-overridden
numbers). Minutes are not modelled separately in the browser: "Minutes a game"
scales each week's projection by your minutes / the model's minutes (capped at
1.5x; weeks the model has the player out stay 0) and writes those as xPts
overrides. Approximate (appearance points don't scale linearly) but simple and
visible: the numbers it writes are in the boxes to adjust. Edited cards show a
`*` after their points. Editing is in the selected player's panel in the
planner; the Players page doesn't edit (yet).

## Move-a-fixture what-if (v0.14.0)

Chosen: scale and move, in the browser, no new pipeline output. A club's
projection for a gameweek is split evenly over its matches that week; a moved
match carries its share to the new week (`movedXpts` in plan.js). A match with
no projected week (postponed, no date) uses the player's average per match.
Minutes in a new double aren't cut (the model uses 0.94 per match for doubles):
rough, and the panel says so. Considered per-fixture xPts in projections.json:
more exact, but it would roughly double the file for a what-if tool. Moves live
in `plan.fixtureMoves = [{fixture, to}]` (to = null means "no date yet") and go
through `makeContext`, so line-ups, the suggester and chip timing all see them;
the pitch's opponent labels move too.

## Plan comparison and watchlist (v0.15.0)

**Compare plans** (planner panel, `components/plan-compare.js`): the open plan
plus up to two saved ones, each evaluated with its own overrides and fixture
moves; next 10 weeks with the best of each week highlighted, totals for those
weeks and to GW38, and a "every planned move" list per plan (covers the
backlog's "plan summary list"). **Watchlist** (`lib/watchlist.js`): stars on
the Players page and in the planner's replacement list, "Watchlist only"
filters in both. Kept in localStorage, not in plans: it's about players, not a
plan, and it works the same on GitHub Pages.

## Player comparison, Teams page, blanks and doubles (v0.16.0)

- **Compare players** (Players page, "Compare" next to a name, 2–4 players):
  projected points for the next 10 weeks as lines, plus bars for price,
  points, minutes, xG/xA per 90, defensive contributions, bonus and ownership.
  Series colours are `--series-1..4` in `themes.css`, defined from each theme's
  own accent/info/good/bad, so all six themes work without new hex values.
- **Teams page** (`#/teams`, flag `teams`): likely XI per club = keeper with the
  most expected minutes next week, then the ten outfielders with the most,
  within the formation limits from `rules.positions`; plus FPL's set-piece
  order fields (penalties, direct free kicks, corners), and a first-choice table
  for every club. One page instead of two: both answer "who plays / who takes
  them" for a club.
- **Blanks and doubles** panel on the Fixtures page from `gameweeks.json`
  (`blank_teams`, `double_teams`) and undated fixtures, with which of the user's
  players each affects. None exist yet this season (checked 13 Dec), so it
  points to the planner's what-if.

## Mini-league awards (v0.17.0)

League page panel for the current gameweek: manager of the week, wooden spoon,
biggest climber and faller (league table), captain genius and fail (captain's
live points x multiplier), bench of the week, hit taker, biggest squad value,
chips played. Rival squads now carry the picks reply's `entry_history` (one
extra small object per rival; no new requests). The user's own squad is added
from `my_team` because rival fetching skips the user. Season-long awards
(most points from captains, etc.) would need every rival's picks for every past
week: 29 x 15 requests, so not done; noted in HANDOFF.

## Following managers and animations (v0.17.0)

**Following:** config `follow = {ids, auto_top: 5, max: 20}`. The browser can't
call FPL, so the list lives in `config.json` (editable on GitHub's website) and
the pipeline fetches `entry/{id}/` + current picks for each (about 12 requests
an hour with the default). `auto_top` follows the overall league's current
top 5 (one extra standings request) so the panel is useful with no setup.
Shown on the Top 1K page: rank, GW points, captain, chip, hits, squad overlap
with the user, expandable squad.

**Animations:** planner cards drop into formation row by row when the gameweek
tab changes (the pitch is keyed by gameweek; stagger from `--row` / `--k`);
the transfer suggester shows a sliding bar and pulsing gameweek chips while
it solves. Both are CSS only, so `prefers-reduced-motion` removes them.

## Import projections (CSV) (v0.18.0)

Brief item 5 (optional). The user picks a CSV they downloaded themselves; it's
parsed in the browser (`lib/imported.js`, no library) and kept in
localStorage, so nothing is fetched, scraped or stored in the repo. Players
match by FPL `ID`, else by name (accents and punctuation ignored, `Team` used
to break ties). Points columns: `16_Pts`, `GW16`, `16`, `16_xPts`. The blend
(their share 25/50/75/100%, default 50%) is applied once in `app.js` right
after loading, so every page, the planner, the suggester and chip timing use
it without knowing. Players or weeks the file lacks keep Underlap's numbers.
Typed team-number overrides (FPL Joe-style goals / clean-sheet %) were not
built: they would need the team-to-player step of the model in the browser;
left in HANDOFF as an idea.

## v0.19.0: colour review and model sweep (13 Dec 2026)

Colours: an automatic WCAG AA contrast check of every page in every theme
(`tools/contrast_check.py`) found 49 kinds of hard-to-read text. Main cause:
the accent colour was used as text, and in Chalk (amber) that is unreadable on
white. Added `--accent-text` (darker in Chalk and Programme), darkened faint
text in the light themes and lightened it in the dark ones, darkened the
"hardest fixture" red so white text reads on it, and gave Cyber dark text on its
red buttons. Also moved the last hard-coded colours from app.css into themes.css
(brief rule). Result: no failures. Checker kept in tools/ for future pages.

Model: swept 27 single-parameter changes, tuned on GW4-9, checked on GW10-14.
Every change moved later-week MAE by under 0.2% except `cs_calibration`
(1.0 looks 0.7% better), rejected because the clean-sheet component is already
calibrated (0.383 predicted vs 0.378 actual) and MAE favours predicting low.
Kept all params. Penalty model not built: it can't be backtested fairly with
free data, and penalty xG is already inside each player's xG share.

## v0.20.0: fixture chips on the planner pitch (13 Dec 2026)

User asked for the planner's fixtures to be more visible and colour-coded like
the Fixtures page, and for a judgement on whether it needed changing. It did:
the opponent was a line of small grey text ("CHE (A)") under the name, the
least visible thing on the card, with no difficulty at all.

Now each card shows one small chip per match in the Fixtures page's exact
colours (`.fdr-1..5`, so every theme already has them and they pass the
contrast check). Which measure: Underlap's own, not FPL's rating (the user
judges fixtures by real attacking/defensive numbers). Goalkeepers and defenders
are coloured by clean-sheet chance (the ticker's Defence view), midfielders and
forwards by expected goals (Attack view), because that is where each scores
points. Hover shows the number. Doubles show two chips (H/A dropped on phones
to fit); blanks say "No game". Moved fixtures (what-if) are coloured too. Band
logic moved to `js/lib/difficulty.js`, shared with the Fixtures page. Without
projections it falls back to FPL's 1-5 rating. v0.20.1: the Players page "Next 3" strip now uses the same rule (user agreed);
FPL's rating remains only as the Fixtures page's explicit "FPL difficulty" view.
