// Players: a sortable, filterable table of every player in the game.
// M3 grows this into the full player database (per-90 views, comparison charts).
import { html, useMemo, useState } from "../lib/preact.js";
import { difficultyRater, modeForPosition } from "../lib/difficulty.js";
import { useWatchlist } from "../lib/watchlist.js";
import { PlayerCompare } from "../components/player-compare.js";
import { ImportProjections } from "../components/import-projections.js";

const COMPARE_MAX = 4;
import { dec, int, money, pct } from "../lib/format.js";
import { upcomingByTeam } from "../lib/fixtures.js";
import { xptsOver } from "../lib/data.js";
import { Kit } from "../components/kit.js";
import { IconSearch, IconClose } from "../components/icons.js";

const PAGE_SIZE = 50;        // rows added each time "Show more" is pressed
const FIXTURES_SHOWN = 3;

// Table columns. `value` feeds sorting; `show` formats the cell. To add a
// column, add a line here: nothing else needs to change.
const COLUMNS = [
  { key: "now_cost", label: "Price", hint: "Current price", value: (p) => p.now_cost, show: (p) => money(p.now_cost) },
  { key: "selected_by_percent", label: "Own", hint: "Owned by this share of all managers", value: (p) => p.selected_by_percent, show: (p) => pct(p.selected_by_percent) },
  { key: "total_points", label: "Pts", hint: "Total points this season", value: (p) => p.total_points, show: (p) => int(p.total_points) },
  { key: "form", label: "Form", hint: "Average points per match over the last 30 days", value: (p) => p.form, show: (p) => dec(p.form, 1) },
  { key: "minutes", label: "Mins", hint: "Minutes played", value: (p) => p.minutes, show: (p) => int(p.minutes) },
  { key: "goals_scored", label: "G", hint: "Goals", value: (p) => p.goals_scored, show: (p) => p.goals_scored },
  { key: "assists", label: "A", hint: "Assists", value: (p) => p.assists, show: (p) => p.assists },
  { key: "expected_goals", label: "xG", hint: "Expected goals", value: (p) => p.expected_goals, show: (p) => dec(p.expected_goals) },
  { key: "expected_assists", label: "xA", hint: "Expected assists", value: (p) => p.expected_assists, show: (p) => dec(p.expected_assists) },
  { key: "expected_goal_involvements_per_90", label: "xGI/90", hint: "Expected goals plus assists per 90 minutes", value: (p) => p.expected_goal_involvements_per_90, show: (p) => dec(p.expected_goal_involvements_per_90) },
  { key: "defensive_contribution_per_90", label: "DC/90", hint: "Defensive contributions per 90 minutes", value: (p) => p.defensive_contribution_per_90, show: (p) => dec(p.defensive_contribution_per_90, 1) },
];

const COMPONENT_LABELS = {
  appearance: "playing", goals: "goals", assists: "assists", clean_sheet: "clean sheet", goals_conceded: "goals conceded",
  saves: "saves", bonus: "bonus", defensive_contribution: "defensive contribution", cards: "cards",
};

/** "Where the points come from" text for the xPts tooltip, biggest sources first. */
function breakdownText(proj) {
  const parts = Object.entries(proj.next).filter(([, v]) => Math.abs(v) >= 0.05).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  return parts.map(([k, v]) => `${COMPONENT_LABELS[k] || k} ${v.toFixed(1)}`).join(", ");
}

/**
 * Projection columns, placed first when Underlap's model has run. Without
 * projections (first run failed, or a very old cache) FPL's own estimate is shown instead.
 */
function projectionColumns(data) {
  const pr = data.projections;
  if (!pr) {
    return [{ key: "ep_next", label: "FPL xP", hint: "FPL's own points estimate for the next gameweek", value: (p) => p.ep_next, show: (p) => dec(p.ep_next, 1) }];
  }
  const gw = pr.events[0];
  const span = Math.min(5, pr.events.length);
  const get = (p) => pr.byId.get(p.id);
  return [
    { key: "xpts_next", label: `xPts GW${gw}`, hint: `Projected points in Gameweek ${gw}. Hover a number to see where they come from.`,
      value: (p) => (get(p) ? get(p).xpts[0] : null), show: (p) => (get(p) ? dec(get(p).xpts[0], 1) : "–"),
      title: (p) => (get(p) ? breakdownText(get(p)) : "") },
    { key: "xpts_span", label: `xPts next ${span}`, hint: `Projected points over Gameweeks ${gw} to ${pr.events[span - 1]}`,
      value: (p) => xptsOver(pr, p.id, span), show: (p) => dec(xptsOver(pr, p.id, span), 1) },
    { key: "xmins_next", label: "xMins", hint: `Expected minutes in Gameweek ${gw}`,
      value: (p) => (get(p) ? get(p).xmins[0] : null), show: (p) => (get(p) ? int(get(p).xmins[0]) : "–") },
  ];
}

const STATUS_TEXT = { d: "Doubtful", i: "Injured", s: "Suspended", u: "Unavailable", n: "Not available" };

function StatusFlag({ player }) {
  if (player.status === "a" && !player.news) return null;
  const chance = player.chance_of_playing_next_round;
  const level = chance == null ? (player.status === "a" ? "note" : "out") : chance >= 75 ? "minor" : chance > 0 ? "doubt" : "out";
  const label = STATUS_TEXT[player.status] || "News";
  return html`<span class=${`flag flag-${level}`} title=${player.news || label}>
    <span class="visually-hidden">${label}: ${player.news}</span>${chance != null && chance < 100 ? `${chance}%` : "!"}</span>`;
}

/**
 * Next fixtures as coloured chips, same rule as the planner cards and the Fixtures page:
 * goalkeepers and defenders by clean-sheet chance, midfielders and forwards by expected goals.
 * FPL's own 1-5 rating only when there are no projections.
 */
function NextFixtures({ data, player, list, rate }) {
  if (!list || !list.length) return html`<span class="muted">No fixture</span>`;
  const mode = modeForPosition(player.element_type);
  return html`<span class="fixtures">${list.slice(0, FIXTURES_SHOWN).map((f) => {
    const r = rate(player.team, f.opponent, f.home, mode);
    const what = r ? (mode === "attack" ? `${dec(r.value, 1)} expected goals` : `${Math.round(r.value * 100)}% clean-sheet chance`) : `FPL difficulty ${f.difficulty}`;
    return html`<span class=${`fdr fdr-${r ? r.band : f.difficulty}`} title=${`Gameweek ${f.event}, ${data.teamById.get(f.opponent).name} ${f.home ? "at home" : "away"}: ${what}`}>
      ${data.teamById.get(f.opponent).short_name}<small>${f.home ? "H" : "A"}</small></span>`;
  })}</span>`;
}

/** One plain sentence on how far to trust the projections, from the model's own backtest. */
function ModelNote({ data }) {
  const pr = data.projections;
  if (!pr) return null;
  const bt = pr.backtest;
  const tested = bt && bt.events_tested && bt.events_tested.length;
  return html`
    <p class="model-note">
      xPts are Underlap's own projections, built from expected goals, minutes and fixtures in Gameweeks ${pr.basedOnEvents[0]} to ${pr.basedOnEvents[pr.basedOnEvents.length - 1]}.
      ${tested ? ` Tested on Gameweeks ${bt.events_tested[0]} to ${bt.events_tested[tested - 1]}, they were off by ${bt.mae_model.toFixed(2)} points per player on average. Guessing from recent form was off by ${bt.mae_baseline.toFixed(2)}.` : ""}
    </p>`;
}

export function PlayersPage({ data }) {
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(0);            // 0 = all
  const [team, setTeam] = useState(0);                    // 0 = all
  const [maxPrice, setMaxPrice] = useState(0);            // 0 = any, otherwise tenths of £m
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [watchOnly, setWatchOnly] = useState(false);
  const [watch, toggleWatch] = useWatchlist();
  const [compare, setCompare] = useState([]);
  const toggleCompare = (id) => setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-COMPARE_MAX)));
  const columns = useMemo(() => [...projectionColumns(data), ...COLUMNS], [data]);
  const defaultSort = { key: data.projections ? "xpts_span" : "total_points", dir: -1 };
  const [sort, setSort] = useState(defaultSort);   // dir: -1 high to low, 1 low to high
  const [limit, setLimit] = useState(PAGE_SIZE);

  const upcoming = useMemo(() => upcomingByTeam(data.fixtures, data.meta.next_event || 1), [data]);
  const rate = useMemo(() => difficultyRater(data.projections), [data]);
  const priceSteps = useMemo(() => {
    const top = Math.max(...data.players.map((p) => p.now_cost));
    const steps = [];
    for (let v = 45; v < top; v += v < 80 ? 5 : 10) steps.push(v);
    return steps;
  }, [data]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const column = columns.find((c) => c.key === sort.key) || columns[0];
    const filtered = data.players.filter((p) => {
      if (!showUnavailable && (!p.can_select || p.status === "u")) return false;
      if (position && p.element_type !== position) return false;
      if (team && p.team !== team) return false;
      if (maxPrice && p.now_cost > maxPrice) return false;
      if (watchOnly && !watch.has(p.id)) return false;
      if (q) {
        const haystack = `${p.web_name} ${p.first_name} ${p.second_name} ${data.teamById.get(p.team).name}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    const value = sort.key === "web_name" ? null : column.value;
    filtered.sort((a, b) => {
      if (!value) return sort.dir * a.web_name.localeCompare(b.web_name);
      const x = value(a), y = value(b);
      if (x == null && y == null) return 0;
      if (x == null) return 1;                             // blanks always sink to the bottom
      if (y == null) return -1;
      return sort.dir * (x - y) || b.total_points - a.total_points;
    });
    return filtered;
  }, [data, columns, query, position, team, maxPrice, showUnavailable, watchOnly, watch, sort]);

  // Any filter change starts the list from the top again.
  const change = (setter) => (value) => { setter(value); setLimit(PAGE_SIZE); };
  // Three clicks on a heading: its natural order, then reversed, then back to the default order.
  const sortBy = (key) => {
    const first = key === "web_name" ? 1 : -1;
    setSort((s) => {
      if (s.key !== key) return { key, dir: first };
      if (s.dir === first) return { key, dir: -first };
      return defaultSort;
    });
    setLimit(PAGE_SIZE);
  };
  const filtersOn = query || position || team || maxPrice || showUnavailable || watchOnly;
  const reset = () => { setQuery(""); setPosition(0); setTeam(0); setMaxPrice(0); setShowUnavailable(false); setWatchOnly(false); setLimit(PAGE_SIZE); };

  const header = (key, label, hint, cls = "num") => html`
    <th class=${cls} aria-sort=${sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : null}>
      <button class="th-sort" onClick=${() => sortBy(key)} title=${hint}>
        ${label}<span class="th-arrow" aria-hidden="true">${sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
      </button>
    </th>`;

  return html`
    <header class="page-head">
      <h1>Players</h1>
      <p class="page-sub">${int(rows.length)} of ${int(data.players.length)} players. Select a heading to sort; select it a third time to go back to the default order.</p>
    </header>

    <div class="toolbar">
      <label class="search">
        <${IconSearch} />
        <span class="visually-hidden">Search players or clubs</span>
        <input type="search" placeholder="Search players or clubs" value=${query}
               onInput=${(e) => change(setQuery)(e.target.value)} />
      </label>
      <div class="segmented" role="group" aria-label="Position">
        <button class=${position === 0 ? "is-on" : ""} aria-pressed=${position === 0} onClick=${() => change(setPosition)(0)}>All</button>
        ${data.rules.positions.map((pos) => html`
          <button class=${position === pos.id ? "is-on" : ""} aria-pressed=${position === pos.id}
                  onClick=${() => change(setPosition)(pos.id)}>${pos.short}</button>`)}
      </div>
      <label class="select">
        <span class="visually-hidden">Club</span>
        <select value=${team} onChange=${(e) => change(setTeam)(Number(e.target.value))}>
          <option value="0">All clubs</option>
          ${[...data.teams].sort((a, b) => a.name.localeCompare(b.name)).map((t) => html`<option value=${t.id}>${t.name}</option>`)}
        </select>
      </label>
      <label class="select">
        <span class="visually-hidden">Maximum price</span>
        <select value=${maxPrice} onChange=${(e) => change(setMaxPrice)(Number(e.target.value))}>
          <option value="0">Any price</option>
          ${priceSteps.map((v) => html`<option value=${v}>Up to ${money(v)}</option>`)}
        </select>
      </label>
      <label class="check">
        <input type="checkbox" checked=${watchOnly} onChange=${(e) => change(setWatchOnly)(e.target.checked)} />
        <span>Watchlist only${watch.size ? ` (${watch.size})` : ""}</span>
      </label>
      <label class="check">
        <input type="checkbox" checked=${showUnavailable} onChange=${(e) => change(setShowUnavailable)(e.target.checked)} />
        <span>Include players who have left</span>
      </label>
      ${filtersOn && html`<button class="btn btn-quiet" onClick=${reset}><${IconClose} />Clear filters</button>`}
    </div>

    <${ImportProjections} data=${data} />
    ${compare.length > 0 && html`<${PlayerCompare} data=${data} ids=${compare} onRemove=${toggleCompare} />`}
    ${rows.length === 0 ? html`
      <section class="empty">
        <h2>No players match</h2>
        <p>Try a shorter search or clear the filters.</p>
        <button class="btn btn-primary" onClick=${reset}>Clear filters</button>
      </section>` : html`
      <div class="table-scroll table-panel">
        <table class="data-table">
          <thead>
            <tr>
              ${header("web_name", "Player", "Sort by name", "col-player")}
              ${columns.map((c) => header(c.key, c.label, c.hint))}
              <th class="col-fixtures">Next ${FIXTURES_SHOWN}</th>
            </tr>
          </thead>
          <tbody>
            ${rows.slice(0, limit).map((p) => html`
              <tr key=${p.id}>
                <th scope="row" class="col-player">
                  <span class="player-cell">
                    <${Kit} data=${data} teamId=${p.team} goalkeeper=${p.element_type === 1} />
                    <span class="player-text">
                      <span class="player-name">${p.web_name}<${StatusFlag} player=${p} /><button class=${`star-btn ${watch.has(p.id) ? "is-on" : ""}`} onClick=${(e) => { e.stopPropagation(); toggleWatch(p.id); }}
                    aria-pressed=${watch.has(p.id)} title=${watch.has(p.id) ? "Remove from watchlist" : "Add to watchlist"}>${watch.has(p.id) ? "★" : "☆"}</button><button class=${`cmp-btn ${compare.includes(p.id) ? "is-on" : ""}`} onClick=${() => toggleCompare(p.id)}
                    aria-pressed=${compare.includes(p.id)} title="Compare with other players">Compare</button></span>
                      <span class="player-meta"><span class=${`pos pos-${p.element_type}`}>${data.positionById.get(p.element_type).short}</span>${data.teamById.get(p.team).short_name}</span>
                    </span>
                  </span>
                </th>
                ${columns.map((c) => html`<td class=${`num ${sort.key === c.key ? "is-sorted" : ""}`} title=${c.title ? c.title(p) : null}>${c.show(p)}</td>`)}
                <td class="col-fixtures"><${NextFixtures} data=${data} player=${p} list=${upcoming.get(p.team)} rate=${rate} /></td>
              </tr>`)}
          </tbody>
        </table>
      </div>
      ${rows.length > limit && html`
        <div class="more">
          <button class="btn" onClick=${() => setLimit(limit + PAGE_SIZE)}>Show ${Math.min(PAGE_SIZE, rows.length - limit)} more</button>
          <span class="muted">Showing ${limit} of ${int(rows.length)}</span>
        </div>`}`}
    <${ModelNote} data=${data} />`;
}
