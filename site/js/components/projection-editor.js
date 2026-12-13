// Edit a player's projected points (per gameweek) or expected minutes. Saved in the plan's `overrides`
// (format at the top of lib/plan.js), so the planner, the transfer suggester and chip timing all use them.
import { html, useState } from "../lib/preact.js";
import { dec } from "../lib/format.js";
import { clonePlan, modelXpts, xptsForMinutes } from "../lib/plan.js";

const WEEKS_SHOWN = 6;

export function ProjectionEditor({ data, ctx, plan, setPlan, playerId, fromIndex }) {
  const [mins, setMins] = useState("");
  const own = (plan.overrides || {})[playerId] || {};
  const ownXpts = own.xpts && !Array.isArray(own.xpts) ? own.xpts : {};
  const events = ctx.events.slice(fromIndex, fromIndex + WEEKS_SHOWN);
  const modelMins = data.projections?.byId.get(playerId)?.xmins?.[fromIndex];

  const update = (fn) => {
    const next = clonePlan(plan);
    next.overrides = next.overrides || {};
    const o = { xpts: {}, ...(next.overrides[playerId] || {}) };
    if (Array.isArray(o.xpts)) o.xpts = {};
    fn(o);
    const empty = !Object.values(o.xpts).some((v) => v != null && v !== "");
    if (empty) delete next.overrides[playerId]; else next.overrides[playerId] = o;
    setPlan(next);
  };
  const setWeek = (ev, value) => update((o) => {
    if (value === "") delete o.xpts[ev]; else o.xpts[ev] = Math.max(0, Number(value));
  });
  const applyMins = () => {
    const m = Number(mins);
    if (!(m >= 0 && m <= 90)) return;
    update((o) => { o.xpts = { ...o.xpts, ...xptsForMinutes(data, playerId, m, fromIndex) }; o.mins = m; });
  };
  const reset = () => update((o) => { o.xpts = {}; o.mins = null; });
  const edited = Object.keys(ownXpts).length > 0;

  return html`
    <details class="proj-edit" open=${edited}>
      <summary>My own numbers${edited ? " (edited)" : ""}</summary>
      <p class="panel-note">Type your own projected points for a week, or set the minutes you expect a game. Blank = Underlap's number. Used by the planner and the transfer suggester.</p>
      <div class="proj-edit-weeks">
        ${events.map((ev, k) => html`
          <label class="field field-block"><span>GW${ev}</span>
            <input type="number" step="0.1" min="0" inputmode="decimal" placeholder=${dec(modelXpts(data, playerId, fromIndex + k), 1)}
                   value=${ownXpts[ev] ?? ""} onChange=${(e) => setWeek(ev, e.target.value)} /></label>`)}
      </div>
      <div class="action-row">
        <label class="field"><span>Minutes a game</span>
          <input type="number" min="0" max="90" step="5" placeholder=${modelMins != null ? String(Math.round(modelMins)) : ""} value=${mins}
                 onInput=${(e) => setMins(e.target.value)} /></label>
        <button class="btn" onClick=${applyMins} disabled=${mins === ""}>Apply to every week</button>
        ${edited && html`<button class="btn btn-quiet" onClick=${reset}>Back to Underlap's numbers</button>`}
      </div>
    </details>`;
}
