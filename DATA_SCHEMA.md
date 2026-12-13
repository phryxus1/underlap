# Data contracts

The Python pipeline writes these files to `site/data/`. The front end reads
nothing else. Change a file's shape only together with: the builder in
`pipeline/`, the loader in `site/js/lib/data.js`, the tests, this document, and
`SCHEMA_VERSION` in `pipeline/config.py`.

Conventions used everywhere:

- **Money** is in tenths of £1m, like the FPL API: `55` means £5.5m.
- **Times** are ISO 8601 UTC strings: `"2026-11-21T11:00:00Z"`.
- **IDs**: `id` is the FPL element/team/event ID for this season. `code` is the cross-season ID used in image addresses.
- **Positions** (`element_type`): 1 GKP, 2 DEF, 3 MID, 4 FWD.
- **event** means gameweek number.
- Field names match the FPL API unless stated. Numbers the API sends as strings (`"5.5"`) are converted to real numbers by the pipeline.
- **Packed table**: `{"fields": ["id", "web_name", ...], "rows": [[1, "Raya", ...], ...]}`.
  Each row lists values in `fields` order. Python: `pipeline/jsonio.py` `pack()` / `unpack()`. JavaScript: `unpack()` in `site/js/lib/data.js`.

## meta.json

```
{
  "schema_version": 2,
  "app": {"name": "Underlap", "version": "0.2.0"},
  "generated_at": ISO,          // when the build ran
  "data_fetched_at": ISO,       // when the FPL data was downloaded (shown as "Updated ...")
  "source": "live" | "sample",
  "season": "2026/27",
  "current_event": 10,          // latest gameweek whose deadline has passed (null before GW1)
  "current_event_finished": true,
  "next_event": 11,             // null after GW38
  "next_deadline": ISO | null,
  "total_managers": 11297891,
  "team_id": 1738, "league_id": 336218,
  "planner": {"horizon_default": 6, "horizon_max": 10},
  "default_theme": "floodlight",   // from config.json appearance.theme; ids in site/js/lib/theme.js
  "images": {"kit": "...{team_code}...", "kit_goalkeeper": "...", "player_photo": "...{code}...", "team_badge": "..."},
  "files": ["fixtures", "gameweeks", ...]   // names (without .json) that exist; check before loading optional files
}
```

## status.json

Written at the end of every refresh attempt, including failed ones.

```
{
  "last_attempt_at": ISO, "finished_at": ISO,
  "ok": true,                   // false when the essential download failed
  "source": "live" | "sample",
  "using_fallback": false,      // true = site data was NOT updated by this attempt
  "message": "human-readable summary, may be empty",
  "errors": [{"endpoint": "leagues-classic/336218/standings/", "message": "Mini-league table (page 1): could not connect (...)"}],
  "fetched": 14, "reused": 18,  // downloads this run / cached files reused
  "files": [...]                // as meta.files (absent when the build did not run)
}
```

## rules.json

Read from `bootstrap-static` (`game_settings`, `game_config.scoring`, `element_types`, `chips`).

```
{
  "squad": {"size": 15, "play": 11, "team_limit": 3, "budget": 1000, "currency_multiplier": 10},
  "transfers": {
    "sell_on_fee": 0.5,            // share of any profit lost on sale; round the kept profit DOWN to 0.1
    "sell_at_purchase_price": false,
    "max_free_transfers": 5, "max_extra_free_transfers": 4,
    "cap_per_gameweek": 20,
    "hit_cost": 4                  // from config.json (not in the API)
  },
  "positions": [{"id": 1, "short": "GKP", "name": "Goalkeeper", "plural": "Goalkeepers",
                 "squad_select": 2, "min_play": 1, "max_play": 1}, ...],
  "scoring": {                     // game_config.scoring minus the retired "mng_*" keys
    "long_play": 2, "short_play": 1,          // 60+ minutes / under 60
    "goals_scored": {"GKP": 10, "DEF": 6, "MID": 5, "FWD": 4},
    "assists": 3,
    "clean_sheets": {"GKP": 4, "DEF": 4, "MID": 1, "FWD": 0},
    "goals_conceded": {"GKP": -1, "DEF": -1, "MID": 0, "FWD": 0},   // per 2 conceded
    "saves": 1,                                                      // per 3 saves
    "defensive_contribution": {"GKP": 0, "DEF": 2, "MID": 2, "FWD": 2},
    "penalties_saved": 5, "penalties_missed": -2, "yellow_cards": -1, "red_cards": -3, "own_goals": -2, "bonus": 1, ...
  },
  "chips": [{"id": 1, "name": "wildcard", "number": 1, "start_event": 2, "stop_event": 19, "chip_type": "transfer"}, ...],
        // names: wildcard, freehit, bboost, 3xc. Two sets this season: events 1/2-19 and 20-38.
  "defensive_contribution_threshold": {"GKP": null, "DEF": 10, "MID": 12, "FWD": 12},   // from config.json
  "from_config": ["transfers.hit_cost", "defensive_contribution_threshold"]
}
```

The API states point values but not the "per 2 goals conceded" / "per 3 saves"
divisors or the defensive contribution thresholds. Those are fixed FPL rules;
M1 keeps them as named constants in `pipeline/model.py` next to the threshold
from config.

## teams.json

Array of 20:

```
{"id": 1, "code": 3, "name": "Arsenal", "short_name": "ARS",
 "strength_overall_home": 4, "strength_overall_away": 5,
 "position": 1, "played": 10, "win": 9, "draw": 0, "loss": 1,
 "goals_for": 15, "goals_against": 5, "points": 27}
```

The league table fields are computed from finished fixtures (the API's own are zero this season).

## players.json (packed table)

One row per player, including players who have left (`can_select: false`, `status: "u"`).
Columns, in order (see `PLAYER_FIELDS` in `pipeline/build.py`):

- Identity: `id, code, web_name, first_name, second_name, team, team_code, element_type`
- Availability: `status` (a available, d doubtful, i injured, s suspended, u unavailable, n not in squad), `news, news_added, chance_of_playing_this_round, chance_of_playing_next_round` (0-100 or null = no flag), `can_select, removed`
- Price and ownership: `now_cost, cost_change_event, cost_change_start, selected_by_percent, transfers_in_event, transfers_out_event, transfers_in, transfers_out`
- FPL's own price-change indicators (new this season, meaning not yet verified): `price_change_percent, price_change_hourly_rate, price_change_locked_until, price_change_calibrating`
- Points: `total_points, event_points, points_per_game, form, ep_this, ep_next` (`ep_*` are FPL's own estimates)
- Season totals: `minutes, starts, goals_scored, assists, clean_sheets, goals_conceded, own_goals, penalties_saved, penalties_missed, yellow_cards, red_cards, saves, bonus, bps, influence, creativity, threat, ict_index, clearances_blocks_interceptions, recoveries, tackles, defensive_contribution`
- Expected stats: `expected_goals, expected_assists, expected_goal_involvements, expected_goals_conceded` and per 90: `expected_goals_per_90, expected_assists_per_90, expected_goal_involvements_per_90, expected_goals_conceded_per_90, goals_conceded_per_90, saves_per_90, starts_per_90, clean_sheets_per_90, defensive_contribution_per_90`
- Set pieces (1 = first choice, null = not listed): `penalties_order, direct_freekicks_order, corners_and_indirect_freekicks_order`

## fixtures.json (packed table)

All 380 fixtures. Columns: `id, event` (null if postponed without a new date), `kickoff_time, team_h, team_a, team_h_score, team_a_score` (null until played), `team_h_difficulty, team_a_difficulty` (FPL's 1-5 rating for the home / away team), `started, finished, minutes`.

## gameweeks.json

Array of 38:

```
{"id": 11, "name": "Gameweek 11", "deadline_time": ISO,
 "finished": false, "data_checked": false, "is_previous": false, "is_current": false, "is_next": true,
 "average_entry_score": 0, "highest_score": null, "ranked_count": 0, "transfers_made": 0,
 "most_selected": null, "most_transferred_in": null, "most_captained": null, "most_vice_captained": null,
 "top_element": null, "top_element_points": null,       // player IDs
 "chip_plays": {"bboost": 123456, ...},                  // managers who played each chip
 "fixture_count": 10,
 "blank_teams": [],        // team IDs with no fixture this gameweek
 "double_teams": []}       // team IDs with two or more
```

## live.json (packed table plus `event`)

Per-player stats for `meta.current_event` (as of the last refresh). Present only once a gameweek has started.

`{"event": 10, "fields": [...], "rows": [...]}` with columns: `id, minutes, starts, goals_scored, assists, clean_sheets, goals_conceded, own_goals, penalties_saved, penalties_missed, yellow_cards, red_cards, saves, bonus, bps, clearances_blocks_interceptions, recoveries, tackles, defensive_contribution, expected_goals, expected_assists, expected_goal_involvements, expected_goals_conceded, total_points, in_dreamteam, fixtures` (fixture ids from the API explain block; two in a double gameweek).

`bonus` is 0 until FPL confirms bonus after the matches; M3's bonus page must rank `bps` per fixture itself.

## my_team.json

Present when `team_id` is set and the entry downloaded.

```
{
  "entry": {"id": 1738, "name": "Alon-so-good", "manager": "Anish Patil", "region": "Australia",
            "started_event": 1, "current_event": 10, "favourite_team": 1,
            "overall_points": 629, "overall_rank": 1558819, "event_points": 67, "event_rank": 2012289,
            "bank": 22, "value": 1018,                   // at the last deadline; value includes bank
            "total_transfers": 9},
  "free_transfers": {"next_event": 1, "max": 5, "estimated": true},   // see estimate_free_transfers() in pipeline/myteam.py
  "history": [{"event": 1, "points": 68, "total_points": 68, "rank": ..., "overall_rank": ..., "percentile_rank": 10,
               "bank": 0, "value": 1000, "event_transfers": 0, "event_transfers_cost": 0, "points_on_bench": 0}, ...],
  "past_seasons": [{"season_name": "2025/26", "total_points": 2296, "rank": 198790, "rank_percentage": "2"}, ...],
  "chips_used": [{"name": "bboost", "event": 1, "time": ISO}, ...],
  "chips_remaining": [ ...entries from rules.chips not yet played in their window... ],
  "picks": {                                             // squad at the latest passed deadline
    "event": 10, "active_chip": null,
    "automatic_subs": [{"element_in": 1, "element_out": 2}],
    "picks": [{"element": 109, "position": 1, "multiplier": 1, "is_captain": false,
               "is_vice_captain": false, "element_type": 1}, ...15]
  },
  "picks_by_event": {"1": {...same shape...}, ..., "10": {...}},   // every gameweek that downloaded
  "transfers": [{"event": 6, "time": ISO, "element_in": 1, "element_in_cost": 55,
                 "element_out": 2, "element_out_cost": 60}, ...],
  "transfers_known": true,       // false if the transfers download has never succeeded
  "leagues": [{"id": 336218, "name": "...", "rank": 26, "last_rank": 26, "rank_count": 30, "league_type": "x"}, ...],
  "selling_prices_known": true,      // picks.picks[] then also carry purchase_price and selling_price (tenths of £m)
  "review": {                        // pipeline/review.py; one row per gameweek with cached live data
    "weeks": [{"event": 10, "actual": 67, "deserved": 76.7, "luck": -9.7, "captain": 8, "captain_points": 6,
               "best_captain": 411, "best_captain_points": 11, "captain_lost": 5, "chip": null}, ...],
    "total_actual": 633.0, "total_deserved": 604.5, "total_luck": 28.5, "captain_lost": 51, "note": "..."
  }
}
```

`position` 1-11 are starters, 12-15 the bench in order. `multiplier`: 0 benched, 1 playing, 2 captain, 3 triple captain.
Picks reflect automatic substitutions once a gameweek is finished.

## league.json

Present when `league_id` is set and the standings downloaded.

```
{"id": 336218, "name": "Best of FPLThorpey’s discord", "last_updated_data": ISO,
 "has_more": false,             // true if the league has more pages than fetch.league_max_pages
 "standings": [{"entry": 17823, "entry_name": "Fifteen Horsemen", "player_name": "...",
                "rank": 1, "last_rank": 2, "total": 740, "event_total": 72}, ...]}
```

## projections.json

Written by `pipeline/model/` (entry point `model.run`). Present whenever a next
gameweek exists and the cache has data. Loaded by `readProjections()` in
`site/js/lib/data.js`.

```
{
  "generated_at": ISO,
  "model_version": "1.0",
  "events": [11, 12, ..., 38],          // gameweeks covered, to the end of the season; every per-player array lines up with this
  "reliable_events": 10,                // the first N are "near"; the site fades later weeks. Their xpts are rounded to 0.1
  "based_on_events": [1, ..., 10],      // finished gameweeks the model learned from
  "components": ["appearance", "goals", "assists", "clean_sheet", "goals_conceded",
                 "saves", "bonus", "defensive_contribution", "cards"],
  "players": {                          // packed table, one row per player (including unavailable ones, all zeros)
    "fields": ["id", "xmins", "xpts", "total", "p_start", "next"],
    "rows": [[430, [90, 88, ...], [7.27, 4.45, ...], 63.3, 1.0, [2.0, 3.09, 0.38, 0, 0, 0, 1.91, 0, -0.12]], ...]
  },
        // xmins[i], xpts[i]: expected minutes / points in events[i]. A blank gameweek is 0; a double is the sum of both matches.
        // total: sum of xpts.  p_start: share of recent matches started (0-1), before availability.
        // next: expected points in events[0] split by `components` (same order).
  "team_fixtures": {                    // packed table, one row per team per fixture
    "fields": ["event", "team", "opponent", "home", "goals_for", "goals_against", "clean_sheet", "win", "draw", "loss"],
    "rows": [[11, 1, 17, false, 1.92, 0.62, 0.59, 0.683, 0.205, 0.112], ...]
  },
  "ratings": [{"team": 1, "attack": 1.318, "defence": 0.5}, ...],   // 1.0 = league average; LOW defence = concedes little
  "league_avg_goals": 1.368,            // goals per team per match
  "home_factor": 1.1,                   // home side's goals multiplied by this, away side's divided by it
  "cs_calibration": 1.1,                // clean sheet = min(1, exp(-goals_against) x this)
  "backtest": {                         // null with fewer than 5 gameweeks of history
    "events_tested": [4, ..., 10], "predictions": 2686,
    "mae_model": 1.828, "mae_baseline": 2.031, "rmse_model": 2.64, "rmse_baseline": 2.923,
    "bias_model": 0.032, "improvement_pct": 10.0,
    "mae_model_all_players": 1.101, "mae_baseline_all_players": 1.221,
    "baseline": "mean points over the previous 4 gameweeks",
    "group": "players with minutes in any of the previous 3 gameweeks"
  }
}
```

Expected goals for any fixture can be rebuilt in the browser from the ratings:
`league_avg_goals * attack[team] * defence[opponent] * (home ? home_factor : 1 / home_factor)`.
M2's "move a fixture" what-if and M3's fixture ticker use this.

## price_history.json

Built from `history/snapshots/` on every live refresh (absent in sample mode). Last 60 days.

```
{"days": ["2026-11-17", "2026-11-18"],
 "changes": [{"date": "2026-11-18", "id": 115, "from": 55, "to": 56}],     // price moved between consecutive snapshots
 "ownership": {"115": [48.0, 48.6]}}                                       // selected_by_percent per day (null if missing)
```

## rivals.json

Squads of mini-league members for `meta.current_event` (your own included when cached). Present when at least one was downloaded; skipped for leagues bigger than `fetch.rival_squads_max`.

```
{"event": 10, "fields": ["element", "multiplier", "is_captain", "is_vice_captain"],
 "entries": {"17823": {"active_chip": null, "picks": [[109, 1, false, false], ...15]}, ...}}
```

Each entry also has `history`: `{points, event_transfers, event_transfers_cost, points_on_bench, value, bank, overall_rank}`
for that gameweek (from the picks reply's `entry_history`; v0.17.0).

## top1k.json

Written by the optional background job `pipeline/top1k.py` (not by the normal build, so it may be missing from `meta.files`; the site tries to load it anyway).

```
{"event": 10, "sample_size": 997, "requested": 1000, "sampled_at": ISO,
 "players": {"fields": ["id", "owned", "captained", "eo"], "rows": [[411, 81.3, 40.2, 121.5], ...]},   // percentages of the sample
 "template": [15 player ids],          // most-owned players forming a legal 2-5-5-3 squad
 "chips": {"bboost": 3.1, ...}}        // % of the sample playing each chip this gameweek
```

## Local server endpoints (`pipeline/server.py`)

- `GET api/status` → `{"app": "underlap-fpl", "version": "0.1.0", "server": true, "refreshing": false, "progress": {"step": 3, "label": "Fixtures"}, "status": <status.json>}`
- `POST api/top1k` → starts the optional top-1K sample in the background (`202`, or `409` if running). Progress: `api/status` → `top1k: {running, enabled, sample, done, total, label, error}`.
- `POST api/refresh` → `202 {"started": true, "refreshing": true}`; `409` if one is already running; `403` if the request did not come from the local site.

On static hosting both return 404 and the front end hides the Refresh button.

## history/ (not read by the browser)

- `history/cache/<endpoint>.json`: last good raw API reply per endpoint. Names come from `endpoint_filename()` in `pipeline/fetch.py`, e.g. `event_10_live.json`, `entry_1738_event_10_picks.json`, `leagues-classic_336218_standings_page_1.json`.
- `history/snapshots/YYYY-MM-DD.json`: one packed table per day with `id, now_cost, selected_by_percent, transfers_in_event, transfers_out_event, cost_change_event, price_change_percent, status`, plus `date`, `taken_at`, `event`.

## Planned files (not built yet)

Sketches so later milestones stay consistent. Finalise each when it is built.

- **prices.json** (M3): per-player price-change estimate plus history rolled up from `history/snapshots/`.
- **top1k.json** (M3, optional heavy job): `{"sample_size", "sampled_at", "event", "ownership": {player_id: pct}, "captaincy": {...}, "effective_ownership": {...}, "template": [15 player IDs]}`.
- **rivals.json** (M3): picks for each mini-league entry for the current event.

## following.json (v0.17.0)

Managers from config `follow` (`ids`, plus the overall league's top `auto_top`; at most `max`) for the current event.
`{"event": 15, "fields": ["element","multiplier","is_captain","is_vice_captain"], "managers": [{"id", "name", "player_name",
"overall_rank", "total_points", "event_points", "event_transfers", "event_transfers_cost", "points_on_bench", "value", "bank",
"active_chip", "picks": [[...fields]]}]}`. Absent until the first fetch with the feature on.

## Plan file format (saved plans, Export / Import, plans/plans.json)

Copied from the top of `site/js/lib/plan.js` (the authoritative version). Saved plans also carry `savedAt` (ISO time, used by sync) and `solver: {locked, banned}`.

```
A PLAN is a starting position plus changes per gameweek:
  {
    name, version: 1,
    start: { event,                       // first gameweek being planned (usually meta.next_event)
             squad: [15 player ids],
             prices: { id: {buy, sell} }, // tenths of £m; sell = what FPL pays if sold now
             bank, freeTransfers },
    weeks: { "<event>": { transfers: [{out, in}], chip: null|"wildcard"|"freehit"|"bboost"|"3xc",
                          captain, vice, lineup: [11 ids] | null (null = pick the best XI automatically) } },
    fixtureMoves: [{ fixture: id, to: event | null }]   // what-if: a match moves to another gameweek (null = no date yet)
    overrides: { "<id>": { xpts: { "<event>": number }, mins: number|null } }
                // the user's own numbers instead of the model's, keyed by gameweek so they stay put when
                // the projections move on a week; `mins` only records what the minutes helper was given
  }
```
