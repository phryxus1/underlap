"""Expected minutes: how much each player usually plays, and whether he is available.

Two separate questions:
  1. baseline()      "when fit, how much does he play?"  from the team's recent matches
  2. availability()  "will he be fit for gameweek N?"    from FPL's flag, chance % and news text
The projection multiplies them.
"""
import re
from datetime import datetime, timezone

MONTHS = {m: i + 1 for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}
DATE_IN_NEWS = re.compile(r"\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)", re.I)


def baseline(team_matches, appearances, params, long_play=60, ignore_trailing_absence=False):
    """Playing-time profile from the team's recent matches.

    Returns {"xmins": expected minutes per match, "p_play": P(gets on the pitch),
             "p60": P(plays 60+), "p_start": P(starts)}.

    ignore_trailing_absence: when the player is currently flagged, his most
    recent run of missed games is explained by the injury/ban, so those games
    are dropped before measuring how much he plays when fit.
    """
    by_fixture = {a["fixture"]: a for a in appearances}
    series = [by_fixture.get(m["fixture"]) for m in team_matches]      # None = did not play
    if ignore_trailing_absence:
        while series and series[-1] is None:
            series.pop()
    if not series:
        return {"xmins": 0.0, "p_play": 0.0, "p60": 0.0, "p_start": 0.0}

    def profile(items, weights):
        total = sum(weights)
        mins = sum(w * (a["minutes"] if a else 0) for a, w in zip(items, weights)) / total
        play = sum(w for a, w in zip(items, weights) if a) / total
        p60 = sum(w for a, w in zip(items, weights) if a and a["minutes"] >= long_play) / total
        start = sum(w * min(a["starts"], 1) for a, w in zip(items, weights) if a) / total
        return mins, play, p60, start

    recent = series[-params.minutes_window:]
    rw = [params.minutes_decay ** (len(recent) - 1 - i) for i in range(len(recent))]
    r = profile(recent, rw)
    s = profile(series, [1.0] * len(series))
    b = params.minutes_season_weight if len(series) >= 3 else 0.0
    mins, play, p60, start = [(1 - b) * x + b * y for x, y in zip(r, s)]
    return {"xmins": min(90.0, mins), "p_play": min(1.0, play), "p60": min(1.0, p60), "p_start": min(1.0, start)}


def parse_return_date(news, season_start_year):
    """'Hamstring injury - Expected back 29 Nov' -> datetime(…, 11, 29). None when no date is given."""
    m = DATE_IN_NEWS.search(news or "")
    if not m:
        return None
    day, month = int(m.group(1)), MONTHS[m.group(2).title()]
    year = season_start_year if month >= 7 else season_start_year + 1
    try:
        return datetime(year, month, day, tzinfo=timezone.utc)
    except ValueError:
        return None


def is_flagged(player):
    chance = player.get("chance_of_playing_next_round")
    return player.get("status") != "a" or (chance is not None and chance < 100)


def availability(player, deadlines, params, season_start_year):
    """Probability the player is available for each gameweek in `deadlines` (ISO strings, soonest first)."""
    status = player.get("status")
    chance = player.get("chance_of_playing_next_round")
    n = len(deadlines)
    if status == "u" or player.get("removed") or player.get("can_select") is False:
        return [0.0] * n                                   # left the league
    if chance is None:
        first = 1.0 if status == "a" else (0.5 if status == "d" else 0.0)
    else:
        first = chance / 100.0
    if first >= 0.999:
        return [1.0] * n

    back = parse_return_date(player.get("news"), season_start_year)
    out = []
    games_since_return = 0
    for i, iso in enumerate(deadlines):
        when = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        if i == 0:
            out.append(first)                              # FPL's own chance for the next gameweek always wins
        elif back is not None:
            if when < back:
                out.append(min(first, 0.1))
            else:
                # suspensions end cleanly; injuries usually need a game to get back up to speed
                full = status == "s" or games_since_return > 0
                out.append(1.0 if full else max(first, params.return_first_game))
                games_since_return += 1
        elif status == "n":
            out.append(1.0)                                # e.g. ineligible against parent club: one game only
        else:
            rate = params.doubt_recovery if first >= 0.5 else params.injury_recovery
            out.append(1.0 - (1.0 - first) * rate ** i)
    return out
