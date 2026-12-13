"""Download FPL API responses into history/cache/, politely.

Rules this module follows:
  * one request at a time, a small delay between requests, a User-Agent header
  * retries with back-off on network errors and 5xx responses
  * a response only replaces the cached copy if it parsed as JSON, so a failed
    refresh always leaves the last good data in place
  * finished gameweeks (live data, past picks) never change, so they are
    downloaded once and then skipped

Cache file names come from the endpoint path (see endpoint_filename), e.g.
  bootstrap-static/                 -> bootstrap-static.json
  event/10/live/                    -> event_10_live.json
  entry/1738/event/10/picks/        -> entry_1738_event_10_picks.json
  leagues-classic/336218/standings/ + page 1 -> leagues-classic_336218_standings_page_1.json
pipeline/tests/fixtures/ uses the same names, which is why --sample mode can
treat that folder as a ready-made cache.
"""
import gzip
import json
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from .jsonio import now_iso, read_json, write_json


class FetchError(Exception):
    """A request failed after all retries. The message is safe to show in the UI."""


def endpoint_filename(path, page=None):
    """Map an API path to its cache file name."""
    name = path.strip("/").replace("/", "_")
    if page is not None:
        name += f"_page_{page}"
    return name + ".json"


def _ssl_context():
    """Use certifi's certificates when available.

    python.org installs on macOS ship without root certificates until the user
    runs 'Install Certificates.command'; certifi avoids that trap.
    """
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


class HttpSource:
    """Fetches JSON from the real FPL API."""

    def __init__(self, fetch_cfg, sleep=time.sleep):
        self.base_url = fetch_cfg["base_url"].rstrip("/") + "/"
        self.user_agent = fetch_cfg["user_agent"]
        self.delay = float(fetch_cfg["delay_seconds"])
        self.timeout = float(fetch_cfg["timeout_seconds"])
        self.retries = max(1, int(fetch_cfg["retries"]))
        self._sleep = sleep
        self._ctx = _ssl_context()
        self._last_request = 0.0

    def get_json(self, path, params=None):
        url = self.base_url + path.lstrip("/")
        if params:
            url += "?" + urllib.parse.urlencode(params)
        last_error = "unknown error"
        for attempt in range(1, self.retries + 1):
            # Politeness: never fire requests closer together than `delay`.
            wait = self.delay - (time.monotonic() - self._last_request)
            if wait > 0:
                self._sleep(wait)
            self._last_request = time.monotonic()
            try:
                return self._get_once(url)
            except urllib.error.HTTPError as e:
                last_error = self._describe_http_error(e)
                if e.code in (400, 401, 403, 404):
                    break                      # retrying will not help
            except (urllib.error.URLError, TimeoutError, OSError) as e:
                reason = getattr(e, "reason", e)
                last_error = f"could not connect ({reason})"
            except json.JSONDecodeError:
                last_error = "the reply was not valid JSON (the game may be updating)"
            if attempt < self.retries:
                self._sleep(1.5 * attempt)     # back off: 1.5s, 3s, ...
        raise FetchError(last_error)

    def _get_once(self, url):
        req = urllib.request.Request(url, headers={
            "User-Agent": self.user_agent,
            "Accept": "application/json",
            "Accept-Encoding": "gzip",
        })
        with urllib.request.urlopen(req, timeout=self.timeout, context=self._ctx) as resp:
            body = resp.read()
            if resp.headers.get("Content-Encoding") == "gzip":
                body = gzip.decompress(body)
        return json.loads(body.decode("utf-8"))

    @staticmethod
    def _describe_http_error(e):
        if e.code == 503:
            return "FPL is updating its data (HTTP 503). Try again in a few minutes."
        if e.code == 404:
            return "not found (HTTP 404). Check the team and league IDs in config.json."
        if e.code == 403:
            return "FPL refused the request (HTTP 403)."
        if e.code == 429:
            return "FPL asked us to slow down (HTTP 429). Try again later."
        return f"HTTP {e.code}"


def _valid(data, kind):
    """Cheap shape check so an error page never overwrites good cached data."""
    return isinstance(data, kind) and len(data) > 0


def fetch_all(cfg, source, cache_dir, progress=None):
    """Refresh every endpoint the site needs. Returns a report dict.

    report = {
      "ok": bool,               # False if the essential bootstrap call failed
      "started_at", "finished_at": ISO strings,
      "fetched": [file names downloaded this run],
      "skipped": [file names reused because they can no longer change],
      "errors": [{"endpoint": str, "message": str}],
    }
    `progress(label)` is called before each request so the UI can show a step.
    """
    cache_dir = Path(cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    report = {"ok": True, "started_at": now_iso(), "fetched": [], "skipped": [], "errors": []}
    say = progress or (lambda label: None)

    def grab(path, label, kind=dict, page=None, immutable=False, params=None):
        """Fetch one endpoint into the cache. Returns the data to use (new or cached)."""
        fname = endpoint_filename(path, page)
        target = cache_dir / fname
        if immutable and target.exists():
            report["skipped"].append(fname)
            return read_json(target)
        say(label)
        try:
            data = source.get_json(path, params)
            if not _valid(data, kind):
                raise FetchError("the reply had an unexpected shape")
            write_json(target, data)
            report["fetched"].append(fname)
            return data
        except FetchError as e:
            report["errors"].append({"endpoint": path, "message": f"{label}: {e}"})
            return read_json(target)          # fall back to the last good copy (may be None)

    # 1. bootstrap-static: players, teams, gameweeks, rules. Everything else depends on it.
    bootstrap = grab("bootstrap-static/", "Players, teams and rules")
    if report["errors"]:
        # If this failed the API is almost certainly unreachable; don't hammer it.
        report["ok"] = False
        report["finished_at"] = now_iso()
        return report

    # 2. fixtures for the whole season
    grab("fixtures/", "Fixtures", kind=list)

    # 3. per-gameweek live stats (xG, minutes, BPS, defensive contributions ...)
    events = bootstrap.get("events", [])
    started = [e for e in events if e.get("finished") or e.get("is_current")]
    for ev in started:
        done = bool(ev.get("finished") and ev.get("data_checked"))
        grab(f"event/{ev['id']}/live/", f"Gameweek {ev['id']} live stats", immutable=done)
    finished_ids = {e["id"] for e in events if e.get("finished") and e.get("data_checked")}

    # 4. my team
    team_id = cfg.get("team_id")
    if team_id:
        grab(f"entry/{team_id}/", "My team")
        history = grab(f"entry/{team_id}/history/", "My season history")
        # The transfers endpoint returns [] for a team with no transfers, so allow empty.
        say("My transfers")
        try:
            transfers = source.get_json(f"entry/{team_id}/transfers/")
            if not isinstance(transfers, list):
                raise FetchError("the reply had an unexpected shape")
            fname = endpoint_filename(f"entry/{team_id}/transfers/")
            write_json(cache_dir / fname, transfers)
            report["fetched"].append(fname)
        except FetchError as e:
            report["errors"].append({"endpoint": f"entry/{team_id}/transfers/", "message": f"My transfers: {e}"})
        for row in (history or {}).get("current", []):
            gw = row.get("event")
            grab(f"entry/{team_id}/event/{gw}/picks/", f"My gameweek {gw} squad",
                 immutable=gw in finished_ids)

    # 5. mini-league standings (50 teams per page)
    league_id = cfg.get("league_id")
    entries = []
    if league_id:
        for page in range(1, int(cfg["fetch"]["league_max_pages"]) + 1):
            data = grab(f"leagues-classic/{league_id}/standings/", f"Mini-league table (page {page})",
                        page=page, params={"page_standings": page})
            if data:
                entries += [r["entry"] for r in data.get("standings", {}).get("results", [])]
            if not data or not data.get("standings", {}).get("has_next"):
                break

    # 6. rivals' squads for the current gameweek (one request each; finished gameweeks are kept)
    current = next((e for e in events if e.get("is_current")), None)
    max_rivals = int(cfg["fetch"].get("rival_squads_max", 50))
    if current and entries and len(entries) <= max_rivals:
        for entry in entries:
            if entry == team_id:
                continue
            grab(f"entry/{entry}/event/{current['id']}/picks/", "Rival squads",
                 immutable=current["id"] in finished_ids)

    # 7. managers to follow: the user's chosen IDs plus the overall league's current top N
    if current:
        for entry in followed_ids(cfg, cache_dir, grab, team_id):
            grab(f"entry/{entry}/", "Managers you follow")
            grab(f"entry/{entry}/event/{current['id']}/picks/", "Managers you follow",
                 immutable=current["id"] in finished_ids)

    report["finished_at"] = now_iso()
    return report


def followed_ids(cfg, cache_dir, grab=None, team_id=None):
    """IDs to follow: config "follow.ids" first, then the overall league's top "follow.auto_top"
    (fetched with `grab` when given, else read from the cache), capped at "follow.max"."""
    follow = cfg.get("follow") or {}
    ids = [int(i) for i in follow.get("ids") or [] if str(i).isdigit()]
    top = int(follow.get("auto_top") or 0)
    if top:
        path = "leagues-classic/314/standings/"
        data = grab(path, "Top managers overall", page=1, params={"page_standings": 1}) if grab \
            else read_json(Path(cache_dir) / endpoint_filename(path, 1))
        for row in ((data or {}).get("standings", {}).get("results") or [])[:top]:
            if row["entry"] not in ids:
                ids.append(row["entry"])
    return [i for i in ids if i != team_id][: int(follow.get("max") or 20)]
