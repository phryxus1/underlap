// Side-by-side comparison of saved plans (and the one open now): points per gameweek, chips, transfers,
// and a list of every planned move. Each plan is evaluated with its own overrides and fixture moves.
import { html, useMemo, useState } from "../lib/preact.js";
import { dec } from "../lib/format.js";
import { CHIP_LABELS, evaluate, makeContext } from "../lib/plan.js";
import { listPlans } from "../lib/plans-store.js";

const MAX_PLANS = 3;
const WEEKS_SHOWN = 10;

export function PlanCompare({ data, plan }) {
  const saved = listPlans();
  const names = Object.keys(saved).sort();
  const [picked, setPicked] = useState([]);
  const plans = [{ ...plan, name: `${plan.name} (open now)` }, ...picked.filter((n) => saved[n] && n !== plan.name).map((n) => saved[n])];
  const results = useMemo(() => plans.map((p) => evaluate(p, makeContext(data, p.overrides || {}, p.fixtureMoves || []))),
    [data, plan, picked.join("|")]);
  const name = (id) => data.playerById.get(id)?.web_name || id;
  const toggle = (n) => setPicked(picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n].slice(-(MAX_PLANS - 1)));
  const events = results[0].weeks.slice(0, WEEKS_SHOWN).map((w) => w.event);
  const best = (ev) => Math.max(...results.map((r) => r.weeks.find((w) => w.event === ev)?.points ?? -Infinity));
  const sumTo = (r, last) => r.weeks.filter((w) => w.event <= last).reduce((s, w) => s + w.points, 0);
  const mark = (w) => [w.chip ? CHIP_LABELS[w.chip] : "", w.transfersMade ? `${w.transfersMade}T` : "", w.hits ? `−${w.hitCost}` : ""].filter(Boolean).join(" ");

  return html`
    <section class="panel">
      <header class="panel-head"><h2>Compare plans</h2></header>
      ${names.length === 0 ? html`<p class="panel-note">Save a plan or two (Save as) to compare them here.</p>` : html`
        <div class="toolbar">${names.filter((n) => n !== plan.name).map((n) => html`
          <label class="check"><input type="checkbox" checked=${picked.includes(n)} onChange=${() => toggle(n)} /><span>${n}</span></label>`)}</div>`}
      <div class="table-scroll">
        <table class="data-table compare-table">
          <thead><tr><th>GW</th>${plans.map((p) => html`<th class="num">${p.name}</th>`)}</tr></thead>
          <tbody>
            ${events.map((ev) => html`<tr><th scope="row">GW${ev}</th>${results.map((r) => {
              const w = r.weeks.find((x) => x.event === ev);
              return html`<td class=${`num ${w && w.points === best(ev) && results.length > 1 ? "good" : ""}`}>${w ? dec(w.points, 1) : "–"}<small class="muted"> ${w ? mark(w) : ""}</small></td>`;
            })}</tr>`)}
            <tr class="compare-total"><th scope="row">GW${events[0]}–${events.at(-1)}</th>${results.map((r) => html`<td class="num"><b>${dec(sumTo(r, events.at(-1)), 1)}</b></td>`)}</tr>
            <tr class="compare-total"><th scope="row">To GW${results[0].weeks.at(-1)?.event}</th>${results.map((r) => html`<td class="num">${dec(r.total, 1)}</td>`)}</tr>
          </tbody>
        </table>
      </div>
      ${plans.map((p, k) => html`
        <details class="compare-moves"><summary>${p.name}: every planned move</summary>
          <ul class="path-weeks">${results[k].weeks.filter((w) => w.transfersMade || w.chip).map((w) => html`
            <li><b>GW${w.event}</b> ${w.chip ? `${CHIP_LABELS[w.chip]}. ` : ""}${w.transfers.map((t) => `${name(t.out)} → ${name(t.in)}`).join(", ")}</li>`)}
            ${!results[k].weeks.some((w) => w.transfersMade || w.chip) && html`<li>No transfers or chips planned.</li>`}</ul>
        </details>`)}
    </section>`;
}
