// Outside projections from a CSV you downloaded yourself (for example a free projections export).
// Underlap never fetches or scrapes them: you choose the file, it is read in this browser only.
//
// Accepted columns (case-insensitive):
//   player: "ID" / "id" / "element"  (FPL player id)  — or "Name" plus optional "Team" (matched to FPL names)
//   points per gameweek: "16_Pts", "GW16", "16"  (also "16_xPts")
// Stored in localStorage "underlap.imported" = {name, importedAt, weight, xpts: {id: {event: points}}}.
// applyImported() blends them into data.projections before the pages see it: weight 1 = theirs only,
// 0.5 = half and half. Players or weeks the file doesn't cover keep Underlap's numbers.
import { loadSetting, saveSetting } from "./storage.js";

const KEY = "imported";

/** Minimal CSV parser: commas, quoted fields with "" escapes, \n or \r\n line ends. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** CSV text -> {xpts: {id: {event: n}}, events: [..], matched, unmatched: [names]}. Throws a readable Error. */
export function readProjectionsCsv(text, data) {
  const rows = parseCsv(text.replace(/^﻿/, ""));
  if (rows.length < 2) throw new Error("The file has no rows.");
  const head = rows[0].map((h) => h.trim());
  const low = head.map((h) => h.toLowerCase());
  const idCol = low.findIndex((h) => h === "id" || h === "element" || h === "player_id");
  const nameCol = low.findIndex((h) => h === "name" || h === "player" || h === "web_name");
  const teamCol = low.findIndex((h) => h === "team" || h === "club");
  const weekCols = [];
  head.forEach((h, i) => {
    const m = /^(?:gw)?\s*(\d{1,2})(?:[_ ]?(?:x?pts))?$/i.exec(h);
    if (m && i !== idCol) weekCols.push({ i, event: Number(m[1]) });
  });
  if (!weekCols.length) throw new Error('No points columns found. Expected headings like "16_Pts" or "GW16".');
  if (idCol < 0 && nameCol < 0) throw new Error('No player column found. Expected "ID" or "Name".');

  const teamKey = new Map();
  for (const t of data.teams) { teamKey.set(norm(t.name), t.id); teamKey.set(norm(t.short_name), t.id); }
  const byName = new Map();
  for (const p of data.players) {
    for (const n of new Set([p.web_name, `${p.first_name} ${p.second_name}`, p.second_name])) {
      const k = norm(n);
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(p);
    }
  }
  const xpts = {};
  const unmatched = [];
  for (const r of rows.slice(1)) {
    let player = null;
    if (idCol >= 0 && data.playerById.has(Number(r[idCol]))) player = data.playerById.get(Number(r[idCol]));
    if (!player && nameCol >= 0) {
      let options = byName.get(norm(r[nameCol])) || [];
      if (options.length > 1 && teamCol >= 0) options = options.filter((p) => p.team === teamKey.get(norm(r[teamCol])));
      if (options.length === 1) player = options[0];
    }
    if (!player) { unmatched.push(r[nameCol] ?? r[idCol] ?? "?"); continue; }
    const own = {};
    for (const { i, event } of weekCols) {
      const v = Number(String(r[i] ?? "").trim());
      if (r[i] !== undefined && String(r[i]).trim() !== "" && Number.isFinite(v)) own[event] = v;
    }
    if (Object.keys(own).length) xpts[player.id] = own;
  }
  const matched = Object.keys(xpts).length;
  if (!matched) throw new Error("No player in the file matched an FPL player.");
  return { xpts, events: weekCols.map((w) => w.event), matched, unmatched };
}

export const loadImported = () => loadSetting(KEY, null);
export const saveImported = (imp) => saveSetting(KEY, imp);
export const clearImported = () => saveSetting(KEY, null);

/** Blend imported points into data.projections (returns a new data object; the original is untouched). */
export function applyImported(data, imp) {
  if (!imp || !data.projections || !imp.xpts) return data;
  const w = Math.max(0, Math.min(1, Number(imp.weight ?? 1)));
  const events = data.projections.events;
  const byId = new Map(data.projections.byId);
  for (const [id, own] of Object.entries(imp.xpts)) {
    const base = byId.get(Number(id));
    if (!base) continue;
    const xp = base.xpts.map((v, i) => (own[events[i]] != null ? (1 - w) * v + w * own[events[i]] : v));
    byId.set(Number(id), { ...base, xpts: xp, total: xp.reduce((a, b) => a + b, 0), imported: true });
  }
  return { ...data, projections: { ...data.projections, byId, imported: { name: imp.name, weight: w, importedAt: imp.importedAt } } };
}
