"""One full refresh: fetch -> snapshot -> model -> build site data -> status.json.

Called by run.py at start-up and by the server's POST /api/refresh.
Never raises: whatever goes wrong ends up in site/data/status.json so the
site can explain it and keep showing the last good data.
"""
import threading
import traceback

from . import build, config, model, snapshots
from .fetch import HttpSource, endpoint_filename, fetch_all
from .jsonio import now_iso, read_json, write_json

_lock = threading.Lock()          # only one refresh at a time


def _write_status(data_dir, status):
    write_json(data_dir / "status.json", status)
    return status


def run_refresh(cfg=None, sample=False, progress=None, source=None, cache_dir=None, data_dir=None):
    """Run the whole pipeline once and return the status dict.

    sample=True  : skip the network and build from pipeline/tests/fixtures/.
    source       : inject a fake HTTP source (tests).
    """
    cfg = cfg or config.load_config()
    data_dir = data_dir or config.DATA_DIR
    say = progress or (lambda label: None)

    if not _lock.acquire(blocking=False):
        return {"ok": False, "busy": True, "message": "A refresh is already running."}
    try:
        status = {"last_attempt_at": now_iso(), "ok": True, "source": "sample" if sample else "live",
                  "using_fallback": False, "message": "", "errors": [], "fetched": 0, "reused": 0}
        if sample:
            cache = cache_dir or config.SAMPLE_DIR
            status["message"] = "Built from the sample files in pipeline/tests/fixtures."
        else:
            cache = cache_dir or config.CACHE_DIR
            report = fetch_all(cfg, source or HttpSource(cfg["fetch"]), cache, progress=say)
            status["errors"] = report["errors"]
            status["fetched"] = len(report["fetched"])
            status["reused"] = len(report["skipped"])
            if not report["ok"]:
                status["ok"] = False
                status["using_fallback"] = True
                status["message"] = ("Couldn't reach the FPL API, so the site is showing the last data it has. "
                                     "Check your internet connection and refresh again.")
            elif report["errors"]:
                status["message"] = "Some data couldn't be updated and is showing older values."

            bootstrap = read_json(cache / endpoint_filename("bootstrap-static/"))
            if report["ok"] and bootstrap:
                try:
                    snapshots.take_snapshot(bootstrap, config.SNAPSHOT_DIR)
                except Exception as e:                      # a snapshot must never block a refresh
                    status["errors"].append({"endpoint": "snapshot", "message": f"Snapshot not saved: {e}"})

        # Projections first, so the build can list the file in meta.json. A model
        # failure is reported but never stops the rest of the site updating.
        say("Running projections")
        extra = []
        try:
            name = model.run(cfg, cache, data_dir)
            if name:
                extra.append(name)
        except Exception as e:
            status["errors"].append({"endpoint": "model", "message": f"Projection model failed: {type(e).__name__}: {e}"})

        say("Building site data")
        try:
            status["files"] = build.build_all(cfg, cache_dir=cache, data_dir=data_dir,
                                              source="sample" if sample else "live", extra_files=extra)
        except FileNotFoundError:
            # First run with no connection: nothing cached yet. The sample data
            # that ships in site/data stays in place.
            status["ok"] = False
            status["using_fallback"] = True
        except Exception as e:
            status["ok"] = False
            status["using_fallback"] = True
            status["message"] = f"The data was downloaded but couldn't be processed ({type(e).__name__}: {e})."
            status["errors"].append({"endpoint": "build", "message": traceback.format_exc(limit=3)})

        status["finished_at"] = now_iso()
        return _write_status(data_dir, status)
    finally:
        _lock.release()
