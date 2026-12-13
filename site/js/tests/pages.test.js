// Pure helpers behind the Teams page and the blanks/doubles panel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSiteData } from "./helpers.js";
import { predictedXI, setPieceTakers } from "../pages/teams.js";
import { blanksAndDoubles } from "../pages/fixtures.js";

const data = loadSiteData();
const xmins = (id) => data.projections.byId.get(id)?.xmins?.[0] ?? 0;

test("predicted XI: 11 players, one keeper, legal formation, for every club", () => {
  const clubs = [...new Set(data.players.map((p) => p.team))];
  for (const t of clubs) {
    const xi = predictedXI(data.players, t, xmins, data.rules.positions);
    assert.equal(xi.length, 11, `club ${t}`);
    for (const pos of data.rules.positions) {
      const n = xi.filter((x) => x.p.element_type === pos.id).length;
      assert.ok(n >= pos.min_play && n <= pos.max_play, `club ${t} position ${pos.short}: ${n}`);
    }
    assert.ok(xi.every((x) => x.p.team === t));
  }
});

test("set-piece takers come back in FPL's order", () => {
  const withPens = data.players.find((p) => p.penalties_order === 1);
  const list = setPieceTakers(data.players, withPens.team, "penalties_order");
  assert.equal(list[0].penalties_order, 1);
  for (let i = 1; i < list.length; i++) assert.ok(list[i].penalties_order >= list[i - 1].penalties_order);
});

test("blanks and doubles: only future gameweeks that have one", () => {
  const fake = { ...data, meta: { next_event: 20 }, fixtures: [{ id: 1, event: null, finished: false, team_h: 1, team_a: 2 }],
    gameweeks: [{ id: 19, blank_teams: [3], double_teams: [] }, { id: 25, blank_teams: [], double_teams: [4] }, { id: 26, blank_teams: [], double_teams: [] }] };
  const r = blanksAndDoubles(fake);
  assert.deepEqual(r.weeks.map((g) => g.id), [25]);
  assert.equal(r.undated.length, 1);
});
