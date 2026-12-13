# Handoff

Read this first if you are continuing the build. It is kept current at every
checkpoint. The original brief is summarised in "Project brief" at the bottom.

**State (v0.20.1, 13 Dec 2026, GW15 in progress, GW16 next):** v0.9.2 plus hosted mode. The code is in the private repo
**phryxus1/underlap**. A GitHub Actions workflow fetches FPL data hourly and publishes `site/` to **GitHub Pages**
(https://phryxus1.github.io/underlap/, repo made public by the user's choice) and, only if the Cloudflare secrets exist, to a
Cloudflare Worker (optional; Refresh button and plan sync; edit key for writes); it is confirmed working up to the deploy step, which waits for the user's Cloudflare secrets
(`SETUP_WEBSITE.md`). Real data to GW15 checked: no page errors, free-transfer estimate matches every real week,
backtest GW4–14 still beats form in all 11 weeks. v0.11.0: projections and planner run to GW38 with far weeks faded and the second chip set from GW20. **v0.20.0/0.20.1:** planner cards and the Players page "Next 3" show colour-coded fixture chips (`js/lib/difficulty.js`; defenders by clean-sheet chance, attackers by xG; see DECISIONS). **v0.19.0:** colour review of all 11 pages in all 6 themes with `tools/contrast_check.py` (49 problems fixed, now none), and a parameter sweep of the model (no change worth making; see DECISIONS.md). `following.json` checked against real FPL data (13 Dec). **Next:** only optional items remain (M4 optional polish, model improvements below, Cloudflare checks if the user sets it up). Ask the user which they want.

## Next, in order (the brief's section 4; "continue" = first unchecked)

- [x] 1. Unpack, run tests, fetch GW16-era data, check everything works (done 13 Dec; nothing stale needed code changes).
- [x] 2. Website deployment: Worker + workflow + setup guide (done; user still has to do `SETUP_WEBSITE.md`).
- [x] 2a. (done 13 Dec, live) User makes the repo public and sets Pages source to GitHub Actions (SETUP_WEBSITE.md top section; settings writes are blocked from the build workspace). Then check the Pages URL loads with live data.
- [ ] 2b. Only if the user later sets up Cloudflare: open the site, check the edit-key prompt, Refresh button progress, plan sync between two browsers, and that the hourly deadline runs appear in the Actions list on a deadline day (Worker cron). Check minutes used at github.com/settings/billing after a week.
- [x] 3. 38-gameweek planner (brief 2b) (done v0.11.0, see DECISIONS): projections to GW38 with far weeks marked less certain, tabs for every remaining gameweek, solver horizon user-set (default 6–8, max ~12), totals/bank/FT to GW38, second-set chips from GW20 (chip windows from the API: first set GW1/2–19, second GW20–38).
- [x] 4. Wildcard / Free Hit timing (done v0.12.0: `lib/solver/timing.js`, `TransferChipTiming` in solver-panel.js, node-tested in `tests/timing.test.js`).
- [x] 5. Then the M2/M3/M4 backlog below (editable xMins/xPts DONE v0.13.0, fixture-move what-if DONE v0.14.0, draft comparison + watchlist DONE v0.15.0, player comparison charts + predicted line-ups + set-piece takers + blank/double overview DONE v0.16.0, mini-league awards (gameweek only; season-long would need every rival's past picks) DONE v0.17.0, following top managers + pitch/solver animations DONE v0.17.0). Backlog from the brief is complete; see item 6 and the unchecked boxes below for what's left.
- [x] 6. Optional: "Import projections (CSV)" done v0.18.0 (Players page, `lib/imported.js`). Not done: typed team-number overrides (would need the team->player model step in the browser). Never scrape.

## Hosted mode (v0.10.0)

```
.github/workflows/refresh.yml   job refresh -> uploads _site (site/ minus tests) -> job pages (actions/deploy-pages)
                                cron hourly + 05:25 UTC daily (top-1K + snapshot commit) + workflow_dispatch + push to main
                                restore actions/cache (history/cache, history/snapshots, site/data/top1k.json)
                                -> python3 run.py --fetch-only -> tools/ci.py check (job summary; fails the run at the end if FPL unreachable)
                                -> save cache -> npx wrangler@4 deploy (skipped with a warning until CLOUDFLARE_* secrets exist)
                                inputs: top1k (bool), share_data (bool: force-push cache + site/data to orphan branch ci-data)
wrangler.toml                   Worker "underlap", assets = ./site, run_worker_first, cron "40 * * * *"
worker/index.js                 guard(): open unless SITE_PASSWORD (Basic) or Access JWT is configured; editAllowed(): EDIT_KEY for POST/PUT;
                                 /api/status, /api/refresh, /api/top1k (dispatch),
                                /api/plans (GET/PUT plans/plans.json via contents API); scheduled(): extra run in the 24 h before a deadline
worker/worker.test.js           node tests (auth, JWT checks, deadline rule, noindex, foreign POST refused)
site/.assetsignore              keeps js/tests out of the deployed site
tools/ci.py                     top1k | check | secrets | prune (used by the workflow)
SETUP_WEBSITE.md                the user's one-time steps
```

Secrets (GitHub → Settings → Secrets → Actions): `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` (Edit Cloudflare
Workers template), `DISPATCH_TOKEN` (fine-grained PAT, this repo, Actions + Contents RW; becomes Worker secret
`GH_TOKEN`), `EDIT_KEY` (needed for Refresh / plan saving; the browser asks once per device). Optional secret
`SITE_PASSWORD` (locks the whole site). Optional variables: `ACCESS_TEAM_DOMAIN`, `ALLOWED_EMAILS`.

Front end in hosted mode: `/api/status` returns `{server: true, hosted: true, poll_ms, refreshing, progress.label
(current workflow step), schedule, last_run}`; `useRefresh` in `js/app.js` waits up to 60 s for GitHub to list a
requested run. `plans-store.js` `syncPlans()` merges by `savedAt` with tombstones (`mergePlans` is node-tested);
the planner calls it on open, save and delete. On the laptop `/api/plans` 404s and sync is a no-op.

**Getting real data into a workspace that can't reach FPL:**
`gh api -X POST repos/phryxus1/underlap/actions/workflows/refresh.yml/dispatches -f ref=main -F 'inputs[share_data]=true'`,
wait ~2 min, `git clone --depth 1 -b ci-data https://github.com/phryxus1/underlap`, copy its `history/cache` into
`history/cache/` (gitignored) and build with `model.run` + `build.build_all` (see `pipeline/refresh.py`).

## How to work on this project

- If the user says "continue", start at the first unchecked item under "Next".
- The user has limited usage. Write files, don't paste code into chat, keep replies short (done / next / anything they must do). Decide things yourself and log them in `DECISIONS.md`.
- After each milestone (and midway through big ones): run the tests, update this file, zip the folder, send the zip.
- The build workspace cannot reach the FPL API. The user's laptop can (confirmed working 17 Nov 2026). `pipeline/tests/fixtures/` is a copy of the user's real `history/cache/` after Gameweek 10 of 2026/27: use it as the source of truth for field names.
- Never leave a page half-working: hide it behind its flag in `site/js/flags.js`.
- The site is published only through the workflow in the private repo. Still deliver a zip at each checkpoint (the user asked for both).
- The user asked for features from many tools, paid and free, as far as is possible for free. `FEATURES.md` is the agreed backlog with a milestone for each item. Check it before starting a milestone.
- The user wants the theme to stay easy to change: never hard-code a colour outside `site/css/themes.css`.

## Run, test, preview

```
python3 run.py --sample --no-browser --port 8123     # serve the bundled sample data (10 real gameweeks)
python3 -m unittest discover -s pipeline/tests -t .  # 75 tests, no network, ~5 s
python3 -m pipeline.model.backtest --sample          # model accuracy vs the form baseline
node --test "site/js/tests/*.test.js" "worker/*.test.js"   # 19 tests: planner engine, solver (HiGHS), bonus rules (node 22+, quote the pattern); read site/data/*.json
python3 tools/screenshot.py http://127.0.0.1:8123/   # needs playwright + Chrome; PNGs go to tools/shots/
python3 tools/contrast_check.py                      # text readable in every theme on every page; no output = pass
```

`run.py` creates `.venv/` and installs `requirements.txt` on first run. Set
`UNDERLAP_SKIP_VENV=1` to skip that (useful in a sandbox).

**Before zipping:** delete `.venv/`, `history/cache/`, `history/snapshots/`,
`tools/shots/` and every `__pycache__/`; rebuild the shipped sample data with
`UNDERLAP_SKIP_VENV=1 python3 run.py --sample --fetch-only` so
`site/data/status.json` is clean; then zip the `fpl-planner` folder.
Tell the user to keep their `history/` folder and `config.json` when updating
(README, "Updating to a new version").

## Architecture

```
run.py            entry point: venv bootstrap -> refresh -> serve on 127.0.0.1:8000 -> open browser
config.json       team/league IDs, fetch politeness, default theme, planner defaults, image address templates
pipeline/
  config.py       paths (ROOT, SITE_DIR, DATA_DIR, CACHE_DIR, SNAPSHOT_DIR, SAMPLE_DIR), load_config(), versions
  jsonio.py       read_json, write_json (atomic), pack/unpack (packed tables), now_iso
  fetch.py        HttpSource (polite GET with retries), endpoint_filename(), fetch_all() -> history/cache/
  build.py        pure build_* functions + build_all(): cache -> site/data/*.json
  myteam.py       build_my_team(), estimate_free_transfers(), chips_remaining()
  snapshots.py    daily price/ownership snapshot -> history/snapshots/
  refresh.py      run_refresh(): fetch -> snapshot -> model -> build -> status.json. Never raises.
  server.py       ThreadingHTTPServer on 127.0.0.1, static site + GET /api/status + POST /api/refresh
  model/          projection model (M1)
    params.py     every tunable number, documented; overridable in config.json -> model.params
    mathutil.py   Poisson / negative-binomial helpers, weighted linear fit
    history.py    live gameweek files -> appearances per player, matches per team (splits double gameweeks)
    teams.py      attack/defence ratings, expected goals per fixture
    minutes.py    baseline minutes from recent matches; availability from flags and news
    rates.py      xG/xA shares and per-90 rates, shrunk to position-and-price priors
    points.py     fixture_points(): expected points by component from rules.scoring
    project.py    project() (pure) and run() (writes projections.json)
    backtest.py   run_backtest() and the `python -m pipeline.model.backtest` command
  tests/          unittest: test_pipeline, test_http_source, test_server, test_model; fixtures/ = real cache
site/
  index.html      loads css/*.css and js/app.js (ES modules, no build step)
  css/tokens.css  fonts, sizes, spacing, shapes, motion
  css/themes.css  ALL colours, one block per theme (floodlight default, chalk, midnight, claret, programme)
  css/base.css    reset, focus ring, reduced-motion rule
  css/app.css     layout + components, in numbered sections
  js/app.js       root component: loads data, refresh polling, renders Shell + current page
  js/flags.js     feature flags per page
  js/lib/         preact.js (single import point for the vendored lib), data.js (loaders, unpack, readProjections,
                  xptsOver, API calls), format.js (all number/date formatting), fixtures.js, router.js (hash routes),
                  theme.js (THEMES registry, setTheme), storage.js (safe localStorage)
  js/components/  shell.js (rail, top bar, theme picker, banner, footer), kit.js (shirt image + fallback), icons.js
  js/pages/       index.js (page registry), overview.js, players.js
  vendor/         htm-preact-standalone.js (see vendor/VENDOR.md)
  assets/         logo, favicon, fonts/ (two OFL variable fonts)
  data/           built JSON (ships with sample data so the site works before the first download)
history/          cache/ (raw API replies), snapshots/ (daily). Kept between runs.
tools/            screenshot.py, contrast_check.py (optional dev tools)
FEATURES.md       feature backlog mapped to milestones
```

Data flow: `fetch_all` writes raw replies to `history/cache/` (a reply only
replaces the cached copy if it parsed, so failures keep the last good data).
`model.run` reads the cache and writes `site/data/projections.json`.
`build_all` reads the cache and writes the other `site/data/` files, listing
everything in `meta.files`. The browser reads only `site/data/` and the two
`/api/` endpoints. `--sample` skips the fetch and points both steps at
`pipeline/tests/fixtures/`, which uses the same file names as the cache.

Front-end pattern: each page is a function component receiving `data` (from
`loadData()` in `js/lib/data.js`: `meta, status, rules, teams, players,
fixtures, gameweeks, myTeam, league, live, projections` plus lookup maps
`teamById, playerById, positionById`). `data.projections` is
`{events, byId: Map(id -> {xmins[], xpts[], total, p_start, next{}}), teamFixtures, ratings, backtest}`.
Add a page by writing `js/pages/<name>.js`, registering it in
`js/pages/index.js`, and switching its flag on.

Data contracts: `DATA_SCHEMA.md` (authoritative).

## Done

- [x] **M0** Skeleton and pipeline: structure, `run.py`, polite fetch with cache and fallback, local server with refresh endpoint, launchers, sample mode, minimal site (Overview + Players), responsive, tests.
- [x] **M0 verified on the user's laptop**: live fetch works, shirt images load, `entry/{id}/transfers/` shape confirmed (`element_in, element_in_cost, element_out, element_out_cost, entry, event, time`).
- [x] **M1** Projection model: team ratings, minutes, shares, position scoring from the rules, blanks/doubles, 10-gameweek horizon, `projections.json`, walk-forward backtest (MAE 1.828 vs 2.031 for form, see `DECISIONS.md`), 31 model tests. xPts on the Players page (next gameweek, next 5, xMins, breakdown tooltip) and the Overview squad table.
- [x] **Themes**: five switchable themes, picker in the top bar, default in `config.json`.
- [x] **Feature research**: `FEATURES.md`.

## Not yet verified

- [ ] The user has not said whether the laptop is Windows or Mac; one of the two launchers is therefore untested on a real machine.
- [ ] `player_photo` and `team_badge` image addresses in `config.json` are unused and unverified (kit images are confirmed). Check them when M2/M3 first uses them; keep the fallback.
- [ ] Double gameweeks have not occurred yet this season. The history split and projection sum are unit-tested with synthetic data only.

## Next

### M2: planner and solver (flag `planner`). Suggested order, each step leaves a working site.

Core (from the brief):

- [x] **Selling prices** (done): `purchase_prices()` and `selling_price()` in `pipeline/myteam.py`; each pick in `my_team.picks.picks` now has `purchase_price` and `selling_price`; `my_team.selling_prices_known` says whether all were found. Original notes: purchase price per current squad member. Start from gameweek 1 picks (`picks_by_event["1"]`) at start prices (`now_cost - cost_change_start`), replay `transfers` oldest first, skip transfers whose `event` is a Free Hit gameweek (`chips_used`; the squad reverts), record `element_in_cost` as the purchase price. Selling price = purchase + floor((now - purchase) / 2) when now > purchase, else now. Add `purchase_price` and `selling_price` to each pick in `my_team.json`; update `DATA_SCHEMA.md`; test against the real fixtures (bank 22 + sum of selling prices should be consistent with `entry.value` 1018 within price moves since the deadline).
- [x] **Planner engine** (done) `site/js/lib/plan.js`: `planFromMyTeam`, `makeContext`, `evaluate` (per-week squad, bank, FTs, hits, best XI, bench, captain, chips, points, problems, `carry` state), `bestLineup`, `benchOrder`, `squadProblems` (the legality checker: replaces the separate legal.js idea), `availableChips`, `stateBefore`. Tests: `site/js/tests/plan.test.js` (7, real data). Plan format is documented at the top of plan.js. Original notes: a plan = `{name, baseEvent, squad[15 ids], purchasePrices, bank, freeTransfers, weeks: [{event, transfersOut[], transfersIn[], captain, vice, bench[4], chip}], overrides: {playerId: {xmins?, xpts?[]}}, fixtureMoves: []}`. Functions: apply a week, compute bank, free transfers (bank up to `rules.transfers.max_free_transfers`), hits (`rules.transfers.hit_cost`), legality (`rules.squad`, `rules.positions`), best XI and bench order by xPts, projected points per week and total. Free Hit week: squad reverts next week. Wildcard: transfers free, saved transfers unchanged. Bench Boost: bench counts. Triple Captain: captain x3. Chips available = `my_team.chips_remaining` filtered by window.
- [x] **Legality checker**: `squadProblems()` in plan.js (see above). The solver must call it on every result. Original notes: (`node --test site/js/tests/`): 2/5/5/3 from `rules.positions`, max per club, budget, valid formation. Every solver output must pass it.
- [x] **Planner page** (done) `js/pages/planner.js` + `js/lib/plans-store.js`: pitch with kit, opponent, xPts, C/V badges, bench order; gameweek tabs with points; week stats (points, bank, FTs, transfers/hits); problems banner; select a player -> Transfer out / Make captain / Make vice; replacement list (search, "only affordable", club-full check, sorted by horizon xPts); click a starter then a bench player to swap; chip selector limited to `availableChips`; Free Hit note; per-week transfer list with undo; "Plan at a glance"; save / open / delete / export / import plans; editable starting bank and free transfers (covers pending transfers the API can't see: make them in the first gameweek). Flag `planner` is ON. Browser-tested. Original notes: pitch with kit images, next opponent (H/A), xPts per card, captain/vice badges, bench order; gameweek tabs over the horizon (default `meta.planner.horizon_default`, max 10); running totals bar (xPts per gameweek and overall, bank, free transfers, hits).
- [x] **Manual transfers** (done, see above). Original notes: click a player to remove, searchable replacement list with position/club/price filters sorted by xPts, affordability shown using selling prices. Drag-and-drop is optional polish; click must work.
- [x] **Manual overrides** (done: bank and free transfers editable; squad changes via first-gameweek transfers). Original notes: edit current squad, bank and free transfers (the API cannot see pending transfers; `my_team.free_transfers.estimated` is a guess).
- [x] **Vendor HiGHS** (done): highs 1.15.4 `site/vendor/highs/highs.mjs` + `highs.wasm` (3.5 MB), loaded by `site/js/lib/solver/highs-loader.js` (address relative to that file). It currently runs on the MAIN thread (5-7 s freeze while solving, the button says "Working…"); moving it to a Web Worker is an open TODO below. Original notes: `npm install highs`, copy the JS + WASM into `site/vendor/`, wrapper in `site/js/lib/solver/`, run in a Web Worker. Record version in `vendor/VENDOR.md`.
- [x] **Solver model** (done) `site/js/lib/solver/model.js` (`choosePool`, `buildModel` -> CPLEX LP text, `readSolution`) and `solve.js` (`solvePlan(highs, plan, data, ctx, options)` -> paths, each checked with `evaluate`). Variables and objective documented at the top of model.js. Chips set in the plan are respected (WC/FH free transfers and FT kept; FH separate one-week squad; BB bench full weight; TC captain x3). Solver leaves line-up/captain null so the engine picks the best XI and captain. Tests: `site/js/tests/solver.test.js` (4: legal + beats doing nothing, 3 distinct alternatives, lock/ban/max hits, WC and FH). 5-week solve ~4 s. Original notes: (`site/js/lib/solver/model.js`, builds an LP string for HiGHS): binary variables per gameweek for squad, line-up, captain, vice, transfers in/out; integer free transfers carried and hits. Objective = sum over gameweeks of decay^t x (line-up xPts + captain xPts + small vice and bench weights) - hit_cost x hits + ft_value x transfers saved at the end. Pool pruning: per position keep the top N by horizon xPts and by xPts per £, plus the current squad and locked players (aim for about 120 players so a solve takes a few seconds).
- [x] **Solver options UI** (done) `site/js/components/solver-panel.js` `SolverPanel`: gameweeks ahead, most hits, saved-transfer value, decay, paths to show; solves from the selected gameweek tab, keeps earlier weeks; "Use this plan" replaces that week onward. Lock = "Always keep" in the player panel; ban = "Never buy" in the replacement list; stored in `plan.solver = {locked, banned}`. Settings remembered in localStorage key `underlap.solver`. Original notes: horizon, value of a saved transfer, max hits, decay, locked/banned players, chip gameweeks, "show 2 alternative paths" (re-solve with a cut forbidding the previous gameweek-1 transfer set). Wildcard mode builds a whole squad from the budget. Output: transfers, captain/vice and bench per gameweek, applied to the plan on confirm.
- [x] **Named plans** (done). Original notes: save/load in localStorage through `js/lib/storage.js`, export/import as a JSON file.
- [x] **Rate my team** (done) `RateTeam` in solver-panel.js: score = 100 x (squad unchanged, next 5 GWs) / (best squad for the same money via a wildcard solve); weakest picks = squad players not in the best squad, lowest projected first; flagged players. Original notes: score out of 100 = current squad's horizon xPts relative to the solver's best squad for the same budget; list weak spots (lowest xPts starters, flagged players, players with blanks).
- [x] Turn the `planner` flag on (done). Still to do at the end of M2: update README (how to use the planner), DATA_SCHEMA (plan format: copy from the top of `site/js/lib/plan.js`), DECISIONS, version 0.3.0 in `pipeline/config.py`.

Extras from `FEATURES.md` (do after the core works):

- [x] **Solver in a Web Worker** (done, v0.9.1): `site/js/lib/solver/worker.js` + `background.js` `solveInBackground()` (posts players/rules/events/xpts as plain data; falls back to the main thread if workers fail). Both panels use it. Original notes: (`site/js/lib/solver/worker.js`, module worker). The worker cannot see `data` Maps: post plain arrays (players, projections rows, rules, events) and rebuild a ctx inside, or have the worker call `loadData()` with an absolute base URL. Keep the main-thread path as a fallback.
- [x] **Chip timing (partial, v0.9.1)**: `chipTiming()` in `plan.js` ranks gameweeks for Bench Boost (bench xPts) and Triple Captain (captain xPts) using the plan's own squads; "Chip timing" panel in the planner, click to apply. Node-tested. Still to do: Wildcard / Free Hit timing (needs a solve per candidate week). Original notes: for each chip still available, solve with that chip in each candidate gameweek (or let the model choose: add binary chip variables per week with "at most one per window") and show the best week and gain.
- [x] **Docs for M2** (done v0.18.0: README "Using the planner" + "More planner tools", DATA_SCHEMA "Plan file format"): README section "Using the planner" (plain steps: pick a gameweek tab, select a player, Transfer out, Suggest transfers, Use this plan, Save plan / Export), DATA_SCHEMA "Plan file format" (copy the comment at the top of `site/js/lib/plan.js`).

- [x] (v0.15.0) Side-by-side draft comparison; plan summary list of all planned moves; watchlist.
- [x] Editable projections per player (v0.13.0): `components/projection-editor.js`, overrides keyed by event in `plan.overrides`, `xptsForMinutes` / `modelXpts` / `ctx.isOwn` in plan.js. Possible extension: edit from the Players page too.
- [x] (v0.14.0, `components/fixture-moves.js`, `movedXpts`/`fixturesByEvent` in plan.js) Move a fixture to another gameweek: recompute affected players' xPts in the browser. Needs per-fixture player xPts; simplest is to scale the player's gameweek xPts and move it, or extend `projections.json` with per-fixture values (decide and log).
- [x] Chip timing helper: BB/TC (v0.9.1) and WC/FH by solving per week (v0.12.0). Captain picker: the engine already picks the best captain each week; a separate picker was not needed.

### M3: stats pages (one flag each: `fixtures, projections, prices, live, history, league, template`)

Done (v0.4.0):
- [x] `fixtures` -> `js/pages/fixtures.js` (route `#/fixtures`): Attack (xG for) / Defence (clean-sheet %) / FPL difficulty views, next 3-10 gameweeks, best run first; doubles stack, blanks say "No game". Colour bands in `BANDS` at the top of the file.
- [x] `projections` -> `js/pages/projections.js` (route `#/matches`): per-gameweek match table (xG, clean sheet, win/draw/loss) + club ratings.
- [x] `history` -> `js/pages/history.js` (route `#/season`): rank, points vs average and value line charts (`js/components/line-chart.js`, hand-drawn SVG, theme colours), past seasons, per-gameweek table.
- [x] `league` -> `js/pages/league.js` (route `#/league`): table with movement, gap to leader, best GW score; your row highlighted.

Still to do (in this order):
- [x] `prices` page (done) `js/pages/prices.js`, route `#/prices`: likely to rise / fall / my squad from FPL's `price_change_percent` (progress, ±100 = change) and `price_change_projections` (next 3 nights, `likelihood` -5..5, not yet used in the UI); recent changes from `site/data/price_history.json` = `build_price_history()` in `pipeline/build.py` over `history/snapshots/` (live mode only; `{days, changes:[{date,id,from,to}], ownership:{id:[pct per day]}}`). Players now include `price_change_projections`. Original notes: needs `pipeline/prices.py` writing `site/data/prices.json` from `players.json` fields `price_change_percent`, `price_change_hourly_rate`, `transfers_in_event`, `transfers_out_event`, `selected_by_percent` plus `history/snapshots/` (rises/falls detected day to day). Show "likely to rise / fall tonight" (sorted by `price_change_percent`; what the sign and scale mean is NOT verified: inspect real values first, e.g. De Cuyper 19.5 with hourly rate 160 rose that day), your squad's players, and a history chart once 2+ snapshots exist. Label clearly as an estimate.
- [x] `live` page (done) `js/pages/live.js`, route `#/gameweek`: per match, top BPS with bonus (confirmed once FPL marks the gameweek checked, otherwise provisional from `js/lib/bonus.js` with FPL tie rules, node-tested) or defensive contributions vs threshold; your players highlighted. `live.json` rows now carry `fixtures` (ids). Original notes: group `live.json` rows by fixture (needs fixture ids per player: add `explain[].fixture` to `build_live` in `pipeline/build.py`), rank `bps` per fixture for provisional bonus 3/2/1 (ties share), and list defensive contribution counts vs thresholds.
- [x] Rival squads (done): `fetch_all` step 6 downloads `entry/{id}/event/{current}/picks/` for every league member (skipped if the league has more than `fetch.rival_squads_max` = 50); `build_all` writes `rivals.json`; `js/components/rivals.js` `LeagueOwnership` shows league ownership/captaincy/effective ownership, your differentials, biggest threats and a head-to-head comparison. UI tested only with made-up rival squads (workspace cannot reach the API); ask the user to check it after a live refresh. Original notes: new fetch `entry/{id}/event/{gw}/picks/` for every league entry for the current gameweek (30 requests; cache finished gameweeks; skip if `league.standings` > 50). Show captain picks, effective ownership inside the league, and your differentials.
- [x] `template` page (done) route `#/top`: `pipeline/top1k.py` (`run_sample`, `summarise`, `is_due`, `overall_league_id`), background thread in `server.py` `RefreshManager.start_top1k()` (auto after a live refresh when enabled and due; manual via `POST /api/top1k`; progress in `/api/status` -> `top1k`); squads cached in `history/cache/top1k/event_<gw>/`; writes `site/data/top1k.json`; `js/pages/template.js` shows template squad, EO table, chips, run button and progress. Disabled by default in config. NOT run against the real API yet. Original notes: fetch `leagues-classic/314/standings/?page_standings=1..20` (overall league, 50 per page) then picks for each entry, once a day in a background thread with progress in `/api/status`; write `site/data/top1k.json` with ownership, captaincy, EO and the 15 most-owned as the template. Label the sample size.
- [x] Season review (done): `pipeline/review.py` `build_review()` -> `my_team.review` (actual vs deserved points per GW, luck, captain vs best starter, points lost). Test checks `actual` equals FPL's own gameweek points for all 10 real GWs. Shown on My season ("Luck and captaincy"). Original notes: from `my_team.picks_by_event` and each gameweek's live data, compare actual points with expected points from xG (deserved points), captain choice vs best option, bench points.

See `FEATURES.md`, "Stats pages". Data already available: `projections.json`
(`team_fixtures`, `ratings` for the ticker and projections table),
`gameweeks.json` (`blank_teams`, `double_teams`), `live.json`, `my_team.json`
(`history`, `picks_by_event`, `transfers`), `league.json`,
`history/snapshots/`. To add: rival picks fetch (one request per rival per
gameweek, finished gameweeks cached), the optional top-1K sample job with
progress in `/api/status` (`config.heavy_jobs.top1k_sample`), a season-review
"deserved points" calculation from live xG, a small chart helper (hand-drawn
SVG is enough; vendor a library only if needed).

### M4: visual polish

Done (v0.9.0):
- [x] Page transition on every route change (`.page-enter` wrapper in `js/app.js`, CSS `page-in`).
- [x] One orchestrated moment: the overview hero's lines arrive in sequence (`.reveal` in app.css section 13; the pitch lines are excluded so they keep their faint opacity).
- [x] Animated number counters: `AnimatedNumber` in `js/components/motion.js` (overview figures, planner projected points). Checks `prefers-reduced-motion` itself.
- [x] Loading skeleton of the frame while data loads (`js/app.js`).
- [x] Micro-interactions: player cards lift on hover and press, buttons and tabs press, theme menu pops, solver paths and replacement list fade in.
- [x] Reduced motion: `css/base.css` rule removes all CSS motion; checked every page loads with no errors when reduced motion is on.

Still to do:
- [x] Players page sort: a third click on a heading returns to the default order (user request, v0.9.1).
- [x] Cyber theme (user request, v0.9.2): red/black block in `css/themes.css` + `{id: "cyber"}` in `js/lib/theme.js`; its own motion in `css/app.css` section 14 (scanline background, headline glitch on page open, light sweep over hero and pitch, neon pulse on primary buttons, countdown flicker, glowing hover on panels, rows and player cards). All CSS, so reduced motion turns it off. User wants more "cool animations": next ideas are a pitch entrance (cards dropping into formation), counters on the gameweek tabs, and a solver progress animation.
- [x] Substitution arrows (user request, v0.9.2): every planner card has an FPL-style ⇅ button (`.sub-btn`); pressing it highlights legal swap partners green (formation checked with `squadProblems`) and dims the rest; press a green one to swap. `subFrom` / `subTargets` / `onSub` in `js/pages/planner.js`, CSS section 15.
- [x] Rotation finder (user request, v0.9.1): `js/components/rotation.js` under the fixture ticker. Ranks club pairs by the sum over the chosen range of the better club's fixture each week (Defence = clean-sheet chance, Attack = xG, FPL = 6 - difficulty), shows which club to start each week, the gain over the stronger club alone, and a regular starter (projected 45+ minutes) at the chosen position under a price cap; "Partner for <club>" fixes one club. Ideas to extend: three-club rotations, pairs ranked by gain, "use my current players" shortcut.
- [x] Fixture ticker custom range (user request, "very important"): From GW / to GW selects over every remaining gameweek plus Next 3/6/10 shortcuts. Gameweeks beyond the 10 projected ones are coloured from the club ratings with the model's own formula (`fixtureFromRatings` in `js/pages/fixtures.js`; needs `league_avg_goals`, `home_factor`, `cs_calibration` from projections.json). v0.9.1.
- [x] Review all six themes on every page (v0.19.0). `python3 tools/contrast_check.py` (server on port 8123) checks WCAG AA text contrast on every page in every theme; it printed 49 problems, now none. Rules learned: use `--accent-text` (not `--accent`) for coloured TEXT, because light themes need a darker accent for text; `--warn-ink` / `--good-ink` for text on warn/good fills; every colour lives in `css/themes.css` (cyber's effect colours are `--scanline`, `--glitch-2`, and `color-mix()` on `--accent`). Re-run the checker after any colour or new-page change.
- [ ] Optional: richer charts (hover tooltips on the line chart), skeletons inside individual pages, drag-and-drop transfers on the pitch.

### Model improvements (optional, any time)

v0.19.0 sweep (`DECISIONS.md`): 27 one-parameter changes, tuned on GW4-9 and checked on GW10-14. None beats the current settings by more than 0.2% on the later weeks, except lowering `cs_calibration`, which only wins because MAE rewards under-predicting (it would push clean-sheet points below the real rate). Params unchanged. Real gains need new information, i.e. the items below.


- [ ] Previous-season data for priors early in a season (free `vaastav/Fantasy-Premier-League` repo). Before about gameweek 4 the model has little to go on and `backtest` is null.
- [ ] Explicit penalty model using `penalties_order`. Caveat: the backtest can't judge it fairly (only today's order is known, and the free data has no per-match penalty goals), so it would ship untested.
- [ ] `element-summary/{id}/` gives per-fixture history per player (exact xG per fixture in double gameweeks); 600+ requests, so only as an optional once-a-day job.
- [ ] Per-fixture player xPts in `projections.json` if M2's fixture-move feature needs it.

## Known issues and limits

- Projections ignore team news FPL has not flagged, and manager rotation beyond what recent line-ups show.
- Free transfers are an estimate; one-off top-ups FPL sometimes grants cannot be detected. M2 must let the user override.
- `my_team.picks` is the squad at the last passed deadline. Transfers made for the upcoming gameweek are invisible to the public API until that deadline passes.
- Before gameweek 1 there is no history: every player projects 0 minutes. The planner needs previous-season priors to be useful pre-season.
- Opening `site/index.html` as a file does not work (ES modules need http). The page explains this.

## Project brief (summary of the user's requirements)

- Private FPL planner and stats site, runs locally, costs nothing, no API keys, no hosting.
- Public FPL API only, fetched in Python (browsers are blocked by CORS). Site reads JSON from `site/data/`.
- No front-end build step; small libraries allowed if vendored into `site/vendor/`; works offline once data is fetched.
- Minimal Python dependencies; launcher installs them.
- Original branding (name: Underlap), "not affiliated" footer, official image CDN allowed with fallback.
- Rules, scoring and chips read from `bootstrap-static`, never hard-coded.
- Features: as many as feasible from Solio, FPL Review, FPL Copilot, fpl.page, fpl.team, LiveFPL (not live rank), Fantasy Football Hub, both their paid and free tiers. See `FEATURES.md`.
- Theme must be easy to change.
- User: first-year engineering student with some Python; needs plain step-by-step instructions; Windows or Mac unknown, support both. Team ID 1738, mini-league 336218.
- Milestones: M0 skeleton, M1 projections, M2 planner + solver (headline), M3 stats pages, M4 polish. Out of scope: AI chat, articles, live rank, paid odds feeds.
- Dec 2026 brief: private website (done as hosted mode), planner to GW38 with second-set chips, WC/FH timing, then the backlog. Work rules: decide and log in DECISIONS.md, checkpoint with tests + this file + a zip, no code in chat, short replies, numbered steps for anything the user does (Windows and Mac), zero cost.
