// Teams: predicted line-up for each club's next match (from the model's expected minutes) and set-piece takers
// (FPL's penalties / free-kick / corner order fields). The predicted XI is a guess from recent line-ups and
// injury news, not team news.
import { html, useMemo, useState } from "../lib/preact.js";
import { dec } from "../lib/format.js";
import { Kit } from "../components/kit.js";

const ORDER_FIELDS = [
  ["penalties_order", "Penalties"],
  ["direct_freekicks_order", "Direct free kicks"],
  ["corners_and_indirect_freekicks_order", "Corners and indirect free kicks"],
];

/** Takers for one club, by order (1 = first choice). */
export function setPieceTakers(players, teamId, field) {
  return players.filter((p) => p.team === teamId && p[field] != null && p.status !== "u")
    .sort((a, b) => a[field] - b[field]);
}

/**
 * Most likely XI: the goalkeeper with the most expected minutes, then the ten outfielders with the most,
 * within the formation limits (rules.positions min_play / max_play).
 */
export function predictedXI(players, teamId, xminsOf, positions) {
  const squad = players.filter((p) => p.team === teamId && p.status !== "u").map((p) => ({ p, m: xminsOf(p.id) }))
    .sort((a, b) => b.m - a.m);
  const byPos = new Map(positions.map((pos) => [pos.id, squad.filter((x) => x.p.element_type === pos.id)]));
  const xi = [];
  for (const pos of positions) xi.push(...byPos.get(pos.id).slice(0, pos.min_play));
  const count = (id) => xi.filter((x) => x.p.element_type === id).length;
  for (const x of squad) {
    if (xi.length >= 11) break;
    if (xi.includes(x)) continue;
    const pos = positions.find((q) => q.id === x.p.element_type);
    if (pos.id === 1 || count(pos.id) >= pos.max_play) continue;
    xi.push(x);
  }
  return xi.sort((a, b) => a.p.element_type - b.p.element_type || b.m - a.m);
}

export function TeamsPage({ data }) {
  const pr = data.projections;
  const teams = [...data.teams].sort((a, b) => a.name.localeCompare(b.name));
  const mine = new Set((data.myTeam?.picks?.picks || []).map((p) => p.element));
  const [teamId, setTeamId] = useState(() => data.playerById.get((data.myTeam?.picks?.picks || [])[0]?.element)?.team || teams[0].id);
  const xmins = (id) => (pr?.byId.get(id)?.xmins?.[0]) ?? 0;
  const xi = useMemo(() => predictedXI(data.players, teamId, xmins, data.rules.positions), [data, teamId]);
  const team = data.teamById.get(teamId);
  const doubts = data.players.filter((p) => p.team === teamId && p.status !== "a" && p.status !== "u");
  const first = (tid, field) => setPieceTakers(data.players, tid, field)[0];
  const nm = (p) => (p ? html`<span class=${mine.has(p.id) ? "mine" : ""}>${p.web_name}</span>` : html`<span class="muted">–</span>`);

  return html`
    <header class="page-head">
      <h1>Teams</h1>
      <p class="page-sub">Likely line-ups for Gameweek ${pr?.events?.[0] ?? data.meta.next_event} and who takes set pieces. Line-ups are Underlap's guess from recent starts and injury news.</p>
    </header>
    <div class="toolbar">
      <label class="select"><span class="field-label">Club</span>
        <select value=${teamId} onChange=${(e) => setTeamId(Number(e.target.value))}>
          ${teams.map((t) => html`<option value=${t.id}>${t.name}</option>`)}
        </select></label>
    </div>
    <div class="planner-grid">
      <section class="panel">
        <header class="panel-head"><h2>${team.name}: likely XI</h2></header>
        <table class="data-table">
          <thead><tr><th class="col-player">Player</th><th>Pos</th><th class="num">xMins</th></tr></thead>
          <tbody>${xi.map(({ p, m }) => html`<tr>
            <th scope="row" class="col-player"><span class="player-cell"><${Kit} data=${data} teamId=${p.team} goalkeeper=${p.element_type === 1} />
              <span class="player-name">${nm(p)}</span></span></th>
            <td>${data.positionById.get(p.element_type).short}</td>
            <td class=${`num ${m < 60 ? "bad" : ""}`}>${dec(m, 0)}</td></tr>`)}</tbody>
        </table>
        ${doubts.length > 0 && html`<h3 class="panel-sub">Injury and suspension news</h3>
          <ul class="transfer-list">${doubts.map((p) => html`<li><b>${p.web_name}</b> ${p.news || ""}</li>`)}</ul>`}
      </section>
      <section class="panel">
        <header class="panel-head"><h2>${team.name}: set pieces</h2></header>
        ${ORDER_FIELDS.map(([field, label]) => {
          const list = setPieceTakers(data.players, teamId, field);
          return html`<h3 class="panel-sub">${label}</h3>
            ${list.length ? html`<ol class="setpiece-list">${list.map((p) => html`<li>${nm(p)}</li>`)}</ol>` : html`<p class="panel-note">FPL hasn't listed anyone.</p>`}`;
        })}
      </section>
    </div>
    <section class="panel">
      <header class="panel-head"><h2>First-choice takers, every club</h2></header>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Club</th>${ORDER_FIELDS.map(([, label]) => html`<th>${label}</th>`)}</tr></thead>
          <tbody>${teams.map((t) => html`<tr class=${t.id === teamId ? "is-mine" : ""}>
            <th scope="row"><button class="link-btn" onClick=${() => setTeamId(t.id)}>${t.name}</button></th>
            ${ORDER_FIELDS.map(([field]) => html`<td>${nm(first(t.id, field))}</td>`)}</tr>`)}</tbody>
        </table>
      </div>
      <p class="panel-note">From FPL's own set-piece notes, which it updates by hand. Your players are highlighted.</p>
    </section>`;
}
