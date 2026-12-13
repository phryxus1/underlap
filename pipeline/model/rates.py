"""Per-player scoring rates, each shrunk towards a sensible prior.

"Shrunk" means: rate = (observed + k * prior) / (exposure + k). A player with
lots of minutes is judged on his own numbers; a player with few is assumed to
be close to the prior. Priors come from players in the same position, and for
attacking output also from price (a £12m forward is expected to take a bigger
share of his team's chances than a £5m one). The season-START price is used,
not today's, so the prior never leaks recent form back into itself.

Rates produced per player:
  xg_share   share of his team's xG taken while he is on the pitch
  xa_share   his xA per unit of team xG while on the pitch
  bonus90, dc90, yellow90, red90     per 90 minutes
  saves_per_xg                       goalkeeper saves per expected goal faced
  dc_hits / dc_games                 how often he reached the defensive-contribution threshold in 60+ minute games
"""
from collections import defaultdict

from .mathutil import weighted_linear_fit


def _price_prior(samples, min_count=8):
    """samples: [(position, start_cost, value, weight)] -> function(position, cost) giving the prior value."""
    by_pos = defaultdict(list)
    for pos, cost, value, weight in samples:
        by_pos[pos].append((cost, value, weight))
    fits = {}
    for pos, rows in by_pos.items():
        sw = sum(w for _, _, w in rows)
        mean = sum(v * w for _, v, w in rows) / sw if sw else 0.0
        if len(rows) >= min_count:
            a, b = weighted_linear_fit([c for c, _, _ in rows], [v for _, v, _ in rows], [w for _, _, w in rows])
        else:
            a, b = mean, 0.0
        fits[pos] = (a, b, mean)

    def prior(pos, cost):
        a, b, mean = fits.get(pos, (0.0, 0.0, 0.0))
        return min(max(a + b * cost, 0.3 * mean), 3.0 * mean) if mean > 0 else 0.0
    return prior


def compute_rates(bootstrap, history, params, dc_threshold_by_pos):
    """Returns (rates_by_player, league) where league holds a few league-wide factors."""
    elements = bootstrap["elements"]
    team_xg = {(m["fixture"], tid): m["xg_for"] for tid, ms in history.team_matches.items() for m in ms}
    team_xga = {(m["fixture"], tid): m["xg_against"] for tid, ms in history.team_matches.items() for m in ms}
    asof = history.last_event
    decay = lambda ev: 0.5 ** ((asof - ev) / params.player_halflife_gws)

    raw = {}
    for el in elements:
        pid, pos = el["id"], el["element_type"]
        acc = defaultdict(float)
        threshold = dc_threshold_by_pos.get(pos)
        for a in history.appearances.get(pid, []):
            w = decay(a["event"])
            m90 = a["minutes"] / 90.0
            acc["minutes"] += a["minutes"]
            acc["w_m90"] += w * m90
            for key in ("bonus", "dc", "yellow", "red", "saves", "goals", "assists", "xg", "xa"):
                acc["w_" + key] += w * a[key]
            if a["team"] is not None:
                acc["w_exposure"] += w * team_xg.get((a["fixture"], a["team"]), 0.0) * m90
                acc["w_xg_seen"] += w * a["xg"]
                acc["w_xa_seen"] += w * a["xa"]
                acc["w_xga_faced"] += w * team_xga.get((a["fixture"], a["team"]), 0.0) * m90
                acc["w_saves_seen"] += w * a["saves"]
            if a["minutes"] >= params.long_play_minutes:
                acc["dc_games"] += 1
                if threshold and a["dc"] >= threshold:
                    acc["dc_hits"] += 1
        raw[pid] = acc

    start_cost = {el["id"]: el["now_cost"] - (el.get("cost_change_start") or 0) for el in elements}
    pos_of = {el["id"]: el["element_type"] for el in elements}
    regulars = [pid for pid, acc in raw.items() if acc["minutes"] >= params.min_prior_minutes]

    def prior_from(value_key, weight_key):
        return _price_prior([(pos_of[p], start_cost[p], raw[p][value_key] / raw[p][weight_key], raw[p][weight_key])
                             for p in regulars if raw[p][weight_key] > 0])

    xg_prior = prior_from("w_xg_seen", "w_exposure")
    xa_prior = prior_from("w_xa_seen", "w_exposure")
    bonus_prior = prior_from("w_bonus", "w_m90")

    def pos_mean(value_key, weight_key):
        num, den = defaultdict(float), defaultdict(float)
        for pid, acc in raw.items():
            num[pos_of[pid]] += acc[value_key]
            den[pos_of[pid]] += acc[weight_key]
        return {pos: (num[pos] / den[pos] if den[pos] else 0.0) for pos in (1, 2, 3, 4)}

    dc_mean = pos_mean("w_dc", "w_m90")
    yellow_mean = pos_mean("w_yellow", "w_m90")
    red_mean = pos_mean("w_red", "w_m90")
    saves_mean = pos_mean("w_saves_seen", "w_xga_faced")[1]

    k_share = params.share_prior_exposure
    k_bonus = params.bonus_prior_minutes / 90.0
    k_dc = params.dc_prior_minutes / 90.0
    k_card = params.card_prior_minutes / 90.0
    rates = {}
    for el in elements:
        pid, pos = el["id"], el["element_type"]
        acc, cost = raw[pid], start_cost[pid]
        rates[pid] = {
            "xg_share": (acc["w_xg_seen"] + k_share * xg_prior(pos, cost)) / (acc["w_exposure"] + k_share),
            "xa_share": (acc["w_xa_seen"] + k_share * xa_prior(pos, cost)) / (acc["w_exposure"] + k_share),
            "bonus90": (acc["w_bonus"] + k_bonus * bonus_prior(pos, cost)) / (acc["w_m90"] + k_bonus),
            "dc90": (acc["w_dc"] + k_dc * dc_mean[pos]) / (acc["w_m90"] + k_dc),
            "yellow90": (acc["w_yellow"] + k_card * yellow_mean[pos]) / (acc["w_m90"] + k_card),
            "red90": (acc["w_red"] + k_card * red_mean[pos]) / (acc["w_m90"] + k_card),
            "saves_per_xg": ((acc["w_saves_seen"] + params.saves_prior_xg * saves_mean)
                             / (acc["w_xga_faced"] + params.saves_prior_xg)) if pos == 1 else 0.0,
            "dc_hits": acc["dc_hits"], "dc_games": acc["dc_games"], "minutes": acc["minutes"],
        }

    # League-wide: FPL awards more assists than xA suggests (rebounds, penalties won, deflections).
    total_assists = sum(acc["w_assists"] for acc in raw.values())
    total_xa = sum(acc["w_xa"] for acc in raw.values())
    league = {"assists_per_xa": (total_assists + 30.0) / (total_xa + 30.0) if total_xa else 1.0}
    return rates, league
