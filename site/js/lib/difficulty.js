// Fixture difficulty colours, shared by the Fixtures ticker and the planner pitch.
// Underlap's own measure, not FPL's 1-5 rating:
//   attack   expected goals a club scores in the match (its attack against the opponent's defence)
//   defence  chance the club keeps a clean sheet (its defence against the opponent's attack)
// Both come from the model's club ratings, which are built from goals and xG scored and conceded.
// Band 1 = best fixture (darkest green) .. 5 = worst (red); CSS classes .fdr-1 .. .fdr-5.

export const BANDS = {
  attack: [2.0, 1.6, 1.25, 0.95],     // expected goals scored per match
  defence: [0.45, 0.35, 0.25, 0.17],  // clean-sheet probability per match
};

/** Value -> band 1..5 for a list of descending cut-offs. */
export const band = (value, cuts) => { let b = 1; for (const c of cuts) { if (value >= c) return b; b++; } return 5; };

/**
 * Expected goals for any fixture from the club ratings in projections.json:
 * league_avg x attack(team) x defence(opponent) x home factor (or its inverse away).
 * The same formula the model uses, so any gameweek to the end of the season can be shown.
 */
export function fixtureFromRatings(pr, team, opp, home) {
  const att = new Map(pr.ratings.map((r) => [r.team, r.attack]));
  const def = new Map(pr.ratings.map((r) => [r.team, r.defence]));
  const venue = home ? pr.homeFactor : 1 / pr.homeFactor;
  const gf = pr.leagueAvgGoals * (att.get(team) ?? 1) * (def.get(opp) ?? 1) * venue;
  const ga = pr.leagueAvgGoals * (att.get(opp) ?? 1) * (def.get(team) ?? 1) / venue;
  return { goals_for: gf, clean_sheet: Math.min(1, Math.exp(-ga) * pr.csCalibration) };
}

/** Which measure fits a player: goalkeepers and defenders score from clean sheets, the rest from goals. */
export const modeForPosition = (elementType) => (elementType <= 2 ? "defence" : "attack");

/**
 * Returns rate(team, opp, home, mode) -> {value, band} or null without projections.
 * A club pairing's numbers do not depend on the gameweek, so moved fixtures (planner what-if) work too.
 */
export function difficultyRater(pr) {
  if (!pr || !pr.ratings) return () => null;
  const known = new Map();
  for (const f of pr.teamFixtures || []) known.set(`${f.team}-${f.opponent}-${f.home ? 1 : 0}`, f);
  return (team, opp, home, mode) => {
    const f = known.get(`${team}-${opp}-${home ? 1 : 0}`) || fixtureFromRatings(pr, team, opp, home);
    const value = mode === "attack" ? f.goals_for : f.clean_sheet;
    return { value, band: band(value, BANDS[mode]) };
  };
}
