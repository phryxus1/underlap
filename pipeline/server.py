"""Local web server: serves site/ and exposes two tiny JSON endpoints.

  GET  /api/status   -> {"app": "underlap-fpl", "server": true, "refreshing": bool,
                         "progress": {"step": int, "label": str}, "status": <status.json>}
  POST /api/refresh  -> starts a background refresh (202), or 409 if one is running

Privacy: the server binds to 127.0.0.1 only, so nothing else on the network
can reach it. Requests whose Host header is not localhost are refused (blocks
DNS-rebinding tricks) and POSTs must come from the site itself.

When the site is hosted statically (no Python), /api/status simply 404s and the
front end hides the Refresh button.
"""
import json
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from . import config
from .jsonio import read_json
from .fetch import FetchError, HttpSource
from .refresh import run_refresh
from . import top1k


class RefreshManager:
    """Runs refreshes on a background thread and remembers progress for the UI."""

    def __init__(self, cfg, sample=False, runner=run_refresh):
        self.cfg = cfg
        self.sample = sample
        self._runner = runner
        self._thread = None
        self._guard = threading.Lock()
        self.progress = {"step": 0, "label": ""}

    @property
    def refreshing(self):
        return bool(self._thread and self._thread.is_alive())

    def start(self):
        """Begin a refresh. Returns False if one is already running."""
        with self._guard:
            if self.refreshing:
                return False
            self.progress = {"step": 0, "label": "Starting"}
            self._thread = threading.Thread(target=self._work, daemon=True)
            self._thread.start()
            return True

    def _work(self):
        def on_progress(label):
            self.progress = {"step": self.progress["step"] + 1, "label": label}
        self._runner(self.cfg, sample=self.sample, progress=on_progress)
        self.progress = {"step": self.progress["step"], "label": "Done"}
        if not self.sample and top1k.is_due(self.cfg, config.DATA_DIR):
            self.start_top1k()

    # ---- optional top-1K sample (heavy job) ----
    top1k_thread = None
    top1k_progress = {"done": 0, "total": 0, "label": "", "error": ""}

    @property
    def top1k_running(self):
        return bool(self.top1k_thread and self.top1k_thread.is_alive())

    def start_top1k(self):
        with self._guard:
            if self.top1k_running or self.sample:
                return False
            self.top1k_progress = {"done": 0, "total": 0, "label": "Starting", "error": ""}
            self.top1k_thread = threading.Thread(target=self._top1k_work, daemon=True)
            self.top1k_thread.start()
            return True

    def _top1k_work(self):
        def say(done, total, label):
            self.top1k_progress = {"done": done, "total": total, "label": label, "error": ""}
        try:
            top1k.run_sample(self.cfg, HttpSource(self.cfg["fetch"]), progress=say)
        except FetchError as e:
            self.top1k_progress = {**self.top1k_progress, "label": "Stopped", "error": str(e)}
        except Exception as e:
            self.top1k_progress = {**self.top1k_progress, "label": "Stopped", "error": f"{type(e).__name__}: {e}"}


class Handler(SimpleHTTPRequestHandler):
    manager = None            # set by make_server
    allowed_hosts = ()        # e.g. ("127.0.0.1:8000", "localhost:8000")

    # ---- helpers ---------------------------------------------------------
    def _send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _host_ok(self):
        return self.headers.get("Host", "") in self.allowed_hosts

    def _origin_ok(self):
        """A POST must come from our own pages (or a tool like curl with no Origin)."""
        origin = self.headers.get("Origin")
        return origin is None or origin in tuple(f"http://{h}" for h in self.allowed_hosts)

    def end_headers(self):
        # Local files change on every refresh; never let the browser cache them.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass                  # keep the terminal window quiet

    # ---- routes ----------------------------------------------------------
    def do_GET(self):
        if not self._host_ok():
            return self._send_json(403, {"error": "This server only answers on localhost."})
        if self.path.split("?")[0] == "/api/status":
            return self._send_json(200, {
                "app": config.APP_ID, "version": config.APP_VERSION, "server": True,
                "refreshing": self.manager.refreshing, "progress": self.manager.progress,
                "top1k": {"running": self.manager.top1k_running, "enabled": bool(self.manager.cfg["heavy_jobs"]["top1k_sample"].get("enabled")),
                          "sample": self.manager.sample, **self.manager.top1k_progress},
                "status": read_json(config.DATA_DIR / "status.json", {}),
            })
        return super().do_GET()

    def do_POST(self):
        if not self._host_ok() or not self._origin_ok():
            return self._send_json(403, {"error": "Refused: request did not come from the local site."})
        if self.path.split("?")[0] == "/api/refresh":
            started = self.manager.start()
            return self._send_json(202 if started else 409, {"started": started, "refreshing": True})
        if self.path.split("?")[0] == "/api/top1k":
            started = self.manager.start_top1k()
            return self._send_json(202 if started else 409, {"started": started})
        return self._send_json(404, {"error": "Unknown endpoint."})


def make_server(cfg, port=None, sample=False, site_dir=None, manager=None):
    """Create (but do not start) the server. Raises OSError if the port is taken."""
    host = cfg["server"]["host"]
    port = cfg["server"]["port"] if port is None else port
    handler = partial(Handler, directory=str(site_dir or config.SITE_DIR))
    httpd = ThreadingHTTPServer((host, port), handler)
    real_port = httpd.server_address[1]
    Handler.manager = manager or RefreshManager(cfg, sample=sample)
    Handler.allowed_hosts = (f"127.0.0.1:{real_port}", f"localhost:{real_port}")
    return httpd
