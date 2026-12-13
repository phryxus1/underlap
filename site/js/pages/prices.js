// Prices: who is close to rising or falling, from FPL's own price-change progress figures,
// plus the rises and falls Underlap has seen in its daily snapshots.
//
// FPL fields used (new in 2026/27; meaning inferred from the data, see DECISIONS.md):
//   price_change_percent      progress towards a change: +100 = rise, -100 = fall
//   price_change_projections  [{offset: nights from now, projected_percent, likelihood (-5..5)}]
//   price_change_hourly_rate  how fast the progress is moving
import { html, useState } from "../lib/preact.js";
import { int, money } from "../lib/format.js";
import { Kit } from "../components/kit.js";

const NIGHTS = ["Tonight", "Tomorrow night", "In 2 nights"];

/** First night on which the projection crosses ±100, or null. */
function whenChanges(p) {
  const list = p.price_change_projections || [];
  for (const proj of list) {
    const v = Number(proj.projected_percent);
    if (Math.abs(v) >= 100) return { offset: proj.offset, dir: v > 0 ? 1 : -1 };
  }
  return null;
}

function Row({ data, p, mine }) {
  const pct = Number(p.price_change_percent || 0);
  const change = whenChanges(p);
  return html`
    <tr class=${mine ? "is-me" : ""}>
      <th scope="row" class="col-player"><span class="player-cell"><${Kit} data=${data} teamId=${p.team} goalkeeper=${p.element_type === 1} />
        <span class="player-text"><span class="player-name">${p.web_name}</span><span class="player-meta">${data.teamById.get(p.team).short_name}</span></span></span></th>
      <td class="num">${money(p.now_cost)}</td>
      <td class="num">${int(p.transfers_in_event - p.transfers_out_event)}</td>
      <td class="num"><span class="progress"><span class=${`progress-bar ${pct >= 0 ? "up" : "down"}`} style=${{ width: `${Math.min(100, Math.abs(pct))}%` }}></span></span>
        <b class=${pct >= 0 ? "good" : "bad"}>${pct > 0 ? "+" : ""}${pct.toFixed(0)}%</b></td>
      <td>${change ? html`<span class=${change.dir > 0 ? "good" : "bad"}>${change.dir > 0 ? "Rise" : "Fall"} ${NIGHTS[change.offset]?.toLowerCase() || "soon"}</span>` : html`<span class="muted">Not in the next 3 nights</span>`}</td>
    </tr>`;
}

export function PricesPage({ data }) {
  const [view, setView] = useState("rise");
  const mine = new Set((data.myTeam?.picks?.picks || []).map((p) => p.element));
  const active = data.players.filter((p) => p.can_select && p.price_change_percent != null);
  const pct = (p) => Number(p.price_change_percent || 0);
  const lists = {
    rise: active.filter((p) => pct(p) > 0).sort((a, b) => pct(b) - pct(a)).slice(0, 40),
    fall: active.filter((p) => pct(p) < 0).sort((a, b) => pct(a) - pct(b)).slice(0, 40),
    mine: data.players.filter((p) => mine.has(p.id)).sort((a, b) => Math.abs(pct(b)) - Math.abs(pct(a))),
  };
  const history = data.priceHistory;
  const recent = history ? [...history.changes].reverse().slice(0, 40) : [];
  return html`
    <header class="page-head">
      <h1>Prices</h1>
      <p class="page-sub">Progress towards a price change, from FPL's own figures at the last refresh. ±100% means the price changes. These are estimates: FPL can change its rules at any time.</p>
    </header>
    <div class="segmented" role="group" aria-label="List">
      <button class=${view === "rise" ? "is-on" : ""} onClick=${() => setView("rise")}>Likely to rise</button>
      <button class=${view === "fall" ? "is-on" : ""} onClick=${() => setView("fall")}>Likely to fall</button>
      <button class=${view === "mine" ? "is-on" : ""} onClick=${() => setView("mine")}>My squad</button>
    </div>
    <div class="table-scroll table-panel">
      <table class="data-table">
        <thead><tr><th class="col-player">Player</th><th class="num">Price</th><th class="num">Net transfers this GW</th><th class="num">Progress</th><th>Expected</th></tr></thead>
        <tbody>${lists[view].map((p) => html`<${Row} key=${p.id} data=${data} p=${p} mine=${mine.has(p.id)} />`)}</tbody>
      </table>
    </div>
    <section class="panel">
      <header class="panel-head"><h2>Recent changes</h2><p class="legend">From Underlap's daily snapshots</p></header>
      ${recent.length ? html`<table class="squad-table"><tbody>${recent.map((c) => html`
          <tr><td>${c.date}</td><td>${data.playerById.get(c.id)?.web_name || c.id}</td>
            <td class=${`num ${c.to > c.from ? "good" : "bad"}`}>${money(c.from)} → ${money(c.to)}</td></tr>`)}</tbody></table>`
        : html`<p class="panel-note">Nothing yet. Underlap saves a snapshot each day you run it; changes appear here from the second day.</p>`}
    </section>`;
}
