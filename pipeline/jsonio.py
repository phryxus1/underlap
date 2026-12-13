"""Small JSON helpers: safe reads, atomic writes, and the 'packed table' format.

Packed table = {"fields": [...names], "rows": [[...values], ...]}.
It is roughly a third of the size of a list of objects. The front end turns it
back into objects with unpack() in site/js/lib/data.js.
"""
import json
import os
from datetime import datetime, timezone
from pathlib import Path


def now_iso():
    """Current UTC time as an ISO string, e.g. 2026-11-17T06:23:20Z."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_json(path, default=None):
    """Return parsed JSON, or `default` if the file is missing or corrupt."""
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return default


def write_json(path, data):
    """Write compact JSON atomically (temp file, then rename).

    A crash or a refresh running while the browser reads can never leave a
    half-written file behind.
    """
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def pack(records, fields):
    """List of dicts -> packed table with the given column order."""
    return {"fields": list(fields), "rows": [[r.get(k) for k in fields] for r in records]}


def unpack(table):
    """Packed table -> list of dicts (the inverse of pack)."""
    fields = table["fields"]
    return [dict(zip(fields, row)) for row in table["rows"]]
