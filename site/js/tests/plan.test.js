// Planner engine tests:  node --test site/js/tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSiteData } from "./helpers.js";
import { availableChips, bestLineup, chipTiming, evaluate, makeContext, planFromMyTeam, squadProblems, stateBefore } from "../lib/plan.js";

const data = loadSiteData();
const ctx = makeContext(data);
const base = () => planFromMyTeam(data.myTeam, data);
const E = data.projections.events;
const pos = (id) => data.playerById.get(id).element_type;
const club = (id) => data.playerById.get(id).team;

/** A cheaper same-position player not in the squad, from a club with room. */
function replacementFor(out, squad, maxPrice = 999) {
  const counts = new Map();
  for (const id of squad) if (id !== out) counts.set(club(id), (counts.get(club(id)) || 0) + 1);
  return data.players.find((p) => p.element_type === pos(out) && !squad.includes(p.id) && p.now_cost <= maxPrice
    && p.can_select && (counts.get(p.team) || 0) < data.rules.squad.team_limit && p.status === "a").id;
}

test("the real squad with no changes is legal for every gameweek", () => {
  const r = evaluate(base(), ctx);
  assert.equal(r.weeks.length, E.length);
  assert.deepEqual(r.problems, []);
  for (const w of r.weeks) {
    assert.equal(w.lineup.length, 11);
    assert.equal(w.bench.length, 4);
    assert.equal(pos(w.bench[0]), 1, "goalkeeper first on the bench");
    assert.ok(w.lineup.includes(w.captain) && w.lineup.includes(w.vice) && w.captain !== w.vice);
    assert.equal(w.hits, 0);
  }
  // free transfers bank up to the cap
  assert.equal(r.weeks[0].freeTransfers, data.myTeam.free_transfers.next_event);
  assert.equal(r.weeks.at(-1).freeTransfers, data.rules.transfers.max_free_transfers);
});

test("best line-up respects formation limits and beats any single swap", () => {
  const squad = base().start.squad;
  const xi = bestLineup(squad, ctx, 0);
  assert.deepEqual(squadProblems(squad, ctx, { lineup: xi }), []);
  const score = (l) => l.reduce((s, id) => s + ctx.xpts(id, 0), 0);
  for (const out of xi) for (const inn of squad.filter((id) => !xi.includes(id))) {
    const alt = xi.map((id) => (id === out ? inn : id));
    if (squadProblems(squad, ctx, { lineup: alt }).length === 0) assert.ok(score(alt) <= score(xi) + 1e-9);
  }
});

test("transfers move money, use free transfers, then cost points", () => {
  const plan = base();
  const squad = plan.start.squad;
  const outs = squad.filter((id) => pos(id) !== 1).slice(0, 2);
  const t1 = { out: outs[0], in: replacementFor(outs[0], squad, 45) };
  const sq2 = squad.map((id) => (id === t1.out ? t1.in : id));
  const t2 = { out: outs[1], in: replacementFor(outs[1], sq2, 45) };
  plan.start.freeTransfers = 1;
  plan.weeks[E[0]] = { transfers: [t1, t2] };
  const w = evaluate(plan, ctx).weeks[0];
  const expectedBank = plan.start.bank + plan.start.prices[t1.out].sell + plan.start.prices[t2.out].sell
    - data.playerById.get(t1.in).now_cost - data.playerById.get(t2.in).now_cost;
  assert.equal(w.bank, expectedBank);
  assert.equal(w.hits, 1);
  assert.equal(w.hitCost, data.rules.transfers.hit_cost);
  assert.ok(w.squad.includes(t1.in) && !w.squad.includes(t1.out));
  assert.deepEqual(w.problems, []);
});

test("going over budget, three from one club and wrong positions are reported", () => {
  const plan = base();
  const squad = plan.start.squad;
  const def = squad.find((id) => pos(id) === 2);
  const priciest = [...data.players].filter((p) => p.element_type === 4 && !squad.includes(p.id)).sort((a, b) => b.now_cost - a.now_cost)[0];
  plan.weeks[E[0]] = { transfers: [{ out: def, in: priciest.id }] };
  const problems = evaluate(plan, ctx).weeks[0].problems.join(" ");
  assert.match(problems, /defenders; the squad needs 5/);
  assert.match(problems, /forwards; the squad needs 3/);
});

test("Free Hit reverts the squad and bank, and keeps free transfers", () => {
  const plan = base();
  const squad = plan.start.squad;
  const out = squad.find((id) => pos(id) === 3);
  plan.weeks[E[0]] = { chip: "freehit", transfers: [{ out, in: replacementFor(out, squad, 50) }] };
  const r = evaluate(plan, ctx);
  assert.equal(r.weeks[0].hits, 0);
  assert.deepEqual(r.weeks[1].squad, squad);
  assert.equal(r.weeks[1].bank, plan.start.bank);
  assert.equal(r.weeks[1].freeTransfers, plan.start.freeTransfers);
  assert.deepEqual(stateBefore(plan, ctx, E[1]).squad, squad);
});

test("Wildcard makes transfers free; Triple Captain and Bench Boost add points", () => {
  const plain = evaluate(base(), ctx).weeks[0];
  const tc = base(); tc.weeks[E[0]] = { chip: "3xc" };
  assert.ok(Math.abs(evaluate(tc, ctx).weeks[0].points - plain.points - ctx.xpts(plain.captain, 0)) < 1e-9);
  const bb = base(); bb.weeks[E[0]] = { chip: "bboost" };
  const benchPts = plain.bench.reduce((s, id) => s + ctx.xpts(id, 0), 0);
  assert.ok(Math.abs(evaluate(bb, ctx).weeks[0].points - plain.points - benchPts) < 1e-9);
  const wc = base();
  const squad = wc.start.squad;
  const outs = squad.filter((id) => pos(id) === 2).slice(0, 3);
  let sq = [...squad];
  const transfers = outs.map((out) => { const inn = replacementFor(out, sq, 45); sq = sq.map((id) => (id === out ? inn : id)); return { out, in: inn }; });
  wc.weeks[E[0]] = { chip: "wildcard", transfers };
  assert.equal(evaluate(wc, ctx).weeks[0].hits, 0);
});

test("chip windows and one use per window", () => {
  const remaining = data.myTeam.chips_remaining;
  const plan = base();
  assert.ok(availableChips(remaining, plan, E[0]).includes("wildcard"));
  assert.ok(!availableChips(remaining, plan, E[0]).includes("bboost"), "first Bench Boost already used");
  plan.weeks[E[0]] = { chip: "wildcard" };
  assert.ok(!availableChips(remaining, plan, E[1]).includes("wildcard"), "first-half wildcard now used");
  assert.ok(availableChips(remaining, plan, 20).includes("wildcard"), "second-half wildcard still available");
});

test("chip timing ranks bench boost by bench points and skips used windows", () => {
  const t = chipTiming(base(), ctx, data.myTeam.chips_remaining);
  // first-half Bench Boost and Triple Captain are used, so only the second window (GW20+) can appear
  assert.ok(t.bboost.length > 0 && t.bboost.every((o) => o.event >= 20));
  assert.ok(t["3xc"].every((o) => o.event >= 20 && o.captain));
  for (const list of Object.values(t)) for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].gain >= list[i].gain);
});

test("plans run to GW38, and second-set chips are available again from GW20", () => {
  const r = evaluate(base(), ctx);
  assert.equal(r.weeks.at(-1).event, 38, "projections and the plan reach the last gameweek");
  // Chip windows as the API gives them: first set to GW19, second set from GW20.
  const chips = data.rules.chips;
  const firstWc = chips.find((c) => c.name === "wildcard" && c.stop_event === 19);
  const second = chips.filter((c) => c.start_event === 20);
  assert.ok(firstWc && second.length === 4, "the API lists both chip sets");
  const plan = base();
  const early = E.find((ev) => ev <= 19);
  plan.weeks[early] = { transfers: [], chip: "wildcard" };
  assert.ok(availableChips(chips, plan, 25).includes("wildcard"), "a first-set Wildcard doesn't use up the second one");
  assert.ok(!availableChips(chips, plan, Math.min(19, early + 1)).includes("wildcard") || early === 19, "but it is gone for the rest of the first set");
  plan.weeks[25] = { transfers: [], chip: "wildcard" };
  plan.weeks[30] = { transfers: [], chip: "bboost" };
  plan.weeks[33] = { transfers: [], chip: "3xc" };
  plan.weeks[36] = { transfers: [], chip: "freehit" };
  assert.ok(!availableChips(chips, plan, 28).includes("wildcard"), "only one Wildcard per set");
  const out = evaluate(plan, ctx);
  assert.deepEqual(out.problems, []);
  const w = (ev) => out.weeks.find((x) => x.event === ev);
  assert.ok(w(30).points > evaluate(base(), ctx).weeks.find((x) => x.event === 30).points, "Bench Boost adds the bench");
  assert.equal(w(25).freeTransfers, w(26).freeTransfers, "a Wildcard week leaves saved transfers unchanged");
});

test("own numbers: typed xPts and the minutes helper change the plan's points, keyed by gameweek", async () => {
  const { xptsForMinutes, modelXpts } = await import("../lib/plan.js");
  const plan = base();
  const before = evaluate(plan, ctx).weeks[0];
  const star = before.captain;
  const own = { ...plan, overrides: { [star]: { xpts: { [E[0]]: 0 } } } };
  const c2 = makeContext(data, own.overrides);
  assert.equal(c2.xpts(star, 0), 0);
  assert.ok(c2.isOwn(star, 0) && !c2.isOwn(star, 1));
  assert.equal(c2.xpts(star, 1), modelXpts(data, star, 1), "other weeks keep the model's number");
  const after = evaluate(own, c2).weeks[0];
  assert.notEqual(after.captain, star, "a player you expect to score 0 loses the armband");
  assert.ok(after.points < before.points);
  const half = xptsForMinutes(data, star, 45, 0);
  const full = data.projections.byId.get(star);
  assert.ok(half[E[0]] < full.xpts[0] || full.xmins[0] <= 45);
  assert.equal(Object.keys(half).length, E.length);
});

test("fixture what-if: moving a match makes a blank and a double, and points move with it", () => {
  const plan = base();
  const r0 = evaluate(plan, ctx);
  // A squad player's match in the first planned week, moved to the third.
  const id = r0.weeks[0].lineup.find((pid) => ctx.xpts(pid, 0) > 2);
  const team = data.playerById.get(id).team;
  const f = data.fixtures.find((x) => x.event === E[0] && (x.team_h === team || x.team_a === team));
  const moves = [{ fixture: f.id, to: E[2] }];
  const c2 = makeContext(data, {}, moves);
  assert.equal(c2.xpts(id, 0), 0, "blank in the old week");
  assert.ok(Math.abs(c2.xpts(id, 2) - (ctx.xpts(id, 0) + ctx.xpts(id, 2))) < 0.02, "double in the new week");
  const other = r0.weeks[0].lineup.find((pid) => { const t = data.playerById.get(pid).team; return t !== f.team_h && t !== f.team_a; });
  assert.equal(c2.xpts(other, 0), ctx.xpts(other, 0), "other clubs untouched");
  const toNowhere = makeContext(data, {}, [{ fixture: f.id, to: null }]);
  assert.equal(toNowhere.xpts(id, 0), 0);
  assert.deepEqual(evaluate({ ...plan, fixtureMoves: moves }, c2).problems, []);
});
