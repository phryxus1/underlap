"""Walk-forward backtest: how accurate would the model have been in past gameweeks?

For each finished gameweek G (from the 4th onwards) the model is rebuilt using
ONLY gameweeks before G, then asked to predict G. Injury flags are not used,
because only today's flags are known. The comparison is a naive "form"
baseline: a player's average points over his previous 4 gameweeks.

MAE = mean absolute error, in FPL points per player per gameweek (lower is better).
Two groups are reported:
  active  players who had minutes in any of the previous 3 gameweeks (the ones you would consider owning)
  all     every player in the game, including the hundreds who never play

Run it yourself from the project folder:
    python -m pipeline.model.backtest            (uses history/cache)
    python -m pipeline.model.backtest --sample   (uses the bundled sample; too few gameweeks to say much)
"""
import argparse
import math
from collections import defaultdict

from .history import build_history, load_live_files
from .params import load_params
from .points import COMPONENTS
from .project import project

FORM_WINDOW = 4
EXPLAIN_TO_COMPONENT = {
    "minutes": "appearance", "goals_scored": "goals", "assists": "assists", "clean_sheets": "clean_sheet",
    "goals_conceded": "goals_conceded", "saves": "saves", "bonus": "bonus",
    "defensive_contribution": "defensive_contribution", "yellow_cards": "cards", "red_cards": "cards",
}


def _errors(pairs):
    """pairs: [(predicted, actual)] -> (MAE, RMSE, bias)."""
    n = len(pairs)
    if not n:
        return None, None, None
    mae = sum(abs(p - a) for p, a in pairs) / n
    rmse = math.sqrt(sum((p - a) ** 2 for p, a in pairs) / n)
    bias = sum(p - a for p, a in pairs) / n
    return mae, rmse, bias


def run_backtest(bootstrap, fixtures, live_by_event, rules, params, first_target=4):
    """Returns {"summary": {...}, "by_event": [...], "components": {...}}."""
    events = sorted(live_by_event)
    model_active, base_active, model_all, base_all = [], [], [], []
    by_event = []
    comp_pred, comp_actual = defaultdict(float), defaultdict(float)

    for g in events:
        earlier = [e for e in events if e < g]
        if g < first_target or len(earlier) < 3:
            continue
        history = build_history(bootstrap, fixtures, live_by_event, up_to_event=g - 1)
        result = project(bootstrap, fixtures, history, rules, params, g, 1, use_flags=False)
        actual = {el["id"]: el["stats"]["total_points"] for el in live_by_event[g]["elements"]}
        window = earlier[-FORM_WINDOW:]
        recent3 = earlier[-3:]
        ev_model, ev_base = [], []
        for pid, pts in actual.items():
            proj = result["players"].get(pid)
            if proj is None:
                continue
            pred = proj["xpts"][0]
            form = sum(history.points_by_event[e].get(pid, 0) for e in window) / len(window)
            model_all.append((pred, pts))
            base_all.append((form, pts))
            if any(history.minutes_by_event[e].get(pid, 0) > 0 for e in recent3):
                model_active.append((pred, pts))
                base_active.append((form, pts))
                ev_model.append((pred, pts))
                ev_base.append((form, pts))
                for c in COMPONENTS:
                    comp_pred[c] += proj["next"][c]
        # actual points by component for the same active group
        active_ids = {pid for pid in actual if any(history.minutes_by_event[e].get(pid, 0) > 0 for e in recent3)}
        for el in live_by_event[g]["elements"]:
            if el["id"] not in active_ids:
                continue
            for ex in el.get("explain") or []:
                for s in ex["stats"]:
                    comp_actual[EXPLAIN_TO_COMPONENT.get(s["identifier"], "other")] += s["points"]
        by_event.append({"event": g, "players": len(ev_model),
                         "mae_model": round(_errors(ev_model)[0], 3), "mae_baseline": round(_errors(ev_base)[0], 3)})

    if not model_active:
        return {"summary": None, "by_event": [], "components": {}}
    ma, ra, ba = _errors(model_active)
    fa, rfa, _ = _errors(base_active)
    mall, _, _ = _errors(model_all)
    fall, _, _ = _errors(base_all)
    n = len(model_active)
    summary = {
        "events_tested": [row["event"] for row in by_event],
        "predictions": n,
        "mae_model": round(ma, 3), "mae_baseline": round(fa, 3),
        "rmse_model": round(ra, 3), "rmse_baseline": round(rfa, 3),
        "bias_model": round(ba, 3),
        "improvement_pct": round(100 * (fa - ma) / fa, 1),
        "mae_model_all_players": round(mall, 3), "mae_baseline_all_players": round(fall, 3),
        "baseline": f"mean points over the previous {FORM_WINDOW} gameweeks",
        "group": "players with minutes in any of the previous 3 gameweeks",
    }
    components = {c: {"predicted_per_player": round(comp_pred[c] / n, 3), "actual_per_player": round(comp_actual[c] / n, 3)}
                  for c in COMPONENTS + ["other"]}
    return {"summary": summary, "by_event": by_event, "components": components}


def main():
    from .. import config
    from ..build import build_rules
    from ..fetch import endpoint_filename
    from ..jsonio import read_json

    parser = argparse.ArgumentParser(description="Backtest the projection model")
    parser.add_argument("--sample", action="store_true", help="use pipeline/tests/fixtures instead of history/cache")
    parser.add_argument("--cache", default=None, help="folder of cached API files")
    args = parser.parse_args()
    cache = config.SAMPLE_DIR if args.sample else (args.cache or config.CACHE_DIR)
    from pathlib import Path
    cache = Path(cache)
    cfg = config.load_config()
    bootstrap = read_json(cache / endpoint_filename("bootstrap-static/"))
    fixtures = read_json(cache / endpoint_filename("fixtures/"))
    if not bootstrap or not fixtures:
        raise SystemExit(f"No cached data in {cache}. Run the planner once first.")
    live = load_live_files(cache, [e["id"] for e in bootstrap["events"] if e.get("finished")])
    out = run_backtest(bootstrap, fixtures, live, build_rules(bootstrap, cfg), load_params(cfg))
    if not out["summary"]:
        raise SystemExit(f"Need at least 4 cached gameweeks to backtest; found {len(live)}.")
    s = out["summary"]
    print(f"\nGameweeks tested: {s['events_tested']}   predictions: {s['predictions']}")
    print(f"{'':28}{'model':>8}{'form':>8}")
    print(f"{'MAE (active players)':28}{s['mae_model']:>8}{s['mae_baseline']:>8}   ({s['improvement_pct']}% better)")
    print(f"{'RMSE (active players)':28}{s['rmse_model']:>8}{s['rmse_baseline']:>8}")
    print(f"{'MAE (all players)':28}{s['mae_model_all_players']:>8}{s['mae_baseline_all_players']:>8}")
    print(f"Model bias: {s['bias_model']:+} points per player (positive = predicts too high)\n")
    print("By gameweek:")
    for row in out["by_event"]:
        print(f"  GW{row['event']:<3} n={row['players']:<4} model {row['mae_model']:<6} form {row['mae_baseline']}")
    print("\nPoints per active player per gameweek, by source (predicted vs actual):")
    for c, v in out["components"].items():
        print(f"  {c:24}{v['predicted_per_player']:>7}{v['actual_per_player']:>8}")


if __name__ == "__main__":
    main()
