#!/usr/bin/env python3
"""Start the Underlap FPL planner.

What happens, in order:
  1. (first run only) create a private Python environment in .venv/ and install requirements.txt
  2. download fresh FPL data            -> history/cache/, history/snapshots/
  3. build the site's data files        -> site/data/
  4. start a web server on this computer only (http://127.0.0.1:8000) and open the browser

Options:
  python run.py --sample       use the bundled sample data instead of downloading
  python run.py --no-fetch     skip the download, just serve what is already there
  python run.py --no-browser   don't open the browser
  python run.py --port 8010    use a different port
  python run.py --fetch-only   download and build, then exit (no server)
"""
import argparse
import hashlib
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
VENV = ROOT / ".venv"
REQUIREMENTS = ROOT / "requirements.txt"
MIN_PYTHON = (3, 9)


# --------------------------------------------------------------------------
# Step 1: dependencies. Uses only the standard library, because it runs
# before anything from requirements.txt is available.
# --------------------------------------------------------------------------
def _venv_python():
    return VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def _in_venv():
    return Path(sys.prefix).resolve() == VENV.resolve()


def _requirements_hash():
    lines = [l.strip() for l in REQUIREMENTS.read_text(encoding="utf-8").splitlines()] if REQUIREMENTS.exists() else []
    wanted = sorted(l for l in lines if l and not l.startswith("#"))
    return hashlib.sha256("\n".join(wanted).encode()).hexdigest() if wanted else ""


def ensure_dependencies():
    """Install requirements into .venv/ and restart inside it. Safe to call every run.

    If anything fails (no internet on first run, venv module missing) we carry
    on with the current Python: every dependency is optional by design.
    """
    wanted = _requirements_hash()
    if not wanted or os.environ.get("UNDERLAP_SKIP_VENV"):
        return
    stamp = VENV / ".requirements-hash"
    try:
        if not _venv_python().exists():
            print("First run: setting up a private Python environment (about a minute)...")
            subprocess.check_call([sys.executable, "-m", "venv", str(VENV)])
        if not stamp.exists() or stamp.read_text().strip() != wanted:
            print("Installing requirements...")
            subprocess.check_call([str(_venv_python()), "-m", "pip", "install", "--quiet",
                                   "--disable-pip-version-check", "-r", str(REQUIREMENTS)])
            stamp.write_text(wanted)
    except Exception as e:
        print(f"Note: couldn't set up requirements ({e}). Continuing without them.")
        return
    if not _in_venv():
        # Re-run this script with the environment's Python and pass the exit code back.
        env = dict(os.environ, UNDERLAP_SKIP_VENV="1")
        sys.exit(subprocess.call([str(_venv_python()), str(Path(__file__).resolve()), *sys.argv[1:]], env=env))


# --------------------------------------------------------------------------
# Steps 2-4
# --------------------------------------------------------------------------
def _existing_server(host, port):
    """True if our own server is already running on this port."""
    import json
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://{host}:{port}/api/status", timeout=2) as r:
            return json.load(r).get("app") == "underlap-fpl"
    except Exception:
        return False


def main():
    parser = argparse.ArgumentParser(description="Underlap FPL planner")
    parser.add_argument("--sample", action="store_true", help="use bundled sample data, no download")
    parser.add_argument("--no-fetch", action="store_true", help="serve existing data without downloading")
    parser.add_argument("--no-browser", action="store_true", help="don't open the browser")
    parser.add_argument("--fetch-only", action="store_true", help="download and build, then exit")
    parser.add_argument("--port", type=int, default=None)
    args = parser.parse_args()

    from pipeline import config
    from pipeline.refresh import run_refresh
    from pipeline.server import make_server

    cfg = config.load_config()
    host = cfg["server"]["host"]
    port = args.port or cfg["server"]["port"]
    print(f"\n  {config.APP_NAME} FPL planner  (team {cfg['team_id']}, league {cfg['league_id']})\n")

    # If the planner is already running, just show it again.
    if not args.fetch_only and _existing_server(host, port):
        url = f"http://{host}:{port}/"
        print(f"  Already running. Opening {url}")
        if not args.no_browser:
            import webbrowser
            webbrowser.open(url)
        return 0

    if not args.no_fetch:
        print("  Sample mode: building from bundled files." if args.sample else "  Downloading FPL data...")
        status = run_refresh(cfg, sample=args.sample, progress=lambda label: print(f"    - {label}"))
        if status.get("ok"):
            print(f"  Data ready ({status.get('fetched', 0)} downloaded, {status.get('reused', 0)} reused).")
        else:
            print("\n  !! Couldn't get fresh data. The site will show the last data it has.")
        for err in status.get("errors", []):
            print(f"     {err['message'].splitlines()[0]}")
    if args.fetch_only:
        return 0

    # Find a free port: the configured one, or the next few if something else is using it.
    httpd = None
    for candidate in range(port, port + 10):
        try:
            httpd = make_server(cfg, port=candidate, sample=args.sample)
            port = candidate
            break
        except OSError:
            print(f"  Port {candidate} is busy, trying the next one...")
    if httpd is None:
        print("  Couldn't find a free port. Close other programs using ports 8000-8009 and try again.")
        return 1

    url = f"http://{host}:{port}/"
    print(f"\n  Site running at {url}")
    print("  Keep this window open while you use the site. Press Ctrl+C (or close the window) to stop.\n")
    if cfg["server"]["open_browser"] and not args.no_browser:
        import threading
        import webbrowser
        threading.Timer(0.6, webbrowser.open, args=(url,)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    if sys.version_info < MIN_PYTHON:
        print(f"Python {MIN_PYTHON[0]}.{MIN_PYTHON[1]} or newer is needed. You have {sys.version.split()[0]}.")
        print("Install the latest Python from https://www.python.org/downloads/ and try again.")
        sys.exit(1)
    os.chdir(ROOT)
    sys.path.insert(0, str(ROOT))
    ensure_dependencies()
    sys.exit(main())
