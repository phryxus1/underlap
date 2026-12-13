// Wildcard / Free Hit timing: solve once per candidate gameweek and compare.
//
// For a chip, the candidates are the gameweeks from `fromEvent` where the plan could still play it,
// grouped by chip window (first set to GW19, second set from GW20). For one window at a time:
//   1. solve the plan WITHOUT that chip (baseline),
//   2. solve it once with the chip in each candidate week,
//   3. score every answer with the planner engine over the same fixed gameweeks
//      (fromEvent to the last candidate + TAIL_WEEKS, capped at MAX_WEEKS), so a late Wildcard's
//      new squad still gets a few weeks to pay off.
// gain = chip score - baseline score. Chips the plan already uses in other weeks stay where they are.
//
// `solve(plan, options)` is injected: solveInBackground in the browser, solvePlan(highs, ...) in tests.
import { availableChips, clonePlan, evaluate } from "../plan.js";

export const TAIL_WEEKS = 3;
export const MAX_WEEKS = 12;
export const MAX_CANDIDATES = 5;

/** The plan with `chip` played in `event` and nowhere else from `fromEvent` in the same window. */
export function withChipAt(plan, chip, event, window) {
  const next = clonePlan(plan);
  for (const [ev, w] of Object.entries(next.weeks)) {
    const e = Number(ev);
    if (w.chip === chip && e >= window.start_event && e <= window.stop_event) w.chip = null;
  }
  next.weeks[event] = { ...(next.weeks[event] || { transfers: [] }), chip };
  return next;
}

/** The plan with `chip` removed from every week of `window` from `fromEvent` on. */
export function withoutChip(plan, chip, window, fromEvent) {
  const next = clonePlan(plan);
  for (const [ev, w] of Object.entries(next.weeks)) {
    const e = Number(ev);
    if (e >= fromEvent && w.chip === chip && e >= window.start_event && e <= window.stop_event) w.chip = null;
  }
  return next;
}

/**
 * Candidate weeks per chip window: [{window, events: [...]}], soonest window first.
 * A window counts only if the chip is still unused there (my_team.chips_remaining).
 */
export function timingCandidates(plan, ctx, chipsRemaining, chip, fromEvent, maxCandidates = MAX_CANDIDATES) {
  const out = [];
  for (const window of (chipsRemaining || []).filter((c) => c.name === chip).sort((a, b) => a.start_event - b.start_event)) {
    const free = withoutChip(plan, chip, window, fromEvent);
    const events = ctx.events.filter((ev) => ev >= fromEvent && ev >= window.start_event && ev <= window.stop_event
      && availableChips(chipsRemaining, free, ev).includes(chip)).slice(0, maxCandidates);
    if (events.length) out.push({ window, events });
  }
  return out;
}

/** Projected points of a plan over [fromEvent, toEvent], after hits. */
export function scoreBetween(plan, ctx, fromEvent, toEvent) {
  return evaluate(plan, ctx).weeks.filter((w) => w.event >= fromEvent && w.event <= toEvent).reduce((s, w) => s + w.points, 0);
}

/**
 * Run the comparison for one chip window. progress(done, total, label) is called before each solve.
 * Returns {chip, window, fromEvent, toEvent, baseline, options: [{event, score, gain, weeks}] best first}.
 */
export async function chipTimingSolve({ plan, ctx, chip, window, events, fromEvent, solve, settings = {}, progress = () => {} }) {
  const startIndex = ctx.events.indexOf(fromEvent);
  const lastIndex = Math.min(ctx.events.length - 1, ctx.events.indexOf(events.at(-1)) + TAIL_WEEKS, startIndex + MAX_WEEKS - 1);
  const toEvent = ctx.events[lastIndex];
  const horizon = lastIndex - startIndex + 1;
  const options = { maxHits: 1, ftValue: 1.5, alternatives: 0, timeLimit: 40, ...settings, decay: 1, fromEvent, horizon };
  const keep = (p) => Object.fromEntries(Object.entries(p.weeks).filter(([ev]) => Number(ev) < fromEvent));
  const scored = async (candidate) => {
    const res = await solve(candidate, options);
    const weeks = res.paths[0].weeks;
    const merged = { ...candidate, weeks: { ...keep(candidate), ...weeks } };
    return { weeks, score: scoreBetween(merged, ctx, fromEvent, toEvent) };
  };

  const total = events.length + 1;
  progress(0, total, "Without the chip");
  const base = await scored(withoutChip(plan, chip, window, fromEvent));
  const options_ = [];
  for (let k = 0; k < events.length; k++) {
    progress(k + 1, total, `${chip === "freehit" ? "Free Hit" : "Wildcard"} in GW${events[k]}`);
    const r = await scored(withChipAt(plan, chip, events[k], window));
    options_.push({ event: events[k], score: r.score, gain: r.score - base.score, weeks: r.weeks });
  }
  progress(total, total, "Done");
  options_.sort((a, b) => b.gain - a.gain);
  return { chip, window, fromEvent, toEvent, baseline: base.score, baselineWeeks: base.weeks, options: options_ };
}
