"""Expected FPL points for one player in one fixture, split by where the points come from.

Point values come from rules.json -> scoring (read from the FPL API), keyed by
position short name ("GKP", "DEF", "MID", "FWD"). The only numbers not in the
API are the "per 2 goals conceded", "per 3 saves" and "60 minutes" rules,
which live in params.py.
"""
import math

from .mathutil import count_sf, expected_floor_div

COMPONENTS = ["appearance", "goals", "assists", "clean_sheet", "goals_conceded",
              "saves", "bonus", "defensive_contribution", "cards"]


def _by_position(value, pos_short):
    """Scoring entries are either a number (same for everyone) or a {position: number} table."""
    return value.get(pos_short, 0) if isinstance(value, dict) else (value or 0)


def fixture_points(pos_short, mins, rates, lam_for, lam_against, league_avg, scoring, params,
                   dc_threshold=None, assists_per_xa=1.0):
    """Returns {component: expected points} for one fixture.

    mins: {"xmins", "p_play", "p60"} already scaled by availability, plus
          "mins_when_play" and "mins_when_long" (not scaled: minutes given that he plays / plays 60+).
    lam_for / lam_against: expected goals for the player's team / the opponent.
    """
    s = lambda key: _by_position(scoring.get(key, 0), pos_short)
    xm90 = mins["xmins"] / 90.0
    out = dict.fromkeys(COMPONENTS, 0.0)
    if mins["p_play"] <= 0:
        return out

    # Appearance: short_play for getting on, long_play in total for 60+.
    out["appearance"] = s("short_play") * mins["p_play"] + (s("long_play") - s("short_play")) * mins["p60"]

    # Goals and assists: his share of the goals his team is expected to score while he is on.
    out["goals"] = s("goals_scored") * rates["xg_share"] * lam_for * xm90
    out["assists"] = s("assists") * rates["xa_share"] * lam_for * xm90 * assists_per_xa

    # Clean sheet: team keeps one (Poisson) and he played 60+.
    p_cs = min(1.0, math.exp(-lam_against) * params.cs_calibration)
    out["clean_sheet"] = s("clean_sheets") * p_cs * mins["p60"]

    # Goals conceded: a penalty for every 2 conceded while on the pitch.
    gc_points = s("goals_conceded")
    if gc_points:
        conceded = lam_against * mins["mins_when_play"] / 90.0
        out["goals_conceded"] = gc_points * expected_floor_div(conceded, params.goals_per_concede_penalty) * mins["p_play"]

    # Saves: a point for every 3.
    if rates.get("saves_per_xg"):
        saves = rates["saves_per_xg"] * lam_against * mins["mins_when_play"] / 90.0
        out["saves"] = s("saves") * expected_floor_div(saves, params.saves_per_point) * mins["p_play"]

    # Bonus: his usual rate, nudged by how good the fixture is for his kind of points.
    if pos_short in ("GKP", "DEF"):
        quality = p_cs / math.exp(-league_avg)
    else:
        quality = lam_for / league_avg
    nudge = min(1.8, max(0.5, 1.0 + params.bonus_fixture_weight * (quality - 1.0)))
    out["bonus"] = s("bonus") * rates["bonus90"] * xm90 * nudge

    # Defensive contribution: points for reaching the threshold, which needs most of a match.
    dc_points = s("defensive_contribution")
    if dc_points and dc_threshold:
        long_share = mins["mins_when_long"] / 90.0
        neutral = count_sf(dc_threshold, rates["dc90"] * long_share, params.dc_dispersion)
        busy = (lam_against / league_avg) ** params.dc_fixture_exponent
        modelled = count_sf(dc_threshold, rates["dc90"] * long_share * busy, params.dc_dispersion)
        # blend the modelled chance with how often he has actually done it in full games
        seen = (rates["dc_hits"] + 3.0 * neutral) / (rates["dc_games"] + 3.0)
        lift = min(1.6, max(0.6, modelled / neutral)) if neutral > 1e-6 else 1.0
        e = params.dc_empirical_weight
        p_hit = min(1.0, (1 - e) * modelled + e * seen * lift)
        out["defensive_contribution"] = dc_points * p_hit * mins["p60"]

    out["cards"] = (s("yellow_cards") * rates["yellow90"] + s("red_cards") * rates["red90"]) * xm90
    return out
