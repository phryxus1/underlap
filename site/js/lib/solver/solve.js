// Runs the solver for a plan: builds the model, calls HiGHS, checks the answer with the
// planner engine, and returns new plan weeks. Used by the page (inside worker.js) and by tests.
import { buildModel, readSolution } from "./model.js";
import { evaluate, stateBefore } from "../plan.js";

/**
 * options: {fromEvent, horizon, decay, ftValue, maxHits, locked, banned, alternatives (0-2), timeLimit (s)}
 * Chips already chosen in the plan's weeks are respected. Returns
 *   {paths: [{weeks, total, hits, firstWeek: [{out,in}], problems}], seconds}
 */
export async function solvePlan(highs, plan, data, ctx, options) {
  const t0 = Date.now();
  const startIndex = ctx.events.indexOf(options.fromEvent);
  const state = stateBefore(plan, ctx, options.fromEvent);
  const start = { squad: state.squad, bank: state.bank, freeTransfers: state.freeTransfers,
                  sell: Object.fromEntries(Object.entries(state.prices || {}).map(([id, p]) => [id, p.sell])) };
  const horizon = Math.min(options.horizon, ctx.events.length - startIndex);
  const chips = {};
  for (let t = 0; t < horizon; t++) {
    const w = plan.weeks[ctx.events[startIndex + t]];
    if (w && w.chip) chips[t] = w.chip;
  }
  const paths = [];
  const forbid = [];
  for (let k = 0; k <= (options.alternatives || 0); k++) {
    const model = buildModel(data, ctx, start, startIndex, { ...options, horizon, chips, forbid });
    const result = highs.solve(model.lp, { time_limit: options.timeLimit ?? 30, mip_rel_gap: 0.005, presolve: "on" });
    if (!["Optimal", "Time limit reached"].includes(result.Status) || !result.Columns) {
      if (k === 0) throw new Error(`The solver couldn't find a legal plan (${result.Status}). Try fewer locked players or allow more hits.`);
      break;
    }
    const weeks = readSolution(result, data, ctx, model, start, chips);
    const merged = { ...plan, weeks: { ...Object.fromEntries(Object.entries(plan.weeks).filter(([ev]) => Number(ev) < options.fromEvent)), ...weeks } };
    const check = evaluate(merged, ctx);
    const firstWeek = weeks[options.fromEvent]?.transfers || [];
    const ahead = check.weeks.filter((w) => w.event >= options.fromEvent);
    const inHorizon = ahead.slice(0, horizon);
    paths.push({ weeks,
                 total: ahead.reduce((s, w) => s + w.points, 0),               // to the end of the projections
                 horizonTotal: inHorizon.reduce((s, w) => s + w.points, 0),    // over the gameweeks solved
                 hits: inHorizon.reduce((s, w) => s + w.hits, 0),
                 captains: Object.fromEntries(inHorizon.map((w) => [w.event, w.captain])),
                 firstWeek, problems: check.problems, status: result.Status });
    forbid.push(firstWeek.map((t) => t.in));
  }
  return { paths, seconds: (Date.now() - t0) / 1000 };
}
