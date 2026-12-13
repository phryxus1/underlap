// Overview: my team at a glance. The next deadline, last gameweek, the season
// so far, and the squad as it stood at the last deadline.
import { html, useEffect, useState } from "../lib/preact.js";
import { countdownParts, dateTimeLong, int, money, ordinal } from "../lib/format.js";
import { Kit } from "../components/kit.js";
import { AnimatedNumber } from "../components/motion.js";

const CHIP_NAMES = { wildcard: "Wildcard", freehit: "Free Hit", bboost: "Bench Boost", "3xc": "Triple Captain" };
const CHIP_SHORT = { wildcard: "WC", freehit: "FH", bboost: "BB", "3xc": "TC" };

/** Ticking countdown to the next deadline. Re-renders twice a minute. */
function Countdown({ deadline }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const parts = deadline ? countdownParts(deadline, now) : null;
  if (!parts) return html`<p class="countdown countdown-passed">Deadline passed</p>`;
  const unit = (value, label) => html`<span class="countdown-unit"><b>${value}</b><span>${label}</span></span>`;
  return html`
    <p class="countdown" aria-label=${`${parts.days} days, ${parts.hours} hours, ${parts.minutes} minutes`}>
      ${unit(parts.days, "d")}${unit(String(parts.hours).padStart(2, "0"), "h")}${unit(String(parts.minutes).padStart(2, "0"), "m")}
    </p>`;
}

/** Faint pitch markings behind the hero: halfway line, centre circle, penalty area. */
const PitchLines = () => html`
  <svg class="pitch-lines" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <g fill="none" stroke="currentColor" stroke-width="2">
      <path d="M600 -20V420" /><circle cx="600" cy="200" r="118" /><circle cx="600" cy="200" r="3" fill="currentColor" />
      <path d="M1220 40H1010V360H1220" /><path d="M1220 130H1120V270H1220" /><path d="M1010 140A84 84 0 0 0 1010 260" />
      <path d="M-20 40H190V360H-20" /><path d="M-20 130H80V270H-20" /><path d="M190 140A84 84 0 0 1 190 260" />
    </g>
  </svg>`;

function Hero({ data }) {
  const { meta, myTeam, league, gameweeks } = data;
  const entry = myTeam.entry;
  const last = myTeam.history[myTeam.history.length - 1];
  const gw = gameweeks.find((g) => g.id === last.event);
  const diff = gw && gw.average_entry_score ? last.points - gw.average_entry_score : null;
  const leagueRow = league && league.standings.find((r) => r.entry === entry.id);

  let summary = `${last.points} points in Gameweek ${last.event}`;
  if (diff != null) summary += diff === 0 ? ", level with the average." : `, ${Math.abs(diff)} ${diff > 0 ? "above" : "below"} the average.`;
  else summary += ".";

  return html`
    <section class="hero reveal">
      <${PitchLines} />
      <div class="hero-team">
        <p class="hero-manager">${entry.manager}</p>
        <h1 class="hero-name">${entry.name}</h1>
        <p class="hero-summary">${summary}
          ${leagueRow && html` You're ${ordinal(leagueRow.rank)} of ${league.standings.length} in ${league.name}.`}</p>
      </div>
      <div class="hero-deadline">
        <p class="hero-deadline-label">${meta.next_event ? `Gameweek ${meta.next_event} deadline in` : "Season finished"}</p>
        ${meta.next_event && html`<${Countdown} deadline=${meta.next_deadline} />`}
        ${meta.next_event && html`<p class="hero-deadline-date">${dateTimeLong(meta.next_deadline)}, your time</p>`}
      </div>
    </section>`;
}

function Figures({ data }) {
  const { myTeam, meta } = data;
  const entry = myTeam.entry;
  const last = myTeam.history[myTeam.history.length - 1];
  const prev = myTeam.history[myTeam.history.length - 2];
  const rankMove = prev ? prev.overall_rank - last.overall_rank : null;       // positive = climbed
  const topPct = meta.total_managers ? (entry.overall_rank / meta.total_managers) * 100 : null;
  const ft = myTeam.free_transfers;
  const chips = myTeam.chips_remaining.filter((c) => meta.next_event >= c.start_event && meta.next_event <= c.stop_event);

  const item = (label, value, note, tone) => html`
    <div class="figure">
      <dt>${label}</dt>
      <dd><span class="figure-value">${value}</span>${note && html`<span class=${`figure-note ${tone || ""}`}>${note}</span>`}</dd>
    </div>`;

  return html`
    <dl class="figures">
      ${item("Total points", html`<${AnimatedNumber} value=${entry.overall_points} format=${int} />`)}
      ${item("Overall rank", html`<${AnimatedNumber} value=${entry.overall_rank} format=${int} duration=${900} />`,
        rankMove != null && rankMove !== 0 ? `${rankMove > 0 ? "Up" : "Down"} ${int(Math.abs(rankMove))}` : topPct != null ? `Top ${topPct.toFixed(0)}%` : null,
        rankMove > 0 ? "good" : rankMove < 0 ? "bad" : "")}
      ${item("Squad value", html`<${AnimatedNumber} value=${entry.value} format=${(v) => money(Math.round(v))} />`, `${money(entry.bank)} in the bank`)}
      ${item("Free transfers", ft.next_event, "Estimated from your history")}
      ${item("Chips you can play", chips.length ? chips.map((c) => CHIP_NAMES[c.name] || c.name).join(", ") : "None", null)}
    </dl>`;
}

/** One bar per gameweek: my points, with a chalk tick at the overall average. */
function SeasonChart({ data }) {
  const { myTeam, gameweeks } = data;
  const chipByEvent = new Map(myTeam.chips_used.map((c) => [c.event, c.name]));
  const rows = myTeam.history.map((h) => {
    const gw = gameweeks.find((g) => g.id === h.event) || {};
    return { ...h, average: gw.average_entry_score || 0, chip: chipByEvent.get(h.event) };
  });
  const top = Math.max(...rows.map((r) => Math.max(r.points, r.average)), 1);
  return html`
    <section class="panel">
      <header class="panel-head">
        <h2>Season so far</h2>
        <p class="legend"><span class="legend-bar"></span>Your points<span class="legend-tick"></span>Average</p>
      </header>
      <ol class="season-chart" style=${{ "--bars": rows.length }}>
        ${rows.map((r) => html`
          <li class="season-col" title=${`Gameweek ${r.event}: ${r.points} points (average ${r.average})${r.event_transfers_cost ? `, includes a ${r.event_transfers_cost}-point hit` : ""}`}>
            <span class="season-points">${r.points}</span>
            <span class="season-track">
              <span class=${`season-bar ${r.points >= r.average ? "is-above" : ""}`} style=${{ height: `${(r.points / top) * 100}%` }}></span>
              <span class="season-tick" style=${{ bottom: `${(r.average / top) * 100}%` }}></span>
            </span>
            <span class="season-gw">${r.event}</span>
            <span class="season-chip">${r.chip ? CHIP_SHORT[r.chip] || r.chip : ""}</span>
          </li>`)}
      </ol>
      <p class="panel-note">${rows.filter((r) => r.points >= r.average).length} of ${rows.length} gameweeks at or above the average. Chips played are marked under the gameweek number.</p>
    </section>`;
}

function Squad({ data }) {
  const { myTeam, playerById, positionById, teamById, live, projections } = data;
  const picks = myTeam.picks;
  if (!picks) return null;
  const showPoints = live && live.event === picks.event;
  const xp = (id) => (projections && projections.byId.get(id) ? projections.byId.get(id).xpts[0] : null);
  // Projected score if this exact line-up and captain were kept for the next gameweek.
  const projected = projections
    ? picks.picks.reduce((sum, pk) => sum + (xp(pk.element) || 0) * Math.min(pk.multiplier, 2), 0)
    : null;
  const row = (pick) => {
    const p = playerById.get(pick.element);
    if (!p) return null;
    const stats = showPoints ? live.byId.get(p.id) : null;
    const raw = stats ? stats.total_points : null;
    const benched = pick.multiplier === 0;
    return html`
      <tr class=${benched ? "is-bench" : ""}>
        <td class="squad-player">
          <${Kit} data=${data} teamId=${p.team} goalkeeper=${p.element_type === 1} />
          <span class="squad-name">${p.web_name}
            ${pick.is_captain && html`<span class="armband" title="Captain">C</span>`}
            ${pick.is_vice_captain && html`<span class="armband armband-vice" title="Vice-captain">V</span>`}
          </span>
        </td>
        <td class="squad-meta">${teamById.get(p.team).short_name}</td>
        <td class="squad-meta"><span class=${`pos pos-${p.element_type}`}>${positionById.get(p.element_type).short}</span></td>
        <td class="num">${money(p.now_cost)}</td>
        <td class="num squad-points">${raw == null ? "–" : benched ? raw : raw * pick.multiplier}</td>
        ${projections && html`<td class="num squad-xpts">${xp(p.id) == null ? "–" : xp(p.id).toFixed(1)}</td>`}
      </tr>`;
  };
  const starters = picks.picks.filter((p) => p.position <= data.rules.squad.play);
  const bench = picks.picks.filter((p) => p.position > data.rules.squad.play);
  const benchPoints = myTeam.history.find((h) => h.event === picks.event);
  return html`
    <section class="panel">
      <header class="panel-head">
        <h2>Squad at the Gameweek ${picks.event} deadline</h2>
        ${picks.active_chip && html`<p class="legend">${CHIP_NAMES[picks.active_chip] || picks.active_chip} played</p>`}
      </header>
      <div class="table-scroll">
        <table class="squad-table">
          <thead><tr><th>Player</th><th>Club</th><th>Pos</th><th class="num">Price</th><th class="num">GW${picks.event}<span class="wide-only"> pts</span></th>
            ${projections && html`<th class="num">xPts<span class="wide-only"> GW${projections.events[0]}</span></th>`}</tr></thead>
          <tbody>${starters.map(row)}</tbody>
          <tbody class="squad-bench">
            <tr class="squad-divider"><th colspan="6">Bench${benchPoints ? `, ${benchPoints.points_on_bench} points left on it` : ""}</th></tr>
            ${bench.map(row)}
          </tbody>
        </table>
      </div>
      <p class="panel-note">
        ${projected != null && html`Kept as it is, this line-up projects to ${projected.toFixed(1)} points in Gameweek ${projections.events[0]}, captain included. `}
        Transfers made since that deadline don't appear until the next one passes.</p>
    </section>`;
}

export function OverviewPage({ data }) {
  if (!data.myTeam) {
    return html`
      <section class="empty">
        <h1>No team loaded yet</h1>
        <p>Set your FPL team ID in config.json, then refresh the data.</p>
      </section>`;
  }
  return html`
    <${Hero} data=${data} />
    <${Figures} data=${data} />
    <div class="overview-grid">
      <${SeasonChart} data=${data} />
      <${Squad} data=${data} />
    </div>`;
}
