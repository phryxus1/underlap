"""Season review: actual points against "deserved" points, and captain choices.

Deserved points for a player in a gameweek = his actual points, with goals
replaced by expected goals and assists by expected assists (same point values).
The difference between actual and deserved is a simple measure of luck: finishing
and team-mates' finishing, not decisions.

Only gameweeks whose live data is cached are reviewed. Uses rules.scoring, so
point values are never hard-coded.
"""


def _num(v):
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def build_review(picks_by_event, live_by_event, element_type_of, rules):
    pos_short = {p["id"]: p["short"] for p in rules["positions"]}
    scoring = rules["scoring"]
    goal_pts = lambda pos: (scoring.get("goals_scored") or {}).get(pos_short.get(pos), 0)
    assist_pts = scoring.get("assists", 3)
    weeks = []
    for event in sorted(picks_by_event, key=int):
        live = live_by_event.get(int(event))
        if not live:
            continue
        stats = {el["id"]: el["stats"] for el in live["elements"]}
        picks = picks_by_event[event]["picks"]
        actual = deserved = 0.0
        xi_points = {}
        for p in picks:
            st = stats.get(p["element"], {})
            pts = st.get("total_points", 0)
            pos = element_type_of.get(p["element"])
            xg_pts = (pts - st.get("goals_scored", 0) * goal_pts(pos) - st.get("assists", 0) * assist_pts
                      + _num(st.get("expected_goals")) * goal_pts(pos) + _num(st.get("expected_assists")) * assist_pts)
            if p["multiplier"] > 0:
                actual += pts * p["multiplier"]
                deserved += xg_pts * p["multiplier"]
                xi_points[p["element"]] = pts
        captain = next((p for p in picks if p["is_captain"]), None)
        best_id = max(xi_points, key=xi_points.get) if xi_points else None
        cap_pts = xi_points.get(captain["element"], 0) if captain else 0
        weeks.append({
            "event": int(event),
            "actual": round(actual, 1), "deserved": round(deserved, 1), "luck": round(actual - deserved, 1),
            "captain": captain["element"] if captain else None, "captain_points": cap_pts,
            "best_captain": best_id, "best_captain_points": xi_points.get(best_id, 0),
            "captain_lost": (xi_points.get(best_id, 0) - cap_pts) * ((captain or {}).get("multiplier", 2) - 1) if captain else 0,
            "chip": picks_by_event[event].get("active_chip"),
        })
    return {
        "weeks": weeks,
        "total_actual": round(sum(w["actual"] for w in weeks), 1),
        "total_deserved": round(sum(w["deserved"] for w in weeks), 1),
        "total_luck": round(sum(w["luck"] for w in weeks), 1),
        "captain_lost": sum(w["captain_lost"] for w in weeks),
        "note": "Deserved = actual points with goals and assists replaced by xG and xA. Hits not included.",
    }
