"""Turn cached gameweek files into the two tables the model learns from.

appearances[player_id] = [ {event, fixture, team, opp, home, minutes, starts, xg, xa, goals, assists,
                            saves, bonus, dc, yellow, red, points}, ... ]   oldest first
team_matches[team_id]  = [ {event, fixture, opp, home, kickoff, xg_for, xg_against,
                            goals_for, goals_against}, ... ]                oldest first

One appearance = one player in one fixture. In a double gameweek the live file
only has gameweek totals, so stats are split between the fixtures in
proportion to the minutes played in each (minutes ARE given per fixture).

`up_to_event` cuts history off, which is how the backtest pretends to be in the past.
"""
from collections import defaultdict
from pathlib import Path

from ..fetch import endpoint_filename
from ..jsonio import read_json

STAT_MAP = {            # our name -> live stats key
    "xg": "expected_goals", "xa": "expected_assists", "goals": "goals_scored", "assists": "assists",
    "saves": "saves", "bonus": "bonus", "dc": "defensive_contribution",
    "yellow": "yellow_cards", "red": "red_cards", "starts": "starts",
}


def _num(value):
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


class History:
    def __init__(self):
        self.appearances = defaultdict(list)
        self.team_matches = defaultdict(list)
        self.points_by_event = defaultdict(dict)     # event -> {player_id: total points}
        self.minutes_by_event = defaultdict(dict)    # event -> {player_id: minutes}
        self.events = []                             # gameweeks loaded, ascending
        self.last_event = 0


def load_live_files(cache_dir, events):
    """{event: live json} for every requested gameweek that is cached."""
    out = {}
    for ev in events:
        data = read_json(Path(cache_dir) / endpoint_filename(f"event/{ev}/live/"))
        if data and data.get("elements"):
            out[ev] = data
    return out


def build_history(bootstrap, fixtures, live_by_event, up_to_event=None):
    """Assemble a History from already-loaded data (pure: no disk access)."""
    h = History()
    team_of = {e["id"]: e["team"] for e in bootstrap["elements"]}
    fixture_by_id = {f["id"]: f for f in fixtures}
    team_xg = defaultdict(float)                     # (fixture, team) -> summed player xG

    for ev in sorted(live_by_event):
        if up_to_event is not None and ev > up_to_event:
            continue
        h.events.append(ev)
        for el in live_by_event[ev]["elements"]:
            pid, stats = el["id"], el["stats"]
            h.points_by_event[ev][pid] = stats.get("total_points", 0)
            h.minutes_by_event[ev][pid] = stats.get("minutes", 0)
            explains = el.get("explain") or []
            # minutes per fixture, from the explain block
            mins = []
            for ex in explains:
                m = next((s["value"] for s in ex["stats"] if s["identifier"] == "minutes"), 0)
                mins.append(m)
            total_mins = sum(mins)
            for ex, m in zip(explains, mins):
                fx = fixture_by_id.get(ex["fixture"])
                if not fx or not fx.get("finished"):
                    continue
                share = (m / total_mins) if total_mins else 0.0
                team = team_of.get(pid)
                if team == fx["team_h"]:
                    home, opp = True, fx["team_a"]
                elif team == fx["team_a"]:
                    home, opp = False, fx["team_h"]
                else:
                    team, home, opp = None, None, None      # player has since moved club
                rec = {"event": ev, "fixture": fx["id"], "team": team, "opp": opp, "home": home,
                       "kickoff": fx.get("kickoff_time") or "", "minutes": m,
                       "points": sum(s["points"] for s in ex["stats"])}
                for ours, theirs in STAT_MAP.items():
                    rec[ours] = _num(stats.get(theirs)) * share
                if m > 0:
                    h.appearances[pid].append(rec)
                if team is not None:
                    team_xg[(fx["id"], team)] += rec["xg"]

    loaded = set(h.events)
    for fx in sorted(fixtures, key=lambda f: (f.get("kickoff_time") or "", f["id"])):
        if not fx.get("finished") or fx.get("event") not in loaded or fx.get("team_h_score") is None:
            continue
        for side, other in (("h", "a"), ("a", "h")):
            team, opp = fx[f"team_{side}"], fx[f"team_{other}"]
            h.team_matches[team].append({
                "event": fx["event"], "fixture": fx["id"], "opp": opp, "home": side == "h",
                "kickoff": fx.get("kickoff_time") or "",
                "xg_for": team_xg[(fx["id"], team)], "xg_against": team_xg[(fx["id"], opp)],
                "goals_for": fx[f"team_{side}_score"], "goals_against": fx[f"team_{other}_score"],
            })
    for recs in h.appearances.values():
        recs.sort(key=lambda r: (r["kickoff"], r["fixture"]))
    h.last_event = max(h.events) if h.events else 0
    return h
