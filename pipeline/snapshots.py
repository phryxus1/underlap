"""Daily price / ownership snapshots in history/snapshots/.

One file per UTC day (YYYY-MM-DD.json). Running several times in a day
overwrites that day's file with the newest numbers, so the folder grows by one
small file (~25 KB) per day you use the planner. The price-change page (M3)
reads these to draw trends; nothing else can rebuild them later, which is why
they are saved from the very first run.
"""
from datetime import datetime, timezone
from pathlib import Path

from .jsonio import now_iso, pack, read_json, write_json

SNAPSHOT_FIELDS = ["id", "now_cost", "selected_by_percent", "transfers_in_event", "transfers_out_event",
                   "cost_change_event", "price_change_percent", "status"]


def take_snapshot(bootstrap, snapshot_dir, today=None):
    """Save today's snapshot. Returns the path written."""
    today = today or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    current = next((e["id"] for e in bootstrap.get("events", []) if e.get("is_current")), None)
    table = pack(bootstrap["elements"], SNAPSHOT_FIELDS)
    table.update({"date": today, "taken_at": now_iso(), "event": current})
    path = Path(snapshot_dir) / f"{today}.json"
    write_json(path, table)
    return path


def list_snapshots(snapshot_dir):
    """Snapshot dates available, oldest first."""
    return sorted(p.stem for p in Path(snapshot_dir).glob("????-??-??.json"))


def load_snapshot(snapshot_dir, date):
    return read_json(Path(snapshot_dir) / f"{date}.json")
