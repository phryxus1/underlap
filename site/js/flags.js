// Feature flags. A page with `false` is hidden from the navigation and its
// route falls back to the overview, so unfinished work never shows up broken.
// Turn a flag on in the milestone that finishes the page (see HANDOFF.md).
export const FLAGS = {
  overview: true,      // M0
  players: true,       // M0 (grows into the full player database in M3)
  planner: true,       // M2  pitch view, transfers, chips (solver still to come)
  fixtures: true,      // M3  fixture ticker (done)
  teams: true,         // v0.16.0  predicted line-ups + set-piece takers
  projections: true,   // M3  match projections + club ratings (done)
  prices: true,        // M3  price change progress + snapshot history (done)
  live: true,          // M3  bonus points and defensive contributions (done)
  history: true,       // M3  my season: charts and table (done)
  league: true,        // M3  mini-league table (done; rival comparison still to come)
  template: true,      // M3  template team and effective ownership (top-1K sample, done)
};
