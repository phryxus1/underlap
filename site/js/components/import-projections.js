// "Projections source" panel: import a CSV of someone else's projections and blend it with Underlap's.
import { html, useState } from "../lib/preact.js";
import { dateTime } from "../lib/format.js";
import { clearImported, loadImported, readProjectionsCsv, saveImported } from "../lib/imported.js";

const reloadSite = () => window.dispatchEvent(new Event("underlap:reload"));

export function ImportProjections({ data }) {
  const current = data.projections?.imported;
  const [message, setMessage] = useState("");
  const onFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const imp = readProjectionsCsv(await file.text(), data);
      saveImported({ name: file.name, importedAt: new Date().toISOString(), weight: current?.weight ?? 0.5, xpts: imp.xpts });
      setMessage(`Read ${imp.matched} players for GW${Math.min(...imp.events)}–${Math.max(...imp.events)}.${imp.unmatched.length ? ` ${imp.unmatched.length} names didn't match an FPL player (e.g. ${imp.unmatched.slice(0, 3).join(", ")}).` : ""}`);
      reloadSite();
    } catch (err) {
      setMessage(err.message || "That file couldn't be read.");
    }
  };
  const setWeight = (w) => { const imp = loadImported(); if (imp) { saveImported({ ...imp, weight: w }); reloadSite(); } };
  const remove = () => { clearImported(); setMessage("Back to Underlap's projections."); reloadSite(); };
  return html`
    <details class="panel import-proj" open=${!!current}>
      <summary><b>Projections source:</b> ${current ? `${Math.round(current.weight * 100)}% from ${current.name}, ${Math.round((1 - current.weight) * 100)}% Underlap` : "Underlap"}</summary>
      <p class="panel-note">Have a projections CSV you downloaded yourself (for example a site's free export)? Import it here and Underlap blends it into every page, the planner and the transfer suggester. It stays in this browser. Columns: <code>ID</code> or <code>Name</code> (+ <code>Team</code>), and points per gameweek like <code>16_Pts</code> or <code>GW16</code>.</p>
      <div class="action-row">
        <label class="btn"><input type="file" accept=".csv,text/csv" class="visually-hidden" onChange=${onFile} />Import projections (CSV)</label>
        ${current && html`
          <label class="field"><span>Their share</span>
            <select value=${String(current.weight)} onChange=${(e) => setWeight(Number(e.target.value))}>
              ${[0.25, 0.5, 0.75, 1].map((w) => html`<option value=${String(w)}>${w * 100}%</option>`)}
            </select></label>
          <button class="btn btn-quiet" onClick=${remove}>Remove</button>`}
      </div>
      ${current && html`<p class="panel-note">Imported ${dateTime(current.importedAt)}. Players and weeks the file doesn't cover keep Underlap's numbers.</p>`}
      ${message && html`<p class="panel-note">${message}</p>`}
    </details>`;
}
