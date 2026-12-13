"""Unit tests for the fetch and build steps.

Run from the project folder:   python -m unittest discover -s pipeline/tests -t .
No network is used: the real API responses in pipeline/tests/fixtures stand in
for the FPL API.
"""
import tempfile
import unittest
from pathlib import Path

from pipeline import build, config, snapshots
from pipeline.fetch import FetchError, endpoint_filename, fetch_all
from pipeline.jsonio import pack, read_json, unpack, write_json
from pipeline.myteam import chips_remaining, estimate_free_transfers, purchase_prices, selling_price
from pipeline.refresh import run_refresh

SAMPLE = config.SAMPLE_DIR
CFG = config.load_config()


class FakeSource:
    """Serves the sample files as if they were the API, and records what was asked for."""

    def __init__(self, fail=(), sample_dir=SAMPLE):
        self.fail = set(fail)
        self.calls = []
        self.sample_dir = sample_dir

    def get_json(self, path, params=None):
        self.calls.append(path)
        if path in self.fail or "*" in self.fail:
            raise FetchError("could not connect (test)")
        page = (params or {}).get("page_standings")
        data = read_json(self.sample_dir / endpoint_filename(path, page))
        if data is None:
            if path.endswith("/transfers/"):
                return []
            raise FetchError("not found (HTTP 404).")
        return data


class JsonIoTests(unittest.TestCase):
    def test_pack_roundtrip(self):
        rows = [{"id": 1, "name": "A", "x": None}, {"id": 2, "name": "B", "x": 1.5}]
        self.assertEqual(unpack(pack(rows, ["id", "name", "x"])), rows)

    def test_endpoint_filename(self):
        self.assertEqual(endpoint_filename("bootstrap-static/"), "bootstrap-static.json")
        self.assertEqual(endpoint_filename("event/10/live/"), "event_10_live.json")
        self.assertEqual(endpoint_filename("entry/1738/event/10/picks/"), "entry_1738_event_10_picks.json")
        self.assertEqual(endpoint_filename("leagues-classic/336218/standings/", 1),
                         "leagues-classic_336218_standings_page_1.json")


class FetchTests(unittest.TestCase):
    def test_fetches_everything_then_skips_finished_gameweeks(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = FakeSource()
            report = fetch_all(CFG, src, tmp)
            self.assertTrue(report["ok"])
            for name in ("bootstrap-static.json", "fixtures.json", "event_10_live.json", "entry_1738.json",
                         "entry_1738_history.json", "entry_1738_event_10_picks.json",
                         "leagues-classic_336218_standings_page_1.json"):
                self.assertTrue((Path(tmp) / name).exists(), name)
            # Second run: gameweek 10 is finished, so its live data and picks are not requested again.
            src2 = FakeSource()
            report2 = fetch_all(CFG, src2, tmp)
            self.assertNotIn("event/10/live/", src2.calls)
            self.assertNotIn("entry/1738/event/10/picks/", src2.calls)
            self.assertIn("event_10_live.json", report2["skipped"])
            self.assertIn("bootstrap-static/", src2.calls)      # live data is always refreshed

    def test_api_down_keeps_last_good_cache_and_stops_early(self):
        with tempfile.TemporaryDirectory() as tmp:
            fetch_all(CFG, FakeSource(), tmp)
            before = (Path(tmp) / "bootstrap-static.json").read_bytes()
            src = FakeSource(fail={"*"})
            report = fetch_all(CFG, src, tmp)
            self.assertFalse(report["ok"])
            self.assertEqual(src.calls, ["bootstrap-static/"])   # no hammering a dead API
            self.assertEqual((Path(tmp) / "bootstrap-static.json").read_bytes(), before)
            self.assertIn("could not connect", report["errors"][0]["message"])

    def test_rival_squads_are_requested_and_built(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as data:
            src = FakeSource()
            fetch_all(CFG, src, tmp)
            rival_calls = [c for c in src.calls if c.startswith("entry/") and c.endswith("/event/10/picks/") and not c.startswith("entry/1738/")]
            self.assertEqual(len(rival_calls), 29)                  # 30 in the league, minus the user
            mine = read_json(SAMPLE / "entry_1738_event_10_picks.json")
            write_json(Path(tmp) / "entry_17823_event_10_picks.json", mine)     # pretend one rival downloaded
            build.build_all(CFG, cache_dir=tmp, data_dir=data, source="sample")
            rivals = read_json(Path(data) / "rivals.json")
            self.assertEqual(rivals["event"], 10)
            self.assertIn("17823", rivals["entries"])
            self.assertEqual(len(rivals["entries"]["17823"]["picks"]), 15)

    def test_partial_failure_is_reported_but_not_fatal(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = fetch_all(CFG, FakeSource(fail={"leagues-classic/336218/standings/"}), tmp)
            self.assertTrue(report["ok"])
            # (Gameweeks 1-9 are not in the sample either, so they show up as errors too.)
            self.assertTrue(any("Mini-league" in e["message"] for e in report["errors"]))
            self.assertTrue((Path(tmp) / "entry_1738.json").exists())


class BuildTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.files = build.build_all(CFG, cache_dir=SAMPLE, data_dir=cls.tmp.name, source="sample")
        cls.data = {name: read_json(Path(cls.tmp.name) / f"{name}.json") for name in cls.files}
        cls.bootstrap = read_json(SAMPLE / "bootstrap-static.json")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_all_core_files_written(self):
        for name in ("meta", "rules", "teams", "players", "fixtures", "gameweeks", "live", "my_team", "league"):
            self.assertIn(name, self.files)
        self.assertEqual(self.data["meta"]["files"], self.files)

    def test_players_table(self):
        players = unpack(self.data["players"])
        self.assertEqual(len(players), len(self.bootstrap["elements"]))
        ids = [p["id"] for p in players]
        self.assertEqual(len(ids), len(set(ids)))
        for p in players:
            self.assertIn(p["element_type"], (1, 2, 3, 4))
            self.assertIsInstance(p["now_cost"], int)
            for key in ("form", "selected_by_percent", "expected_goals", "ep_next"):
                self.assertTrue(p[key] is None or isinstance(p[key], float), f"{key}={p[key]!r}")

    def test_rules_come_from_the_api(self):
        rules, gs = self.data["rules"], self.bootstrap["game_settings"]
        self.assertEqual(rules["squad"]["size"], gs["squad_squadsize"])
        self.assertEqual(rules["squad"]["team_limit"], gs["squad_team_limit"])
        self.assertEqual(rules["squad"]["budget"], gs["squad_total_spend"])
        self.assertEqual(rules["transfers"]["max_free_transfers"], 1 + gs["max_extra_free_transfers"])
        self.assertEqual(sum(p["squad_select"] for p in rules["positions"]), rules["squad"]["size"])
        self.assertEqual(len(rules["chips"]), len(self.bootstrap["chips"]))
        self.assertEqual(rules["scoring"]["defensive_contribution"]["DEF"],
                         self.bootstrap["game_config"]["scoring"]["defensive_contribution"]["DEF"])
        self.assertFalse(any(k.startswith("mng_") for k in rules["scoring"]))

    def test_meta(self):
        meta = self.data["meta"]
        self.assertEqual(meta["season"], "2026/27")
        self.assertEqual((meta["current_event"], meta["next_event"]), (10, 11))
        self.assertEqual(meta["next_deadline"], "2026-11-21T11:00:00Z")
        self.assertEqual(meta["source"], "sample")

    def test_fixtures_and_league_table(self):
        fixtures = unpack(self.data["fixtures"])
        self.assertEqual(len(fixtures), 380)
        teams = self.data["teams"]
        self.assertEqual(len(teams), 20)
        finished = sum(1 for f in fixtures if f["finished"])
        self.assertEqual(sum(t["played"] for t in teams), 2 * finished)
        self.assertEqual(sum(t["goals_for"] for t in teams), sum(t["goals_against"] for t in teams))
        self.assertEqual(sorted(t["position"] for t in teams), list(range(1, 21)))

    def test_gameweeks(self):
        gws = self.data["gameweeks"]
        self.assertEqual(len(gws), 38)
        self.assertTrue(all(g["fixture_count"] == 10 and not g["blank_teams"] and not g["double_teams"]
                            for g in gws))

    def test_price_history_from_snapshots(self):
        day1 = pack([{"id": 1, "now_cost": 50, "selected_by_percent": "10.0"}, {"id": 2, "now_cost": 60, "selected_by_percent": "5.0"}],
                    ["id", "now_cost", "selected_by_percent"])
        day2 = pack([{"id": 1, "now_cost": 51, "selected_by_percent": "12.0"}, {"id": 2, "now_cost": 59, "selected_by_percent": "4.0"},
                     {"id": 3, "now_cost": 45, "selected_by_percent": "1.0"}], ["id", "now_cost", "selected_by_percent"])
        h = build.build_price_history([("2026-11-17", day1), ("2026-11-18", day2)])
        self.assertEqual(h["days"], ["2026-11-17", "2026-11-18"])
        self.assertEqual(sorted((c["id"], c["to"] - c["from"]) for c in h["changes"]), [(1, 1), (2, -1)])
        self.assertEqual(h["ownership"][1], [10.0, 12.0])
        self.assertEqual(h["ownership"][3], [None, 1.0])

    def test_blank_and_double_detection(self):
        fixtures = [dict(f) for f in read_json(SAMPLE / "fixtures.json")]
        moved = next(f for f in fixtures if f["event"] == 12)
        moved["event"] = 13                                   # one GW12 match moves into GW13
        gws = {g["id"]: g for g in build.build_gameweeks(self.bootstrap, fixtures)}
        self.assertEqual(sorted(gws[12]["blank_teams"]), sorted([moved["team_h"], moved["team_a"]]))
        self.assertEqual(sorted(gws[13]["double_teams"]), sorted([moved["team_h"], moved["team_a"]]))

    def test_my_team(self):
        team = self.data["my_team"]
        self.assertEqual(team["entry"]["id"], 1738)
        picks = team["picks"]["picks"]
        self.assertEqual(len(picks), 15)
        self.assertEqual(sum(1 for p in picks if p["is_captain"]), 1)
        self.assertEqual(sum(1 for p in picks if p["multiplier"] > 0), 11)
        self.assertEqual(len(team["history"]), 10)
        names = sorted((c["name"], c["start_event"]) for c in team["chips_remaining"])
        self.assertEqual(names, [("3xc", 20), ("bboost", 20), ("freehit", 20), ("wildcard", 2), ("wildcard", 20)])

    def test_season_review(self):
        review = self.data["my_team"]["review"]
        self.assertEqual([w["event"] for w in review["weeks"]], list(range(1, 11)))
        history = {r["event"]: r for r in self.data["my_team"]["history"]}
        for w in review["weeks"]:
            # actual XI points = FPL's gameweek score before hits (automatic subs are already in the picks)
            self.assertAlmostEqual(w["actual"], history[w["event"]]["points"], delta=0.01)
            self.assertGreaterEqual(w["captain_lost"], 0)
        self.assertAlmostEqual(review["total_luck"], review["total_actual"] - review["total_deserved"], delta=0.2)

    def test_league(self):
        league = self.data["league"]
        self.assertEqual(league["id"], 336218)
        self.assertEqual(len(league["standings"]), 30)
        self.assertTrue(any(r["entry"] == 1738 for r in league["standings"]))

    def test_live(self):
        live = self.data["live"]
        self.assertEqual(live["event"], 10)
        self.assertEqual(len(live["rows"]), len(self.bootstrap["elements"]))


class MyTeamRuleTests(unittest.TestCase):
    def test_free_transfer_estimate_matches_real_hits(self):
        """The rules must reproduce every points hit this team actually took."""
        history = read_json(SAMPLE / "entry_1738_history.json")
        ft, hits = estimate_free_transfers(history["current"], history["chips"], 5)
        self.assertEqual(ft, 1)
        for row in history["current"]:
            self.assertEqual(hits[row["event"]] * 4, row["event_transfers_cost"], f"GW{row['event']}")

    def test_free_transfers_bank_up_to_the_cap(self):
        rows = [{"event": gw, "event_transfers": 0} for gw in range(1, 12)]
        self.assertEqual(estimate_free_transfers(rows, [], 5)[0], 5)
        self.assertEqual(estimate_free_transfers(rows[:3], [], 5)[0], 3)

    def test_wildcard_keeps_saved_transfers(self):
        rows = [{"event": 1, "event_transfers": 0}, {"event": 2, "event_transfers": 0},
                {"event": 3, "event_transfers": 9}]
        ft, hits = estimate_free_transfers(rows, [{"name": "wildcard", "event": 3}], 5)
        self.assertEqual((ft, hits[3]), (2, 0))

    def test_selling_price_rule(self):
        self.assertEqual(selling_price(50, 53), 51)      # +0.3 profit -> keep 0.1 (rounded down)
        self.assertEqual(selling_price(50, 54), 52)
        self.assertEqual(selling_price(50, 48), 48)      # losses are taken in full
        self.assertEqual(selling_price(50, 50), 50)

    def test_purchase_prices_skip_free_hit_and_follow_transfers(self):
        picks = {1: {"picks": [{"element": 1}, {"element": 2}]}}
        transfers = [
            {"event": 3, "time": "a", "element_out": 1, "element_in": 9, "element_in_cost": 70},   # Free Hit: ignored
            {"event": 5, "time": "b", "element_out": 2, "element_in": 3, "element_in_cost": 61},
        ]
        paid = purchase_prices(picks, transfers, [{"name": "freehit", "event": 3}], {1: 50, 2: 45})
        self.assertEqual(paid, {1: 50, 3: 61})

    def test_real_squad_has_selling_prices(self):
        team = read_json(Path(self.tmp_data) / "my_team.json") if hasattr(self, "tmp_data") else None
        with tempfile.TemporaryDirectory() as tmp:
            build.build_all(CFG, cache_dir=SAMPLE, data_dir=tmp, source="sample")
            team = read_json(Path(tmp) / "my_team.json")
        self.assertTrue(team["selling_prices_known"])
        now = {e["id"]: e["now_cost"] for e in read_json(SAMPLE / "bootstrap-static.json")["elements"]}
        for p in team["picks"]["picks"]:
            self.assertLessEqual(p["selling_price"], now[p["element"]])
            self.assertGreater(p["purchase_price"], 30)

    def test_chips_remaining_respects_windows(self):
        chips = [{"name": "bboost", "start_event": 1, "stop_event": 19},
                 {"name": "bboost", "start_event": 20, "stop_event": 38}]
        left = chips_remaining(chips, [{"name": "bboost", "event": 1}])
        self.assertEqual([c["start_event"] for c in left], [20])


class Top1kTests(unittest.TestCase):
    def test_sample_summary_and_template(self):
        from pipeline import top1k
        mine = read_json(SAMPLE / "entry_1738_event_10_picks.json")
        bootstrap = read_json(SAMPLE / "bootstrap-static.json")
        pos = {e["id"]: e["element_type"] for e in bootstrap["elements"]}
        summary = top1k.summarise([mine, mine, dict(mine, active_chip="bboost")], 10, 1000, pos)
        self.assertEqual(summary["sample_size"], 3)
        rows = {r[0]: r for r in summary["players"]["rows"]}
        captain = next(p["element"] for p in mine["picks"] if p["is_captain"])
        self.assertEqual(rows[captain][1:], [100.0, 100.0, 200.0])
        self.assertEqual(sorted(summary["template"]), sorted(p["element"] for p in mine["picks"]))
        self.assertAlmostEqual(summary["chips"]["bboost"], 33.3)
        self.assertEqual(top1k.overall_league_id(read_json(SAMPLE / "entry_1738.json")), 314)

    def test_runs_against_a_fake_api(self):
        from pipeline import top1k
        cfg = config.load_config()
        cfg["heavy_jobs"]["top1k_sample"]["sample_size"] = 30
        with tempfile.TemporaryDirectory() as cache, tempfile.TemporaryDirectory() as data:
            for name in ("bootstrap-static.json", "entry_1738.json"):
                write_json(Path(cache) / name, read_json(SAMPLE / name))
            class Fake(FakeSource):
                def get_json(self, path, params=None):
                    self.calls.append(path)
                    if path.startswith("leagues-classic/314/"):
                        return read_json(SAMPLE / "leagues-classic_336218_standings_page_1.json")
                    return read_json(SAMPLE / "entry_1738_event_10_picks.json")
            src = Fake()
            out = top1k.run_sample(cfg, src, Path(cache), Path(data))
            self.assertEqual(out["sample_size"], 30)
            self.assertTrue((Path(data) / "top1k.json").exists())
            calls = len(src.calls)
            top1k.run_sample(cfg, src, Path(cache), Path(data))          # second run reuses cached squads
            self.assertEqual(len(src.calls) - calls, 1)
            cfg["heavy_jobs"]["top1k_sample"]["enabled"] = True
            self.assertFalse(top1k.is_due(cfg, Path(data)))           # just ran


class SnapshotAndRefreshTests(unittest.TestCase):
    def test_snapshot_written_once_per_day(self):
        bootstrap = read_json(SAMPLE / "bootstrap-static.json")
        with tempfile.TemporaryDirectory() as tmp:
            snapshots.take_snapshot(bootstrap, tmp, today="2026-11-17")
            snapshots.take_snapshot(bootstrap, tmp, today="2026-11-17")
            snapshots.take_snapshot(bootstrap, tmp, today="2026-11-18")
            self.assertEqual(snapshots.list_snapshots(tmp), ["2026-11-17", "2026-11-18"])
            snap = snapshots.load_snapshot(tmp, "2026-11-17")
            self.assertEqual(len(snap["rows"]), len(bootstrap["elements"]))
            self.assertEqual(snap["event"], 10)

    def test_refresh_when_api_is_down_keeps_existing_site_data(self):
        with tempfile.TemporaryDirectory() as cache, tempfile.TemporaryDirectory() as data:
            write_json(Path(data) / "meta.json", {"marker": "old"})
            status = run_refresh(CFG, source=FakeSource(fail={"*"}), cache_dir=Path(cache), data_dir=Path(data))
            self.assertFalse(status["ok"])
            self.assertTrue(status["using_fallback"])
            self.assertIn("Couldn't reach the FPL API", status["message"])
            self.assertEqual(read_json(Path(data) / "meta.json"), {"marker": "old"})
            self.assertEqual(read_json(Path(data) / "status.json")["ok"], False)

    def test_sample_refresh_builds_site_data(self):
        with tempfile.TemporaryDirectory() as data:
            status = run_refresh(CFG, sample=True, data_dir=Path(data))
            self.assertTrue(status["ok"])
            self.assertEqual(read_json(Path(data) / "meta.json")["source"], "sample")


if __name__ == "__main__":
    unittest.main()


class FollowingTests(unittest.TestCase):
    def test_followed_ids_and_build(self):
        import tempfile
        from pathlib import Path
        from pipeline.build import build_following
        from pipeline.fetch import endpoint_filename, followed_ids
        from pipeline.jsonio import write_json
        cfg = {"team_id": 1738, "follow": {"ids": [11, "22", "x"], "auto_top": 2, "max": 3}}
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp)
            write_json(cache / endpoint_filename("leagues-classic/314/standings/", 1),
                       {"standings": {"results": [{"entry": 1738}, {"entry": 33}, {"entry": 44}]}})
            self.assertEqual(followed_ids(cfg, cache, team_id=1738), [11, 22, 33])
            write_json(cache / endpoint_filename("entry/11/"), {"name": "Eleven", "player_first_name": "A", "player_last_name": "B",
                                                              "summary_overall_rank": 5, "summary_overall_points": 900})
            write_json(cache / endpoint_filename("entry/11/event/15/picks/"), {
                "active_chip": "bboost", "entry_history": {"points": 80, "event_transfers_cost": 4},
                "picks": [{"element": 1, "multiplier": 2, "is_captain": True, "is_vice_captain": False}]})
            out = build_following(cfg, cache, 15)
            self.assertEqual(len(out["managers"]), 1)            # 22 and 33 have nothing cached
            m = out["managers"][0]
            self.assertEqual((m["name"], m["player_name"], m["event_points"], m["active_chip"]), ("Eleven", "A B", 80, "bboost"))
            self.assertEqual(m["picks"], [[1, 2, True, False]])
