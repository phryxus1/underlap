// My season: points, rank and value over time, gameweek by gameweek, and past seasons.
import { html } from "../lib/preact.js";
import { int, money } from "../lib/format.js";
import { LineChart } from "../components/line-chart.js";
import { CHIP_LABELS } from "../lib/plan.js";

const compact = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)));

/** Luck and captaincy: actual vs "deserved" (xG/xA) points, and points lost on captain picks. */
function Review({ data, review }) {
  const name = (id) => data.playerById.get(id)?.web_name || "–";
  const luck = review.total_luck;
  const missed = review.weeks.filter((w) => w.captain_lost > 0);
  return html`
    <section class="panel">
      <header class="panel-head"><h2>Luck and captaincy</h2><p class="legend"><span class="legend-bar"></span>Actual<span class="legend-tick"></span>Deserved</p></header>
      <p class="panel-note">Your starters scored ${review.total_actual} points. Had every chance been finished at the average rate (goals and assists swapped for xG and xA) they would have scored ${review.total_deserved},
        so you have been ${Math.abs(luck).toFixed(1)} points ${luck >= 0 ? "lucky" : "unlucky"}. Captaincy: ${review.captain_lost} points lost against picking the best starter each week${missed.length ? `, most in Gameweek ${missed.sort((a, b) => b.captain_lost - a.captain_lost)[0].event}` : ""}.</p>
      <${LineChart} labels=${review.weeks.map((w) => String(w.event))} format=${(v) => String(Math.round(v))}
        series=${[{ label: "Actual", values: review.weeks.map((w) => w.actual) }, { label: "Deserved", values: review.weeks.map((w) => w.deserved), className: "lc-b" }]} />
      <div class="table-scroll">
        <table class="squad-table">
          <thead><tr><th>GW</th><th class="num">Actual</th><th class="num">Deserved</th><th class="num">Luck</th><th>Captain</th><th>Best starter</th><th class="num">Lost</th></tr></thead>
          <tbody>${[...review.weeks].reverse().map((w) => html`<tr>
            <td>${w.event}</td><td class="num">${w.actual}</td><td class="num">${w.deserved}</td>
            <td class=${`num ${w.luck >= 0 ? "good" : "bad"}`}>${w.luck > 0 ? "+" : ""}${w.luck}</td>
            <td>${name(w.captain)} (${w.captain_points})</td><td>${w.best_captain === w.captain ? "Same" : `${name(w.best_captain)} (${w.best_captain_points})`}</td>
            <td class=${`num ${w.captain_lost ? "bad" : ""}`}>${w.captain_lost ? `−${w.captain_lost}` : "0"}</td></tr>`)}</tbody>
        </table>
      </div>
    </section>`;
}

export function HistoryPage({ data }) {
  const team = data.myTeam;
  if (!team) return html`<section class="empty"><h1>No team loaded</h1><p>Set your team ID in config.json and refresh.</p></section>`;
  const rows = team.history;
  const avg = new Map(data.gameweeks.map((g) => [g.id, g.average_entry_score]));
  const chip = new Map(team.chips_used.map((c) => [c.event, c.name]));
  const labels = rows.map((r) => String(r.event));
  const best = rows.reduce((a, b) => (b.points > a.points ? b : a), rows[0]);
  const bench = rows.reduce((s, r) => s + r.points_on_bench, 0);
  const hits = rows.reduce((s, r) => s + r.event_transfers_cost, 0);
  return html`
    <header class="page-head">
      <h1>My season</h1>
      <p class="page-sub">Best week: ${best.points} points in Gameweek ${best.event}. ${bench} points left on the bench, ${hits} spent on hits.</p>
    </header>
    <div class="overview-grid">
      <section class="panel"><header class="panel-head"><h2>Overall rank</h2><p class="legend">Higher on the chart is better</p></header>
        <${LineChart} labels=${labels} invert=${true} logScale=${true} format=${compact}
          series=${[{ label: "Overall rank", values: rows.map((r) => r.overall_rank) }]} /></section>
      <section class="panel"><header class="panel-head"><h2>Points per gameweek</h2>
        <p class="legend"><span class="legend-bar"></span>You<span class="legend-tick"></span>Average</p></header>
        <${LineChart} labels=${labels} format=${(v) => String(Math.round(v))}
          series=${[{ label: "You", values: rows.map((r) => r.points) }, { label: "Average", values: rows.map((r) => avg.get(r.event) ?? null), className: "lc-b" }]} /></section>
      <section class="panel"><header class="panel-head"><h2>Squad value</h2><p class="legend">Including the bank</p></header>
        <${LineChart} labels=${labels} format=${(v) => money(Math.round(v))} series=${[{ label: "Value", values: rows.map((r) => r.value) }]} /></section>
      <section class="panel"><header class="panel-head"><h2>Past seasons</h2></header>
        <table class="squad-table"><thead><tr><th>Season</th><th class="num">Points</th><th class="num">Rank</th><th class="num">Top</th></tr></thead>
          <tbody>${[...team.past_seasons].reverse().map((s) => html`<tr><td>${s.season_name}</td><td class="num">${int(s.total_points)}</td><td class="num">${int(s.rank)}</td><td class="num">${s.rank_percentage}%</td></tr>`)}</tbody></table></section>
    </div>
    ${team.review && team.review.weeks.length > 0 && html`<${Review} data=${data} review=${team.review} labels=${labels} />`}
    <div class="table-scroll table-panel">
      <table class="data-table">
        <thead><tr><th class="col-player">Gameweek</th><th class="num">Points</th><th class="num">Average</th><th class="num">GW rank</th><th class="num">Overall rank</th>
          <th class="num">Transfers</th><th class="num">Hits</th><th class="num">Bench pts</th><th class="num">Bank</th><th class="num">Value</th><th>Chip</th></tr></thead>
        <tbody>${[...rows].reverse().map((r) => html`
          <tr><th scope="row" class="col-player">GW${r.event}</th><td class="num"><b>${r.points}</b></td><td class="num">${avg.get(r.event) ?? "–"}</td>
            <td class="num">${int(r.rank)}</td><td class="num">${int(r.overall_rank)}</td><td class="num">${r.event_transfers}</td>
            <td class=${`num ${r.event_transfers_cost ? "bad" : ""}`}>${r.event_transfers_cost ? `−${r.event_transfers_cost}` : 0}</td>
            <td class="num">${r.points_on_bench}</td><td class="num">${money(r.bank)}</td><td class="num">${money(r.value)}</td>
            <td>${chip.has(r.event) ? CHIP_LABELS[chip.get(r.event)] || chip.get(r.event) : ""}</td></tr>`)}</tbody>
      </table>
    </div>`;
}
