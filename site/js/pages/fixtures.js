// Fixture ticker: each club's next N gameweeks, coloured by how good the fixtures are.
// Three views: Underlap attack (expected goals scored), Underlap defence (clean-sheet chance), FPL's own 1-5 difficulty.
import { html, useMemo, useState } from "../lib/preact.js";
import { dec } from "../lib/format.js";
import { RotationFinder } from "../components/rotation.js";

// Thresholds that turn a number into difficulty colours 1 (best) .. 5 (worst).
const BANDS = {
  attack: [2.0, 1.6, 1.25, 0.95],     // expected goals scored per match
  defence: [0.45, 0.35, 0.25, 0.17],  // clean-sheet probability per match
};
const band = (value, cuts) => { let b = 1; for (const c of cuts) { if (value >= c) return b; b++; } return 5; };

/**
 * Expected goals for every fixture from the club ratings in projections.json:
 * league_avg x attack(team) x defence(opponent) x home factor (or its inverse away).
 * The same formula the model uses, so any gameweek to the end of the season can be shown.
 */
function fixtureFromRatings(pr, team, opp, home) {
  const att = new Map(pr.ratings.map((r) => [r.team, r.attack]));
  const def = new Map(pr.ratings.map((r) => [r.team, r.defence]));
  const venue = home ? pr.homeFactor : 1 / pr.homeFactor;
  const gf = pr.leagueAvgGoals * (att.get(team) ?? 1) * (def.get(opp) ?? 1) * venue;
  const ga = pr.leagueAvgGoals * (att.get(opp) ?? 1) * (def.get(team) ?? 1) / venue;
  return { goals_for: gf, clean_sheet: Math.min(1, Math.exp(-ga) * pr.csCalibration) };
}

export function FixturesPage({ data }) {
  const pr = data.projections;
  const [mode, setMode] = useState(pr ? "attack" : "fpl");
  const upcoming = data.gameweeks.filter((g) => g.id >= (data.meta.next_event || 1)).map((g) => g.id);
  const [from, setFrom] = useState(upcoming[0]);
  const [to, setTo] = useState(upcoming[Math.min(5, upcoming.length - 1)]);
  const [sortBy, setSortBy] = useState("run");
  const events = upcoming.filter((e) => e >= from && e <= Math.max(from, to));
  const setRange = (f, t) => { setFrom(f); setTo(Math.max(f, t)); };

  // cell data: team -> event -> [ {opp, home, value, band} ]
  const cells = useMemo(() => {
    const out = new Map(data.teams.map((t) => [t.id, new Map(events.map((e) => [e, []]))]));
    if (mode === "fpl" || !pr) {
      for (const f of data.fixtures) {
        if (!events.includes(f.event)) continue;
        out.get(f.team_h).get(f.event).push({ opp: f.team_a, home: true, value: f.team_h_difficulty, band: f.team_h_difficulty });
        out.get(f.team_a).get(f.event).push({ opp: f.team_h, home: false, value: f.team_a_difficulty, band: f.team_a_difficulty });
      }
    } else {
      const projected = new Set(pr.events);
      for (const f of pr.teamFixtures) {
        if (!events.includes(f.event)) continue;
        const value = mode === "attack" ? f.goals_for : f.clean_sheet;
        out.get(f.team).get(f.event).push({ opp: f.opponent, home: f.home, value, band: band(value, BANDS[mode]) });
      }
      // Gameweeks past the projection horizon: same formula from the club ratings.
      for (const f of data.fixtures) {
        if (!events.includes(f.event) || projected.has(f.event)) continue;
        for (const [team, opp, home] of [[f.team_h, f.team_a, true], [f.team_a, f.team_h, false]]) {
          const est = fixtureFromRatings(pr, team, opp, home);
          const value = mode === "attack" ? est.goals_for : est.clean_sheet;
          out.get(team).get(f.event).push({ opp, home, value, band: band(value, BANDS[mode]) });
        }
      }
    }
    return out;
  }, [data, mode, from, to]);

  // A run's score: sum over its matches (a double counts twice, a blank counts nothing). Higher is better.
  const runScore = (team) => {
    let s = 0;
    for (const games of cells.get(team.id).values()) for (const g of games) s += mode === "fpl" ? 6 - g.value : g.value;
    return s;
  };
  const teams = [...data.teams].sort((a, b) => (sortBy === "run" ? runScore(b) - runScore(a) : a.name.localeCompare(b.name)));
  const show = (g) => (mode === "attack" ? dec(g.value, 1) : mode === "defence" ? `${Math.round(g.value * 100)}%` : "");

  return html`
    <header class="page-head">
      <h1>Fixtures</h1>
      <p class="page-sub">${mode === "attack" ? "Expected goals each club scores per match." : mode === "defence" ? "Chance each club keeps a clean sheet." : "FPL's own difficulty rating, 1 easy to 5 hard."} Greener is better.${pr && events.some((e) => !pr.events.includes(e)) ? " Gameweeks after the projections use the same club ratings." : ""}</p>
    </header>
    <div class="toolbar">
      <div class="segmented" role="group" aria-label="View">
        ${pr && html`<button class=${mode === "attack" ? "is-on" : ""} aria-pressed=${mode === "attack"} onClick=${() => setMode("attack")}>Attack</button>
        <button class=${mode === "defence" ? "is-on" : ""} aria-pressed=${mode === "defence"} onClick=${() => setMode("defence")}>Defence</button>`}
        <button class=${mode === "fpl" ? "is-on" : ""} aria-pressed=${mode === "fpl"} onClick=${() => setMode("fpl")}>FPL difficulty</button>
      </div>
      <label class="select range-select"><span>From</span>
        <select value=${from} onChange=${(e) => setRange(Number(e.target.value), to)}>
          ${upcoming.map((e) => html`<option value=${e}>GW${e}</option>`)}
        </select></label>
      <label class="select range-select"><span>to</span>
        <select value=${to} onChange=${(e) => setRange(from, Number(e.target.value))}>
          ${upcoming.filter((e) => e >= from).map((e) => html`<option value=${e}>GW${e}</option>`)}
        </select></label>
      <div class="segmented" role="group" aria-label="Quick ranges">
        ${[3, 6, 10].map((n) => html`<button onClick=${() => setRange(upcoming[0], upcoming[Math.min(n - 1, upcoming.length - 1)])}>Next ${n}</button>`)}
      </div>
      <label class="select"><span class="visually-hidden">Sort</span>
        <select value=${sortBy} onChange=${(e) => setSortBy(e.target.value)}>
          <option value="run">Best run first</option><option value="name">Club name</option>
        </select></label>
    </div>
    <div class="table-scroll table-panel">
      <table class="data-table ticker">
        <thead><tr><th class="col-player">Club</th>${events.map((e) => html`<th class="ticker-gw">GW${e}</th>`)}</tr></thead>
        <tbody>
          ${teams.map((t) => html`
            <tr key=${t.id}>
              <th scope="row" class="col-player ticker-club">${t.name}</th>
              ${events.map((e) => {
                const games = cells.get(t.id).get(e);
                if (!games.length) return html`<td class="ticker-cell"><span class="ticker-blank">No game</span></td>`;
                return html`<td class="ticker-cell">${games.map((g) => html`
                  <span class=${`fdr fdr-${g.band} ticker-chip`} title=${`${data.teamById.get(g.opp).name} ${g.home ? "at home" : "away"}`}>
                    ${data.teamById.get(g.opp).short_name}<small>${g.home ? "H" : "A"}</small>${show(g) && html`<em>${show(g)}</em>`}</span>`)}</td>`;
              })}
            </tr>`)}
        </tbody>
      </table>
    </div>
    <${RotationFinder} data=${data} cells=${cells} events=${events} mode=${mode} />
    <${BlanksAndDoubles} data=${data} />`;
}

/**
 * Blank and double gameweeks still to come, from gameweeks.json (FPL's own fixture list), plus matches with
 * no date yet. Which of your players each one affects. The planner's "What if a match moves?" plans ahead.
 */
export function blanksAndDoubles(data) {
  const next = data.meta.next_event || 1;
  const weeks = (data.gameweeks || []).filter((g) => g.id >= next && ((g.blank_teams || []).length || (g.double_teams || []).length));
  const undated = (data.fixtures || []).filter((f) => f.event == null && !f.finished);
  return { weeks, undated };
}

function BlanksAndDoubles({ data }) {
  const { weeks, undated } = blanksAndDoubles(data);
  const mine = (data.myTeam?.picks?.picks || []).map((p) => data.playerById.get(p.element)).filter(Boolean);
  const short = (id) => data.teamById.get(id)?.short_name || id;
  const affected = (teams) => mine.filter((p) => teams.includes(p.team)).map((p) => p.web_name);
  return html`
    <section class="panel">
      <header class="panel-head"><h2>Blanks and doubles</h2></header>
      ${weeks.length === 0 && undated.length === 0 ? html`<p class="panel-note">None announced for the rest of the season. Cup rounds often move matches from about January; to plan for a rumoured one, use "What if a match moves?" in the planner.</p>` : html`
        <table class="data-table">
          <thead><tr><th>Gameweek</th><th>Blank (no match)</th><th>Double (two matches)</th><th>Your players</th></tr></thead>
          <tbody>${weeks.map((g) => html`<tr>
            <th scope="row">GW${g.id}</th>
            <td>${(g.blank_teams || []).map(short).join(", ") || "–"}</td>
            <td>${(g.double_teams || []).map(short).join(", ") || "–"}</td>
            <td>${[...affected(g.blank_teams || []).map((n) => `${n} (blank)`), ...affected(g.double_teams || []).map((n) => `${n} (double)`)].join(", ") || "–"}</td></tr>`)}</tbody>
        </table>
        ${undated.length > 0 && html`<p class="panel-note">No date yet: ${undated.map((f) => `${short(f.team_h)} v ${short(f.team_a)}`).join(", ")}. These usually become a double later.</p>`}`}
    </section>`;
}
