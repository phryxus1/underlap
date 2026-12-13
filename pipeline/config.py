"""Paths and settings shared by every pipeline module.

Everything that depends on *where the project lives on disk* is defined here,
so no other module builds paths by hand.
"""
import copy
import json
from pathlib import Path

APP_NAME = "Underlap"
APP_ID = "underlap-fpl"          # returned by /api/status so run.py can recognise its own server
APP_VERSION = "0.20.0"            # bump at each milestone
SCHEMA_VERSION = 2               # bump when a site/data/*.json contract changes (see DATA_SCHEMA.md)

ROOT = Path(__file__).resolve().parent.parent
SITE_DIR = ROOT / "site"
DATA_DIR = SITE_DIR / "data"                 # compact JSON the front end reads
HISTORY_DIR = ROOT / "history"               # kept between runs
CACHE_DIR = HISTORY_DIR / "cache"            # last good raw API responses
SNAPSHOT_DIR = HISTORY_DIR / "snapshots"     # one price/ownership snapshot per day
SAMPLE_DIR = ROOT / "pipeline" / "tests" / "fixtures"   # real API responses used for tests and --sample
CONFIG_PATH = ROOT / "config.json"

# Used when a key is missing from config.json, so an old config keeps working
# after new settings are added.
DEFAULTS = {
    "team_id": None,
    "league_id": None,
    "server": {"host": "127.0.0.1", "port": 8000, "open_browser": True},
    "fetch": {
        "base_url": "https://fantasy.premierleague.com/api/",
        "user_agent": "Mozilla/5.0 (compatible; Underlap-FPL-planner/0.1; personal low-volume use)",
        "delay_seconds": 0.5,
        "timeout_seconds": 20,
        "retries": 3,
        "league_max_pages": 4,
        "rival_squads_max": 50,           # skip rival squads for leagues bigger than this
    },
    "appearance": {"theme": "floodlight"},      # default colour theme; ids are listed in site/js/lib/theme.js
    "planner": {"horizon_default": 6, "horizon_max": 12, "transfer_hit_cost": 4},
    "model": {"defensive_contribution_threshold": {"GKP": None, "DEF": 10, "MID": 12, "FWD": 12}},
    # Managers to follow (Top 1K page): FPL team IDs, plus the current top N of the overall league.
    "follow": {"ids": [], "auto_top": 5, "max": 20},
    "heavy_jobs": {"top1k_sample": {"enabled": False, "sample_size": 1000, "min_hours_between_runs": 24}},
    "images": {},
}


def _merge(base, override):
    """Recursively overlay `override` on `base` (dicts merge, everything else replaces)."""
    out = copy.deepcopy(base)
    for key, value in (override or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _merge(out[key], value)
        else:
            out[key] = value
    return out


def load_config(path=CONFIG_PATH):
    """Read config.json and fill in any missing keys from DEFAULTS."""
    try:
        with open(path, encoding="utf-8") as f:
            user = json.load(f)
    except FileNotFoundError:
        user = {}
    return _merge(DEFAULTS, user)
