// "What if a match moves?": pick an upcoming match and the gameweek it might move to (or "no date yet"),
// to plan for blanks and doubles before FPL announces them. Moves are saved in plan.fixtureMoves and
// applied by makeContext (lib/plan.js movedXpts), so points, line-ups, the suggester and chip timing all see them.
import { html, useState } from "../lib/preact.js";
import { clonePlan } from "../lib/plan.js";

export function FixtureMoves({ data, ctx, plan, setPlan }) {
  const [team, setTeam] = useState("");
  const [fixture, setFixture] = useState("");
  const [to, setTo] = useState("");
  const moves = plan.fixtureMoves || [];
  const byId = new Map(data.fixtures.map((f) => [f.id, f]));
  const short = (id) => data.teamById.get(id)?.short_name || id;
  const label = (f) => `${short(f.team_h)} v ${short(f.team_a)}`;
  const gw = (ev) => (ev == null ? "no date" : `GW${ev}`);
  const upcoming = data.fixtures.filter((f) => !f.finished && (f.event == null || f.event >= ctx.events[0])
    && (!team || f.team_h === Number(team) || f.team_a === Number(team)));

  const add = () => {
    if (!fixture) return;
    const next = clonePlan(plan);
    next.fixtureMoves = (next.fixtureMoves || []).filter((m) => m.fixture !== Number(fixture));
    next.fixtureMoves.push({ fixture: Number(fixture), to: to === "" ? null : Number(to) });
    setPlan(next); setFixture(""); setTo("");
  };
  const remove = (id) => {
    const next = clonePlan(plan);
    next.fixtureMoves = (next.fixtureMoves || []).filter((m) => m.fixture !== id);
    setPlan(next);
  };

  return html`
    <section class="panel">
      <header class="panel-head"><h2>What if a match moves?</h2></header>
      <p class="panel-note">Cup ties and TV picks move matches. Move one here to see the blank and double it makes in your plan. Each player's points for that match move with it (rough: minutes in a double aren't cut).</p>
      <div class="solver-fields">
        <label class="field field-block"><span>Club</span>
          <select value=${team} onChange=${(e) => { setTeam(e.target.value); setFixture(""); }}>
            <option value="">All clubs</option>
            ${[...data.teams].sort((a, b) => a.name.localeCompare(b.name)).map((t) => html`<option value=${t.id}>${t.name}</option>`)}
          </select></label>
        <label class="field field-block"><span>Match</span>
          <select value=${fixture} onChange=${(e) => setFixture(e.target.value)}>
            <option value="">Choose a match</option>
            ${upcoming.map((f) => html`<option value=${f.id}>${gw(f.event)}: ${label(f)}</option>`)}
          </select></label>
        <label class="field field-block"><span>Move to</span>
          <select value=${to} onChange=${(e) => setTo(e.target.value)}>
            <option value="">No date yet (blank)</option>
            ${ctx.events.map((ev) => html`<option value=${ev}>GW${ev}</option>`)}
          </select></label>
      </div>
      <button class="btn" onClick=${add} disabled=${!fixture}>Move it</button>
      ${moves.length > 0 && html`
        <ul class="transfer-list">
          ${moves.map((m) => { const f = byId.get(m.fixture); return f && html`
            <li>${label(f)}: ${gw(f.event)} → <b>${gw(m.to)}</b>
              <button class="btn btn-quiet" onClick=${() => remove(m.fixture)}>Undo</button></li>`; })}
        </ul>`}
    </section>`;
}
