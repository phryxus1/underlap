// Saved plans: kept in this browser's localStorage, plus export/import as a .json file.
// Storage errors (private browsing, full disk) never break the planner: saving simply reports false.
//
// On the website, plans also sync between devices: syncPlans() merges this browser's plans with
// plans/plans.json in the private repo (through the Worker's /api/plans). Each plan carries
// savedAt; the newer copy wins. A deleted plan leaves a tombstone {deleted: true, savedAt} so the
// deletion spreads too. On the laptop there is no /api/plans and syncPlans() quietly does nothing.
import { loadSetting, saveSetting } from "./storage.js";
import { apiWrite, getServerStatus } from "./data.js";

const KEY = "plans";              // { [name]: plan }
const CURRENT = "plans.current";  // name of the plan open last time
const DELETED = "plans.deleted";  // { [name]: savedAt } tombstones waiting to sync

export const listPlans = () => loadSetting(KEY, {}) || {};
export const currentPlanName = () => loadSetting(CURRENT, null);
export const rememberCurrent = (name) => saveSetting(CURRENT, name);

export function savePlan(plan) {
  const all = listPlans();
  plan.savedAt = new Date().toISOString();
  all[plan.name] = plan;
  const deleted = loadSetting(DELETED, {}) || {};
  delete deleted[plan.name];
  saveSetting(DELETED, deleted);
  return saveSetting(KEY, all) && rememberCurrent(plan.name);
}

export function deletePlan(name) {
  const all = listPlans();
  delete all[name];
  const deleted = loadSetting(DELETED, {}) || {};
  deleted[name] = new Date().toISOString();
  saveSetting(DELETED, deleted);
  return saveSetting(KEY, all);
}

/**
 * Merge two plan maps ({name: plan | {deleted: true, savedAt}}); the newer savedAt wins,
 * and a plan with no savedAt counts as oldest. Pure, so it is unit-tested.
 */
export function mergePlans(a, b) {
  const out = { ...a };
  for (const [name, theirs] of Object.entries(b || {})) {
    const ours = out[name];
    if (!ours || String(theirs.savedAt || "") > String(ours.savedAt || "")) out[name] = theirs;
  }
  return out;
}

/** This browser's plans plus tombstones, in the synced shape. */
function localSyncMap() {
  const map = { ...listPlans() };
  for (const [name, savedAt] of Object.entries(loadSetting(DELETED, {}) || {})) {
    if (!map[name] || String(savedAt) > String(map[name].savedAt || "")) map[name] = { deleted: true, savedAt };
  }
  return map;
}

/**
 * Two-way sync with the website's copy. Resolves to "synced", "offline" (no /api/plans: laptop mode)
 * or an error message. Never throws.
 */
export async function syncPlans(attempt = 0) {
  try {
    const server = await getServerStatus();
    if (!server || !server.plans_sync) return "offline";      // laptop server or GitHub Pages: nothing to sync with
    const res = await fetch("api/plans", { cache: "no-store" });
    if (!res.ok || !(res.headers.get("Content-Type") || "").includes("json")) return "offline";
    const remote = await res.json();
    const merged = mergePlans(localSyncMap(), remote.plans || {});
    const plans = {};
    const deleted = {};
    for (const [name, p] of Object.entries(merged)) {
      if (p.deleted) deleted[name] = p.savedAt; else plans[name] = p;
    }
    saveSetting(KEY, plans);
    saveSetting(DELETED, deleted);
    if (JSON.stringify(merged) === JSON.stringify(remote.plans || {})) return "synced";
    const put = await apiWrite("api/plans", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plans: merged, sha: remote.sha }),
    });
    if (put.status === 409 && attempt < 2) return syncPlans(attempt + 1);
    if (!put.ok) return (await put.json().catch(() => ({}))).error || `Sync failed (HTTP ${put.status}).`;
    return "synced";
  } catch (e) {
    return "offline";
  }
}

/** Download a plan as a file. */
export function exportPlan(plan) {
  const blob = new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `underlap-plan-${plan.name.replace(/[^\w-]+/g, "_")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Read a plan from a chosen file. Resolves to the plan, or rejects with a readable message. */
export function importPlan(file) {
  return file.text().then((text) => {
    const plan = JSON.parse(text);
    if (!plan || !plan.start || !Array.isArray(plan.start.squad) || typeof plan.weeks !== "object") {
      throw new Error("That file isn't an Underlap plan.");
    }
    return plan;
  });
}
