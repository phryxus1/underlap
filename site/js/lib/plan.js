// Planner engine: pure functions, no DOM. Runs in the browser and under node (tests).
//
// A PLAN is a starting position plus changes per gameweek:
//   {
//     name, version: 1,
//     start: { event,                       // first gameweek being planned (usually meta.next_event)
//              squad: [15 player ids],
//              prices: { id: {buy, sell} }, // tenths of £m; sell = what FPL pays if sold now
//              bank, freeTransfers },
//     weeks: { "<event>": { transfers: [{out, in}], chip: null|"wildcard"|"freehit"|"bboost"|"3xc",
//                           captain, vice, lineup: [11 ids] | null (null = pick the best XI automatically) } },
//     fixtureMoves: [{ fixture: id, to: event | null }]   // what-if: a match moves to another gameweek (null = no date yet)
//     overrides: { "<id>": { xpts: { "<event>": number }, mins: number|null } }
//                 // the user's own numbers instead of the model's, keyed by gameweek so they stay put when
//                 // the projections move on a week; `mins` only records what the minutes helper was given
//   }
//
// The CONTEXT holds everything else: { rules, events: [gameweek ids], players: Map(id -> player),
//   xpts(id, eventIndex) -> number }.  makeContext() builds it from the site's data object.
//
// evaluate(plan, ctx) replays the plan week by week and reports squad, bank, free
// transfers, hits, line-up, captain and projected points for every gameweek, plus
// any rule broken. Nothing here mutates its inputs.

export const CHIP_LABELS = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };

/** Context for evaluate(), from the object returned by loadData(). */
export function makeContext(data, overrides = {}, fixtureMoves = []) {
  const pr = data.projections;
  const events = pr ? pr.events : [];
  const moved = fixtureMoves && fixtureMoves.length ? movedXpts(data, fixtureMoves) : null;
  const model = (id, i) => {
    if (moved) { const v = moved(id, i); if (v != null) return v; }
    const p = pr && pr.byId.get(id);
    return p && p.xpts[i] != null ? p.xpts[i] : 0;
  };
  return {
    rules: data.rules,
    events,
    players: data.playerById,
    /** true when the user typed their own number for this player and week */
    isOwn(id, i) {
      const o = overrides[id];
      const v = o && o.xpts && !Array.isArray(o.xpts) ? o.xpts[events[i]] : null;
      return v != null && v !== "";
    },
    xpts(id, i) {
      const o = overrides[id];
      const own = o && o.xpts && !Array.isArray(o.xpts) ? o.xpts[events[i]] : null;
      if (own != null && own !== "") return Number(own);
      return model(id, i);
    },
  };
}

/** Fixtures by gameweek, with a plan's what-if moves applied: Map(event|null -> [fixture]). */
export function fixturesByEvent(fixtures, moves = []) {
  const to = new Map((moves || []).map((m) => [m.fixture, m.to ?? null]));
  const out = new Map();
  for (const f of fixtures) {
    if (f.finished) continue;
    const ev = to.has(f.id) ? to.get(f.id) : (f.event ?? null);
    if (!out.has(ev)) out.set(ev, []);
    out.get(ev).push({ ...f, event: ev, movedFrom: to.has(f.id) ? (f.event ?? null) : undefined });
  }
  return out;
}

/**
 * What-if fixture moves, as a function (id, eventIndex) -> xPts, or null when the player's club isn't affected.
 * Each week's projection is split evenly over the club's matches that week; a moved match takes its share
 * with it (a match with no projected week uses the player's average per match). Minutes in a double are not
 * reduced further: rough by design, and the planner says so.
 */
export function movedXpts(data, moves) {
  const pr = data.projections;
  const events = pr.events;
  const idx = new Map(events.map((ev, i) => [ev, i]));
  const moving = new Map(moves.map((m) => [m.fixture, m.to ?? null]));
  const fixtures = data.fixtures.filter((f) => !f.finished);
  const affected = new Set();
  for (const f of fixtures) if (moving.has(f.id)) { affected.add(f.team_h); affected.add(f.team_a); }
  const count = (team, ev, after) => fixtures.filter((f) => (f.team_h === team || f.team_a === team)
    && (after && moving.has(f.id) ? moving.get(f.id) : f.event) === ev).length;
  const cache = new Map();
  return (id, i) => {
    const pl = data.playerById.get(id);
    if (!pl || !affected.has(pl.team)) return null;
    if (!cache.has(id)) {
      const p = pr.byId.get(id);
      const base = p ? p.xpts : events.map(() => 0);
      const perGame = (ev) => { const n = count(pl.team, ev, false); return idx.has(ev) && n ? base[idx.get(ev)] / n : null; };
      const played = events.map(perGame).filter((v) => v != null);
      const avg = played.length ? played.reduce((a, b) => a + b, 0) / played.length : 0;
      const out = events.map((ev) => {
        let total = 0;
        for (const f of fixtures) {
          if (f.team_h !== pl.team && f.team_a !== pl.team) continue;
          const now = moving.has(f.id) ? moving.get(f.id) : f.event;
          if (now !== ev) continue;
          total += perGame(f.event) ?? avg;
        }
        return Math.round(total * 100) / 100;
      });
      cache.set(id, out);
    }
    return cache.get(id)[i];
  };
}

/** The model's own number, ignoring the user's overrides. */
export function modelXpts(data, id, i) {
  const p = data.projections && data.projections.byId.get(id);
  return p && p.xpts[i] != null ? p.xpts[i] : 0;
}

/**
 * Per-week xPts if the player played `mins` minutes a game instead of the model's expectation: each week's
 * projection is scaled by mins / model minutes (weeks the model has him out stay 0; capped at 1.5x).
 * Returns {"<event>": xpts} for events from index `from`.
 */
export function xptsForMinutes(data, id, mins, from = 0) {
  const p = data.projections && data.projections.byId.get(id);
  const out = {};
  if (!p) return out;
  data.projections.events.forEach((ev, i) => {
    if (i < from) return;
    const m = p.xmins[i] || 0;
    out[ev] = m > 0 ? Math.round(p.xpts[i] * Math.min(1.5, mins / m) * 100) / 100 : 0;
  });
  return out;
}

/** The starting plan for the user's own team, from my_team.json. */
export function planFromMyTeam(myTeam, data, name = "My plan") {
  const picks = myTeam.picks.picks;
  const prices = {};
  for (const p of picks) {
    const now = data.playerById.get(p.element)?.now_cost ?? 0;
    prices[p.element] = { buy: p.purchase_price ?? now, sell: p.selling_price ?? now };
  }
  return {
    name, version: 1,
    start: { event: data.meta.next_event, squad: picks.map((p) => p.element), prices,
             bank: myTeam.entry.bank ?? 0, freeTransfers: myTeam.free_transfers?.next_event ?? 1 },
    weeks: {}, overrides: {},
  };
}

/** Deep copy (plans are plain JSON). */
export const clonePlan = (plan) => JSON.parse(JSON.stringify(plan));

/** Best legal starting XI by projected points. Greedy is optimal here: fill each position's minimum, then the best of the rest within the maximums. */
export function bestLineup(squad, ctx, i) {
  const { positions, squad: sq } = { positions: ctx.rules.positions, squad: ctx.rules.squad };
  const byPos = new Map(positions.map((p) => [p.id, []]));
  for (const id of squad) {
    const pl = ctx.players.get(id);
    if (pl && byPos.has(pl.element_type)) byPos.get(pl.element_type).push(id);
  }
  const score = (id) => ctx.xpts(id, i);
  for (const list of byPos.values()) list.sort((a, b) => score(b) - score(a));
  const chosen = [];
  const count = new Map();
  for (const pos of positions) {
    const take = byPos.get(pos.id).slice(0, pos.min_play);
    chosen.push(...take);
    count.set(pos.id, take.length);
  }
  const rest = squad.filter((id) => !chosen.includes(id)).sort((a, b) => score(b) - score(a));
  for (const id of rest) {
    if (chosen.length >= sq.play) break;
    const pos = positions.find((p) => p.id === ctx.players.get(id)?.element_type);
    if (pos && count.get(pos.id) < pos.max_play) { chosen.push(id); count.set(pos.id, count.get(pos.id) + 1); }
  }
  return chosen;
}

/** Bench in FPL order: the goalkeeper first, then outfield players by projected points. */
export function benchOrder(squad, lineup, ctx, i) {
  const bench = squad.filter((id) => !lineup.includes(id));
  return bench.sort((a, b) => {
    const ga = ctx.players.get(a)?.element_type === 1, gb = ctx.players.get(b)?.element_type === 1;
    if (ga !== gb) return ga ? -1 : 1;
    return ctx.xpts(b, i) - ctx.xpts(a, i);
  });
}

/** Rule problems with a squad and line-up. Returns a list of plain-English messages (empty = legal). */
export function squadProblems(squad, ctx, { bank = 0, lineup = null } = {}) {
  const out = [];
  const { rules } = ctx;
  if (squad.length !== rules.squad.size) out.push(`The squad has ${squad.length} players; it needs ${rules.squad.size}.`);
  if (new Set(squad).size !== squad.length) out.push("The same player is in the squad twice.");
  const posCount = new Map(), clubCount = new Map();
  for (const id of squad) {
    const p = ctx.players.get(id);
    if (!p) { out.push(`Unknown player ${id}.`); continue; }
    posCount.set(p.element_type, (posCount.get(p.element_type) || 0) + 1);
    clubCount.set(p.team, (clubCount.get(p.team) || 0) + 1);
  }
  for (const pos of rules.positions) {
    const n = posCount.get(pos.id) || 0;
    if (n !== pos.squad_select) out.push(`${n} ${n === 1 ? pos.name.toLowerCase() : pos.plural.toLowerCase()}; the squad needs ${pos.squad_select}.`);
  }
  for (const [club, n] of clubCount) {
    if (n > rules.squad.team_limit) out.push(`${n} players from one club (team ${club}); the limit is ${rules.squad.team_limit}.`);
  }
  if (bank < 0) out.push(`Over budget by £${(-bank / 10).toFixed(1)}m.`);
  if (lineup) {
    if (lineup.length !== rules.squad.play) out.push(`The line-up has ${lineup.length} players; it needs ${rules.squad.play}.`);
    if (lineup.some((id) => !squad.includes(id))) out.push("The line-up includes a player who is not in the squad.");
    for (const pos of rules.positions) {
      const n = lineup.filter((id) => ctx.players.get(id)?.element_type === pos.id).length;
      if (n < pos.min_play || n > pos.max_play) out.push(`${n} ${pos.plural.toLowerCase()} in the line-up; allowed ${pos.min_play} to ${pos.max_play}.`);
    }
  }
  return out;
}

/** Chips the plan may use in `event`: from the rules' chip windows minus chips already used (my_team.chips_remaining) and earlier weeks of the plan. */
export function availableChips(chipsRemaining, plan, event) {
  const usedInPlan = Object.entries(plan.weeks || {}).filter(([ev, w]) => w.chip && Number(ev) !== event).map(([ev, w]) => ({ name: w.chip, event: Number(ev) }));
  return (chipsRemaining || []).filter((c) => event >= c.start_event && event <= c.stop_event
    && !usedInPlan.some((u) => u.name === c.name && u.event >= c.start_event && u.event <= c.stop_event))
    .map((c) => c.name).filter((n, i, all) => all.indexOf(n) === i);
}

/**
 * Replay the plan. Returns {weeks: [...], total, hits, problems} where each week is
 *   {event, index, squad, lineup, bench, captain, vice, chip, transfers, bankBefore, bank,
 *    freeTransfers (available this week), transfersMade, hits, hitCost, points, problems}
 */
export function evaluate(plan, ctx) {
  const { rules, events } = ctx;
  const hitCost = rules.transfers.hit_cost;
  const maxFt = rules.transfers.max_free_transfers;
  let squad = [...plan.start.squad];
  let prices = { ...plan.start.prices };
  let bank = plan.start.bank;
  let ft = plan.start.freeTransfers;
  const weeks = [];
  let total = 0, hitsTotal = 0;
  const startIndex = Math.max(0, events.indexOf(plan.start.event));

  for (let i = startIndex; i < events.length; i++) {
    const event = events[i];
    const w = (plan.weeks || {})[event] || {};
    const chip = w.chip || null;
    const saved = chip === "freehit" ? { squad: [...squad], prices: { ...prices }, bank } : null;
    const bankBefore = bank;
    const problems = [];

    for (const t of w.transfers || []) {
      if (!squad.includes(t.out)) { problems.push("A transfer removes a player who is not in the squad."); continue; }
      const incoming = ctx.players.get(t.in);
      if (!incoming) { problems.push("A transfer brings in an unknown player."); continue; }
      bank += (prices[t.out]?.sell ?? ctx.players.get(t.out)?.now_cost ?? 0) - incoming.now_cost;
      squad = squad.map((id) => (id === t.out ? t.in : id));
      const nextPrices = { ...prices };
      delete nextPrices[t.out];
      nextPrices[t.in] = { buy: incoming.now_cost, sell: incoming.now_cost };
      prices = nextPrices;
    }
    const made = (w.transfers || []).length;
    const unlimited = chip === "wildcard" || chip === "freehit";
    const hits = unlimited ? 0 : Math.max(0, made - ft);

    let lineup = w.lineup && w.lineup.length ? w.lineup.filter((id) => squad.includes(id)) : null;
    if (!lineup || lineup.length !== rules.squad.play) lineup = bestLineup(squad, ctx, i);
    const bench = benchOrder(squad, lineup, ctx, i);
    const ranked = [...lineup].sort((a, b) => ctx.xpts(b, i) - ctx.xpts(a, i));
    const captain = lineup.includes(w.captain) ? w.captain : ranked[0];
    const vice = lineup.includes(w.vice) && w.vice !== captain ? w.vice : ranked.find((id) => id !== captain);

    problems.push(...squadProblems(squad, ctx, { bank, lineup }));
    const capMultiplier = chip === "3xc" ? 3 : 2;
    let points = lineup.reduce((s, id) => s + ctx.xpts(id, i), 0) + (capMultiplier - 1) * ctx.xpts(captain, i);
    if (chip === "bboost") points += bench.reduce((s, id) => s + ctx.xpts(id, i), 0);
    points -= hits * hitCost;

    weeks.push({ event, index: i, squad: [...squad], lineup, bench, captain, vice, chip, transfers: w.transfers || [],
                 bankBefore, bank, freeTransfers: ft, transfersMade: made, hits, hitCost: hits * hitCost, points, problems });
    total += points;
    hitsTotal += hits;

    // Free transfers for next week: saved ones carry (up to the cap) plus one; chip weeks leave them unchanged
    // (this matches how the user's real history was charged; see pipeline/myteam.py estimate_free_transfers).
    if (!unlimited) ft = Math.min(maxFt, Math.max(ft - made, 0) + 1);
    if (saved) { squad = saved.squad; prices = saved.prices; bank = saved.bank; }
    weeks[weeks.length - 1].carry = { squad: [...squad], prices: { ...prices }, bank, freeTransfers: ft };
  }
  return { weeks, total, hits: hitsTotal, problems: weeks.flatMap((w) => w.problems.map((p) => `GW${w.event}: ${p}`)) };
}

/** Squad, bank and free transfers going INTO `event`, after all earlier weeks of the plan (Free Hits reverted). */
export function stateBefore(plan, ctx, event) {
  const earlier = { ...plan, weeks: Object.fromEntries(Object.entries(plan.weeks || {}).filter(([ev]) => Number(ev) < event)) };
  const last = evaluate(earlier, ctx).weeks.filter((w) => w.event < event).pop();
  return last ? last.carry : { squad: plan.start.squad, prices: plan.start.prices, bank: plan.start.bank, freeTransfers: plan.start.freeTransfers };
}

/**
 * Best gameweeks for Bench Boost and Triple Captain in the plan as it stands:
 * BB gains the bench's projected points, TC gains the captain's again.
 * Returns {bboost: [{event, gain}], "3xc": [...]}, best first, only weeks where the chip is allowed and unused.
 * (Wildcard and Free Hit need the solver; see HANDOFF.)
 */
export function chipTiming(plan, ctx, chipsRemaining) {
  const result = evaluate(plan, ctx);
  const out = { bboost: [], "3xc": [] };
  for (const w of result.weeks) {
    if (w.chip) continue;
    const allowed = availableChips(chipsRemaining, plan, w.event);
    if (allowed.includes("bboost")) out.bboost.push({ event: w.event, gain: w.bench.reduce((s, id) => s + ctx.xpts(id, w.index), 0) });
    if (allowed.includes("3xc")) out["3xc"].push({ event: w.event, gain: ctx.xpts(w.captain, w.index), captain: w.captain });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => b.gain - a.gain);
  return out;
}
