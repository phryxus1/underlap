// Loads the JSON files that the Python pipeline writes to site/data/ and
// talks to the local server's two endpoints. File shapes: see DATA_SCHEMA.md.
//
// All addresses are RELATIVE ("data/meta.json", "api/status") so the site works
// at http://localhost:8000/ and from a sub-folder on static hosting alike.

/** Packed table {fields, rows} -> array of objects. Mirror of pack() in pipeline/jsonio.py. */
export function unpack(table) {
  const { fields, rows } = table;
  return rows.map((row) => {
    const obj = {};
    for (let i = 0; i < fields.length; i++) obj[fields[i]] = row[i];
    return obj;
  });
}

async function loadJSON(name) {
  // ?t=... defeats browser caching so a refresh always shows new data.
  const res = await fetch(`data/${name}.json?t=${Date.now()}`);
  if (!res.ok) throw new Error(`data/${name}.json could not be loaded (HTTP ${res.status}).`);
  return res.json();
}

/**
 * projections.json -> a shape that is convenient for pages.
 *   events        [11, 12, ...] gameweeks covered (to GW38); every per-player array lines up with it
 *   reliableWeeks how many of those are near enough to trust; later ones are shown faded
 *   byId          Map(player id -> {xmins[], xpts[], total, p_start, next: {component: points}})
 *   teamFixtures  [{event, team, opponent, home, goals_for, goals_against, clean_sheet, win, draw, loss}]
 *   ratings, backtest, components   straight from the file
 */
function readProjections(raw) {
  const byId = new Map();
  for (const p of unpack(raw.players)) {
    const next = {};
    raw.components.forEach((name, i) => { next[name] = p.next[i]; });
    byId.set(p.id, { xmins: p.xmins, xpts: p.xpts, total: p.total, p_start: p.p_start, next });
  }
  return {
    events: raw.events, components: raw.components, byId,
    reliableWeeks: raw.reliable_events ?? raw.events.length,
    teamFixtures: unpack(raw.team_fixtures), ratings: raw.ratings, backtest: raw.backtest,
    leagueAvgGoals: raw.league_avg_goals, homeFactor: raw.home_factor, csCalibration: raw.cs_calibration ?? 1.1,
    basedOnEvents: raw.based_on_events,
  };
}

/** Sum of a player's projected points over the first `count` gameweeks of the horizon. */
export function xptsOver(projections, playerId, count) {
  const p = projections && projections.byId.get(playerId);
  if (!p) return null;
  let total = 0;
  for (let i = 0; i < Math.min(count, p.xpts.length); i++) total += p.xpts[i];
  return total;
}

/** Load everything the pages need. Optional files come back as null when absent. */
export async function loadData() {
  const meta = await loadJSON("meta");
  const has = (name) => (meta.files || []).includes(name);
  const optional = (name) => (has(name) ? loadJSON(name) : Promise.resolve(null));
  const [status, rules, teams, players, fixtures, gameweeks, myTeam, league, live, projections, priceHistory, rivals, top1k, following] = await Promise.all([
    loadJSON("status").catch(() => null),
    loadJSON("rules"), loadJSON("teams"), loadJSON("players"), loadJSON("fixtures"), loadJSON("gameweeks"),
    optional("my_team"), optional("league"), optional("live"), optional("projections"), optional("price_history"), optional("rivals"),
    loadJSON("top1k").catch(() => null),            // written by a background job, so not always listed in meta.files
    optional("following"),
  ]);
  const playerList = unpack(players);
  return {
    meta, status, rules, teams, gameweeks, myTeam, league,
    players: playerList,
    fixtures: unpack(fixtures),
    live: live ? { event: live.event, byId: new Map(unpack(live).map((r) => [r.id, r])) } : null,
    projections: projections ? readProjections(projections) : null,
    priceHistory,
    rivals,
    top1k,
    following,
    // Lookups used all over the site:
    teamById: new Map(teams.map((t) => [t.id, t])),
    playerById: new Map(playerList.map((p) => [p.id, p])),
    positionById: new Map(rules.positions.map((p) => [p.id, p])),
  };
}

/** Ask the local server how it is doing. Returns null when there is no server (static hosting). */
export async function getServerStatus() {
  try {
    const res = await fetch("api/status", { cache: "no-store" });
    if (!res.ok) return null;
    const body = await res.json();
    return body && body.server ? body : null;
  } catch (e) {
    return null;
  }
}

const KEY_STORE = "underlap.editKey";

/**
 * POST/PUT to the server. On the website, actions that change things may need the edit key:
 * the first time, the browser asks for it and remembers it on this device.
 */
export async function apiWrite(path, init = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let key = "";
    try { key = localStorage.getItem(KEY_STORE) || ""; } catch (e) { /* private browsing */ }
    const res = await fetch(path, { ...init, headers: { ...(init.headers || {}), ...(key ? { "X-Underlap-Key": key } : {}) } });
    if (res.status !== 401) return res;
    const body = await res.clone().json().catch(() => ({}));
    if (!body.need_key) return res;
    const typed = prompt(key ? "That edit key didn't work. Type it again:" : "Type the site's edit key (you only need to do this once on this device):");
    if (!typed) return res;
    try { localStorage.setItem(KEY_STORE, typed.trim()); } catch (e) { /* ignore */ }
  }
  return fetch(path, init);
}

/** Start the optional top-1K sample on the local server. */
export async function startTop1k() {
  const res = await apiWrite("api/top1k", { method: "POST" });
  return res.status === 202 || res.status === 409;
}

/** Start a refresh. Resolves to {ok, error}: ok is true if one is now running. */
export async function startRefresh() {
  const res = await apiWrite("api/refresh", { method: "POST" });
  if (res.status === 202 || res.status === 409) return { ok: true };
  const body = await res.json().catch(() => ({}));
  return { ok: false, error: body.error || `Refresh refused (HTTP ${res.status}).` };
}
