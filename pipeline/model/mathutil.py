"""Poisson helpers. Pure functions, no dependencies."""
import math


def poisson_pmf(k, lam):
    """P(X = k) for X ~ Poisson(lam)."""
    if lam <= 0:
        return 1.0 if k == 0 else 0.0
    return math.exp(-lam + k * math.log(lam) - math.lgamma(k + 1))


def poisson_sf(k, lam):
    """P(X >= k)."""
    if k <= 0:
        return 1.0
    return max(0.0, 1.0 - sum(poisson_pmf(i, lam) for i in range(k)))


def count_sf(k, mean, dispersion=1.0):
    """P(X >= k) for a count with the given mean and variance = dispersion * mean.

    dispersion 1 is Poisson. Above 1 it is a negative binomial, which has fatter
    tails: real match counts (tackles, clearances...) are burstier than Poisson.
    """
    if k <= 0:
        return 1.0
    if mean <= 0:
        return 0.0
    if dispersion <= 1.0001:
        return poisson_sf(k, mean)
    r = mean / (dispersion - 1.0)
    p = 1.0 / dispersion
    log_p, log_q = math.log(p), math.log(1.0 - p)
    below = sum(math.exp(math.lgamma(i + r) - math.lgamma(i + 1) - math.lgamma(r) + r * log_p + i * log_q)
                for i in range(k))
    return max(0.0, 1.0 - below)


def expected_floor_div(lam, divisor, max_k=30):
    """E[floor(X / divisor)] for X ~ Poisson(lam). Used for 'per 2 conceded' and 'per 3 saves'."""
    if lam <= 0:
        return 0.0
    return sum((k // divisor) * poisson_pmf(k, lam) for k in range(divisor, max_k + 1))


def match_outcome_probs(lam_home, lam_away, max_goals=10):
    """(home win, draw, away win) probabilities from two independent Poisson scores."""
    home = [poisson_pmf(i, lam_home) for i in range(max_goals + 1)]
    away = [poisson_pmf(i, lam_away) for i in range(max_goals + 1)]
    win = draw = loss = 0.0
    for i, ph in enumerate(home):
        for j, pa in enumerate(away):
            p = ph * pa
            if i > j:
                win += p
            elif i == j:
                draw += p
            else:
                loss += p
    total = win + draw + loss
    return win / total, draw / total, loss / total


def weighted_linear_fit(xs, ys, ws):
    """Weighted least squares y = a + b*x. Returns (a, b); falls back to the weighted mean when x has no spread."""
    sw = sum(ws)
    if sw <= 0:
        return 0.0, 0.0
    mx = sum(w * x for x, w in zip(xs, ws)) / sw
    my = sum(w * y for y, w in zip(ys, ws)) / sw
    sxx = sum(w * (x - mx) ** 2 for x, w in zip(xs, ws))
    if sxx <= 1e-9:
        return my, 0.0
    b = sum(w * (x - mx) * (y - my) for x, y, w in zip(xs, ys, ws)) / sxx
    return my - b * mx, b
