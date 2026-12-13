"""Turn cached raw API responses into the compact JSON files the site reads.

Input : a cache folder (history/cache/ or the sample fixtures folder)
Output: site/data/*.json   -- every file's shape is documented in DATA_SCHEMA.md

Each build_* function is pure (dicts in, dict out) so it is easy to unit test.
build_all() is the only function that touches the disk.
"""
import os
import re
from pathlib import Path

from . import config
from .fetch import endpoint_filename
from .jsonio import now_iso, pack, read_json, write_json
from .myteam import build_my_team

# ---------------------------------------------------------------------------
# Column lists. Names match the FPL API unless noted, so the API docs/community
# knowledge still apply. Fields listed in *_FLOATS arrive as strings ("5.5")
# and are converted to numbers here, once, so the front end never has to.
# ---------------------------------------------------------------------------
PLAYER_FIELDS = [
    "id", "code", "web_name", "first_name", "second_name", "team", "team_code", "element_type",
    "status", "news", "news_added", "chance_of_playing_this_round", "chance_of_playing_next_round",
    "can_select", "removed",
    "now_cost", "cost_change_event", "cost_change_start", "selected_by_percent",
    "transfers_in_event", "transfers_out_event", "transfers_in", "transfers_out",
    "price_change_percent", "price_change_hourly_rate", "price_change_locked_until", "price_change_calibrating",
    "price_change_projections",
    "total_points", "event_points", "points_per_game", "form", "ep_this", "ep_next",
    "minutes", "starts", "goals_scored", "assists", "clean_sheets", "goals_conceded", "own_goals",
    "penalties_saved", "penalties_missed", "yellow_cards", "red_cards", "saves", "bonus", "bps",
    "influence", "creativity", "threat", "ict_index",
    "clearances_blocks_interceptions", "recoveries", "tackles", "defensive_contribution",
    "expected_goals", "expected_assists", "expected_goal_involvements", "expected_goals_conceded",
    "expected_goals_per_90", "expected_assists_per_90", "expected_goal_involvements_per_90",
    "expected_goals_conceded_per_90", "goals_conceded_per_90", "saves_per_90", "starts_per_90",
    "clean_sheets_per_90", "defensive_contribution_per_90",
    "penalties_order", "direct_freekicks_order", "corners_and_indirect_freekicks_order",
]
PLAYER_FLOATS = {
    "selected_by_percent", "price_change_percent", "points_per_game", "form", "ep_this", "ep_next",
    "influence", "creativity", "threat", "ict_index",
    "expected_goals", "expected_assists", "expected_goal_involvements", "expected_goals_conceded",
}

FIXTURE_FIELDS = [
    "id", "event", "kickoff_time", "team_h", "team_a", "team_h_score", "team_a_score",
    "team_h_difficulty", "team_a_difficulty", "started", "finished", "minutes",
]

LIVE_FIELDS = [
    "id", "minutes", "starts", "goals_scored", "assists", "clean_sheets", "goals_conceded", "own_goals",
    "penalties_saved", "penalties_missed", "yellow_cards", "red_cards", "saves", "bonus", "bps",
    "clearances_blocks_interceptions", "recoveries", "tackles", "defensive_contribution",
    "expected_goals", "expected_assists", "expected_goal_involvements", "expected_goals_conceded",
    "total_points", "in_dreamteam",
]
LIVE_FLOATS = {"expected_goals", "expected_assists", "expected_goal_involvements", "expected_goals_conceded"}

GAMEWEEK_FIELDS = [
    "id", "name", "deadline_time", "finished", "data_checked", "is_previous", "is_current", "is_next",
    "average_entry_score", "highest_score", "ranked_count", "transfers_made",
    "most_selected", "most_transferred_in", "most_captained", "most_vice_captained", "top_element",
]


def to_float(value):
    """'5.5' -> 5.5, None/'' -> None. Leaves real numbers alone."""
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _clean(record, fields, floats):
    return {k: (to_float(record.get(k)) if k in floats else record.get(k)) for k in fields}


# ---------------------------------------------------------------------------
# Pure builders
# ---------------------------------------------------------------------------
def build_players(bootstrap):
    rows = [_clean(e, PLAYER_FIELDS, PLAYER_FLOATS) for e in bootstrap["elements"]]
    return pack(rows, PLAYER_FIELDS)


def build_fixtures(fixtures):
    return pack(fixtures, FIXTURE_FIELDS)


def build_live(event_id, live):
    rows = []
    for el in live.get("elements", []):
        row = _clean(el.get("stats", {}), LIVE_FIELDS, LIVE_FLOATS)
        row["id"] = el["id"]
        row["fixtures"] = [ex["fixture"] for ex in el.get("explain") or []]   # matches he was involved in
        rows.append(row)
    table = pack(rows, LIVE_FIELDS + ["fixtures"])
    table["event"] = event_id
    return table


def build_teams(bootstrap, fixtures):
    """Teams plus a league table worked out from finished fixtures.

    The API's own played/win/points fields are all zero this season, so the
    table is computed here instead.
    """
    table = {t["id"]: {"played": 0, "win": 0, "draw": 0, "loss": 0, "goals_for": 0, "goals_against": 0, "points": 0}
             for t in bootstrap["teams"]}
    for f in fixtures or []:
        if not f.get("finished") or f.get("team_h_score") is None:
            continue
        for side, other in (("h", "a"), ("a", "h")):
            row = table.get(f[f"team_{side}"])
            if row is None:
                continue
            gf, ga = f[f"team_{side}_score"], f[f"team_{other}_score"]
            row["played"] += 1
            row["goals_for"] += gf
            row["goals_against"] += ga
            if gf > ga:
                row["win"] += 1
                row["points"] += 3
            elif gf == ga:
                row["draw"] += 1
                row["points"] += 1
            else:
                row["loss"] += 1
    ranked = sorted(table, key=lambda tid: (-table[tid]["points"],
                                            -(table[tid]["goals_for"] - table[tid]["goals_against"]),
                                            -table[tid]["goals_for"]))
    position = {tid: i + 1 for i, tid in enumerate(ranked)}
    out = []
    for t in bootstrap["teams"]:
        out.append({
            "id": t["id"], "code": t["code"], "name": t["name"], "short_name": t["short_name"],
            "strength_overall_home": t.get("strength_overall_home"),
            "strength_overall_away": t.get("strength_overall_away"),
            "position": position[t["id"]], **table[t["id"]],
        })
    return out


def build_gameweeks(bootstrap, fixtures):
    """Gameweek list with blank/double teams worked out from the fixture list."""
    team_ids = [t["id"] for t in bootstrap["teams"]]
    games = {}                                   # event id -> {team id: fixture count}
    for f in fixtures or []:
        if f.get("event") is None:
            continue                             # postponed, not yet rescheduled
        counts = games.setdefault(f["event"], {})
        for tid in (f["team_h"], f["team_a"]):
            counts[tid] = counts.get(tid, 0) + 1
    out = []
    for ev in bootstrap["events"]:
        gw = {k: ev.get(k) for k in GAMEWEEK_FIELDS}
        gw["top_element_points"] = (ev.get("top_element_info") or {}).get("points")
        gw["chip_plays"] = {c["chip_name"]: c["num_played"] for c in ev.get("chip_plays") or []}
        counts = games.get(ev["id"], {})
        gw["fixture_count"] = sum(counts.values()) // 2
        gw["blank_teams"] = [t for t in team_ids if counts.get(t, 0) == 0] if counts else []
        gw["double_teams"] = [t for t in team_ids if counts.get(t, 0) >= 2]
        out.append(gw)
    return out


def build_rules(bootstrap, cfg):
    """Scoring, squad, transfer and chip rules, read from the API (never hard-coded).

    Two numbers are NOT published by the API and come from config.json instead:
    the points cost of an extra transfer, and the defensive-contribution
    thresholds. They are flagged in `from_config` so the UI can say so.
    """
    gs = bootstrap["game_settings"]
    scoring = dict(bootstrap.get("game_config", {}).get("scoring", {}))
    scoring = {k: v for k, v in scoring.items() if not k.startswith("mng_")}   # manager chip is gone
    extra = gs.get("max_extra_free_transfers") or 0
    return {
        "squad": {
            "size": gs["squad_squadsize"],
            "play": gs["squad_squadplay"],
            "team_limit": gs["squad_team_limit"],
            "budget": gs["squad_total_spend"],                  # tenths of £m, like now_cost
            "currency_multiplier": gs.get("ui_currency_multiplier", 10),
        },
        "transfers": {
            "sell_on_fee": gs.get("transfers_sell_on_fee", 0.5),   # share of profit lost when selling
            "sell_at_purchase_price": gs.get("element_sell_at_purchase_price", False),
            "max_free_transfers": 1 + extra,
            "max_extra_free_transfers": extra,
            "cap_per_gameweek": gs.get("transfers_cap"),
            "hit_cost": cfg["planner"]["transfer_hit_cost"],
        },
        "positions": [{
            "id": et["id"], "short": et["singular_name_short"], "name": et["singular_name"],
            "plural": et["plural_name"], "squad_select": et["squad_select"],
            "min_play": et["squad_min_play"], "max_play": et["squad_max_play"],
        } for et in bootstrap["element_types"]],
        "scoring": scoring,
        "chips": [{
            "id": c["id"], "name": c["name"], "number": c.get("number", 1),
            "start_event": c["start_event"], "stop_event": c["stop_event"], "chip_type": c.get("chip_type"),
        } for c in bootstrap.get("chips", [])],
        "defensive_contribution_threshold": cfg["model"]["defensive_contribution_threshold"],
        "from_config": ["transfers.hit_cost", "defensive_contribution_threshold"],
    }


def build_price_history(snapshot_tables, max_days=60):
    """Price rises and falls seen between consecutive daily snapshots (history/snapshots/).

    snapshot_tables: [(date, packed table)] oldest first. Returns
    {"days": [dates], "changes": [{"date", "id", "from", "to"}], "ownership": {id: [selected_by_percent per day]}}
    for the last `max_days` days. Empty lists until two snapshots exist.
    """
    from .jsonio import unpack
    days, changes, ownership = [], [], {}
    prev = None
    for date, table in snapshot_tables[-max_days:]:
        rows = {r["id"]: r for r in unpack(table)}
        days.append(date)
        for pid, r in rows.items():
            own = ownership.setdefault(pid, [None] * (len(days) - 1))
            own.append(to_float(r.get("selected_by_percent")))
        for own in ownership.values():
            if len(own) < len(days):
                own.append(None)
        if prev:
            for pid, r in rows.items():
                before = prev.get(pid)
                if before and before["now_cost"] != r["now_cost"]:
                    changes.append({"date": date, "id": pid, "from": before["now_cost"], "to": r["now_cost"]})
        prev = rows
    return {"days": days, "changes": changes, "ownership": ownership}


def build_league(pages):
    """Merge standings pages into one table."""
    if not pages:
        return None
    first = pages[0]
    rows = []
    for page in pages:
        for r in page.get("standings", {}).get("results", []):
            rows.append({k: r.get(k) for k in
                         ("entry", "entry_name", "player_name", "rank", "last_rank", "total", "event_total")})
    return {
        "id": first["league"]["id"], "name": first["league"]["name"],
        "last_updated_data": first.get("last_updated_data"),
        "has_more": bool(pages[-1].get("standings", {}).get("has_next")),
        "standings": rows,
    }


def season_label(bootstrap):
    """'2026/27', read from the API's static content URL or the first deadline."""
    url = bootstrap.get("game_config", {}).get("settings", {}).get("static_content_url", "")
    m = re.search(r"(\d{4})_(\d{2})", url)
    if m:
        return f"{m.group(1)}/{m.group(2)}"
    try:
        year = int(bootstrap["events"][0]["deadline_time"][:4])
        return f"{year}/{str(year + 1)[2:]}"
    except (KeyError, IndexError, ValueError):
        return None


def build_meta(bootstrap, cfg, source, fetched_at):
    events = bootstrap["events"]
    current = next((e for e in events if e.get("is_current")), None)
    nxt = next((e for e in events if e.get("is_next")), None)
    if source == "sample":
        # The sample files' timestamps on disk are meaningless (they changed when
        # the project was unzipped), so use a time recorded inside the data.
        fetched_at = (bootstrap.get("game_config", {}).get("status", {})
                      .get("price_change_last_updated", fetched_at) or "")[:19] + "Z"
    return {
        "schema_version": config.SCHEMA_VERSION,
        "app": {"name": config.APP_NAME, "version": config.APP_VERSION},
        "generated_at": now_iso(),
        "data_fetched_at": fetched_at,
        "source": source,                               # "live" or "sample"
        # Set by the hosting workflow (UNDERLAP_SCHEDULE env var), e.g. "every hour"; empty on the laptop.
        "refresh_schedule": os.environ.get("UNDERLAP_SCHEDULE", ""),
        "season": season_label(bootstrap),
        "current_event": current["id"] if current else None,
        "current_event_finished": bool(current and current.get("finished")),
        "next_event": nxt["id"] if nxt else None,
        "next_deadline": nxt["deadline_time"] if nxt else None,
        "total_managers": bootstrap.get("total_players"),
        "team_id": cfg.get("team_id"),
        "league_id": cfg.get("league_id"),
        "planner": {"horizon_default": cfg["planner"]["horizon_default"],
                    "horizon_max": cfg["planner"]["horizon_max"]},
        "default_theme": (cfg.get("appearance") or {}).get("theme"),
        "images": cfg.get("images", {}),
    }


# ---------------------------------------------------------------------------
# Disk orchestration
# ---------------------------------------------------------------------------
def _mtime_iso(path):
    from datetime import datetime, timezone
    try:
        return datetime.fromtimestamp(Path(path).stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except OSError:
        return None


def build_all(cfg, cache_dir=None, data_dir=None, source="live", extra_files=()):
    """Read the cache and write every site/data file. Returns the list of files written.

    extra_files: names of files another step already wrote to data_dir (e.g.
    "projections" from the model); they are listed in meta.files so the site loads them.

    Raises FileNotFoundError if the cache has no bootstrap-static.json (nothing
    can be built without it); the caller then leaves the existing site data alone.
    """
    cache_dir = Path(cache_dir or config.CACHE_DIR)
    data_dir = Path(data_dir or config.DATA_DIR)
    cached = lambda path, page=None: read_json(cache_dir / endpoint_filename(path, page))

    bootstrap_path = cache_dir / endpoint_filename("bootstrap-static/")
    bootstrap = read_json(bootstrap_path)
    if not bootstrap:
        raise FileNotFoundError(f"No usable bootstrap-static.json in {cache_dir}")
    fixtures = cached("fixtures/") or []

    out = {
        "meta": build_meta(bootstrap, cfg, source, _mtime_iso(bootstrap_path)),
        "rules": build_rules(bootstrap, cfg),
        "teams": build_teams(bootstrap, fixtures),
        "players": build_players(bootstrap),
        "fixtures": build_fixtures(fixtures),
        "gameweeks": build_gameweeks(bootstrap, fixtures),
    }

    current = out["meta"]["current_event"]
    if current:
        live = cached(f"event/{current}/live/")
        if live:
            out["live"] = build_live(current, live)

    team_id = cfg.get("team_id")
    if team_id:
        entry = cached(f"entry/{team_id}/")
        if entry:
            history = cached(f"entry/{team_id}/history/") or {}
            picks = {}
            for row in history.get("current", []):
                p = cached(f"entry/{team_id}/event/{row['event']}/picks/")
                if p:
                    picks[row["event"]] = p
            transfers = cached(f"entry/{team_id}/transfers/")
            out["my_team"] = build_my_team(entry, history, picks, transfers, out["rules"], bootstrap["elements"])
            from .review import build_review
            live_by_event = {ev: cached(f"event/{ev}/live/") for ev in picks}
            out["my_team"]["review"] = build_review(
                {str(ev): raw for ev, raw in picks.items()}, {ev: lv for ev, lv in live_by_event.items() if lv},
                {e["id"]: e["element_type"] for e in bootstrap["elements"]}, out["rules"])

    # Price history from the daily snapshots (live mode only; sample mode has none).
    if source != "sample":
        from . import snapshots as snaps
        tables = [(d, snaps.load_snapshot(config.SNAPSHOT_DIR, d)) for d in snaps.list_snapshots(config.SNAPSHOT_DIR)]
        out["price_history"] = build_price_history([(d, t) for d, t in tables if t])

    league_id = cfg.get("league_id")
    if league_id:
        pages = []
        for page in range(1, int(cfg["fetch"]["league_max_pages"]) + 1):
            data = cached(f"leagues-classic/{league_id}/standings/", page)
            if not data:
                break
            pages.append(data)
            if not data.get("standings", {}).get("has_next"):
                break
        league = build_league(pages)
        if league:
            out["league"] = league
            current = out["meta"]["current_event"]
            if current:
                squads = {}
                for row in league["standings"]:
                    raw = cached(f"entry/{row['entry']}/event/{current}/picks/")
                    if raw:
                        eh = raw.get("entry_history") or {}
                        squads[str(row["entry"])] = {
                            "active_chip": raw.get("active_chip"),
                            # gameweek summary, used by the League page's awards
                            "history": {k: eh.get(k) for k in ("points", "event_transfers", "event_transfers_cost",
                                                                "points_on_bench", "value", "bank", "overall_rank")},
                            "picks": [[p["element"], p["multiplier"], p["is_captain"], p["is_vice_captain"]] for p in raw["picks"]],
                        }
                if squads:
                    out["rivals"] = {"event": current, "fields": ["element", "multiplier", "is_captain", "is_vice_captain"],
                                     "entries": squads}

    if current:
        following = build_following(cfg, cache_dir, current)
        if following:
            out["following"] = following

    files = sorted(set(out) | set(extra_files))
    out["meta"]["files"] = files                   # lets the front end know what exists
    for name, data in out.items():
        write_json(data_dir / f"{name}.json", data)
    return files


def build_following(cfg, cache_dir, event):
    """Managers the user follows (config "follow"): name, ranks and their squad for `event`."""
    from .fetch import followed_ids
    cached = lambda path: read_json(Path(cache_dir) / endpoint_filename(path))
    managers = []
    for entry_id in followed_ids(cfg, cache_dir, team_id=cfg.get("team_id")):
        entry = cached(f"entry/{entry_id}/")
        picks = cached(f"entry/{entry_id}/event/{event}/picks/")
        if not entry or not picks:
            continue
        eh = picks.get("entry_history") or {}
        managers.append({
            "id": entry_id,
            "name": entry.get("name"),
            "player_name": f"{entry.get('player_first_name', '')} {entry.get('player_last_name', '')}".strip(),
            "overall_rank": entry.get("summary_overall_rank"),
            "total_points": entry.get("summary_overall_points"),
            "event_points": eh.get("points"),
            "event_transfers": eh.get("event_transfers"),
            "event_transfers_cost": eh.get("event_transfers_cost"),
            "points_on_bench": eh.get("points_on_bench"),
            "value": eh.get("value"),
            "bank": eh.get("bank"),
            "active_chip": picks.get("active_chip"),
            "picks": [[p["element"], p["multiplier"], p["is_captain"], p["is_vice_captain"]] for p in picks.get("picks", [])],
        })
    if not managers:
        return None
    return {"event": event, "fields": ["element", "multiplier", "is_captain", "is_vice_captain"], "managers": managers}
