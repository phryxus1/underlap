"""Projection model (milestone M1): expected points for every player, next 10 gameweeks.

Pipeline of small modules, each testable on its own:

  params.py    every tunable number, with its meaning (override in config.json -> "model")
  mathutil.py  Poisson helpers
  history.py   cached live gameweek files -> per-player appearances and per-team matches
  teams.py     attack / defence ratings from xG, expected goals for any fixture
  minutes.py   expected minutes and availability from recent games, flags and news
  rates.py     player shares of team xG / xA and per-90 rates, shrunk towards sensible priors
  points.py    one player, one fixture -> expected points by component, using rules.scoring
  project.py   puts it together over the horizon -> projections.json
  backtest.py  walk-forward accuracy check against a naive form baseline

Entry point used by refresh.py: run(cfg, cache_dir, data_dir).
"""
from .project import run  # noqa: F401
