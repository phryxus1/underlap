// Compare 2–4 players: projected points per gameweek (line chart) and season stats side by side (bars).
// Colours come from --series-1..4 in themes.css.
import { html } from "../lib/preact.js";
import { dec, money } from "../lib/format.js";
import { LineChart } from "./line-chart.js";

const WEEKS = 10;

const METRICS = [
  ["Price", (p) => p.now_cost, (v) => money(v)],
  ["Total points", (p) => p.total_points, (v) => String(v)],
  ["Points a game", (p) => Number(p.points_per_game), (v) => dec(v, 1)],
  ["Minutes", (p) => p.minutes, (v) => String(v)],
  ["xG per 90", (p) => Number(p.expected_goals_per_90), (v) => dec(v, 2)],
  ["xA per 90", (p) => Number(p.expected_assists_per_90), (v) => dec(v, 2)],
  ["Def. contributions per 90", (p) => Number(p.defensive_contribution_per_90), (v) => dec(v, 1)],
  ["Bonus", (p) => p.bonus, (v) => String(v)],
  ["Selected by", (p) => Number(p.selected_by_percent), (v) => `${dec(v, 1)}%`],
];

export function PlayerCompare({ data, ids, onRemove }) {
  const players = ids.map((id) => data.playerById.get(id)).filter(Boolean);
  if (players.length < 2) {
    return html`<section class="panel"><header class="panel-head"><h2>Compare players</h2></header>
      <p class="panel-note">Press <b>Compare</b> next to ${players.length ? "one to three more players" : "two to four players"} to see them side by side.${players.length ? ` Picked: ${players[0].web_name}.` : ""}</p></section>`;
  }
  const pr = data.projections;
  const n = pr ? Math.min(WEEKS, pr.events.length) : 0;
  const labels = pr ? pr.events.slice(0, n).map((e) => `GW${e}`) : [];
  const series = players.map((p, k) => ({
    label: p.web_name, className: `lc-s${k + 1}`,
    values: pr ? (pr.byId.get(p.id)?.xpts || []).slice(0, n) : [],
  }));
  const next5 = (p) => (pr ? (pr.byId.get(p.id)?.xpts || []).slice(0, 5).reduce((a, b) => a + b, 0) : 0);
  const metrics = [["xPts next 5", next5, (v) => dec(v, 1)], ...METRICS];

  return html`
    <section class="panel">
      <header class="panel-head"><h2>Compare players</h2></header>
      <ul class="cmp-legend">
        ${players.map((p, k) => html`<li><span class=${`cmp-swatch cmp-s${k + 1}`}></span>${p.web_name}
          <span class="muted">${data.teamById.get(p.team)?.short_name}</span>
          <button class="btn btn-quiet" onClick=${() => onRemove(p.id)} aria-label=${`Remove ${p.web_name}`}>×</button></li>`)}
      </ul>
      ${pr && html`<h3 class="panel-sub">Projected points, next ${n} gameweeks</h3>
        <${LineChart} labels=${labels} series=${series} format=${(v) => dec(v, 1)} />`}
      <div class="cmp-metrics">
        ${metrics.map(([label, get, fmt]) => {
          const vals = players.map((p) => Number(get(p)) || 0);
          const top = Math.max(...vals.map(Math.abs), 1e-9);
          return html`<div class="cmp-metric"><span>${label}</span><div class="cmp-bars">
            ${players.map((p, k) => html`<div class="cmp-bar" title=${`${p.web_name}: ${fmt(vals[k])}`}>
              <i class=${`cmp-s${k + 1}`} style=${`width:${Math.round((100 * Math.abs(vals[k])) / top)}%`}></i><b>${fmt(vals[k])}</b></div>`)}
          </div></div>`;
        })}
      </div>
    </section>`;
}
