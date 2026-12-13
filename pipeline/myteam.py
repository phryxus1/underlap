"""Build site/data/my_team.json from the entry endpoints.

Kept separate from build.py because M2 (the planner) will grow this module:
selling prices and pending-transfer handling belong here.
"""

HISTORY_FIELDS = ("event", "points", "total_points", "rank", "overall_rank", "percentile_rank",
                  "bank", "value", "event_transfers", "event_transfers_cost", "points_on_bench")
PICK_FIELDS = ("element", "position", "multiplier", "is_captain", "is_vice_captain", "element_type")


def estimate_free_transfers(history_rows, chips_used, max_free_transfers, started_event=1):
    """Work out free transfers available for the NEXT gameweek from past activity.

    Rules applied (2024/25 onwards):
      * the first gameweek a team plays has unlimited free transfers; afterwards it holds 1
      * every later gameweek: unused transfers carry over, plus 1, capped at the maximum
      * a gameweek played on Wildcard or Free Hit leaves the saved count unchanged

    Returns (free_transfers, predicted_hits) where predicted_hits maps
    event -> number of paid transfers this logic expects. Comparing that with
    the real event_transfers_cost is how the tests check the rules are right.
    The API never states the number directly, and one-off top-ups (e.g. a
    mid-season gift of extra transfers) cannot be detected, so the planner UI
    must let the user override this value.
    """
    chip_by_event = {c["event"]: c["name"] for c in chips_used or []}
    ft = 0
    predicted_hits = {}
    for row in sorted(history_rows or [], key=lambda r: r["event"]):
        gw = row["event"]
        if gw <= started_event:
            ft = 1
            predicted_hits[gw] = 0
            continue
        if chip_by_event.get(gw) in ("wildcard", "freehit"):
            predicted_hits[gw] = 0
            continue
        used = row.get("event_transfers", 0)
        predicted_hits[gw] = max(used - ft, 0)
        ft = min(max_free_transfers, max(ft - used, 0) + 1)
    return ft, predicted_hits


def selling_price(purchase, now, sell_on_fee=0.5):
    """FPL selling price in tenths of £m: keep (1 - fee) of any profit, rounded DOWN; a loss is taken in full."""
    if now <= purchase:
        return now
    return purchase + int((now - purchase) * (1 - sell_on_fee))


def purchase_prices(picks_by_event, transfers, chips_used, start_cost):
    """Price paid for each player in the current squad.

    picks_by_event: {event: raw picks response}; transfers: entry/{id}/transfers/ list;
    start_cost: {player id: price at the start of the season}.
    Method: the first squad was bought at start prices; replay every transfer in
    time order, skipping Free Hit weeks (that squad is thrown away afterwards).
    Returns {player id: price paid}, or None when the first squad is unknown.
    """
    if not picks_by_event:
        return None
    first = min(picks_by_event)
    paid = {p["element"]: start_cost.get(p["element"]) for p in picks_by_event[first]["picks"]}
    free_hit_weeks = {c["event"] for c in chips_used or [] if c["name"] == "freehit"}
    for t in sorted(transfers or [], key=lambda t: t.get("time") or ""):
        if t["event"] in free_hit_weeks or t["event"] <= first:
            continue
        paid.pop(t["element_out"], None)
        paid[t["element_in"]] = t["element_in_cost"]
    return paid


def chips_remaining(rule_chips, chips_used):
    """Chips from the rules that have not been played inside their window."""
    remaining = []
    for chip in rule_chips:
        played = any(u["name"] == chip["name"] and chip["start_event"] <= u["event"] <= chip["stop_event"]
                     for u in chips_used or [])
        if not played:
            remaining.append(chip)
    return remaining


def build_my_team(entry, history, picks_by_event, transfers, rules, players=None):
    """Combine entry, history, picks and transfers into one object.

    picks_by_event: {event id: raw picks response}. The newest one is exposed
    as `picks` (the squad as of the last deadline that has passed).
    """
    rows = [{k: r.get(k) for k in HISTORY_FIELDS} for r in history.get("current", [])]
    chips_used = [{"name": c["name"], "event": c["event"], "time": c.get("time")}
                  for c in history.get("chips", [])]
    max_ft = rules["transfers"]["max_free_transfers"]
    free_transfers, _ = estimate_free_transfers(rows, chips_used, max_ft, entry.get("started_event") or 1)

    def compact(event, raw):
        return {
            "event": event,
            "active_chip": raw.get("active_chip"),
            "automatic_subs": [{"element_in": s["element_in"], "element_out": s["element_out"]}
                               for s in raw.get("automatic_subs", [])],
            "picks": [{k: p.get(k) for k in PICK_FIELDS} for p in raw.get("picks", [])],
        }

    all_picks = {str(ev): compact(ev, raw) for ev, raw in sorted(picks_by_event.items())}
    latest = max(picks_by_event) if picks_by_event else None

    # Purchase and selling prices for the latest squad (needs player prices and the transfer list).
    prices_known = False
    if players and latest is not None and transfers is not None:
        now = {e["id"]: e["now_cost"] for e in players}
        start = {e["id"]: e["now_cost"] - (e.get("cost_change_start") or 0) for e in players}
        paid = purchase_prices(picks_by_event, transfers, chips_used, start) or {}
        fee = rules["transfers"]["sell_on_fee"]
        latest_picks = all_picks[str(latest)]["picks"]
        if all(paid.get(p["element"]) is not None for p in latest_picks):
            prices_known = True
            for p in latest_picks:
                p["purchase_price"] = paid[p["element"]]
                p["selling_price"] = selling_price(paid[p["element"]], now.get(p["element"], paid[p["element"]]), fee)

    classic = entry.get("leagues", {}).get("classic", [])
    return {
        "entry": {
            "id": entry["id"], "name": entry["name"],
            "manager": f"{entry.get('player_first_name', '')} {entry.get('player_last_name', '')}".strip(),
            "region": entry.get("player_region_name"),
            "started_event": entry.get("started_event"),
            "current_event": entry.get("current_event"),
            "favourite_team": entry.get("favourite_team"),
            "overall_points": entry.get("summary_overall_points"),
            "overall_rank": entry.get("summary_overall_rank"),
            "event_points": entry.get("summary_event_points"),
            "event_rank": entry.get("summary_event_rank"),
            "bank": entry.get("last_deadline_bank"),               # tenths of £m
            "value": entry.get("last_deadline_value"),             # squad value incl. bank, tenths of £m
            "total_transfers": entry.get("last_deadline_total_transfers"),
        },
        "free_transfers": {"next_event": free_transfers, "max": max_ft, "estimated": True},
        "history": rows,
        "past_seasons": history.get("past", []),
        "chips_used": chips_used,
        "chips_remaining": chips_remaining(rules["chips"], chips_used),
        "picks": all_picks[str(latest)] if latest is not None else None,
        "picks_by_event": all_picks,
        "transfers": [{k: t.get(k) for k in ("event", "time", "element_in", "element_in_cost",
                                             "element_out", "element_out_cost")}
                      for t in (transfers or [])],
        "transfers_known": transfers is not None,
        "selling_prices_known": prices_known,
        "leagues": [{"id": l["id"], "name": l["name"], "rank": l.get("entry_rank"),
                     "last_rank": l.get("entry_last_rank"), "rank_count": l.get("rank_count"),
                     "league_type": l.get("league_type")} for l in classic],
    }
