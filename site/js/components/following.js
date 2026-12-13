// Managers you follow (config.json "follow"): their squad, captain, chip and hits this gameweek,
// and how much of their squad you share.
import { html, useState } from "../lib/preact.js";
import { int, money } from "../lib/format.js";
import { CHIP_LABELS } from "../lib/plan.js";

export function Following({ data }) {
  const f = data.following;
  const [open, setOpen] = useState(null);
  const mine = new Set((data.myTeam?.picks?.picks || []).map((p) => p.element));
  const name = (id) => data.playerById.get(id)?.web_name || id;
  if (!f || !f.managers.length) {
    return html`<section class="panel"><header class="panel-head"><h2>Managers you follow</h2></header>
      <p class="panel-note">To follow managers, open <code>config.json</code> and put their FPL team IDs in <code>"follow"</code> → <code>"ids"</code>
      (on GitHub: open the file, click the pencil, edit, then <b>Commit changes</b>). The top 5 overall are followed automatically.</p></section>`;
  }
  const ix = (k) => f.fields.indexOf(k);
  return html`
    <section class="panel">
      <header class="panel-head"><h2>Managers you follow, Gameweek ${f.event}</h2></header>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>Manager</th><th class="num">Overall rank</th><th class="num">GW pts</th><th>Captain</th><th>Chip</th><th class="num">Hits</th><th class="num">Shared with you</th><th></th></tr></thead>
        <tbody>${f.managers.map((m) => {
          const cap = m.picks.find((p) => p[ix("is_captain")]);
          const shared = m.picks.filter((p) => mine.has(p[ix("element")])).length;
          return html`<tr>
            <th scope="row"><b>${m.name}</b><br /><span class="muted">${m.player_name}</span></th>
            <td class="num">${m.overall_rank ? int(m.overall_rank) : "–"}</td>
            <td class="num">${m.event_points ?? "–"}</td>
            <td>${cap ? name(cap[ix("element")]) : "–"}</td>
            <td>${m.active_chip ? CHIP_LABELS[m.active_chip] || m.active_chip : ""}</td>
            <td class="num">${m.event_transfers_cost ? `−${m.event_transfers_cost}` : "0"}</td>
            <td class="num">${shared} of 15</td>
            <td><button class="btn btn-quiet" onClick=${() => setOpen(open === m.id ? null : m.id)}>${open === m.id ? "Hide squad" : "Squad"}</button></td>
          </tr>
          ${open === m.id && html`<tr><td colspan="8"><p class="panel-note">
            ${m.picks.map((p, k) => html`${k === 11 ? html` · <i>Bench:</i> ` : k ? ", " : ""}<span class=${mine.has(p[ix("element")]) ? "mine" : ""}>${name(p[ix("element")])}${p[ix("is_captain")] ? " (C)" : ""}</span>`)}
            · Value ${money(m.value)}, bank ${money(m.bank)}.</p></td></tr>`}`;
        })}</tbody>
      </table></div>
      <p class="panel-note">Players you also own are highlighted. Add or remove managers in <code>config.json</code> → <code>"follow"</code>.</p>
    </section>`;
}
