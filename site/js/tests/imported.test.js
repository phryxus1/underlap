import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSiteData } from "./helpers.js";
import { applyImported, parseCsv, readProjectionsCsv } from "../lib/imported.js";

const base = loadSiteData();
const data = { ...base, teams: [...new Map(base.players.map((p) => [p.team, { id: p.team, name: `Club ${p.team}`, short_name: `C${p.team}` }])).values()] };
const E = data.projections.events;

test("CSV parser handles quotes and line endings", () => {
  assert.deepEqual(parseCsv('a,"b, c","d ""e"""\r\n1,2,3\n'), [["a", "b, c", 'd "e"'], ["1", "2", "3"]]);
});

test("reads IDs or names, blends by weight, leaves other players alone", () => {
  const [p1, p2] = data.players.filter((p) => data.projections.byId.get(p.id)?.xpts[0] > 2);
  const csv = `ID,Name,${E[0]}_Pts,GW${E[1]}\n${p1.id},whatever,10,\n,${p2.web_name},4,5\n,Nobody Atall,1,1\n`;
  const imp = readProjectionsCsv(csv, data);
  assert.equal(imp.matched, 2);
  assert.deepEqual(imp.unmatched, ["Nobody Atall"]);
  assert.equal(imp.xpts[p1.id][E[0]], 10);
  assert.equal(imp.xpts[p1.id][E[1]], undefined, "blank cells are skipped");
  const half = applyImported(data, { ...imp, weight: 0.5 });
  const before = data.projections.byId.get(p1.id).xpts;
  assert.ok(Math.abs(half.projections.byId.get(p1.id).xpts[0] - (before[0] + 10) / 2) < 1e-9);
  assert.equal(half.projections.byId.get(p1.id).xpts[1], before[1]);
  const other = data.players.find((p) => p.id !== p1.id && p.id !== p2.id && data.projections.byId.get(p.id));
  assert.equal(half.projections.byId.get(other.id), data.projections.byId.get(other.id));
  assert.equal(data.projections.byId.get(p1.id).xpts[0], before[0], "original data untouched");
  assert.throws(() => readProjectionsCsv("Name,Price\nX,5\n", data), /No points columns/);
});
