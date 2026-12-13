// Builds the same `data` object the site uses, from site/data/*.json, for node tests.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");
const read = (name) => JSON.parse(readFileSync(join(DATA, `${name}.json`), "utf8"));
const unpack = ({ fields, rows }) => rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));

export function loadSiteData() {
  const meta = read("meta"), rules = read("rules"), raw = read("projections");
  const players = unpack(read("players"));
  const byId = new Map(unpack(raw.players).map((p) => [p.id, { xpts: p.xpts, xmins: p.xmins, total: p.total }]));
  return {
    meta, rules, myTeam: read("my_team"), players, fixtures: unpack(read("fixtures")),
    playerById: new Map(players.map((p) => [p.id, p])),
    projections: { events: raw.events, byId, reliableWeeks: raw.reliable_events ?? raw.events.length },
  };
}
