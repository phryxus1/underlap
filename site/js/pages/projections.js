// Gameweek projections: every match in a gameweek with expected goals, clean-sheet and result chances.
import { html, useState } from "../lib/preact.js";
import { dec } from "../lib/format.js";

const pct = (v) => `${Math.round(v * 100)}%`;

export function ProjectionsPage({ data }) {
  const pr = data.projections;
  const [event, setEvent] = useState(pr ? pr.events[0] : null);
  if (!pr) return html`<section class="empty"><h1>No projections yet</h1><p>Refresh the data to build them.</p></section>`;
  const rows = pr.teamFixtures.filter((f) => f.event === event && f.home);
  const away = new Map(pr.teamFixtures.filter((f) => f.event === event && !f.home).map((f) => [`${f.team}-${f.opponent}`, f]));
  const ratings = [...pr.ratings].sort((a, b) => (b.attack - b.defence) - (a.attack - a.defence));
  const name = (id) => data.teamById.get(id).name;
  return html`
    <header class="page-head">
      <h1>Match projections</h1>
      <p class="page-sub">Underlap's expected goals and chances for every match, from each club's attack and defence ratings.</p>
    </header>
    <nav class="gw-tabs" aria-label="Gameweeks">
      ${pr.events.map((e, i) => html`<button class=${`gw-tab ${e === event ? "is-on" : ""} ${i >= pr.reliableWeeks ? "is-far" : ""}`} onClick=${() => setEvent(e)}><span class="gw-tab-label">GW${e}</span></button>`)}
    </nav>
    <div class="table-scroll table-panel">
      <table class="data-table">
        <thead><tr><th class="col-player">Home</th><th class="num">xG</th><th class="num">Clean sheet</th><th class="num">Home win</th><th class="num">Draw</th>
          <th class="num">Away win</th><th class="num">Clean sheet</th><th class="num">xG</th><th>Away</th></tr></thead>
        <tbody>
          ${rows.map((h) => { const a = away.get(`${h.opponent}-${h.team}`) || {}; return html`
            <tr>
              <th scope="row" class="col-player"><b>${name(h.team)}</b></th>
              <td class="num"><b>${dec(h.goals_for, 2)}</b></td><td class="num">${pct(h.clean_sheet)}</td>
              <td class="num">${pct(h.win)}</td><td class="num">${pct(h.draw)}</td><td class="num">${pct(h.loss)}</td>
              <td class="num">${a.clean_sheet != null ? pct(a.clean_sheet) : "–"}</td><td class="num"><b>${dec(h.goals_against, 2)}</b></td>
              <th scope="row"><b>${name(h.opponent)}</b></th>
            </tr>`; })}
          ${rows.length === 0 && html`<tr><td colspan="9" class="muted">No matches in this gameweek.</td></tr>`}
        </tbody>
      </table>
    </div>
    <section class="panel">
      <header class="panel-head"><h2>Club ratings</h2><p class="legend">1.00 is league average</p></header>
      <div class="table-scroll">
        <table class="squad-table">
          <thead><tr><th>Club</th><th class="num">Attack</th><th class="num">Defence (lower is better)</th></tr></thead>
          <tbody>${ratings.map((r) => html`<tr><td>${name(r.team)}</td><td class="num">${dec(r.attack, 2)}</td><td class="num">${dec(r.defence, 2)}</td></tr>`)}</tbody>
        </table>
      </div>
      <p class="panel-note">Ratings come from expected goals for and against this season, recent matches counting more, pulled towards FPL's own strength ratings while there are few matches to go on.</p>
    </section>`;
}
