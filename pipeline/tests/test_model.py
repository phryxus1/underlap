"""Unit tests for the projection model (pipeline/model/).

The fixtures folder holds ten real gameweeks, so several tests run the whole
model on real data and check the answers are sensible, not just that it runs.
"""
import copy
import math
import tempfile
import unittest
from pathlib import Path

from pipeline import config
from pipeline.build import build_rules
from pipeline.jsonio import read_json, unpack
from pipeline.model import minutes as minutes_mod
from pipeline.model import run as run_model
from pipeline.model.backtest import run_backtest
from pipeline.model.history import build_history, load_live_files
from pipeline.model.mathutil import (count_sf, expected_floor_div, match_outcome_probs, poisson_pmf, poisson_sf,
                                     weighted_linear_fit)
from pipeline.model.params import Params, load_params
from pipeline.model.points import COMPONENTS, fixture_points
from pipeline.model.project import project
from pipeline.model.teams import fit_ratings
from pipeline.refresh import run_refresh

SAMPLE = config.SAMPLE_DIR
CFG = config.load_config()


def load_real():
    bootstrap = read_json(SAMPLE / "bootstrap-static.json")
    fixtures = read_json(SAMPLE / "fixtures.json")
    live = load_live_files(SAMPLE, [e["id"] for e in bootstrap["events"] if e["finished"]])
    return bootstrap, fixtures, live, build_rules(bootstrap, CFG)


class MathTests(unittest.TestCase):
    def test_poisson(self):
        self.assertAlmostEqual(sum(poisson_pmf(k, 1.7) for k in range(40)), 1.0, places=9)
        self.assertAlmostEqual(poisson_pmf(0, 1.2), math.exp(-1.2))
        self.assertAlmostEqual(poisson_sf(1, 1.2), 1 - math.exp(-1.2))
        self.assertEqual(poisson_sf(0, 3.0), 1.0)
        self.assertEqual(poisson_pmf(0, 0), 1.0)

    def test_expected_floor_div(self):
        self.assertEqual(expected_floor_div(0, 2), 0.0)
        # E[floor(X/1)] is just the mean
        self.assertAlmostEqual(expected_floor_div(2.5, 1), 2.5, places=6)
        self.assertLess(expected_floor_div(1.0, 2), 0.5)
        self.assertGreater(expected_floor_div(3.0, 2), expected_floor_div(1.0, 2))

    def test_overdispersed_counts_have_fatter_tails(self):
        self.assertAlmostEqual(count_sf(10, 7.0, 1.0), poisson_sf(10, 7.0))
        self.assertGreater(count_sf(10, 7.0, 1.5), poisson_sf(10, 7.0))
        self.assertEqual(count_sf(10, 0.0, 1.5), 0.0)
        self.assertLessEqual(count_sf(3, 50.0, 1.5), 1.0)

    def test_match_outcomes(self):
        w, d, l = match_outcome_probs(1.8, 0.9)
        self.assertAlmostEqual(w + d + l, 1.0)
        self.assertGreater(w, l)
        w2, d2, l2 = match_outcome_probs(0.9, 1.8)
        self.assertAlmostEqual(w, l2)
        self.assertAlmostEqual(d, d2)

    def test_linear_fit(self):
        a, b = weighted_linear_fit([1, 2, 3], [3, 5, 7], [1, 1, 1])
        self.assertAlmostEqual(a, 1.0)
        self.assertAlmostEqual(b, 2.0)
        self.assertEqual(weighted_linear_fit([4, 4], [1, 3], [1, 1]), (2.0, 0.0))


class TeamRatingTests(unittest.TestCase):
    def test_strong_team_rates_above_weak_team(self):
        teams = [{"id": i, "strength_overall_home": 3, "strength_overall_away": 3} for i in (1, 2, 3, 4)]
        matches = {i: [] for i in (1, 2, 3, 4)}
        fixture = 0
        for round_ in range(6):                      # team 1 always creates and scores more
            for a, b in ((1, 2), (3, 4), (1, 3), (2, 4), (1, 4), (2, 3)):
                fixture += 1
                home, away = (a, b) if round_ % 2 == 0 else (b, a)
                xg = {1: 2.4, 2: 1.3, 3: 1.3, 4: 0.6}
                for team, opp, is_home in ((home, away, True), (away, home, False)):
                    matches[team].append({"event": fixture, "fixture": fixture, "opp": opp, "home": is_home,
                                          "kickoff": f"{fixture:04d}", "xg_for": xg[team], "xg_against": xg[opp],
                                          "goals_for": round(xg[team]), "goals_against": round(xg[opp])})
        r = fit_ratings(matches, teams, Params())
        self.assertGreater(r.attack[1], r.attack[2])
        self.assertGreater(r.attack[2], r.attack[4])
        self.assertGreater(r.home_factor, 1.0)
        self.assertGreater(r.expected_goals(1, 4, True), r.expected_goals(1, 4, False))
        self.assertGreater(r.expected_goals(1, 4, True), r.expected_goals(4, 1, True))
        self.assertAlmostEqual(sum(r.attack.values()) / 4, 1.0, places=6)

    def test_no_matches_falls_back_to_priors(self):
        teams = [{"id": 1, "strength_overall_home": 5, "strength_overall_away": 5},
                 {"id": 2, "strength_overall_home": 2, "strength_overall_away": 2}]
        r = fit_ratings({}, teams, Params())
        self.assertGreater(r.attack[1], r.attack[2])
        self.assertLess(r.defence[1], r.defence[2])
        self.assertAlmostEqual(r.league_avg, Params().prior_goals_per_team)


class MinutesTests(unittest.TestCase):
    MATCHES = [{"fixture": i} for i in range(1, 7)]

    @staticmethod
    def apps(minutes_list):
        return [{"fixture": i + 1, "minutes": m, "starts": 1 if m >= 45 else 0}
                for i, m in enumerate(minutes_list) if m > 0]

    def test_ever_present(self):
        b = minutes_mod.baseline(self.MATCHES, self.apps([90] * 6), Params())
        self.assertAlmostEqual(b["xmins"], 90.0)
        self.assertAlmostEqual(b["p60"], 1.0)
        self.assertAlmostEqual(b["p_start"], 1.0)

    def test_never_played_and_no_matches(self):
        self.assertEqual(minutes_mod.baseline(self.MATCHES, [], Params())["xmins"], 0.0)
        self.assertEqual(minutes_mod.baseline([], [], Params())["p_play"], 0.0)

    def test_recent_games_count_more(self):
        dropped = minutes_mod.baseline(self.MATCHES, self.apps([90, 90, 90, 90, 0, 0]), Params())
        promoted = minutes_mod.baseline(self.MATCHES, self.apps([0, 0, 0, 0, 90, 90]), Params())
        self.assertLess(dropped["xmins"], 45)
        self.assertGreater(promoted["xmins"], 45)

    def test_injury_absence_is_not_held_against_a_flagged_player(self):
        apps = self.apps([90, 90, 90, 90, 0, 0])
        as_dropped = minutes_mod.baseline(self.MATCHES, apps, Params())
        as_injured = minutes_mod.baseline(self.MATCHES, apps, Params(), ignore_trailing_absence=True)
        self.assertAlmostEqual(as_injured["xmins"], 90.0)
        self.assertLess(as_dropped["xmins"], as_injured["xmins"])

    def test_availability(self):
        deadlines = ["2026-11-21T11:00:00Z", "2026-11-28T11:00:00Z", "2026-12-05T11:00:00Z", "2026-12-12T11:00:00Z"]
        p = Params()
        fit = {"status": "a", "chance_of_playing_next_round": None, "news": ""}
        self.assertEqual(minutes_mod.availability(fit, deadlines, p, 2026), [1.0] * 4)
        gone = {"status": "u", "chance_of_playing_next_round": 0, "news": "Left the club"}
        self.assertEqual(minutes_mod.availability(gone, deadlines, p, 2026), [0.0] * 4)
        doubt = {"status": "d", "chance_of_playing_next_round": 75, "news": "Knock - 75% chance of playing"}
        a = minutes_mod.availability(doubt, deadlines, p, 2026)
        self.assertEqual(a[0], 0.75)
        self.assertTrue(all(x < y for x, y in zip(a, a[1:])) and a[-1] < 1.0)
        out = {"status": "i", "chance_of_playing_next_round": 0, "news": "Hamstring injury - Expected back 02 Dec"}
        a = minutes_mod.availability(out, deadlines, p, 2026)
        self.assertEqual(a[:2], [0.0, 0.0])
        self.assertEqual(a[2], p.return_first_game)
        self.assertEqual(a[3], 1.0)
        banned = {"status": "s", "chance_of_playing_next_round": 0, "news": "Suspended until 25 Nov"}
        self.assertEqual(minutes_mod.availability(banned, deadlines, p, 2026), [0.0, 1.0, 1.0, 1.0])
        unknown = {"status": "i", "chance_of_playing_next_round": 0, "news": "Knee injury - Unknown return date"}
        a = minutes_mod.availability(unknown, deadlines, p, 2026)
        self.assertEqual(a[0], 0.0)
        self.assertTrue(0 < a[1] < a[2] < a[3] < 1)

    def test_return_date_parsing(self):
        self.assertEqual(minutes_mod.parse_return_date("Expected back 29 Nov", 2026).month, 11)
        jan = minutes_mod.parse_return_date("Expected back 03 Jan", 2026)
        self.assertEqual((jan.year, jan.month, jan.day), (2027, 1, 3))
        self.assertIsNone(minutes_mod.parse_return_date("Unknown return date", 2026))
        self.assertIsNone(minutes_mod.parse_return_date("", 2026))


class PointsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scoring = build_rules(read_json(SAMPLE / "bootstrap-static.json"), CFG)["scoring"]
        cls.mins = {"xmins": 85.0, "p_play": 1.0, "p60": 0.95, "mins_when_play": 85.0, "mins_when_long": 90.0}
        cls.rates = {"xg_share": 0.3, "xa_share": 0.1, "bonus90": 0.5, "dc90": 6.0, "yellow90": 0.15,
                     "red90": 0.005, "saves_per_xg": 0.0, "dc_hits": 1, "dc_games": 8}

    def pts(self, pos, scoring=None, mins=None, rates=None, lam_for=1.5, lam_against=1.2):
        return fixture_points(pos, mins or self.mins, rates or self.rates, lam_for, lam_against, 1.4,
                              scoring or self.scoring, Params(), dc_threshold=10 if pos == "DEF" else 12)

    def test_components_and_positions(self):
        fwd, dfn, gk = self.pts("FWD"), self.pts("DEF"), self.pts("GKP", rates=dict(self.rates, saves_per_xg=2.6))
        self.assertEqual(set(fwd), set(COMPONENTS))
        self.assertEqual(fwd["clean_sheet"], 0.0)                 # forwards get nothing for clean sheets
        self.assertEqual(fwd["goals_conceded"], 0.0)
        self.assertGreater(dfn["clean_sheet"], 0.5)
        self.assertLess(dfn["goals_conceded"], 0.0)
        self.assertGreater(dfn["goals"], fwd["goals"])            # same xG, defenders score more per goal
        self.assertGreater(gk["saves"], 0.0)
        self.assertEqual(gk["defensive_contribution"], 0.0)
        self.assertLess(fwd["cards"], 0.0)
        self.assertAlmostEqual(fwd["appearance"], 1 * 1.0 + 1 * 0.95)

    def test_point_values_come_from_the_rules(self):
        base = self.pts("MID")
        doubled = copy.deepcopy(self.scoring)
        doubled["goals_scored"]["MID"] *= 2
        doubled["assists"] *= 2
        changed = self.pts("MID", scoring=doubled)
        self.assertAlmostEqual(changed["goals"], 2 * base["goals"])
        self.assertAlmostEqual(changed["assists"], 2 * base["assists"])
        self.assertAlmostEqual(changed["bonus"], base["bonus"])

    def test_fixture_difficulty_matters(self):
        easy, hard = self.pts("DEF", lam_for=2.2, lam_against=0.6), self.pts("DEF", lam_for=0.8, lam_against=2.0)
        self.assertGreater(easy["clean_sheet"], hard["clean_sheet"])
        self.assertGreater(easy["goals"], hard["goals"])
        self.assertGreater(hard["defensive_contribution"], easy["defensive_contribution"])

    def test_not_playing_scores_nothing(self):
        bench = {"xmins": 0.0, "p_play": 0.0, "p60": 0.0, "mins_when_play": 0.0, "mins_when_long": 0.0}
        self.assertEqual(sum(self.pts("MID", mins=bench).values()), 0.0)


class HistoryTests(unittest.TestCase):
    def test_double_gameweek_stats_split_by_minutes(self):
        bootstrap = {"elements": [{"id": 1, "team": 10}]}
        fixtures = [
            {"id": 100, "event": 5, "finished": True, "team_h": 10, "team_a": 20, "team_h_score": 2, "team_a_score": 0, "kickoff_time": "2026-09-01T12:00:00Z"},
            {"id": 101, "event": 5, "finished": True, "team_h": 30, "team_a": 10, "team_h_score": 1, "team_a_score": 1, "kickoff_time": "2026-09-04T12:00:00Z"},
        ]
        stats = {"minutes": 120, "total_points": 9, "expected_goals": "0.80", "expected_assists": "0.20",
                 "goals_scored": 1, "assists": 0, "saves": 0, "bonus": 2, "defensive_contribution": 8,
                 "yellow_cards": 0, "red_cards": 0, "starts": 2}
        live = {5: {"elements": [{"id": 1, "stats": stats, "explain": [
            {"fixture": 100, "stats": [{"identifier": "minutes", "points": 2, "value": 90}, {"identifier": "goals_scored", "points": 4, "value": 1}]},
            {"fixture": 101, "stats": [{"identifier": "minutes", "points": 1, "value": 30}]}]}]}}
        h = build_history(bootstrap, fixtures, live)
        first, second = h.appearances[1]
        self.assertEqual((first["minutes"], second["minutes"]), (90, 30))
        self.assertAlmostEqual(first["xg"], 0.6)
        self.assertAlmostEqual(second["xg"], 0.2)
        self.assertEqual((first["home"], second["home"]), (True, False))
        self.assertEqual((first["points"], second["points"]), (6, 1))
        self.assertEqual(len(h.team_matches[10]), 2)
        self.assertAlmostEqual(h.team_matches[20][0]["xg_against"], 0.6)

    def test_up_to_event_hides_the_future(self):
        bootstrap, fixtures, live, _ = load_real()
        h = build_history(bootstrap, fixtures, live, up_to_event=6)
        self.assertEqual(h.last_event, 6)
        self.assertTrue(all(a["event"] <= 6 for apps in h.appearances.values() for a in apps))
        self.assertTrue(all(len(ms) == 6 for ms in h.team_matches.values()))


class ProjectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bootstrap, cls.fixtures, cls.live, cls.rules = load_real()
        cls.history = build_history(cls.bootstrap, cls.fixtures, cls.live)
        cls.result = project(cls.bootstrap, cls.fixtures, cls.history, cls.rules, Params(), 11, 10)
        cls.el = {e["id"]: e for e in cls.bootstrap["elements"]}

    def test_shape(self):
        self.assertEqual(self.result["events"], list(range(11, 21)))
        self.assertEqual(len(self.result["players"]), len(self.bootstrap["elements"]))
        for p in self.result["players"].values():
            self.assertEqual((len(p["xpts"]), len(p["xmins"])), (10, 10))

    def test_values_are_plausible(self):
        best = max(p["xpts"][0] for p in self.result["players"].values())
        self.assertTrue(4.0 < best < 12.0, best)
        for pid, p in self.result["players"].items():
            self.assertTrue(all(-0.5 < x < 15 for x in p["xpts"]), (pid, p["xpts"]))
            self.assertTrue(all(0 <= m <= 90.001 for m in p["xmins"]), (pid, p["xmins"]))
        # average squad-relevant player should project somewhere near real FPL scoring
        regulars = [p["xpts"][0] for p in self.result["players"].values() if p["xmins"][0] > 60]
        self.assertTrue(2.5 < sum(regulars) / len(regulars) < 5.0)

    def test_players_who_left_or_are_injured_project_zero_minutes(self):
        for pid, p in self.result["players"].items():
            e = self.el[pid]
            if e["status"] == "u":
                self.assertEqual(sum(p["xmins"]), 0.0)
            if e["status"] == "i" and e["chance_of_playing_next_round"] == 0:
                self.assertEqual(p["xmins"][0], 0.0)

    def test_team_fixture_probabilities(self):
        for ev, teams in self.result["team_fixtures"].items():
            self.assertEqual(len(teams), 20)
            for games in teams.values():
                for g in games:
                    self.assertAlmostEqual(g["win"] + g["draw"] + g["loss"], 1.0, places=6)
                    self.assertTrue(0 < g["cs"] < 1)
                    self.assertTrue(0.2 < g["gf"] < 4.5)

    def test_blank_and_double_gameweeks(self):
        fixtures = [dict(f) for f in self.fixtures]
        moved = next(f for f in fixtures if f["event"] == 12)
        moved["event"] = 13
        teams = (moved["team_h"], moved["team_a"])
        changed = project(self.bootstrap, fixtures, self.history, self.rules, Params(), 11, 4)
        checked = 0
        for pid, p in changed["players"].items():
            if self.el[pid]["team"] in teams and self.result["players"][pid]["xmins"][0] > 60:
                normal = self.result["players"][pid]
                self.assertEqual(p["xpts"][1], 0.0)                               # GW12 is now a blank
                self.assertEqual(p["xmins"][1], 0.0)
                self.assertGreater(p["xpts"][2], 1.5 * normal["xpts"][2] * 0.8)   # GW13 is now a double
                self.assertGreater(p["xmins"][2], 1.6 * normal["xmins"][2])
                checked += 1
        self.assertGreater(checked, 10)

    def test_flags_can_be_ignored(self):
        no_flags = project(self.bootstrap, self.fixtures, self.history, self.rules, Params(), 11, 1, use_flags=False)
        injured = [pid for pid, e in self.el.items() if e["status"] == "i" and e["minutes"] > 500]
        self.assertTrue(injured)
        self.assertTrue(any(no_flags["players"][pid]["xmins"][0] > 0 for pid in injured))

    def test_params_can_be_overridden_from_config(self):
        self.assertEqual(load_params({"model": {"params": {"horizon": 6, "not_a_param": 1}}}).horizon, 6)
        self.assertEqual(load_params({}).horizon, Params().horizon)


class BacktestAndOutputTests(unittest.TestCase):
    def test_model_beats_the_form_baseline_on_real_gameweeks(self):
        bootstrap, fixtures, live, rules = load_real()
        out = run_backtest(bootstrap, fixtures, live, rules, Params())
        s = out["summary"]
        self.assertEqual(s["events_tested"], [4, 5, 6, 7, 8, 9, 10])
        self.assertLess(s["mae_model"], s["mae_baseline"])
        self.assertLess(s["rmse_model"], s["rmse_baseline"])
        self.assertLess(abs(s["bias_model"]), 0.15)
        self.assertTrue(all(row["mae_model"] < row["mae_baseline"] for row in out["by_event"]))

    def test_too_little_history_gives_no_backtest(self):
        bootstrap, fixtures, live, rules = load_real()
        out = run_backtest(bootstrap, fixtures, {10: live[10]}, rules, Params())
        self.assertIsNone(out["summary"])

    def test_run_writes_projections_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(run_model(CFG, SAMPLE, tmp), "projections")
            data = read_json(Path(tmp) / "projections.json")
            self.assertEqual(data["events"], list(range(11, 39)))      # to the end of the season
            self.assertEqual(data["reliable_events"], 10)
            self.assertEqual(data["components"], COMPONENTS)
            players = unpack(data["players"])
            self.assertEqual(len(players[0]["xpts"]), 28)
            self.assertEqual(len(players[0]["next"]), len(COMPONENTS))
            self.assertAlmostEqual(players[0]["total"], sum(players[0]["xpts"]), delta=1.0)   # far weeks are rounded to 0.1
            fixtures = unpack(data["team_fixtures"])
            self.assertEqual(len(fixtures), 560)        # 28 gameweeks x 20 clubs
            self.assertEqual(len(data["ratings"]), 20)
            self.assertLess(data["backtest"]["mae_model"], data["backtest"]["mae_baseline"])

    def test_run_without_data_returns_none(self):
        with tempfile.TemporaryDirectory() as empty, tempfile.TemporaryDirectory() as out:
            self.assertIsNone(run_model(CFG, empty, out))

    def test_refresh_lists_projections_for_the_site(self):
        with tempfile.TemporaryDirectory() as data:
            status = run_refresh(CFG, sample=True, data_dir=Path(data))
            self.assertTrue(status["ok"])
            self.assertIn("projections", read_json(Path(data) / "meta.json")["files"])
            self.assertTrue((Path(data) / "projections.json").exists())


if __name__ == "__main__":
    unittest.main()
