// Planner: the squad on a pitch, gameweek by gameweek, with transfers, chips and captaincy.
// All rules and point totals come from lib/plan.js (tested under node); this file is only the UI.
import { html, useEffect, useMemo, useRef, useState } from "../lib/preact.js";
import { dec, money } from "../lib/format.js";
import { CHIP_LABELS, availableChips, chipTiming, clonePlan, evaluate, makeContext, planFromMyTeam, squadProblems, stateBefore } from "../lib/plan.js";
import { currentPlanName, deletePlan, exportPlan, importPlan, listPlans, rememberCurrent, savePlan, syncPlans } from "../lib/plans-store.js";
import { Kit } from "../components/kit.js";
import { AnimatedNumber } from "../components/motion.js";
import { IconSearch, IconClose } from "../components/icons.js";
import { RateTeam, SolverPanel, TransferChipTiming } from "../components/solver-panel.js";
import { ProjectionEditor } from "../components/projection-editor.js";
import { FixtureMoves } from "../components/fixture-moves.js";
import { PlanCompare } from "../components/plan-compare.js";
import { useWatchlist } from "../lib/watchlist.js";
import { loadSetting, saveSetting } from "../lib/storage.js";
import { difficultyRater, modeForPosition } from "../lib/difficulty.js";

const SORT_WEEKS = 10;            // replacement list: sort by projected points over this many weeks
const SOLVER_DEFAULTS = { horizon: 6, maxHits: 1, ftValue: 1.5, decay: 0.9, alternatives: 0 };

const REPLACEMENTS_SHOWN = 40;

/** Opponents per gameweek per team: Map(event -> Map(team -> [{opp, home, fpl}])), fpl = FPL's own 1-5 difficulty. */
function opponentsByEvent(data, moves = []) {
  const to = new Map((moves || []).map((m) => [m.fixture, m.to ?? null]));
  const out = new Map();
  for (const f0 of data.fixtures) {
    const f = to.has(f0.id) ? { ...f0, event: to.get(f0.id) } : f0;
    if (f.event == null) continue;
    if (!out.has(f.event)) out.set(f.event, new Map());
    const m = out.get(f.event);
    const add = (team, opp, home, fpl) => { if (!m.has(team)) m.set(team, []); m.get(team).push({ opp, home, fpl }); };
    add(f.team_h, f.team_a, true, f.team_h_difficulty);
    add(f.team_a, f.team_h, false, f.team_a_difficulty);
  }
  return out;
}

/**
 * A player's fixtures that week as small coloured chips, the same colours as the Fixtures page.
 * Goalkeepers and defenders are coloured by clean-sheet chance (the Fixtures "Defence" view),
 * midfielders and forwards by expected goals (the "Attack" view). Falls back to FPL's rating without projections.
 */
function FixtureChips({ data, p, games, rate }) {
  if (!games.length) return html`<span class="pcard-fix"><span class="pfix-none">No game</span></span>`;
  const mode = modeForPosition(p.element_type);
  return html`<span class=${`pcard-fix ${games.length > 1 ? "is-double" : ""}`}>${games.map((g) => {
    const opp = data.teamById.get(g.opp);
    const r = rate(p.team, g.opp, g.home, mode);
    const b = r ? r.band : g.fpl || 3;
    const what = r ? (mode === "attack" ? `${dec(r.value, 1)} expected goals for ${data.teamById.get(p.team).short_name}` : `${Math.round(r.value * 100)}% clean-sheet chance`)
      : `FPL difficulty ${g.fpl}`;
    return html`<span class=${`fdr fdr-${b} pfix`} title=${`${opp.name} ${g.home ? "at home" : "away"}: ${what}`}>${opp.short_name}<small>${g.home ? "H" : "A"}</small></span>`;
  })}</span>`;
}

function PlayerCard({ data, id, week, ctx, opponents, rate, selected, onSelect }) {
  const p = data.playerById.get(id);
  if (!p) return null;
  const games = (opponents.get(week.event) || new Map()).get(p.team) || [];
  const xp = ctx.xpts(id, week.index) * (id === week.captain ? (week.chip === "3xc" ? 3 : 2) : 1);
  const flagged = p.status !== "a" || (p.chance_of_playing_next_round != null && p.chance_of_playing_next_round < 100);
  return html`
    <button class=${`pcard ${selected ? "is-selected" : ""} ${flagged ? "is-flagged" : ""} ${ctx.isOwn && ctx.isOwn(id, week.index) ? "has-own" : ""}`} onClick=${() => onSelect(id)}
            aria-pressed=${selected} title=${p.news || ""}>
      ${id === week.captain && html`<span class="armband pcard-badge">${week.chip === "3xc" ? "3x" : "C"}</span>`}
      ${id === week.vice && html`<span class="armband armband-vice pcard-badge">V</span>`}
      <${Kit} data=${data} teamId=${p.team} goalkeeper=${p.element_type === 1} size=${40} />
      <span class="pcard-name">${p.web_name}</span>
      <${FixtureChips} data=${data} p=${p} games=${games} rate=${rate} />
      <span class="pcard-xp">${dec(xp, 1)}</span>
    </button>`;
}

function Pitch({ data, week, ctx, opponents, rate, selected, onSelect, subFrom, subTargets, onSub }) {
  const rows = data.rules.positions.map((pos) => week.lineup.filter((id) => data.playerById.get(id)?.element_type === pos.id));
  // Each card has FPL-style substitution arrows: press them, then press the green arrows on the player to swap with.
  // Cards drop into formation row by row when the gameweek changes (--row / --k set the stagger; CSS section 22).
  const card = (id, k = 0) => {
    const state = subFrom == null ? "" : id === subFrom ? "is-sub-source" : subTargets.has(id) ? "is-sub-target" : "is-sub-dim";
    return html`<div class=${`pcard-wrap ${state}`} key=${id} style=${`--k:${k}`}>
      <button class="sub-btn" onClick=${() => onSub(id)} aria-label=${`Substitute ${data.playerById.get(id)?.web_name}`}
              title=${subFrom == null ? "Substitute" : id === subFrom ? "Cancel" : "Swap with this player"}>⇅</button>
      <${PlayerCard} data=${data} id=${id} week=${week} ctx=${ctx} opponents=${opponents} rate=${rate}
                     selected=${selected === id} onSelect=${(x) => (subFrom != null ? onSub(x) : onSelect(x))} />
    </div>`;
  };
  return html`
    <div class="pitch">
      <svg class="pitch-markings" viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden="true">
        <g fill="none" stroke="currentColor" stroke-width="1.2">
          <path d="M80 0V48H320V0" /><path d="M150 0V18H250V0" /><path d="M160 48A44 44 0 0 0 240 48" />
          <path d="M0 300H400" /><circle cx="200" cy="300" r="48" />
        </g>
      </svg>
      ${rows.map((ids, r) => html`<div class="pitch-row" style=${`--row:${r}`}>${ids.map((id, k) => card(id, k))}</div>`)}
    </div>
    <div class="bench" aria-label="Bench" style="--row:4">
      ${week.bench.map((id, i) => html`<div class="bench-slot"><span class="bench-no">${i === 0 ? "GK" : i}</span>${card(id, i)}</div>`)}
    </div>`;
}

/** Searchable list of players who could come in for `outId`. */
function Replacements({ data, ctx, week, outId, bankBefore, sellPrice, onPick, onClose, onBan }) {
  const [query, setQuery] = useState("");
  const [affordable, setAffordable] = useState(true);
  const [watchOnly, setWatchOnly] = useState(false);
  const [watch, toggleWatch] = useWatchlist();
  const out = data.playerById.get(outId);
  const budget = bankBefore + sellPrice;
  const end = Math.min(ctx.events.length, week.index + SORT_WEEKS);
  const remaining = (id) => { let s = 0; for (let i = week.index; i < end; i++) s += ctx.xpts(id, i); return s; };
  const clubs = new Map();
  for (const id of week.squad) if (id !== outId) { const t = data.playerById.get(id).team; clubs.set(t, (clubs.get(t) || 0) + 1); }
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.players
      .filter((p) => p.element_type === out.element_type && p.can_select && !week.squad.includes(p.id))
      .filter((p) => !affordable || p.now_cost <= budget)
      .filter((p) => !watchOnly || watch.has(p.id))
      .filter((p) => !q || `${p.web_name} ${p.second_name} ${data.teamById.get(p.team).name}`.toLowerCase().includes(q))
      .map((p) => ({ p, horizon: remaining(p.id), next: ctx.xpts(p.id, week.index), clubFull: (clubs.get(p.team) || 0) >= data.rules.squad.team_limit }))
      .sort((a, b) => b.horizon - a.horizon)
      .slice(0, REPLACEMENTS_SHOWN);
  }, [query, affordable, watchOnly, watch, outId, week.event, budget]);
  const lastEvent = ctx.events[end - 1];
  return html`
    <section class="panel replace">
      <header class="panel-head">
        <h2>Replace ${out.web_name}</h2>
        <button class="btn btn-quiet" onClick=${onClose}><${IconClose} />Cancel</button>
      </header>
      <p class="panel-note">You have ${money(budget)} to spend: ${money(bankBefore)} in the bank plus ${money(sellPrice)} from selling him.
        Sorted by projected points from Gameweek ${week.event} to ${lastEvent}.</p>
      <div class="toolbar">
        <label class="search"><${IconSearch} /><span class="visually-hidden">Search players</span>
          <input type="search" placeholder="Search players or clubs" value=${query} onInput=${(e) => setQuery(e.target.value)} /></label>
        <label class="check"><input type="checkbox" checked=${affordable} onChange=${(e) => setAffordable(e.target.checked)} /><span>Only players I can afford</span></label>
        <label class="check"><input type="checkbox" checked=${watchOnly} onChange=${(e) => setWatchOnly(e.target.checked)} /><span>Watchlist only</span></label>
      </div>
      <div class="table-scroll">
        <table class="data-table replace-table">
          <thead><tr><th class="col-player">Player</th><th class="num">Price</th><th class="num">GW${week.event}</th><th class="num">To GW${lastEvent}</th><th></th></tr></thead>
          <tbody>
            ${list.map(({ p, horizon, next, clubFull }) => html`
              <tr key=${p.id}>
                <th scope="row" class="col-player"><span class="player-cell">
                  <${Kit} data=${data} teamId=${p.team} goalkeeper=${p.element_type === 1} />
                  <span class="player-text"><span class="player-name">${p.web_name}<button class=${`star-btn ${watch.has(p.id) ? "is-on" : ""}`} onClick=${(e) => { e.stopPropagation(); toggleWatch(p.id); }}
                    aria-pressed=${watch.has(p.id)} title=${watch.has(p.id) ? "Remove from watchlist" : "Add to watchlist"}>${watch.has(p.id) ? "★" : "☆"}</button></span>
                    <span class="player-meta">${data.teamById.get(p.team).short_name}${p.news ? ` · ${p.news}` : ""}</span></span></span></th>
                <td class="num">${money(p.now_cost)}</td>
                <td class="num">${dec(next, 1)}</td>
                <td class="num"><b>${dec(horizon, 1)}</b></td>
                <td class="num">${clubFull
                  ? html`<span class="muted" title="You already have the maximum from this club">Club full</span>`
                  : html`<button class="btn" onClick=${() => onPick(p.id)}>Bring in</button>`}
                  <button class="btn btn-quiet" title="The transfer suggester will never buy him" onClick=${() => onBan(p.id)}>Never buy</button></td>
              </tr>`)}
          </tbody>
        </table>
        ${list.length === 0 && html`<p class="panel-note">No one matches. Untick "Only players I can afford" or shorten the search.</p>`}
      </div>
    </section>`;
}

/** Load / save / export / import plans, and edit the starting bank and free transfers. */
function PlanBar({ plan, setPlan, data, dirty, setDirty }) {
  const [saved, setSaved] = useState(listPlans());
  const [message, setMessage] = useState("");
  const say = (text) => { setMessage(text); setTimeout(() => setMessage(""), 3000); };
  // On the website, saved plans follow you between devices (laptop mode: does nothing).
  const sync = () => syncPlans().then((result) => {
    setSaved(listPlans());
    if (result !== "synced" && result !== "offline") say(result);
  });
  useEffect(() => { sync(); }, []);
  const save = () => {
    const name = (prompt("Name this plan:", plan.name) || "").trim();
    if (!name) return;
    const next = { ...clonePlan(plan), name };
    if (savePlan(next)) { setPlan(next); setSaved(listPlans()); setDirty(false); say(`Saved "${name}".`); sync(); }
    else say("Couldn't save in this browser. Use Export to keep a copy as a file.");
  };
  const load = (name) => {
    if (!name) return;
    if (name === "__new") { setPlan(planFromMyTeam(data.myTeam, data)); setDirty(false); return; }
    setPlan(clonePlan(saved[name])); rememberCurrent(name); setDirty(false);
  };
  const remove = () => {
    if (!saved[plan.name] || !confirm(`Delete the saved plan "${plan.name}"?`)) return;
    deletePlan(plan.name); setSaved(listPlans()); say(`Deleted "${plan.name}".`); sync();
  };
  const onImport = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    importPlan(file).then((p) => { setPlan(p); setDirty(true); say(`Opened "${p.name}" from the file. Save it to keep it here.`); })
      .catch((err) => say(err.message || "That file couldn't be read."));
    e.target.value = "";
  };
  const setStart = (key, value) => { const next = clonePlan(plan); next.start[key] = value; setPlan(next); setDirty(true); };
  return html`
    <div class="planbar">
      <label class="select"><span class="visually-hidden">Open a plan</span>
        <select value=${saved[plan.name] ? plan.name : ""} onChange=${(e) => load(e.target.value)}>
          ${!saved[plan.name] && html`<option value="">${plan.name} (not saved)</option>`}
          ${Object.keys(saved).sort().map((n) => html`<option value=${n}>${n}</option>`)}
          <option value="__new">Start again from my team</option>
        </select></label>
      <button class="btn btn-primary" onClick=${save}>${dirty ? "Save plan" : "Save as"}</button>
      <button class="btn" onClick=${() => exportPlan(plan)}>Export</button>
      <label class="btn">Import<input type="file" accept="application/json,.json" class="visually-hidden" onChange=${onImport} /></label>
      ${saved[plan.name] && html`<button class="btn btn-quiet" onClick=${remove}>Delete</button>`}
      <span class="planbar-fields">
        <label class="field">Bank £<input type="number" step="0.1" min="0" value=${(plan.start.bank / 10).toFixed(1)}
               onChange=${(e) => setStart("bank", Math.round(Number(e.target.value) * 10) || 0)} /></label>
        <label class="field">Free transfers <input type="number" min="0" max=${data.rules.transfers.max_free_transfers} value=${plan.start.freeTransfers}
               onChange=${(e) => setStart("freeTransfers", Math.max(0, Math.min(data.rules.transfers.max_free_transfers, Number(e.target.value) || 0)))} /></label>
      </span>
      ${message && html`<span class="planbar-msg" role="status">${message}</span>`}
    </div>`;
}

/** Where Bench Boost and Triple Captain would gain most, with this plan's squads. */
function ChipTiming({ data, ctx, plan, onPick }) {
  const t = chipTiming(plan, ctx, data.myTeam.chips_remaining);
  const rows = [["bboost", t.bboost], ["3xc", t["3xc"]]].filter(([, list]) => list.length);
  if (!rows.length) return null;
  const name = (id) => data.playerById.get(id)?.web_name;
  return html`
    <section class="panel">
      <header class="panel-head"><h2>Chip timing</h2></header>
      ${rows.map(([chip, list]) => html`
        <p class="panel-note"><b>${CHIP_LABELS[chip]}:</b> ${list.slice(0, 3).map((o, k) => html`${k ? ", " : ""}<button class="link-btn" onClick=${() => onPick(o.event, chip)}>GW${o.event}</button> +${dec(o.gain, 1)}${o.captain ? ` (${name(o.captain)})` : ""}`)}</p>`)}
      <p class="panel-note">Gains use your plan's squad each week. Click a gameweek to play the chip there. Plan transfers first: a double gameweek or a stronger bench changes the answer.</p>
    </section>`;
}

export function PlannerPage({ data }) {
  const ctx0 = useMemo(() => makeContext(data), [data]);
  const [plan, setPlanRaw] = useState(() => {
    const name = currentPlanName();
    const saved = name && listPlans()[name];
    return saved && saved.start ? clonePlan(saved) : planFromMyTeam(data.myTeam, data);
  });
  const [dirty, setDirty] = useState(false);
  const setPlan = (p) => setPlanRaw(p);
  const ctx = useMemo(() => makeContext(data, plan.overrides || {}, plan.fixtureMoves || []), [data, plan.overrides, plan.fixtureMoves]);
  const result = useMemo(() => evaluate(plan, ctx), [plan, ctx]);
  const [event, setEvent] = useState(result.weeks[0]?.event);
  const [selected, setSelected] = useState(null);
  const [replacing, setReplacing] = useState(null);
  const opponents = useMemo(() => opponentsByEvent(data, plan.fixtureMoves), [data, plan.fixtureMoves]);
  const rate = useMemo(() => difficultyRater(data.projections), [data]);
  useEffect(() => { setSelected(null); setReplacing(null); }, [event]);
  // (hooks stay above the early return below)
  const chipReset = useMemo(() => new Set((data.rules.chips || []).map((c) => c.start_event).filter((ev) => ev > ctx.events[0])), [data, ctx]);
  const tabsRef = useRef(null);
  useEffect(() => {
    const on = tabsRef.current && tabsRef.current.querySelector(".gw-tab.is-on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [event]);
  if (!data.projections || !result.weeks.length) {
    return html`<section class="empty"><h1>No projections yet</h1><p>Refresh the data so the planner has projected points to work with.</p></section>`;
  }
  const week = result.weeks.find((w) => w.event === event) || result.weeks[0];
  // Weeks beyond the projections' reliable range are faded; gameweeks where a new chip window opens are flagged.
  const reliableUntil = data.projections ? data.projections.reliableWeeks : ctx.events.length;
  const isFar = (w) => w.index >= reliableUntil;

  const edit = (fn) => {
    const next = clonePlan(plan);
    next.weeks[week.event] = next.weeks[week.event] || { transfers: [] };
    fn(next.weeks[week.event], next);
    setPlan(next); setDirty(true);
  };

  // Transfers: replacing someone bought earlier THIS week edits that transfer instead of stacking another.
  const transferIn = (inId) => {
    edit((w) => {
      w.transfers = w.transfers || [];
      const chained = w.transfers.find((t) => t.in === replacing);
      if (chained) {
        if (chained.out === inId) w.transfers = w.transfers.filter((t) => t !== chained);   // back to the original player
        else chained.in = inId;
      } else {
        w.transfers.push({ out: replacing, in: inId });
      }
      if (w.captain === replacing) w.captain = null;
      if (w.vice === replacing) w.vice = null;
      w.lineup = null;
    });
    setReplacing(null); setSelected(null);
  };
  const undoTransfer = (t) => edit((w) => { w.transfers = w.transfers.filter((x) => x.out !== t.out || x.in !== t.in); w.lineup = null; });

  // Clicking two players, one starting and one on the bench, swaps them if the formation allows.
  const onSelect = (id) => {
    if (selected && selected !== id) {
      const a = week.lineup.includes(selected), b = week.lineup.includes(id);
      if (a !== b) {
        const lineup = week.lineup.map((x) => (x === (a ? selected : id) ? (a ? id : selected) : x));
        if (squadProblems(week.squad, ctx, { bank: 0, lineup }).length === 0) {
          edit((w) => { w.lineup = lineup; });
          setSelected(null);
          return;
        }
      }
    }
    setSelected(selected === id ? null : id);
  };
  // Substitution arrows: pick a player, then a legal swap partner (starter <-> bench, formation kept).
  const [subFrom, setSubFrom] = useState(null);
  const swapLineup = (a, b) => {
    const aIn = week.lineup.includes(a);
    return week.lineup.map((x) => (x === (aIn ? a : b) ? (aIn ? b : a) : x));
  };
  const subTargets = new Set(subFrom == null ? [] : week.squad.filter((id) => id !== subFrom
    && week.lineup.includes(id) !== week.lineup.includes(subFrom)
    && squadProblems(week.squad, ctx, { bank: 0, lineup: swapLineup(subFrom, id) }).length === 0));
  const onSub = (id) => {
    if (subFrom == null) { setSubFrom(id); setSelected(null); return; }
    if (id !== subFrom && subTargets.has(id)) {
      const lineup = swapLineup(subFrom, id);
      edit((w) => { w.lineup = lineup; });
    }
    setSubFrom(null);
  };
  const setRole = (role) => edit((w) => {
    w[role] = selected;
    if (role === "captain" && w.vice === selected) w.vice = week.captain;
    if (role === "vice" && w.captain === selected) w.captain = week.vice;
    w.lineup = week.lineup;           // pin the current line-up so the armband stays put
  });
  const setChip = (chip) => edit((w) => { w.chip = chip || null; });
  const [solverSettings, setSolverSettingsRaw] = useState(() => ({ ...SOLVER_DEFAULTS, horizon: data.meta.planner.horizon_default, ...(loadSetting("solver", {}) || {}) }));
  const setSolverSettings = (v) => { setSolverSettingsRaw(v); saveSetting("solver", v); };
  const toggleList = (key, id) => {
    const next = clonePlan(plan);
    next.solver = next.solver || { locked: [], banned: [] };
    const list = next.solver[key] || [];
    next.solver[key] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    setPlan(next); setDirty(true);
  };
  // Replace this week and later with the solver's answer; earlier weeks are untouched.
  const applySolved = (weeks) => {
    const next = clonePlan(plan);
    for (const ev of Object.keys(next.weeks)) if (Number(ev) >= week.event) delete next.weeks[ev];
    Object.assign(next.weeks, JSON.parse(JSON.stringify(weeks)));
    setPlan(next); setDirty(true);
  };
  const resetWeek = () => { const next = clonePlan(plan); delete next.weeks[week.event]; setPlan(next); setDirty(true); };

  const chips = availableChips(data.myTeam.chips_remaining, plan, week.event);
  const sel = selected && data.playerById.get(selected);
  const sellPrice = (id) => {
    const state = stateBefore(plan, ctx, week.event);
    return state.prices?.[id]?.sell ?? data.playerById.get(id).now_cost;
  };
  const weekPlan = plan.weeks[week.event] || {};

  return html`
    <header class="page-head">
      <h1>Planner</h1>
      <p class="page-sub">Projected ${dec(result.total, 1)} points over Gameweeks ${result.weeks[0].event} to ${result.weeks.at(-1).event}${result.hits ? `, after ${result.hits} hit${result.hits > 1 ? "s" : ""}` : ""}.${result.weeks.some(isFar) ? " Faded weeks are far ahead and rough." : ""}</p>
    </header>
    <${PlanBar} plan=${plan} setPlan=${(p) => { setPlan(p); }} data=${data} dirty=${dirty} setDirty=${setDirty} />

    <nav class="gw-tabs" aria-label="Gameweeks" ref=${tabsRef}>
      ${result.weeks.map((w) => html`
        <button class=${`gw-tab ${w.event === week.event ? "is-on" : ""} ${w.problems.length ? "has-problem" : ""} ${isFar(w) ? "is-far" : ""} ${chipReset.has(w.event) ? "window-start" : ""}`}
                onClick=${() => setEvent(w.event)} aria-current=${w.event === week.event ? "true" : null}
                title=${[chipReset.has(w.event) ? `Gameweek ${w.event}: the second set of chips starts.` : "", isFar(w) ? "Far ahead: a rough projection from club ratings and current form." : ""].filter(Boolean).join(" ") || null}>
          ${chipReset.has(w.event) && html`<span class="gw-tab-flag">Chips reset</span>`}
          <span class="gw-tab-label">GW${w.event}</span>
          <span class="gw-tab-points">${dec(w.points, 1)}</span>
          <span class="gw-tab-marks">${w.chip ? CHIP_LABELS[w.chip].split(" ").map((s) => s[0]).join("") : ""}${w.transfersMade ? ` ${w.transfersMade}T` : ""}</span>
        </button>`)}
    </nav>

    <div class="planner-grid">
      <div class="planner-main">
        <dl class="week-stats">
          <div><dt>Projected points</dt><dd><${AnimatedNumber} value=${week.points} format=${(v) => dec(v, 1)} duration=${400} /></dd></div>
          <div><dt>Bank</dt><dd class=${week.bank < 0 ? "bad" : ""}>${money(week.bank)}</dd></div>
          <div><dt>Free transfers</dt><dd>${week.chip === "wildcard" || week.chip === "freehit" ? "Unlimited" : week.freeTransfers}</dd></div>
          <div><dt>Transfers</dt><dd>${week.transfersMade}${week.hits ? html` <small class="bad">−${week.hitCost} pts</small>` : ""}</dd></div>
        </dl>
        ${week.problems.length > 0 && html`<div class="banner banner-warn inline-banner" role="alert"><p>${week.problems.join(" ")}</p></div>`}
        <${Pitch} key=${week.event} data=${data} week=${week} ctx=${ctx} opponents=${opponents} rate=${rate} selected=${selected} onSelect=${onSelect}
                  subFrom=${subFrom} subTargets=${subTargets} onSub=${onSub} />
        <p class="panel-note">Select a player for options. To substitute, press the ⇅ arrows on a player, then the green arrows on who to swap with.</p>
      </div>

      <aside class="planner-side">
        ${replacing ? html`
          <${Replacements} data=${data} ctx=${ctx} week=${week} outId=${replacing} bankBefore=${week.bank}
                           sellPrice=${sellPrice(replacing)} onPick=${transferIn} onClose=${() => setReplacing(null)}
                           onBan=${(id) => toggleList("banned", id)} />` : html`
          ${sel && html`
            <section class="panel">
              <header class="panel-head"><h2>${sel.web_name}</h2><span class="muted">${money(sel.now_cost)}, sells for ${money(sellPrice(selected))}</span></header>
              ${sel.news && html`<p class="panel-note">${sel.news}</p>`}
              <div class="action-row">
                <button class="btn btn-primary" onClick=${() => setReplacing(selected)}>Transfer out</button>
                ${week.lineup.includes(selected) && selected !== week.captain && html`<button class="btn" onClick=${() => setRole("captain")}>Make captain</button>`}
                ${week.lineup.includes(selected) && selected !== week.vice && selected !== week.captain && html`<button class="btn" onClick=${() => setRole("vice")}>Make vice-captain</button>`}
                <button class="btn" onClick=${() => toggleList("locked", selected)} title="The transfer suggester will always keep him">
                  ${plan.solver?.locked?.includes(selected) ? "Stop keeping" : "Always keep"}</button>
              </div>
              <p class="panel-note">Projected: ${ctx.events.slice(week.index, week.index + 5).map((ev, k) => `GW${ev} ${dec(ctx.xpts(selected, week.index + k), 1)}`).join(", ")}</p>
              <${ProjectionEditor} data=${data} ctx=${ctx} plan=${plan} setPlan=${(p) => { setPlan(p); setDirty(true); }} playerId=${selected} fromIndex=${week.index} />
            </section>`}
          <section class="panel">
            <header class="panel-head"><h2>Gameweek ${week.event}</h2>
              ${plan.weeks[week.event] && html`<button class="btn btn-quiet" onClick=${resetWeek}>Undo this week's changes</button>`}</header>
            <label class="select"><span class="field-label">Chip</span>
              <select value=${weekPlan.chip || ""} onChange=${(e) => setChip(e.target.value)}>
                <option value="">No chip</option>
                ${[...new Set([...chips, ...(weekPlan.chip ? [weekPlan.chip] : [])])].map((c) => html`<option value=${c}>${CHIP_LABELS[c] || c}</option>`)}
              </select></label>
            ${weekPlan.chip === "freehit" && html`<p class="panel-note">Free Hit: your squad goes back to normal after this gameweek.</p>`}
            ${isFar(week) && html`<p class="panel-note">Gameweek ${week.event} is more than ${reliableUntil} weeks away. Its numbers use the same model, but form, injuries and fixture dates will change, so treat them as rough.</p>`}
            ${chipReset.has(week.event) && html`<p class="panel-note">The second set of chips starts this gameweek: Wildcard, Free Hit, Bench Boost and Triple Captain are available again, and unused first-set chips have expired.</p>`}
            ${week.transfers.length ? html`
              <ul class="transfer-list">
                ${week.transfers.map((t) => html`
                  <li><span class="bad">${data.playerById.get(t.out)?.web_name}</span> → <span class="good">${data.playerById.get(t.in)?.web_name}</span>
                    <button class="btn btn-quiet" onClick=${() => undoTransfer(t)} aria-label="Undo this transfer"><${IconClose} /></button></li>`)}
              </ul>` : html`<p class="panel-note">No transfers planned this gameweek.</p>`}
          </section>
          <${SolverPanel} data=${data} ctx=${ctx} plan=${plan} fromEvent=${week.event} onApply=${applySolved}
                          settings=${solverSettings} setSettings=${setSolverSettings} />
          <${RateTeam} data=${data} ctx=${ctx} plan=${plan} fromEvent=${week.event} />
          <${TransferChipTiming} data=${data} ctx=${ctx} plan=${plan} fromEvent=${week.event} settings=${solverSettings} onApply=${applySolved} />
          <${FixtureMoves} data=${data} ctx=${ctx} plan=${plan} setPlan=${(p) => { setPlan(p); setDirty(true); }} />
          <${PlanCompare} data=${data} plan=${plan} />
          <${ChipTiming} data=${data} ctx=${ctx} plan=${plan} onPick=${(ev, chip) => { setEvent(ev); const next = clonePlan(plan); next.weeks[ev] = { ...(next.weeks[ev] || { transfers: [] }), chip }; setPlan(next); setDirty(true); }} />
          <section class="panel">
            <header class="panel-head"><h2>Plan at a glance</h2></header>
            <ul class="glance">
              ${result.weeks.filter((w) => w.transfersMade || w.chip).map((w) => html`
                <li><b>GW${w.event}</b> ${w.chip ? `${CHIP_LABELS[w.chip]}. ` : ""}${w.transfers.map((t) => `${data.playerById.get(t.out)?.web_name} → ${data.playerById.get(t.in)?.web_name}`).join(", ")}${w.hits ? ` (−${w.hitCost})` : ""}</li>`)}
              ${!result.weeks.some((w) => w.transfersMade || w.chip) && html`<li class="muted">Nothing planned yet. Select a player and choose Transfer out.</li>`}
            </ul>
          </section>`}
      </aside>
    </div>`;
}
