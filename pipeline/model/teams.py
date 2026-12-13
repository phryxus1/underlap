"""Team attack and defence ratings, and expected goals for any fixture.

Model: goals for team T against opponent O
    lambda = league_avg * attack[T] * defence[O] * (home_factor if T is at home else 1 / home_factor)

attack > 1 means scores more than average; defence > 1 means CONCEDES more than
average (so a low defence number is good). Ratings come from each match's
"performance" (mostly xG, partly actual goals), with recent matches weighted
more and everything pulled towards a prior so three good games do not make a
team look like champions. Solved by simple iteration (each pass re-estimates
every team given the others).
"""
import math


class Ratings:
    def __init__(self, league_avg, home_factor, attack, defence):
        self.league_avg = league_avg          # goals per team per match
        self.home_factor = home_factor        # multiplier for the home side (away side gets 1 / this)
        self.attack = attack                  # {team_id: rating}
        self.defence = defence

    def expected_goals(self, team, opp, home):
        """Expected goals scored by `team` in this fixture."""
        venue = self.home_factor if home else 1.0 / self.home_factor
        return self.league_avg * self.attack.get(team, 1.0) * self.defence.get(opp, 1.0) * venue


def strength_priors(teams, slope):
    """Prior ratings from FPL's own 2-5 'strength_overall' numbers (the only strength fields that are filled in)."""
    strengths = {}
    for t in teams:
        vals = [v for v in (t.get("strength_overall_home"), t.get("strength_overall_away")) if v]
        strengths[t["id"]] = sum(vals) / len(vals) if vals else None
    known = [s for s in strengths.values() if s is not None]
    mean = sum(known) / len(known) if known else 3.0
    attack, defence = {}, {}
    for tid, s in strengths.items():
        z = (s - mean) if s is not None else 0.0
        attack[tid] = math.exp(slope * z)
        defence[tid] = math.exp(-slope * z)
    return attack, defence


def fit_ratings(team_matches, teams, params, iterations=25):
    """Estimate Ratings from History.team_matches."""
    team_ids = [t["id"] for t in teams]
    all_matches = [m for ms in team_matches.values() for m in ms]
    n = len(all_matches)

    # League averages. Shrunk towards priors so the first weeks of a season behave.
    goals = sum(m["goals_for"] for m in all_matches)
    xg = sum(m["xg_for"] for m in all_matches)
    k = 20.0
    league_avg = (goals + k * params.prior_goals_per_team) / (n + k)
    mean_xg = (xg + k * params.prior_goals_per_team) / (n + k)

    # Home advantage: ratio of home to away scoring, shrunk towards the prior.
    w = params.xg_weight
    perf = lambda m: w * m["xg_for"] / mean_xg + (1 - w) * m["goals_for"] / league_avg   # 1.0 = an average showing
    home_sum = sum(perf(m) for m in all_matches if m["home"])
    away_sum = sum(perf(m) for m in all_matches if not m["home"])
    kh = params.home_prior_matches
    ratio = (home_sum + kh * params.prior_home_ratio) / (away_sum + kh)
    home_factor = math.sqrt(max(ratio, 1.0))

    prior_att, prior_def = strength_priors(teams, params.team_strength_slope)
    attack, defence = dict(prior_att), dict(prior_def)
    kp = params.team_prior_matches
    clamp = lambda v: min(params.max_rating, max(params.min_rating, v))

    def weights(matches):
        # newest match weight 1, each older match decays
        count = len(matches)
        return [0.5 ** ((count - 1 - i) / params.team_halflife_matches) for i in range(count)]

    for _ in range(iterations):
        new_att, new_def = {}, {}
        for tid in team_ids:
            matches = team_matches.get(tid, [])
            ws = weights(matches)
            num_a = den_a = num_d = den_d = 0.0
            for m, wt in zip(matches, ws):
                venue = home_factor if m["home"] else 1.0 / home_factor
                opp = m["opp"]
                # what an average attack would have managed here, and what an average defence would have allowed
                exp_for = defence.get(opp, 1.0) * venue
                exp_against = attack.get(opp, 1.0) / venue
                conceded = w * m["xg_against"] / mean_xg + (1 - w) * m["goals_against"] / league_avg
                num_a += wt * perf(m)
                den_a += wt * exp_for
                num_d += wt * conceded
                den_d += wt * exp_against
            new_att[tid] = clamp((num_a + kp * prior_att[tid]) / (den_a + kp))
            new_def[tid] = clamp((num_d + kp * prior_def[tid]) / (den_d + kp))
        # keep the league centred on 1.0 so league_avg keeps its meaning
        ma = sum(new_att.values()) / len(new_att)
        md = sum(new_def.values()) / len(new_def)
        attack = {t: v / ma for t, v in new_att.items()}
        defence = {t: v / md for t, v in new_def.items()}
    return Ratings(league_avg, home_factor, attack, defence)
