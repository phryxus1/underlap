// "Suggest transfers": options form, runs the HiGHS solver, shows up to three paths to apply.
// The solve runs in a Web Worker (lib/solver/background.js), so the page stays usable while it works.
import { html, useState } from "../lib/preact.js";
import { dec } from "../lib/format.js";
import { CHIP_LABELS } from "../lib/plan.js";
import { solveInBackground } from "../lib/solver/background.js";
import { chipTimingSolve, timingCandidates } from "../lib/solver/timing.js";

export function SolverPanel({ data, ctx, plan, fromEvent, onApply, settings, setSettings }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const maxH = Math.min(data.meta.planner.horizon_max, ctx.events.length - ctx.events.indexOf(fromEvent));
  const s = { ...settings, horizon: Math.min(settings.horizon, maxH) };
  const set = (key) => (e) => setSettings({ ...settings, [key]: Number(e.target.value) });
  const name = (id) => data.playerById.get(id)?.web_name || id;

  const run = async () => {
    setBusy(true); setError(""); setResult(null);
    try {
      const out = await solveInBackground(plan, data, ctx, {
        ...s, fromEvent, locked: plan.solver?.locked || [], banned: plan.solver?.banned || [], timeLimit: 40,
      });
      setResult(out);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const field = (label, key, attrs, hint) => html`
    <label class="field field-block" title=${hint}><span>${label}</span><input type="number" value=${s[key]} onChange=${set(key)} ...${attrs} /></label>`;
  const chipsAhead = Object.entries(plan.weeks).filter(([ev, w]) => w.chip && Number(ev) >= fromEvent);
  return html`
    <section class="panel solver">
      <header class="panel-head"><h2>Suggest transfers</h2></header>
      <p class="panel-note">Points shown are for the gameweeks solved. Finds the transfers, captains and line-ups that score the most from Gameweek ${fromEvent}, using the chips you have set${chipsAhead.length ? ` (${chipsAhead.map(([ev, w]) => `${CHIP_LABELS[w.chip]} GW${ev}`).join(", ")})` : ""}. Your changes before Gameweek ${fromEvent} are kept.</p>
      <div class="solver-fields">
        ${field("Gameweeks ahead", "horizon", { min: 1, max: maxH, step: 1 }, "How many gameweeks to plan")}
        ${field("Most hits", "maxHits", { min: 0, max: 10, step: 1 }, "Most paid transfers allowed over the whole plan")}
        ${field("Saved transfer value", "ftValue", { min: 0, max: 4, step: 0.5 }, "Points a transfer must gain to be worth using rather than saving")}
        ${field("Later weeks count", "decay", { min: 0.5, max: 1, step: 0.05 }, "1 = every week counts the same; 0.85 = each week ahead counts 15% less")}
        <label class="field field-block"><span>Paths to show</span>
          <select value=${s.alternatives} onChange=${set("alternatives")}><option value="0">Best only</option><option value="1">Best + 1</option><option value="2">Best + 2</option></select></label>
      </div>
      ${(plan.solver?.locked?.length || plan.solver?.banned?.length) ? html`
        <p class="panel-note">${plan.solver.locked?.length ? `Keeping ${plan.solver.locked.map(name).join(", ")}. ` : ""}${plan.solver.banned?.length ? `Never buying ${plan.solver.banned.map(name).join(", ")}.` : ""}</p>` : null}
      <button class="btn btn-primary" onClick=${run} disabled=${busy} aria-busy=${busy}>${busy ? "Working… (you can keep using the page)" : "Suggest transfers"}</button>
      ${busy && html`<div class="solver-working" role="status" aria-label="Solving">
        <div class="timing-bar is-indeterminate"><i></i></div>
        <div class="solver-dots" aria-hidden="true">${Array.from({ length: Math.min(12, s.horizon) }, (_, k) => html`<span style=${`--k:${k}`}>GW${fromEvent + k}</span>`)}</div>
      </div>`}
      ${error && html`<p class="bad">${error}</p>`}
      ${result && html`
        <p class="panel-note">Solved in ${result.seconds.toFixed(1)} s.</p>
        <ol class="paths">
          ${result.paths.map((p, k) => html`
            <li class="path">
              <div class="path-head"><b>${k === 0 ? "Best plan" : `Alternative ${k}`}</b><span>${dec(p.horizonTotal, 1)} pts${p.hits ? `, ${p.hits} hit${p.hits > 1 ? "s" : ""}` : ""}</span></div>
              <ul class="path-weeks">
                ${Object.entries(p.weeks).map(([ev, w]) => html`<li><b>GW${ev}</b> ${w.chip ? `${CHIP_LABELS[w.chip]}. ` : ""}${w.transfers.length
                  ? w.transfers.map((t) => `${name(t.out)} → ${name(t.in)}`).join(", ") : "No transfers"}. Captain ${name(p.captains[ev])}.</li>`)}
              </ul>
              ${p.problems.length ? html`<p class="bad">${p.problems.join(" ")}</p>` : html`<button class="btn" onClick=${() => onApply(p.weeks)}>Use this plan</button>`}
            </li>`)}
        </ol>`}
    </section>`;
}

/** "Rate my team": the squad's projected points if kept, against the best squad the same money could buy (one wildcard solve). */
export function RateTeam({ data, ctx, plan, fromEvent }) {
  const [busy, setBusy] = useState(false);
  const [rating, setRating] = useState(null);
  const [error, setError] = useState("");
  const horizon = Math.min(5, ctx.events.length - ctx.events.indexOf(fromEvent));
  const name = (id) => data.playerById.get(id)?.web_name || id;
  const run = async () => {
    setBusy(true); setError("");
    try {
      const keep = { ...plan, weeks: Object.fromEntries(Object.entries(plan.weeks).filter(([ev]) => Number(ev) < fromEvent)) };
      const wc = { ...keep, weeks: { ...keep.weeks, [fromEvent]: { chip: "wildcard" } } };
      const base = await solveInBackground({ ...keep }, data, ctx, { fromEvent, horizon, decay: 1, ftValue: 0, maxHits: 0, alternatives: 0, timeLimit: 40 });
      const best = await solveInBackground(wc, data, ctx, { fromEvent, horizon, decay: 1, ftValue: 0, maxHits: 0, alternatives: 0, timeLimit: 40 });
      // "as it is": no transfers at all
      const startIdx = ctx.events.indexOf(fromEvent);
      const { evaluate, stateBefore } = await import("../lib/plan.js");
      const idle = evaluate(keep, ctx).weeks.filter((w) => w.event >= fromEvent).slice(0, horizon).reduce((s, w) => s + w.points, 0);
      const ceiling = Math.max(best.paths[0].horizonTotal, base.paths[0].horizonTotal, idle);
      const squad = stateBefore(plan, ctx, fromEvent).squad;
      const per = squad.map((id) => { let t = 0; for (let i = startIdx; i < startIdx + horizon; i++) t += ctx.xpts(id, i); return { id, t }; });
      const flagged = squad.filter((id) => { const p = data.playerById.get(id); return p.status !== "a"; });
      const bestWeek = evaluate({ ...wc, weeks: { ...wc.weeks, ...best.paths[0].weeks } }, ctx).weeks.find((w) => w.event === fromEvent);
      const bestSquad = new Set(bestWeek ? bestWeek.squad : []);
      setRating({ score: Math.round((100 * idle) / ceiling), idle, ceiling, horizon,
        weak: per.filter((p) => !bestSquad.has(p.id)).sort((a, b) => a.t - b.t).slice(0, 4), flagged });
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  return html`
    <section class="panel">
      <header class="panel-head"><h2>Rate my team</h2></header>
      ${!rating && html`<p class="panel-note">Compares your squad, unchanged, with the best squad the same money could buy, over the next ${horizon} gameweeks.</p>`}
      ${rating && html`
        <p class="rating"><b>${rating.score}</b><span>/100</span></p>
        <p class="panel-note">Kept as it is, your squad projects ${dec(rating.idle, 1)} points over Gameweeks ${fromEvent} to ${fromEvent + rating.horizon - 1}. The best squad for the same money projects ${dec(rating.ceiling, 1)}.</p>
        <p class="panel-note"><b>Weakest picks:</b> ${rating.weak.map((p) => `${name(p.id)} (${dec(p.t, 1)})`).join(", ")}.
          ${rating.flagged.length ? html` <b>Flagged:</b> ${rating.flagged.map(name).join(", ")}.` : ""}</p>`}
      ${error && html`<p class="bad">${error}</p>`}
      <button class="btn" onClick=${run} disabled=${busy}>${busy ? "Working…" : rating ? "Rate again" : "Rate my team"}</button>
    </section>`;
}

/**
 * Wildcard / Free Hit timing: solves once per candidate gameweek (lib/solver/timing.js) and ranks the weeks
 * by points gained over the same stretch of gameweeks. "Use" puts that week's solved plan in place from fromEvent.
 */
export function TransferChipTiming({ data, ctx, plan, fromEvent, settings, onApply }) {
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const groups = ["wildcard", "freehit"].flatMap((chip) =>
    timingCandidates(plan, ctx, data.myTeam?.chips_remaining, chip, fromEvent).map((g) => ({ chip, ...g })));
  if (!groups.length) return null;
  const name = (id) => data.playerById.get(id)?.web_name || id;
  const keyOf = (g) => `${g.chip}-${g.window.start_event}`;

  const run = async (g) => {
    setBusy(keyOf(g)); setError(""); setResult(null);
    try {
      const solve = (p, options) => solveInBackground(p, data, ctx, { ...options, locked: plan.solver?.locked || [], banned: plan.solver?.banned || [] });
      const out = await chipTimingSolve({ plan, ctx, chip: g.chip, window: g.window, events: g.events, fromEvent, solve,
        settings: { maxHits: settings.maxHits, ftValue: settings.ftValue, timeLimit: 30 },
        progress: (done, total, label) => setProgress({ done, total, label }) });
      setResult(out);
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(""); setProgress(null);
    }
  };

  return html`
    <section class="panel">
      <header class="panel-head"><h2>Wildcard and Free Hit timing</h2></header>
      <p class="panel-note">Solves your plan once without the chip and once with it in each week, then compares the projected points over the same gameweeks. About 5 seconds per week.</p>
      <div class="toolbar">
        ${groups.map((g) => html`
          <button class="btn" disabled=${!!busy} aria-busy=${busy === keyOf(g)} onClick=${() => run(g)}>
            ${CHIP_LABELS[g.chip]}: GW${g.events[0]}${g.events.length > 1 ? `–${g.events.at(-1)}` : ""}</button>`)}
      </div>
      ${progress && html`
        <div class="timing-progress" role="status">
          <div class="timing-bar"><i style=${`width:${Math.round((100 * progress.done) / progress.total)}%`}></i></div>
          <span>${progress.label} (${progress.done + 1 > progress.total ? progress.total : progress.done + 1} of ${progress.total})</span>
        </div>`}
      ${error && html`<p class="bad">${error}</p>`}
      ${result && html`
        <p class="panel-note">${CHIP_LABELS[result.chip]}, scored over Gameweeks ${result.fromEvent} to ${result.toEvent}. Without it: ${dec(result.baseline, 1)} pts.</p>
        <ol class="paths">
          ${result.options.map((o, k) => html`
            <li class="path">
              <div class="path-head"><b>GW${o.event}${k === 0 ? " (best)" : ""}</b><span class=${o.gain >= 0 ? "good" : "bad"}>${o.gain >= 0 ? "+" : ""}${dec(o.gain, 1)} pts</span></div>
              ${k === 0 && html`<ul class="path-weeks">${Object.entries(o.weeks).filter(([ev]) => Number(ev) <= o.event).map(([ev, w]) => html`<li><b>GW${ev}</b> ${w.chip ? `${CHIP_LABELS[w.chip]}: ` : ""}${w.transfers.length ? w.transfers.map((t) => `${name(t.out)} → ${name(t.in)}`).join(", ") : "No transfers"}</li>`)}</ul>`}
              <button class="btn" onClick=${() => onApply(o.weeks)}>Use ${CHIP_LABELS[result.chip]} in GW${o.event}</button>
            </li>`)}
        </ol>
        <p class="panel-note">Gains assume the solver's own transfers either way. A chip has a value beyond these weeks too, so a small gain can mean "save it".</p>`}
    </section>`;
}
