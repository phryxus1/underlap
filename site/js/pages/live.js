// Gameweek: bonus points (from BPS) and defensive contributions per match, as of the last refresh.
import { html, useState } from "../lib/preact.js";
import { dateTime } from "../lib/format.js";
import { provisionalBonus } from "../lib/bonus.js";

export function LivePage({ data }) {
  const live = data.live;
  const [view, setView] = useState("bonus");
  if (!live) return html`<section class="empty"><h1>No gameweek data yet</h1><p>This fills in once a gameweek has started and you refresh.</p></section>`;
  const event = live.event;
  const mine = new Set((data.myTeam?.picks?.picks || []).map((p) => p.element));
  const fixtures = data.fixtures.filter((f) => f.event === event && f.started).sort((a, b) => String(a.kickoff_time).localeCompare(String(b.kickoff_time)));
  const rows = [...live.byId.values()];
  const byFixture = new Map(fixtures.map((f) => [f.id, rows.filter((r) => (r.fixtures || []).includes(f.id) && r.minutes > 0)]));
  const threshold = (p) => (data.rules.defensive_contribution_threshold || {})[data.positionById.get(p.element_type)?.short];
  const name = (id) => data.playerById.get(id)?.web_name || id;
  const gw = data.gameweeks.find((g) => g.id === event);
  const confirmed = gw && gw.data_checked;
  return html`
    <header class="page-head">
      <h1>Gameweek ${event}</h1>
      <p class="page-sub">${confirmed ? "Final figures." : `As of the last refresh, ${dateTime(data.meta.data_fetched_at)}. Bonus is provisional until FPL confirms it.`} Your players are highlighted.</p>
    </header>
    <div class="segmented" role="group" aria-label="View">
      <button class=${view === "bonus" ? "is-on" : ""} aria-pressed=${view === "bonus"} onClick=${() => setView("bonus")}>Bonus points</button>
      <button class=${view === "dc" ? "is-on" : ""} aria-pressed=${view === "dc"} onClick=${() => setView("dc")}>Defensive contributions</button>
    </div>
    <div class="match-grid">
      ${fixtures.map((f) => {
        const players = byFixture.get(f.id) || [];
        const bonus = provisionalBonus(players);
        const list = view === "bonus"
          ? [...players].sort((a, b) => b.bps - a.bps).slice(0, 6)
          : players.filter((p) => threshold(data.playerById.get(p.id)) && p.defensive_contribution > 0)
              .sort((a, b) => b.defensive_contribution / threshold(data.playerById.get(b.id)) - a.defensive_contribution / threshold(data.playerById.get(a.id))).slice(0, 6);
        return html`
          <section class="panel match">
            <header class="match-head">
              <b>${data.teamById.get(f.team_h).short_name}</b>
              <span class="match-score">${f.team_h_score ?? "–"} : ${f.team_a_score ?? "–"}</span>
              <b>${data.teamById.get(f.team_a).short_name}</b>
              ${!f.finished && html`<span class="muted">${f.minutes}′</span>`}
            </header>
            <table class="squad-table"><tbody>
              ${list.map((p) => {
                const pl = data.playerById.get(p.id);
                const th = threshold(pl);
                return html`<tr class=${mine.has(p.id) ? "is-mine" : ""}>
                  <td>${name(p.id)}</td>
                  ${view === "bonus"
                    ? html`<td class="num muted">${p.bps} BPS</td><td class="num"><b>${confirmed ? p.bonus || "" : bonus.get(p.id) || ""}</b></td>`
                    : html`<td class="num muted">${p.defensive_contribution} / ${th}</td><td class="num">${p.defensive_contribution >= th ? html`<b class="good">+${data.rules.scoring.defensive_contribution?.[data.positionById.get(pl.element_type).short] ?? 2}</b>` : ""}</td>`}
                </tr>`;
              })}
              ${list.length === 0 && html`<tr><td class="muted">Nothing yet.</td></tr>`}
            </tbody></table>
          </section>`;
      })}
    </div>`;
}
