"""Tests for the local server: static files, /api/status, /api/refresh and its safety checks."""
import json
import threading
import time
import unittest
import urllib.error
import urllib.request

from pipeline import config
from pipeline.server import RefreshManager, make_server


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.refresh_calls = []

        def fake_refresh(cfg, sample=False, progress=None):
            cls.refresh_calls.append(sample)
            progress("Players, teams and rules")
            time.sleep(0.2)
            return {"ok": True}

        cfg = config.load_config()
        cls.httpd = make_server(cfg, port=0, manager=RefreshManager(cfg, runner=fake_refresh))
        cls.port = cls.httpd.server_address[1]
        cls.base = f"http://127.0.0.1:{cls.port}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _request(self, path, method="GET", headers=None):
        req = urllib.request.Request(self.base + path, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, r.read(), r.headers
        except urllib.error.HTTPError as e:
            return e.code, e.read(), e.headers

    def test_serves_the_site_without_caching(self):
        code, body, headers = self._request("/index.html")
        self.assertEqual(code, 200)
        self.assertIn(b"<title>", body)
        self.assertEqual(headers["Cache-Control"], "no-store")

    def test_binds_to_localhost_only(self):
        self.assertEqual(self.httpd.server_address[0], "127.0.0.1")

    def test_status_endpoint(self):
        code, body, _ = self._request("/api/status")
        payload = json.loads(body)
        self.assertEqual(code, 200)
        self.assertEqual(payload["app"], config.APP_ID)
        self.assertTrue(payload["server"])
        self.assertIn("refreshing", payload)

    def test_refresh_runs_once_and_reports_progress(self):
        code, body, _ = self._request("/api/refresh", method="POST")
        self.assertEqual(code, 202)
        code2, _, _ = self._request("/api/refresh", method="POST")
        self.assertEqual(code2, 409)                       # already running
        self.assertTrue(json.loads(self._request("/api/status")[1])["refreshing"])
        for _ in range(40):
            if not json.loads(self._request("/api/status")[1])["refreshing"]:
                break
            time.sleep(0.05)
        status = json.loads(self._request("/api/status")[1])
        self.assertFalse(status["refreshing"])
        self.assertEqual(status["progress"]["label"], "Done")
        self.assertEqual(len(self.refresh_calls), 1)

    def test_refresh_from_another_website_is_refused(self):
        code, _, _ = self._request("/api/refresh", method="POST", headers={"Origin": "https://evil.example"})
        self.assertEqual(code, 403)

    def test_foreign_host_header_is_refused(self):
        code, _, _ = self._request("/api/status", headers={"Host": "evil.example"})
        self.assertEqual(code, 403)

    def test_unknown_post_is_404(self):
        self.assertEqual(self._request("/api/nope", method="POST")[0], 404)


if __name__ == "__main__":
    unittest.main()
