// Template team and effective ownership from a sample of the top managers (optional background job).
import { html, useEffect, useState } from "../lib/preact.js";
import { dateTime, int } from "../lib/format.js";
import { getServerStatus, startTop1k, unpack } from "../lib/data.js";
import { CHIP_LABELS } from "../lib/plan.js";
import { Following } from "../components/following.js";

export function TemplatePage({ data }) {
  const t = data.top1k;
  const [job, setJob] = useState(null);
  const [server, setServer] = useState(false);
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const s = await getServerStatus();
      if (!alive) return;
      setServer(Boolean(s));
      setJob(s ? s.top1k : null);
      if (s && s.top1k && s.top1k.running) setTimeout(poll, 2000);
    };
    poll();
    return () => { alive = false; };
  }, []);
  const run = async () => { await startTop1k(); setTimeout(async () => setJob((await getServerStatus())?.top1k), 500); };
  const mine = new Set((data.myTeam?.picks?.picks || []).map((p) => p.element));
  const name = (id) => data.playerById.get(id)?.web_name || id;
  const rows = t ? unpack(t.players).sort((a, b) => b.eo - a.eo) : [];
  const status = job && (job.running
    ? html`<p class="panel-note">Sampling: ${job.label} (${job.total ? Math.round((100 * job.done) / job.total) : 0}%). This takes about 8 minutes; you can keep using the site and reload this page later.</p>`
    : job.error ? html`<p class="bad">The last sample stopped: ${job.error}</p>` : null);
  return html`
    <header class="page-head">
      <h1>Top managers</h1>
      <p class="page-sub">${t ? `Squads of ${int(t.sample_size)} of the top ${int(t.requested)} managers overall, Gameweek ${t.event}, sampled ${dateTime(t.sampled_at)}.`
        : "What the best managers own and captain, from a sample of the top 1,000."}</p>
    </header>
    <section class="panel">
      ${status}
      ${server && !job?.running && !job?.sample && html`<button class="btn btn-primary" onClick=${run}>${t ? "Sample again now" : "Sample the top 1,000 now"}</button>`}
      ${job?.sample && html`<p class="panel-note">Sampling isn't available with the bundled sample data.</p>`}
      <p class="panel-note">${job?.enabled ? "Runs automatically after a refresh, at most once a day." : "To run it automatically once a day, open config.json and set \"enabled\" under \"top1k_sample\" to true."}${" "}
        Each run makes about 1,000 small requests to FPL, spaced out politely.</p>
    </section>
    ${t && html`
      <div class="overview-grid">
        <section class="panel">
          <header class="panel-head"><h2>Template squad</h2><p class="legend">Most-owned legal squad</p></header>
          <table class="squad-table"><tbody>${[...t.template].sort((a, b) => (data.playerById.get(a)?.element_type || 0) - (data.playerById.get(b)?.element_type || 0)).map((id) => { const r = rows.find((x) => x.id === id); return html`
            <tr class=${mine.has(id) ? "is-mine" : ""}><td>${name(id)}</td><td class="muted">${data.positionById.get(data.playerById.get(id)?.element_type)?.short || ""}</td>
              <td class="num">${r ? `${r.owned}%` : ""}</td></tr>`; })}</tbody></table>
          <p class="panel-note">You own ${t.template.filter((id) => mine.has(id)).length} of these 15. Chips played this gameweek: ${Object.entries(t.chips).map(([c, v]) => `${CHIP_LABELS[c] || c} ${v}%`).join(", ") || "none"}.</p>
        </section>
        <section class="panel">
          <header class="panel-head"><h2>Effective ownership</h2><p class="legend">Captains count twice</p></header>
          <div class="table-scroll" style="max-height: 32rem">
            <table class="squad-table"><thead><tr><th>Player</th><th class="num">Owned</th><th class="num">Captained</th><th class="num">Effective</th></tr></thead>
              <tbody>${rows.slice(0, 40).map((r) => html`<tr class=${mine.has(r.id) ? "is-mine" : ""}><td>${name(r.id)}</td><td class="num">${r.owned}%</td>
                <td class="num">${r.captained}%</td><td class="num"><b>${r.eo}%</b></td></tr>`)}</tbody></table>
          </div>
          <p class="panel-note">Effective ownership over 100% means these managers gain on you every time he scores if you don't own or captain him.</p>
        </section>
      </div>`}
    <${Following} data=${data} />`;
}
