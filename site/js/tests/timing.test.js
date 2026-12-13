// Wildcard / Free Hit timing: candidates per chip window, and solved comparisons that are legal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSiteData } from "./helpers.js";
import { evaluate, makeContext, planFromMyTeam } from "../lib/plan.js";
import { solvePlan } from "../lib/solver/solve.js";
import { chipTimingSolve, timingCandidates, withChipAt } from "../lib/solver/timing.js";
import loader from "../../vendor/highs/highs.mjs";

const data = loadSiteData();
const ctx = makeContext(data);
const E = data.projections.events;
const base = () => planFromMyTeam(data.myTeam, data);
const remaining = data.myTeam.chips_remaining;

test("candidates are grouped by chip window and skip weeks where the chip is already spent", () => {
  const groups = timingCandidates(base(), ctx, remaining, "wildcard", E[0]);
  assert.ok(groups.length >= 1);
  for (const g of groups) {
    assert.ok(g.events.length <= 5);
    for (const ev of g.events) assert.ok(ev >= g.window.start_event && ev <= g.window.stop_event);
  }
  const second = groups.find((g) => g.window.start_event === 20);
  assert.ok(second, "second-set Wildcard is offered");
  assert.deepEqual(second.events, [20, 21, 22, 23, 24]);
  // A plan that already plays the second Wildcard in GW22 still gets every week as a candidate (it would move).
  const p = withChipAt(base(), "wildcard", 22, second.window);
  assert.deepEqual(timingCandidates(p, ctx, remaining, "wildcard", 20).find((g) => g.window.start_event === 20).events, [20, 21, 22, 23, 24]);
  assert.equal(Object.values(withChipAt(p, "wildcard", 24, second.window).weeks).filter((w) => w.chip === "wildcard").length, 1);
});

test("solved timing: every option is legal and the gains are measured over the same weeks", async () => {
  const highs = await loader({ locateFile: (f) => new URL(`../../vendor/highs/${f}`, import.meta.url).pathname });
  const solve = (plan, options) => solvePlan(highs, plan, data, ctx, options);
  const group = timingCandidates(base(), ctx, remaining, "wildcard", E[0])[0];
  const events = group.events.slice(0, 2);
  const seen = [];
  const r = await chipTimingSolve({ plan: base(), ctx, chip: "wildcard", window: group.window, events, fromEvent: E[0], solve,
    settings: { maxHits: 1, ftValue: 1.5, timeLimit: 60 }, progress: (d, t, label) => seen.push(label) });
  assert.equal(r.options.length, 2);
  assert.equal(seen.length, 4);
  assert.equal(r.toEvent, E[E.indexOf(events[1]) + 3]);
  for (const o of r.options) {
    const merged = { ...base(), weeks: o.weeks };
    assert.deepEqual(evaluate(merged, ctx).problems, []);
    assert.equal(merged.weeks[o.event].chip, "wildcard");
    assert.ok(Math.abs(o.gain - (o.score - r.baseline)) < 1e-9);
    assert.ok(o.gain > -15, "a Wildcard should never cost much: it is free transfers");
  }
  assert.ok(r.options[0].gain >= r.options[1].gain);
});
