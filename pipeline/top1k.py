"""Optional heavy job: sample the top managers' squads for ownership, captaincy and a template team.

About sample_size / 50 standings requests plus one picks request per manager,
one at a time with the usual polite delay: roughly 8-9 minutes for 1,000
managers. Runs in a background thread (see server.py), at most once every
`min_hours_between_runs`, only when `heavy_jobs.top1k_sample.enabled` is true.

Writes site/data/top1k.json (shape in DATA_SCHEMA.md). Picks are cached in
history/cache/top1k/ per gameweek, so a re-run in the same gameweek only fetches
what is missing.
"""
import time
from collections import Counter
from datetime import datetime, timezone

from . import config
from .fetch import FetchError, endpoint_filename
from .jsonio import now_iso, read_json, write_json


def overall_league_id(entry):
    """The 'Overall' classic league id for this season, from the user's entry (314 in 2026/27)."""
    for lg in (entry or {}).get("leagues", {}).get("classic", []):
        if lg.get("short_name") == "overall" or lg.get("name") == "Overall":
            return lg["id"]
    return 314


def summarise(squads, event, sample_size, element_type_of):
    """squads: [raw picks responses] -> the top1k.json dict (pure: easy to test)."""
    n = len(squads)
    owned, captained, eo, chips = Counter(), Counter(), Counter(), Counter()
    for sq in squads:
        if sq.get("active_chip"):
            chips[sq["active_chip"]] += 1
        for p in sq["picks"]:
            owned[p["element"]] += 1
            eo[p["element"]] += p["multiplier"]
            if p["is_captain"]:
                captained[p["element"]] += 1
    # Template: the most-owned players that make a legal 2-5-5-3 squad.
    need = {1: 2, 2: 5, 3: 5, 4: 3}
    template = []
    for pid, _ in owned.most_common():
        pos = element_type_of.get(pid)
        if pos in need and need[pos] > 0:
            template.append(pid)
            need[pos] -= 1
    pct = lambda c: round(100 * c / n, 1) if n else 0.0
    return {
        "event": event, "sample_size": n, "requested": sample_size, "sampled_at": now_iso(),
        "players": {"fields": ["id", "owned", "captained", "eo"],
                    "rows": [[pid, pct(owned[pid]), pct(captained[pid]), pct(eo[pid])] for pid in owned]},
        "template": template,
        "chips": {k: pct(v) for k, v in chips.items()},
    }


def is_due(cfg, data_dir):
    """True if the job is switched on and the last sample is old enough (or missing)."""
    job = cfg["heavy_jobs"]["top1k_sample"]
    if not job.get("enabled"):
        return False
    last = read_json(data_dir / "top1k.json")
    if not last:
        return True
    try:
        then = datetime.fromisoformat(last["sampled_at"].replace("Z", "+00:00"))
    except (KeyError, ValueError):
        return True
    return (datetime.now(timezone.utc) - then).total_seconds() > 3600 * float(job.get("min_hours_between_runs", 24))


def run_sample(cfg, source, cache_dir=None, data_dir=None, progress=None):
    """Fetch and summarise. progress(done, total, label). Returns the summary dict, or raises FetchError."""
    cache_dir = cache_dir or config.CACHE_DIR
    data_dir = data_dir or config.DATA_DIR
    say = progress or (lambda done, total, label: None)
    bootstrap = read_json(cache_dir / endpoint_filename("bootstrap-static/"))
    if not bootstrap:
        raise FetchError("No player data yet: refresh first.")
    event = next((e["id"] for e in bootstrap["events"] if e.get("is_current")), None)
    if not event:
        raise FetchError("The season hasn't started yet.")
    size = int(cfg["heavy_jobs"]["top1k_sample"].get("sample_size", 1000))
    league = overall_league_id(read_json(cache_dir / endpoint_filename(f"entry/{cfg.get('team_id')}/")))
    pages = max(1, (size + 49) // 50)
    total = pages + size
    entries = []
    for page in range(1, pages + 1):
        say(page - 1, total, f"Top managers list, page {page} of {pages}")
        data = source.get_json(f"leagues-classic/{league}/standings/", {"page_standings": page})
        entries += [r["entry"] for r in data.get("standings", {}).get("results", [])]
    entries = entries[:size]
    folder = cache_dir / "top1k" / f"event_{event}"
    squads = []
    for k, entry in enumerate(entries):
        path = folder / f"{entry}.json"
        raw = read_json(path)
        if raw is None:
            say(pages + k, total, f"Squad {k + 1} of {len(entries)}")
            try:
                raw = source.get_json(f"entry/{entry}/event/{event}/picks/")
                write_json(path, raw)
            except FetchError:
                continue                       # one missing squad doesn't spoil the sample
        if raw and raw.get("picks"):
            squads.append(raw)
    summary = summarise(squads, event, size, {e["id"]: e["element_type"] for e in bootstrap["elements"]})
    write_json(data_dir / "top1k.json", summary)
    say(total, total, "Done")
    return summary
