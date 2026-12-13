// Fixture helpers shared by the player table now and the fixture ticker later.

/**
 * Upcoming fixtures for every team.
 * Returns Map(teamId -> [{event, opponent (team id), home (bool), difficulty (1-5), kickoff}])
 * starting at `fromEvent`, in kick-off order. Blank gameweeks simply have no entry;
 * a double gameweek has two entries with the same `event`.
 */
export function upcomingByTeam(fixtures, fromEvent) {
  const byTeam = new Map();
  const push = (team, item) => {
    if (!byTeam.has(team)) byTeam.set(team, []);
    byTeam.get(team).push(item);
  };
  const future = fixtures
    .filter((f) => f.event != null && f.event >= fromEvent && !f.finished)
    .sort((a, b) => a.event - b.event || String(a.kickoff_time).localeCompare(String(b.kickoff_time)));
  for (const f of future) {
    push(f.team_h, { event: f.event, opponent: f.team_a, home: true, difficulty: f.team_h_difficulty, kickoff: f.kickoff_time });
    push(f.team_a, { event: f.event, opponent: f.team_h, home: false, difficulty: f.team_a_difficulty, kickoff: f.kickoff_time });
  }
  return byTeam;
}
