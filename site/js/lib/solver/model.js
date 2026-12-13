// Multi-gameweek transfer solver: builds a mixed-integer program for HiGHS and turns
// the answer back into plan weeks. Pure functions (no DOM, no HiGHS import), so it
// runs in a Web Worker, on the main thread, or under node for tests.
//
// Decision variables, per player p in the pool and gameweek t of the horizon:
//   s_p_t  in the squad        x_p_t  in the starting XI      c_p_t  captain
//   i_p_t  bought this week    o_p_t  sold this week
//   per week: n_t transfers, h_t paid transfers (hits), f_t free transfers available, u_t free transfers left unused,
//             z_t 1 when a hit is taken (then no free transfer may be left unused), bank_t money left
//   Free Hit weeks get their own one-week squad: fs_p, fx_p, fc_p.
//
// Objective (maximised): sum over weeks of decay^k x (XI points + captain points + small bench weight)
//   - hit_cost x hits - ftValue x free transfers used (the value of keeping a transfer in reserve).
//
// Chip weeks come from the plan (the user picks them): wildcard = transfers free and saved count kept;
// freehit = separate squad that week, main squad untouched; bboost = bench counts fully; 3xc = captain x3.

const fmt = (v) => (Math.round(v * 10000) / 10000).toString();

/** Linear expression writer that keeps LP-format lines short. */
function expr(terms) {
  const parts = [];
  for (const [coef, name] of terms) {
    if (!coef) continue;
    parts.push(`${coef < 0 ? "-" : "+"} ${fmt(Math.abs(coef))} ${name}`);
  }
  if (!parts.length) return "0 dummy_zero";
  const lines = [];
  for (let k = 0; k < parts.length; k += 12) lines.push(parts.slice(k, k + 12).join(" "));
  return lines.join("\n   ");
}

/**
 * Choose the players the solver may use: everyone in the squad, locked players, and per position
 * the best by projected points over the horizon and the best per £ (keeps the problem small and fast).
 */
export function choosePool(data, ctx, { squad, startIndex, horizon, locked = [], banned = [], sizes = { 1: 8, 2: 22, 3: 24, 4: 14 } }) {
  const end = Math.min(ctx.events.length, startIndex + horizon);
  const total = (id) => { let s = 0; for (let i = startIndex; i < end; i++) s += ctx.xpts(id, i); return s; };
  const keep = new Set([...squad, ...locked]);
  const candidates = data.players.filter((p) => p.can_select && p.status !== "u" && !banned.includes(p.id));
  for (const pos of [1, 2, 3, 4]) {
    const list = candidates.filter((p) => p.element_type === pos).map((p) => ({ id: p.id, t: total(p.id), v: total(p.id) / p.now_cost }));
    list.sort((a, b) => b.t - a.t).slice(0, sizes[pos]).forEach((p) => keep.add(p.id));
    list.sort((a, b) => b.v - a.v).slice(0, Math.ceil(sizes[pos] / 3)).forEach((p) => keep.add(p.id));
  }
  return [...keep];
}

/**
 * Build the LP text. `start` = {squad, sell: {id: price}, bank, freeTransfers}; `chips` = {weekIndexFromStart: chip}.
 * options: {horizon, decay, ftValue, maxHits, locked, banned, benchWeight, forbid: [[ids bought in week 0], ...]}
 */
export function buildModel(data, ctx, start, startIndex, options) {
  const rules = ctx.rules;
  const T = Math.min(options.horizon, ctx.events.length - startIndex);
  const pool = choosePool(data, ctx, { squad: start.squad, startIndex, horizon: T, locked: options.locked, banned: options.banned });
  const P = pool.map((id) => data.playerById.get(id));
  const owned = new Set(start.squad);
  const sell = (p) => (owned.has(p.id) ? start.sell[p.id] ?? p.now_cost : p.now_cost);
  const hit = rules.transfers.hit_cost;
  const maxFt = rules.transfers.max_free_transfers;
  const bench = options.benchWeight ?? 0.1;
  const obj = [], cons = [], bin = [], gen = [], bounds = [];
  const add = (name, terms, op, rhs) => cons.push(` ${name}: ${expr(terms)} ${op} ${fmt(rhs)}`);

  for (let t = 0; t < T; t++) {
    const i = startIndex + t;
    const w = Math.pow(options.decay ?? 0.9, t);
    const chip = options.chips?.[t] || null;
    const fh = chip === "freehit";
    for (const p of P) {
      const xp = ctx.xpts(p.id, i);
      bin.push(`s_${p.id}_${t}`, `x_${p.id}_${t}`, `c_${p.id}_${t}`, `i_${p.id}_${t}`, `o_${p.id}_${t}`);
      // squad flow: this week = last week + bought - sold
      const prev = t === 0 ? (owned.has(p.id) ? 1 : 0) : null;
      if (t === 0) add(`flow_${p.id}_${t}`, [[1, `s_${p.id}_${t}`], [-1, `i_${p.id}_${t}`], [1, `o_${p.id}_${t}`]], "=", prev);
      else add(`flow_${p.id}_${t}`, [[1, `s_${p.id}_${t}`], [-1, `s_${p.id}_${t - 1}`], [-1, `i_${p.id}_${t}`], [1, `o_${p.id}_${t}`]], "=", 0);
      add(`io_${p.id}_${t}`, [[1, `i_${p.id}_${t}`], [1, `o_${p.id}_${t}`]], "<=", 1);
      if (fh) {
        add(`fhfreeze_${p.id}_${t}`, [[1, `i_${p.id}_${t}`], [1, `o_${p.id}_${t}`]], "<=", 0);
        bin.push(`fs_${p.id}_${t}`, `fx_${p.id}_${t}`, `fc_${p.id}_${t}`);
        add(`fxs_${p.id}_${t}`, [[1, `fx_${p.id}_${t}`], [-1, `fs_${p.id}_${t}`]], "<=", 0);
        add(`fcx_${p.id}_${t}`, [[1, `fc_${p.id}_${t}`], [-1, `fx_${p.id}_${t}`]], "<=", 0);
        obj.push([w * xp, `fx_${p.id}_${t}`], [w * xp, `fc_${p.id}_${t}`], [w * bench * xp, `fs_${p.id}_${t}`]);
        add(`fxoff_${p.id}_${t}`, [[1, `x_${p.id}_${t}`]], "<=", 0);
      } else {
        add(`xs_${p.id}_${t}`, [[1, `x_${p.id}_${t}`], [-1, `s_${p.id}_${t}`]], "<=", 0);
        add(`cx_${p.id}_${t}`, [[1, `c_${p.id}_${t}`], [-1, `x_${p.id}_${t}`]], "<=", 0);
        const benchW = chip === "bboost" ? 1 : bench;
        obj.push([w * (1 - benchW) * xp, `x_${p.id}_${t}`], [w * benchW * xp, `s_${p.id}_${t}`],
                 [w * (chip === "3xc" ? 2 : 1) * xp, `c_${p.id}_${t}`]);
      }
      if (options.locked?.includes(p.id)) add(`lock_${p.id}_${t}`, [[1, `s_${p.id}_${t}`]], "=", 1);
      if (options.banned?.includes(p.id)) add(`ban_${p.id}_${t}`, [[1, `s_${p.id}_${t}`]], "=", 0);
    }
    // squad shape, club limit, line-up shape, one captain
    const squadSet = fh ? "fs" : "s", xiSet = fh ? "fx" : "x", capSet = fh ? "fc" : "c";
    for (const pos of rules.positions) {
      const ofPos = P.filter((p) => p.element_type === pos.id);
      add(`pos_${pos.id}_${t}`, ofPos.map((p) => [1, `s_${p.id}_${t}`]), "=", pos.squad_select);
      add(`xmin_${pos.id}_${t}`, ofPos.map((p) => [1, `${xiSet}_${p.id}_${t}`]), ">=", pos.min_play);
      add(`xmax_${pos.id}_${t}`, ofPos.map((p) => [1, `${xiSet}_${p.id}_${t}`]), "<=", pos.max_play);
      if (fh) add(`fpos_${pos.id}_${t}`, ofPos.map((p) => [1, `fs_${p.id}_${t}`]), "=", pos.squad_select);
    }
    const clubs = [...new Set(P.map((p) => p.team))];
    for (const club of clubs) {
      const ofClub = P.filter((p) => p.team === club);
      add(`club_${club}_${t}`, ofClub.map((p) => [1, `s_${p.id}_${t}`]), "<=", rules.squad.team_limit);
      if (fh) add(`fclub_${club}_${t}`, ofClub.map((p) => [1, `fs_${p.id}_${t}`]), "<=", rules.squad.team_limit);
    }
    add(`xi_${t}`, P.map((p) => [1, `${xiSet}_${p.id}_${t}`]), "=", rules.squad.play);
    add(`cap_${t}`, P.map((p) => [1, `${capSet}_${p.id}_${t}`]), "=", 1);

    // money: bank_t = bank_(t-1) + sales - purchases >= 0
    const money = [[1, `bank_${t}`], ...P.map((p) => [-sell(p), `o_${p.id}_${t}`]), ...P.map((p) => [p.now_cost, `i_${p.id}_${t}`])];
    if (t === 0) add(`bank_${t}`, money, "=", start.bank);
    else add(`bank_${t}`, [...money, [-1, `bank_${t - 1}`]], "=", 0);
    bounds.push(` bank_${t} >= 0`);
    if (fh) {
      // Free Hit squad costs at most the main squad's selling value plus the bank
      add(`fhbudget_${t}`, [...P.map((p) => [p.now_cost, `fs_${p.id}_${t}`]), ...P.map((p) => [-sell(p), `s_${p.id}_${t}`]), [-1, `bank_${t}`]], "<=", 0);
    }

    // transfers and free transfers
    gen.push(`n_${t}`, `h_${t}`, `f_${t}`, `u_${t}`);
    bin.push(`z_${t}`);
    add(`n_${t}`, [[1, `n_${t}`], ...P.map((p) => [-1, `i_${p.id}_${t}`])], "=", 0);
    if (t === 0) bounds.push(` f_0 = ${start.freeTransfers}`);
    else bounds.push(` 0 <= f_${t} <= ${maxFt}`);
    const free = chip === "wildcard" || chip === "freehit";
    if (free) {
      add(`hfree_${t}`, [[1, `h_${t}`]], "=", 0);
      add(`u_${t}`, [[1, `u_${t}`], [-1, `f_${t}`]], "=", 0);                     // saved transfers kept as they were
      add(`zoff_${t}`, [[1, `z_${t}`]], "=", 0);
    } else {
      add(`u_${t}`, [[1, `u_${t}`], [-1, `f_${t}`], [1, `n_${t}`], [-1, `h_${t}`]], "=", 0);   // unused = free - made + paid
      add(`hz_${t}`, [[1, `h_${t}`], [-15, `z_${t}`]], "<=", 0);                               // a hit needs z = 1 ...
      add(`uz_${t}`, [[1, `u_${t}`], [maxFt, `z_${t}`]], "<=", maxFt);                         // ... and then nothing is left unused
      obj.push([-hit, `h_${t}`], [-(options.ftValue ?? 1.5), `n_${t}`], [options.ftValue ?? 1.5, `h_${t}`]);
    }
    bounds.push(` u_${t} >= 0`);
    add(`ncap_${t}`, [[1, `n_${t}`]], "<=", free ? rules.squad.size : rules.transfers.cap_per_gameweek ?? 20);
    if (t + 1 < T) {
      if (free) add(`fnext_${t}`, [[1, `f_${t + 1}`], [-1, `f_${t}`]], "=", 0);
      else add(`fnext_${t}`, [[1, `f_${t + 1}`], [-1, `u_${t}`]], "<=", 1);
    }
  }
  if (options.maxHits != null) add("maxhits", Array.from({ length: T }, (_, t) => [1, `h_${t}`]), "<=", options.maxHits);
  (options.forbid || []).forEach((ids, k) => {
    // alternative paths: the first week's purchases must differ from an earlier answer
    if (ids.length) add(`alt_${k}`, P.map((p) => [ids.includes(p.id) ? 1 : -1, `i_${p.id}_0`]), "<=", ids.length - 1);
    else add(`alt_${k}`, P.map((p) => [1, `i_${p.id}_0`]), ">=", 1);
  });

  const lp = ["Maximize", ` obj: ${expr(obj)}`, "Subject To", ...cons, "Bounds", ...bounds, " dummy_zero = 0",
              "General", ` ${gen.join(" ")}`, "Binary"];
  for (let k = 0; k < bin.length; k += 20) lp.push(` ${bin.slice(k, k + 20).join(" ")}`);
  lp.push("End");
  return { lp: lp.join("\n"), pool, T, startIndex, variables: bin.length + gen.length };
}

/** Turn a HiGHS solution into plan weeks: {event: {transfers, captain, lineup, chip}}. */
export function readSolution(solution, data, ctx, model, start, chips = {}) {
  const val = (name) => (solution.Columns[name] ? solution.Columns[name].Primal : 0);
  const on = (name) => val(name) > 0.5;
  const weeks = {};
  for (let t = 0; t < model.T; t++) {
    const event = ctx.events[model.startIndex + t];
    const chip = chips[t] || null;
    let ins = model.pool.filter((id) => on(`i_${id}_${t}`));
    let outs = model.pool.filter((id) => on(`o_${id}_${t}`));
    if (chip === "freehit") {
      // express the one-week squad as transfers from the main squad
      const main = model.pool.filter((id) => on(`s_${id}_${t}`));
      const fhs = model.pool.filter((id) => on(`fs_${id}_${t}`));
      ins = fhs.filter((id) => !main.includes(id));
      outs = main.filter((id) => !fhs.includes(id));
    }
    const transfers = [];
    for (const pos of [1, 2, 3, 4]) {
      const o = outs.filter((id) => data.playerById.get(id).element_type === pos);
      const n = ins.filter((id) => data.playerById.get(id).element_type === pos);
      o.forEach((id, k) => { if (n[k] != null) transfers.push({ out: id, in: n[k] }); });
    }
    // Line-up and captain are left to the planner engine (best XI, best captain for the final squad), so they
    // stay right if the user edits the plan later. The solver's own picks would be the same up to its tolerance.
    weeks[event] = { transfers, lineup: null, captain: null, vice: null, chip };
  }
  return weeks;
}
