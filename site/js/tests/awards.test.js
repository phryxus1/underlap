import { test } from "node:test";
import assert from "node:assert/strict";
import { leagueAwards } from "../components/awards.js";

test("league awards pick the right winners and skip what has no data", () => {
  const players = new Map([[1, { web_name: "Haaland" }], [2, { web_name: "Salah" }]]);
  const data = {
    meta: { current_event: 15 },
    league: { standings: [
      { entry: 10, entry_name: "A", player_name: "a", rank: 1, last_rank: 3, event_total: 70 },
      { entry: 20, entry_name: "B", player_name: "b", rank: 2, last_rank: 1, event_total: 40 },
      { entry: 30, entry_name: "C", player_name: "c", rank: 3, last_rank: 2, event_total: 55 }] },
    rivals: { event: 15, fields: ["element", "multiplier", "is_captain", "is_vice_captain"], entries: {
      10: { active_chip: "3xc", history: { points_on_bench: 2, event_transfers_cost: 0, value: 1030 }, picks: [[1, 3, true, false]] },
      20: { active_chip: null, history: { points_on_bench: 11, event_transfers_cost: 8, value: 1010 }, picks: [[2, 2, true, false]] } } },
    live: { event: 15, byId: new Map([[1, { total_points: 13 }], [2, { total_points: 2 }]]) },
    playerById: players,
  };
  const a = Object.fromEntries(leagueAwards(data).map((x) => [x.title, x]));
  assert.equal(a["Manager of the week"].winner.entry, 10);
  assert.equal(a["Wooden spoon"].winner.entry, 20);
  assert.equal(a["Biggest climber"].winner.entry, 10);
  assert.equal(a["Captain genius"].detail, "Haaland, 39 points");
  assert.equal(a["Captain fail"].winner.entry, 20);
  assert.equal(a["Bench of the week"].winner.entry, 20);
  assert.equal(a["Hit taker"].detail, "−8 in hits");
  assert.match(a["Chips played"].detail, /Triple Captain/);
  assert.deepEqual(leagueAwards({ league: null }), []);
});
