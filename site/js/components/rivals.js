// League extras built from rivals.json: who owns and captains what in the league, and a head-to-head squad comparison.
import { html, useState } from "../lib/preact.js";

/** Squad of an entry as [{element, multiplier, is_captain}], using rivals.json or, for the user, my_team.json. */
function squadOf(data, entry) {
  const r = data.rivals?.entries?.[String(entry)];
  if (r) return r.picks.map(([element, multiplier, is_captain]) => ({ element, multiplier, is_captain }));
  if (entry === data.meta.team_id && data.myTeam?.picks?.event === data.rivals?.event) return data.myTeam.picks.picks;
  return null;
}

export function LeagueOwnership({ data }) {
  const lg = data.league;
  const me = data.meta.team_id;
  const squads = lg.standings.map((r) => ({ row: r, squad: squadOf(data, r.entry) })).filter((x) => x.squad);
  const [rival, setRival] = useState(lg.standings.find((r) => r.entry !== me)?.entry);
  if (squads.length < 2) return null;
  const n = squads.length;
  const owned = new Map(), captained = new Map(), eo = new Map();
  for (const { squad } of squads) for (const p of squad) {
    owned.set(p.element, (owned.get(p.element) || 0) + 1);
    if (p.is_captain) captained.set(p.element, (captained.get(p.element) || 0) + 1);
    eo.set(p.element, (eo.get(p.element) || 0) + p.multiplier);
  }
  const name = (id) => data.playerById.get(id)?.web_name || id;
  const top = [...owned.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const caps = [...captained.entries()].sort((a, b) => b[1] - a[1]);
  const mine = squadOf(data, me) || [];
  const mineStarting = mine.filter((p) => p.multiplier > 0);
  const differentials = mineStarting.map((p) => ({ id: p.element, eo: (eo.get(p.element) || 0) / n })).filter((p) => p.eo < 0.35).sort((a, b) => a.eo - b.eo);
  const threats = [...eo.entries()].filter(([id]) => !mine.some((p) => p.element === id)).map(([id, v]) => ({ id, eo: v / n })).sort((a, b) => b.eo - a.eo).slice(0, 6);
  const theirs = squadOf(data, rival) || [];
  const ids = (sq) => new Set(sq.map((p) => p.element));
  const both = mine.filter((p) => ids(theirs).has(p.element));
  const onlyMe = mine.filter((p) => !ids(theirs).has(p.element));
  const onlyThem = theirs.filter((p) => !ids(mine).has(p.element));
  const cap = (sq) => name(sq.find((p) => p.is_captain)?.element);
  const pct = (v) => `${Math.round(v * 100)}%`;
  return html`
    <div class="overview-grid">
      <section class="panel">
        <header class="panel-head"><h2>League ownership, GW${data.rivals.event}</h2><p class="legend">${n} squads</p></header>
        <table class="squad-table"><thead><tr><th>Player</th><th class="num">Owned</th><th class="num">Captained</th><th class="num">Effective</th></tr></thead>
          <tbody>${top.map(([id, c]) => html`<tr class=${mine.some((p) => p.element === id) ? "is-mine" : ""}><td>${name(id)}</td><td class="num">${pct(c / n)}</td>
            <td class="num">${pct((captained.get(id) || 0) / n)}</td><td class="num">${pct((eo.get(id) || 0) / n)}</td></tr>`)}</tbody></table>
        <p class="panel-note"><b>Captains:</b> ${caps.map(([id, c]) => `${name(id)} ${c}`).join(", ")}.
          Effective ownership counts a captain twice, so over 100% means the league gains on you when he scores and you don't own him.</p>
      </section>
      <section class="panel">
        <header class="panel-head"><h2>Your edges</h2></header>
        <p class="panel-note"><b>Your differentials</b> (starters few rivals own): ${differentials.length ? differentials.map((p) => `${name(p.id)} ${pct(p.eo)}`).join(", ") : "none"}.</p>
        <p class="panel-note"><b>Biggest threats</b> (owned by rivals, not you): ${threats.map((p) => `${name(p.id)} ${pct(p.eo)}`).join(", ")}.</p>
        <label class="select"><span class="field-label">Compare with</span>
          <select value=${rival} onChange=${(e) => setRival(Number(e.target.value))}>
            ${lg.standings.filter((r) => r.entry !== me && squadOf(data, r.entry)).map((r) => html`<option value=${r.entry}>${r.rank}. ${r.entry_name}</option>`)}
          </select></label>
        <p class="panel-note"><b>Both own:</b> ${both.map((p) => name(p.element)).join(", ") || "nobody"}.</p>
        <p class="panel-note"><b>Only you:</b> ${onlyMe.map((p) => name(p.element)).join(", ") || "nobody"}.</p>
        <p class="panel-note"><b>Only them:</b> ${onlyThem.map((p) => name(p.element)).join(", ") || "nobody"}.</p>
        <p class="panel-note"><b>Captains:</b> you ${cap(mine)}, them ${cap(theirs)}.</p>
      </section>
    </div>`;
}
