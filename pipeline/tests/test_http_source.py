"""HttpSource against a fake FPL API running on this computer (no internet needed).

Checks the parts the sample-file tests cannot: real HTTP, gzip replies, query
parameters, the User-Agent header, retries on 503 and giving up on 404.
"""
import gzip
import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from pipeline import config
from pipeline.fetch import FetchError, HttpSource

os.environ["no_proxy"] = os.environ.get("no_proxy", "") + ",127.0.0.1,localhost"   # talk to the fake API directly


class FakeFpl(BaseHTTPRequestHandler):
    seen = []          # (path, user agent) for every request
    flaky_hits = 0

    def log_message(self, *args):
        pass

    def _reply(self, code, payload, gzipped=False):
        body = json.dumps(payload).encode()
        if gzipped:
            body = gzip.compress(body)
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        if gzipped:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        FakeFpl.seen.append((self.path, self.headers.get("User-Agent")))
        if self.path == "/api/bootstrap-static/":
            return self._reply(200, {"events": [], "elements": [{"id": 1}]}, gzipped=True)
        if self.path == "/api/leagues-classic/7/standings/?page_standings=2":
            return self._reply(200, {"page": 2})
        if self.path == "/api/flaky/":
            FakeFpl.flaky_hits += 1
            if FakeFpl.flaky_hits < 3:
                return self._reply(503, "The game is being updated.")
            return self._reply(200, {"ok": True})
        if self.path == "/api/updating/":
            return self._reply(503, "The game is being updated.")
        if self.path == "/api/html/":
            body = b"<html>maintenance</html>"
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return self.wfile.write(body)
        return self._reply(404, {"detail": "Not found."})


class HttpSourceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), FakeFpl)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cfg = dict(config.load_config()["fetch"])
        cfg.update(base_url=f"http://127.0.0.1:{cls.httpd.server_address[1]}/api/", delay_seconds=0, timeout_seconds=5)
        cls.cfg = cfg
        cls.sleeps = []
        cls.source = HttpSource(cfg, sleep=cls.sleeps.append)     # record waits instead of really sleeping

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def test_gzip_reply_and_user_agent(self):
        data = self.source.get_json("bootstrap-static/")
        self.assertEqual(data["elements"], [{"id": 1}])
        self.assertEqual(FakeFpl.seen[-1][1], self.cfg["user_agent"])

    def test_query_parameters(self):
        self.assertEqual(self.source.get_json("leagues-classic/7/standings/", {"page_standings": 2}), {"page": 2})

    def test_retries_then_succeeds(self):
        FakeFpl.flaky_hits = 0
        self.assertEqual(self.source.get_json("flaky/"), {"ok": True})
        self.assertEqual(FakeFpl.flaky_hits, 3)

    def test_gives_up_with_a_readable_message_while_fpl_updates(self):
        with self.assertRaises(FetchError) as ctx:
            self.source.get_json("updating/")
        self.assertIn("updating", str(ctx.exception))

    def test_404_is_not_retried(self):
        before = len(FakeFpl.seen)
        with self.assertRaises(FetchError) as ctx:
            self.source.get_json("entry/999999999/")
        self.assertEqual(len(FakeFpl.seen) - before, 1)
        self.assertIn("404", str(ctx.exception))

    def test_non_json_reply_is_an_error(self):
        with self.assertRaises(FetchError):
            self.source.get_json("html/")

    def test_waits_between_requests(self):
        polite = HttpSource(dict(self.cfg, delay_seconds=0.5), sleep=self.sleeps.append)
        self.sleeps.clear()
        polite.get_json("bootstrap-static/")
        polite.get_json("bootstrap-static/")
        self.assertTrue(any(0.3 < s <= 0.5 for s in self.sleeps), self.sleeps)


if __name__ == "__main__":
    unittest.main()
