// Mini-league awards for the current gameweek, from the league table, rivals' squads and live points.
import { html } from "../lib/preact.js";
import { CHIP_LABELS } from "../lib/plan.js";
import { unpack } from "../lib/data.js";

/** Pure: [{title, winner: {entry, entry_name, player_name}, detail}] — awards with no data are left out. */
export function leagueAwards(data) {
  const lg = data.league;
  if (!lg || !lg.standings?.length) return [];
  const rows = lg.standings;
  const byEntry = new Map(rows.map((r) => [String(r.entry), r]));
  const out = [];
  const pick = (title, list, score, detail, best = "max") => {
    const scored = list.map((r) => ({ r, v: score(r) })).filter((x) => x.v != null && !Number.isNaN(x.v));
    if (!scored.length) return;
    scored.sort((a, b) => (best === "max" ? b.v - a.v : a.v - b.v));
    out.push({ title, winner: scored[0].r, detail: detail(scored[0].v, scored[0].r) });
  };
  pick("Manager of the week", rows, (r) => r.event_total, (v) => `${v} points`);
  pick("Wooden spoon", rows, (r) => r.event_total, (v) => `${v} points`, "min");
  pick("Biggest climber", rows.filter((r) => r.last_rank), (r) => r.last_rank - r.rank, (v) => `up ${v} place${v === 1 ? "" : "s"}`);
  pick("Biggest faller", rows.filter((r) => r.last_rank), (r) => r.rank - r.last_rank, (v) => `down ${v} place${v === 1 ? "" : "s"}`);

  const rivals = data.rivals?.entries ? Object.entries(data.rivals.entries).filter(([e]) => byEntry.has(e)) : [];
  // Squads only cover other managers; add the user's own from my_team when available.
  const me = data.myTeam?.picks;
  if (me && byEntry.has(String(data.myTeam.entry?.id)) && !rivals.some(([e]) => e === String(data.myTeam.entry.id))) {
    rivals.push([String(data.myTeam.entry.id), { active_chip: me.active_chip,
      history: (data.myTeam.history || []).find((h) => h.event === data.rivals?.event),
      picks: me.picks.map((p) => [p.element, p.multiplier, p.is_captain, p.is_vice_captain]) }]);
  }
  if (rivals.length) {
    const fields = data.rivals.fields;
    const ix = (f) => fields.indexOf(f);
    const live = data.live?.byId;
    const sameWeek = data.live && data.live.event === data.rivals.event;
    const captainPts = ([, sq]) => {
      if (!live || !sameWeek) return null;
      const c = sq.picks.find((p) => p[ix("is_captain")]);
      return c ? (live.get(c[ix("element")])?.total_points ?? 0) * c[ix("multiplier")] : null;
    };
    const capName = ([, sq]) => data.playerById.get(sq.picks.find((p) => p[ix("is_captain")])?.[ix("element")])?.web_name;
    const ent = (pairs) => pairs.map(([e, sq]) => ({ ...byEntry.get(e), sq }));
    const list = ent(rivals);
    pick("Captain genius", list, (r) => captainPts([null, r.sq]), (v, r) => `${capName([null, r.sq])}, ${v} points`);
    pick("Captain fail", list, (r) => captainPts([null, r.sq]), (v, r) => `${capName([null, r.sq])}, ${v} points`, "min");
    pick("Bench of the week", list, (r) => r.sq.history?.points_on_bench, (v) => `${v} points left on the bench`);
    pick("Hit taker", list.filter((r) => r.sq.history?.event_transfers_cost > 0), (r) => r.sq.history.event_transfers_cost, (v) => `−${v} in hits`);
    pick("Biggest squad value", list, (r) => r.sq.history?.value, (v) => `£${(v / 10).toFixed(1)}m`);
    const chips = list.filter((r) => r.sq.active_chip);
    if (chips.length) out.push({ title: "Chips played", winner: null, detail: chips.map((r) => `${r.entry_name}: ${CHIP_LABELS[r.sq.active_chip] || r.sq.active_chip}`).join(", ") });
  }
  return out;
}

export function LeagueAwards({ data }) {
  const awards = leagueAwards(data);
  if (!awards.length) return null;
  const mine = data.myTeam?.entry?.id;
  return html`
    <section class="panel">
      <header class="panel-head"><h2>Awards, Gameweek ${data.rivals?.event ?? data.meta.current_event}</h2></header>
      <div class="awards">
        ${awards.map((a) => html`<div class=${`award ${a.winner && a.winner.entry === mine ? "is-mine" : ""}`}>
          <span class="award-title">${a.title}</span>
          ${a.winner && html`<b>${a.winner.entry_name}</b><span class="muted">${a.winner.player_name}</span>`}
          <span class="award-detail">${a.detail}</span>
        </div>`)}
      </div>
      <p class="panel-note">Live while the gameweek is on: points change until FPL confirms bonus.</p>
    </section>`;
}
