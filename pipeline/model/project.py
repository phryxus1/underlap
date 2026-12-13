"""Put the pieces together: history -> ratings, minutes, rates -> points over the horizon.

project() is pure (data in, dict out) and is what the backtest calls.
run() is the disk-facing wrapper that refresh.py calls.
"""
import math
from pathlib import Path

from .. import config
from ..build import build_rules
from ..fetch import endpoint_filename
from ..jsonio import now_iso, read_json, write_json
from . import minutes as minutes_mod
from .history import build_history, load_live_files
from .mathutil import match_outcome_probs
from .params import load_params
from .points import COMPONENTS, fixture_points
from .rates import compute_rates
from .teams import fit_ratings

MODEL_VERSION = "1.0"


def _season_start_year(bootstrap):
    try:
        return int(bootstrap["events"][0]["deadline_time"][:4])
    except (KeyError, IndexError, ValueError):
        return 2026


def project(bootstrap, fixtures, history, rules, params, start_event, n_events, use_flags=True):
    """Expected minutes and points for every player for `n_events` gameweeks from `start_event`.

    use_flags=False ignores injury flags and news (the backtest uses this, because
    today's flags say nothing about who was fit in a past gameweek).
    """
    pos_short = {p["id"]: p["short"] for p in rules["positions"]}
    thresholds = {p["id"]: (rules.get("defensive_contribution_threshold") or {}).get(p["short"])
                  for p in rules["positions"]}
    scoring = rules["scoring"]
    ratings = fit_ratings(history.team_matches, bootstrap["teams"], params)
    rates, league = compute_rates(bootstrap, history, params, thresholds)

    events = [e for e in bootstrap["events"] if start_event <= e["id"] < start_event + n_events]
    event_ids = [e["id"] for e in events]
    deadlines = [e["deadline_time"] for e in events]
    season_year = _season_start_year(bootstrap)

    # Fixtures per gameweek, from each team's point of view.
    team_fixtures = {ev: {} for ev in event_ids}       # event -> team -> [fixture dict]
    for f in sorted(fixtures, key=lambda x: (x.get("kickoff_time") or "", x["id"])):
        ev = f.get("event")
        if ev not in team_fixtures:
            continue
        gh = ratings.expected_goals(f["team_h"], f["team_a"], True)
        ga = ratings.expected_goals(f["team_a"], f["team_h"], False)
        win, draw, loss = match_outcome_probs(gh, ga)
        cs = lambda conceded: min(1.0, math.exp(-conceded) * params.cs_calibration)
        team_fixtures[ev].setdefault(f["team_h"], []).append(
            {"fixture": f["id"], "opp": f["team_a"], "home": True, "gf": gh, "ga": ga, "cs": cs(ga),
             "win": win, "draw": draw, "loss": loss})
        team_fixtures[ev].setdefault(f["team_a"], []).append(
            {"fixture": f["id"], "opp": f["team_h"], "home": False, "gf": ga, "ga": gh, "cs": cs(gh),
             "win": loss, "draw": draw, "loss": win})

    players = {}
    for el in bootstrap["elements"]:
        pid, team, pos = el["id"], el["team"], el["element_type"]
        flagged = use_flags and minutes_mod.is_flagged(el)
        base = minutes_mod.baseline(history.team_matches.get(team, []), history.appearances.get(pid, []), params,
                                    long_play=params.long_play_minutes, ignore_trailing_absence=flagged)
        avail = minutes_mod.availability(el, deadlines, params, season_year) if use_flags else [1.0] * len(event_ids)
        when_play = min(90.0, base["xmins"] / base["p_play"]) if base["p_play"] > 0 else 0.0
        # minutes in games where he plays 60+: between 60 and 90, assume the upper part of that range
        when_long = min(90.0, max(float(params.long_play_minutes), when_play + 8.0)) if base["p60"] > 0 else when_play

        xmins, xpts, first_breakdown = [], [], None
        for ev, a in zip(event_ids, avail):
            games = team_fixtures[ev].get(team, [])
            load = params.double_gw_minutes if len(games) > 1 else 1.0
            total = dict.fromkeys(COMPONENTS, 0.0)
            ev_mins = 0.0
            for g in games:
                scale = a * load
                mins = {"xmins": base["xmins"] * scale, "p_play": base["p_play"] * scale, "p60": base["p60"] * scale,
                        "mins_when_play": when_play, "mins_when_long": when_long}
                parts = fixture_points(pos_short[pos], mins, rates[pid], g["gf"], g["ga"], ratings.league_avg,
                                       scoring, params, thresholds.get(pos), league["assists_per_xa"])
                for k, v in parts.items():
                    total[k] += v
                ev_mins += mins["xmins"]
            xmins.append(ev_mins)
            xpts.append(sum(total.values()))
            if first_breakdown is None:
                first_breakdown = total
        players[pid] = {"xmins": xmins, "xpts": xpts, "next": first_breakdown or dict.fromkeys(COMPONENTS, 0.0),
                        "p_start": base["p_start"]}

    return {"events": event_ids, "players": players, "team_fixtures": team_fixtures,
            "ratings": ratings, "league": league, "cs_calibration": params.cs_calibration}


def params_cs(result):
    return result.get("cs_calibration", 1.0)


def to_json(result, history, backtest=None, reliable_events=10):
    """Compact, rounded form written to site/data/projections.json (see DATA_SCHEMA.md).

    Weeks after the first `reliable_events` are rounded to 1 decimal (they are rough anyway,
    and it keeps the file small with 20+ weeks).
    """
    r = lambda v, n=2: round(v, n)
    rows = []
    for pid, p in sorted(result["players"].items()):
        xpts = [r(v, 2 if k < reliable_events else 1) for k, v in enumerate(p["xpts"])]
        rows.append([pid, [r(v, 0) for v in p["xmins"]], xpts, r(sum(p["xpts"])),
                     r(p["p_start"]), [r(p["next"][c]) for c in COMPONENTS]])
    fixture_rows = []
    for ev in result["events"]:
        for team, games in sorted(result["team_fixtures"][ev].items()):
            for g in games:
                fixture_rows.append([ev, team, g["opp"], g["home"], r(g["gf"]), r(g["ga"]),
                                     r(g["cs"], 3), r(g["win"], 3), r(g["draw"], 3), r(g["loss"], 3)])
    ratings = result["ratings"]
    return {
        "generated_at": now_iso(),
        "model_version": MODEL_VERSION,
        "events": result["events"],
        "reliable_events": min(reliable_events, len(result["events"])),
        "based_on_events": history.events,
        "components": COMPONENTS,
        "players": {"fields": ["id", "xmins", "xpts", "total", "p_start", "next"], "rows": rows},
        "team_fixtures": {"fields": ["event", "team", "opponent", "home", "goals_for", "goals_against",
                                     "clean_sheet", "win", "draw", "loss"], "rows": fixture_rows},
        "ratings": [{"team": t, "attack": r(ratings.attack[t], 3), "defence": r(ratings.defence[t], 3)}
                    for t in sorted(ratings.attack)],
        "league_avg_goals": r(ratings.league_avg, 3),
        "home_factor": r(ratings.home_factor, 3),
        "cs_calibration": params_cs(result),
        "backtest": backtest,
    }


def run(cfg, cache_dir, data_dir):
    """Compute projections from the cache and write projections.json. Returns "projections", or None if impossible."""
    cache_dir, data_dir = Path(cache_dir), Path(data_dir)
    bootstrap = read_json(cache_dir / endpoint_filename("bootstrap-static/"))
    fixtures = read_json(cache_dir / endpoint_filename("fixtures/"))
    if not bootstrap or not fixtures:
        return None
    events = bootstrap["events"]
    nxt = next((e["id"] for e in events if e.get("is_next")), None)
    if nxt is None:
        return None                                   # season over: nothing to project
    params = load_params(cfg)
    rules = build_rules(bootstrap, cfg)
    played = [e["id"] for e in events if e.get("finished")]
    live = load_live_files(cache_dir, played)
    history = build_history(bootstrap, fixtures, live)
    result = project(bootstrap, fixtures, history, rules, params, nxt, params.horizon)

    backtest = None
    if len(history.events) >= 5:
        from .backtest import run_backtest
        try:
            backtest = run_backtest(bootstrap, fixtures, live, rules, params)["summary"]
        except Exception as e:                        # the backtest is a report, never a blocker
            backtest = {"error": str(e)}
    write_json(data_dir / "projections.json", to_json(result, history, backtest, params.reliable_horizon))
    return "projections"
