// Solver tests: every answer must be a legal plan that scores at least as well as doing nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSiteData } from "./helpers.js";
import { evaluate, makeContext, planFromMyTeam } from "../lib/plan.js";
import { solvePlan } from "../lib/solver/solve.js";
import loader from "../../vendor/highs/highs.mjs";

const data = loadSiteData();
const ctx = makeContext(data);
const highs = await loader({ locateFile: (f) => new URL(`../../vendor/highs/${f}`, import.meta.url).pathname });
const E = data.projections.events;
const base = () => planFromMyTeam(data.myTeam, data);
const opts = { fromEvent: E[0], horizon: 5, decay: 0.9, ftValue: 1.5, maxHits: 2, alternatives: 0, timeLimit: 60 };

function assertLegal(path, plan) {
  assert.deepEqual(path.problems, [], path.problems.join("; "));
  const merged = evaluate({ ...plan, weeks: { ...plan.weeks, ...path.weeks } }, ctx);
  for (const w of merged.weeks) {
    assert.equal(w.squad.length, 15);
    assert.equal(w.lineup.length, 11);
    assert.ok(w.bank >= 0, `GW${w.event} bank ${w.bank}`);
  }
}

test("solver plan is legal and beats standing still", async () => {
  const plan = base();
  const { paths, seconds } = await solvePlan(highs, plan, data, ctx, opts);
  assertLegal(paths[0], plan);
  const idle = evaluate(plan, ctx).weeks.slice(0, 5).reduce((s, w) => s + w.points, 0);
  const solved = evaluate({ ...plan, weeks: paths[0].weeks }, ctx).weeks.slice(0, 5).reduce((s, w) => s + w.points, 0);
  assert.ok(solved >= idle - 0.01, `solved ${solved} vs idle ${idle}`);
  assert.ok(paths[0].hits <= 2);
  console.log(`  5-week solve: ${seconds.toFixed(1)} s, ${idle.toFixed(1)} -> ${solved.toFixed(1)} points`);
});

test("alternative paths differ in the first week and are legal", async () => {
  const plan = base();
  const { paths } = await solvePlan(highs, plan, data, ctx, { ...opts, horizon: 3, alternatives: 2 });
  assert.equal(paths.length, 3);
  const keys = paths.map((p) => p.firstWeek.map((t) => t.in).sort().join(","));
  assert.equal(new Set(keys).size, 3);
  paths.forEach((p) => assertLegal(p, plan));
});

test("locked and banned players are respected; no hits when max hits is 0", async () => {
  const plan = base();
  const keep = plan.start.squad[3];
  const best = [...data.players].filter((p) => p.can_select && !plan.start.squad.includes(p.id))
    .sort((a, b) => ctx.xpts(b.id, 0) - ctx.xpts(a.id, 0))[0].id;
  const { paths } = await solvePlan(highs, plan, data, ctx, { ...opts, horizon: 3, maxHits: 0, locked: [keep], banned: [best] });
  const merged = evaluate({ ...plan, weeks: paths[0].weeks }, ctx);
  for (const w of merged.weeks.slice(0, 3)) {
    assert.ok(w.squad.includes(keep));
    assert.ok(!w.squad.includes(best));
    assert.equal(w.hits, 0);
  }
});

test("wildcard week rebuilds freely and Free Hit reverts", async () => {
  const plan = base();
  plan.weeks[E[0]] = { chip: "wildcard" };
  plan.weeks[E[1]] = { chip: "3xc" };
  const wc = (await solvePlan(highs, plan, data, ctx, { ...opts, horizon: 3 })).paths[0];
  assertLegal(wc, plan);
  assert.equal(wc.weeks[E[0]].chip, "wildcard");
  const fhPlan = base();
  fhPlan.weeks[E[1]] = { chip: "freehit" };
  const fh = (await solvePlan(highs, fhPlan, data, ctx, { ...opts, horizon: 3 })).paths[0];
  assertLegal(fh, fhPlan);
  const merged = evaluate({ ...fhPlan, weeks: fh.weeks }, ctx);
  assert.deepEqual([...merged.weeks[1].carry.squad].sort(), [...merged.weeks[0].carry.squad].sort(), "Free Hit squad reverts");
  assert.equal(merged.weeks[1].hits, 0);
});
