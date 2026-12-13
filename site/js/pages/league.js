// Mini-league table. Rival squads and differentials need extra downloads (planned; see HANDOFF).
import { html } from "../lib/preact.js";
import { int } from "../lib/format.js";
import { LeagueOwnership } from "../components/rivals.js";
import { LeagueAwards } from "../components/awards.js";

export function LeaguePage({ data }) {
  const lg = data.league;
  if (!lg) return html`<section class="empty"><h1>No mini-league loaded</h1><p>Set league_id in config.json and refresh.</p></section>`;
  const me = data.meta.team_id;
  const leader = lg.standings[0]?.total ?? 0;
  const mine = lg.standings.find((r) => r.entry === me);
  const gwBest = Math.max(...lg.standings.map((r) => r.event_total));
  return html`
    <header class="page-head">
      <h1>${lg.name}</h1>
      <p class="page-sub">${mine ? `You're ${mine.rank} of ${lg.standings.length}, ${int(leader - mine.total)} points behind the leader.` : `${lg.standings.length} teams.`}${lg.has_more ? " Only the top of the league was downloaded." : ""}</p>
    </header>
    <div class="table-scroll table-panel">
      <table class="data-table">
        <thead><tr><th class="num">Rank</th><th class="num">Move</th><th class="league-team">Team</th><th class="num">GW points</th><th class="num">Total</th><th class="num">Behind leader</th></tr></thead>
        <tbody>${lg.standings.map((r) => {
          const move = r.last_rank ? r.last_rank - r.rank : 0;
          return html`<tr class=${r.entry === me ? "is-me" : ""}>
            <td class="num"><b>${r.rank}</b></td>
            <td class=${`num ${move > 0 ? "good" : move < 0 ? "bad" : "muted"}`}>${move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : "–"}</td>
            <th scope="row" class="league-team"><span class="player-text"><span class="player-name">${r.entry_name}</span><span class="player-meta">${r.player_name}</span></span></th>
            <td class=${`num ${r.event_total === gwBest ? "good" : ""}`}>${r.event_total}</td>
            <td class="num"><b>${int(r.total)}</b></td>
            <td class="num">${r.total === leader ? "–" : int(leader - r.total)}</td>
          </tr>`;
        })}</tbody>
      </table>
    </div>
    <${LeagueAwards} data=${data} />
    ${data.rivals ? html`<${LeagueOwnership} data=${data} />`
      : html`<p class="model-note">Refresh the data to download your rivals' squads for ownership, captains and differentials.</p>`}`;
}
