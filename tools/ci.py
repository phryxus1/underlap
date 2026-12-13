"""Small helpers for the GitHub Actions workflow (.github/workflows/refresh.yml).

  python tools/ci.py top1k      run the top-1K sample (about 1,000 requests, 8-10 minutes)
  python tools/ci.py check      print a summary of status.json; exit 1 if the FPL API couldn't be reached
  python tools/ci.py secrets    write .worker-secrets.json from environment variables, for wrangler
  python tools/ci.py prune      delete cached top-1K squads from earlier gameweeks (keeps the cache small)

Runs with the standard library only. Paths come from pipeline/config.py.
"""
import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline import config  # noqa: E402
from pipeline.jsonio import read_json  # noqa: E402

SECRETS_FILE = ROOT / ".worker-secrets.json"
WORKER_SECRETS = {"SITE_PASSWORD": "SITE_PASSWORD", "GH_TOKEN": "DISPATCH_TOKEN", "EDIT_KEY": "EDIT_KEY"}   # Worker name -> env name


def top1k():
    from pipeline.fetch import HttpSource
    from pipeline import top1k as job
    cfg = config.load_config()
    last = [0]

    def say(done, total, label):
        if done - last[0] >= 100 or done == total:
            print(f"  {done}/{total} {label}", flush=True)
            last[0] = done
    job.run_sample(cfg, HttpSource(cfg["fetch"]), progress=say)
    return 0


def check():
    status = read_json(config.DATA_DIR / "status.json", {}) or {}
    meta = read_json(config.DATA_DIR / "meta.json", {}) or {}
    lines = [
        f"source: {status.get('source')}   ok: {status.get('ok')}   downloaded: {status.get('fetched', 0)}   reused: {status.get('reused', 0)}",
        f"current gameweek: {meta.get('current_event')}   next: {meta.get('next_event')}",
    ]
    lines += [f"error: {e.get('message', '').splitlines()[0]}" for e in status.get("errors", [])]
    if status.get("message"):
        lines.append(status["message"])
    text = "\n".join(lines)
    print(text)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as f:
            f.write("### Underlap refresh\n\n```\n" + text + "\n```\n")
    return 0 if status.get("ok") and status.get("source") == "live" else 1


def secrets():
    values = {name: os.environ.get(env, "") for name, env in WORKER_SECRETS.items()}
    values = {k: v for k, v in values.items() if v}
    SECRETS_FILE.write_text(json.dumps(values), encoding="utf-8")
    print(f"Worker secrets to upload: {', '.join(sorted(values)) or 'none'}")
    if "SITE_PASSWORD" not in values and not os.environ.get("ACCESS_TEAM_DOMAIN"):
        print("No SITE_PASSWORD or Access set: the site is open to anyone with its address (noindex is on).")
    if "GH_TOKEN" in values and "EDIT_KEY" not in values:
        print("::notice::No EDIT_KEY secret: anyone with the address can press Refresh (5-minute cooldown) and save plans.")
    return 0


def prune():
    root = config.CACHE_DIR / "top1k"
    meta = read_json(config.DATA_DIR / "meta.json", {}) or {}
    keep = f"event_{meta.get('current_event')}"
    if root.exists():
        for child in root.iterdir():
            if child.is_dir() and child.name != keep:
                shutil.rmtree(child)
                print(f"removed {child.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    commands = {"top1k": top1k, "check": check, "secrets": secrets, "prune": prune}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        print(__doc__)
        sys.exit(2)
    os.chdir(ROOT)
    sys.exit(commands[sys.argv[1]]())
