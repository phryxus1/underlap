"""Every tunable number in the model, in one place.

Change a value in config.json under "model" -> "params" (same key names) to
override the default here. Values were chosen with the walk-forward backtest
(see DECISIONS.md); re-run `python -m pipeline.model.backtest` after changing any.
"""
from dataclasses import dataclass, fields


@dataclass
class Params:
    horizon: int = 38                     # gameweeks projected (38 = to the end of the season)
    reliable_horizon: int = 10            # weeks after this are shown faded: same formula, but fixtures, form and news can change a lot

    # --- team ratings (teams.py) ---
    team_halflife_matches: float = 10.0   # a match this many games ago counts half as much
    team_prior_matches: float = 4.0       # weight of the prior, in "matches"
    team_strength_slope: float = 0.40     # how much FPL's 2-5 strength rating moves the prior
    xg_weight: float = 0.7                # blend of xG (this) and actual goals (1 - this) per match
    prior_goals_per_team: float = 1.40    # league average goals per team per match (prior)
    prior_home_ratio: float = 1.22        # home goals / away goals (prior)
    home_prior_matches: float = 150.0     # weight of that prior, in matches
    max_rating: float = 1.9               # clamp so one freak result cannot dominate
    min_rating: float = 0.4

    # --- minutes (minutes.py) ---
    minutes_window: int = 6               # team's last N matches considered
    minutes_decay: float = 0.45           # weight multiplier per match further back
    minutes_season_weight: float = 0.1    # blend of season-long average into the recent estimate
    doubt_recovery: float = 0.5           # flagged >=50%: share of the doubt remaining each later gameweek
    injury_recovery: float = 0.8          # flagged <50% with no return date: same, slower
    return_first_game: float = 0.7        # availability in the first gameweek after a stated return date
    double_gw_minutes: float = 0.94       # minutes multiplier per match when a team plays twice

    # --- player rates (rates.py) ---
    player_halflife_gws: float = 14.0     # recency weighting of player stats
    share_prior_exposure: float = 6.0     # shrinkage for xG/xA shares, in units of team xG seen while on the pitch
    bonus_prior_minutes: float = 540.0    # shrinkage for bonus per 90
    dc_prior_minutes: float = 270.0       # shrinkage for defensive contributions per 90
    card_prior_minutes: float = 900.0     # shrinkage for cards per 90
    saves_prior_xg: float = 6.0           # shrinkage for saves per xG faced
    min_prior_minutes: float = 360.0      # players need this many minutes to help fit the price priors

    # --- points (points.py) ---
    goals_per_concede_penalty: int = 2    # FPL rule: -1 per 2 goals conceded (not in the API)
    saves_per_point: int = 3              # FPL rule: +1 per 3 saves (not in the API)
    long_play_minutes: int = 60           # FPL rule: 60+ minutes for the second appearance point / clean sheet
    dc_fixture_exponent: float = 0.25     # defensive actions rise a little against stronger attacks
    dc_dispersion: float = 1.5            # variance / mean of defensive action counts (1 = Poisson)
    dc_empirical_weight: float = 0.5      # weight on "how often he has actually hit the threshold"
    bonus_fixture_weight: float = 0.5     # how much fixture quality moves the bonus estimate (0 = not at all)
    cs_calibration: float = 1.1           # multiply clean-sheet probability; plain Poisson gives too few 0s


def load_params(cfg):
    """Params with any overrides from config.json -> model.params."""
    overrides = ((cfg or {}).get("model") or {}).get("params") or {}
    known = {f.name for f in fields(Params)}
    return Params(**{k: v for k, v in overrides.items() if k in known})
