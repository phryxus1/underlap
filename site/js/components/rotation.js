// Rotation finder: pairs of clubs whose fixtures dovetail over the chosen gameweeks,
// so owning one cheap player from each (usually goalkeepers or defenders) and starting
// whichever has the better fixture beats owning either alone.
//
// Score of a pair = sum over gameweeks of the better of the two clubs' fixtures that week
// (doubles add both matches; a blank week counts 0). Measure follows the ticker's view:
// clean-sheet chance (Defence), expected goals (Attack) or 6 - FPL difficulty (FPL).
import { html, useMemo, useState } from "../lib/preact.js";
import { dec, money } from "../lib/format.js";

const POSITIONS = [[1, "Goalkeepers"], [2, "Defenders"], [3, "Midfielders"], [4, "Forwards"]];

export function RotationFinder({ data, cells, events, mode }) {
  const [anchor, setAnchor] = useState(0);          // 0 = any club
  const [pos, setPos] = useState(1);
  const [maxPrice, setMaxPrice] = useState(50);
  const score = (g) => (mode === "fpl" ? 6 - g.value : g.value);
  const weekValue = (team, e) => (cells.get(team).get(e) || []).reduce((s, g) => s + score(g), 0);

  // A regular starter at the chosen position under the price cap: expected to play most of the next match
  // (from the projections), or failing that, the one with the most minutes so far.
  const xmins = (p) => data.projections?.byId.get(p.id)?.xmins[0] ?? (p.minutes > 0 ? 60 : 0);
  const cheapest = (team) => data.players
    .filter((p) => p.team === team && p.element_type === pos && p.can_select && p.status !== "u" && p.now_cost <= maxPrice && xmins(p) >= 45)
    .sort((x, y) => xmins(y) - xmins(x) || y.minutes - x.minutes)[0];
  const pairs = useMemo(() => {
    const teams = data.teams.map((t) => t.id);
    const out = [];
    for (let i = 0; i < teams.length; i++) for (let j = i + 1; j < teams.length; j++) {
      const a = teams[i], b = teams[j];
      if (anchor && a !== anchor && b !== anchor) continue;
      if (!cheapest(a) || !cheapest(b)) continue;          // only pairs you could actually buy
      let total = 0, alone = 0;
      const picks = events.map((e) => {
        const va = weekValue(a, e), vb = weekValue(b, e);
        total += Math.max(va, vb);
        return va >= vb ? a : b;
      });
      alone = Math.max(events.reduce((s, e) => s + weekValue(a, e), 0), events.reduce((s, e) => s + weekValue(b, e), 0));
      out.push({ a, b, total, gain: total - alone, picks });
    }
    return out.sort((x, y) => y.total - x.total).slice(0, 10);
  }, [cells, events, anchor, mode, pos, maxPrice]);

  const short = (id) => data.teamById.get(id).short_name;
  const unit = mode === "defence" ? "clean sheets expected" : mode === "attack" ? "goals expected" : "fixture score";
  const fmt = (v) => (mode === "defence" ? dec(v, 2) : dec(v, 1));

  return html`
    <section class="panel">
      <header class="panel-head"><h2>Rotation finder</h2><p class="legend">GW${events[0]} to GW${events[events.length - 1]}</p></header>
      <p class="panel-note">Pairs of clubs whose fixtures alternate well: start whichever has the better match each week. Uses the view chosen above (${mode === "fpl" ? "FPL difficulty" : mode === "attack" ? "Attack" : "Defence"}).</p>
      <div class="toolbar">
        <label class="select"><span class="visually-hidden">Must include club</span>
          <select value=${anchor} onChange=${(e) => setAnchor(Number(e.target.value))}>
            <option value="0">Any two clubs</option>
            ${[...data.teams].sort((x, y) => x.name.localeCompare(y.name)).map((t) => html`<option value=${t.id}>Partner for ${t.name}</option>`)}
          </select></label>
        <label class="select"><span class="visually-hidden">Position</span>
          <select value=${pos} onChange=${(e) => setPos(Number(e.target.value))}>${POSITIONS.map(([id, n]) => html`<option value=${id}>${n}</option>`)}</select></label>
        <label class="select"><span class="visually-hidden">Maximum price</span>
          <select value=${maxPrice} onChange=${(e) => setMaxPrice(Number(e.target.value))}>
            ${[40, 45, 50, 55, 60, 70, 150].map((v) => html`<option value=${v}>${v === 150 ? "Any price" : `Up to ${money(v)}`}</option>`)}</select></label>
      </div>
      <div class="table-scroll">
        <table class="squad-table rotation-table">
          <thead><tr><th>Pair</th><th class="num">Together</th><th class="num">Gain</th>${events.map((e) => html`<th class="num">GW${e}</th>`)}<th>Players</th></tr></thead>
          <tbody>${pairs.map((p) => {
            const pa = cheapest(p.a), pb = cheapest(p.b);
            return html`<tr>
              <td><b>${short(p.a)} + ${short(p.b)}</b></td>
              <td class="num">${fmt(p.total)}</td>
              <td class="num good">+${fmt(p.gain)}</td>
              ${p.picks.map((t) => html`<td class="num"><span class="rot-pick">${short(t)}</span></td>`)}
              <td class="muted">${[pa, pb].map((pl) => (pl ? `${pl.web_name} ${money(pl.now_cost)}` : "nobody under the price")).join(" + ")}</td>
            </tr>`;
          })}</tbody>
        </table>
      </div>
      <p class="panel-note">Together = ${unit} across the range when you always start the better of the two. Gain = how much better that is than the stronger club alone. Players = a regular starter at that position under your price limit; pairs without one are left out.</p>
    </section>`;
}
