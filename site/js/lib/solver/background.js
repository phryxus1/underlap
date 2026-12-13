// Runs solvePlan in a Web Worker (worker.js), falling back to the main thread if workers are unavailable.
import { getHighs } from "./highs-loader.js";
import { solvePlan } from "./solve.js";

const PLAYER_FIELDS = ["id", "element_type", "team", "now_cost", "can_select", "status", "web_name"];
let worker = null;
let workerBroken = false;
let nextId = 1;

function payload(data, ctx) {
  return {
    players: data.players.map((p) => Object.fromEntries(PLAYER_FIELDS.map((k) => [k, p[k]]))),
    rules: ctx.rules,
    events: ctx.events,
    xpts: data.players.map((p) => [p.id, ctx.events.map((_, i) => ctx.xpts(p.id, i))]),   // overrides already applied
  };
}

function viaWorker(plan, data, ctx, options) {
  if (!worker) worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMessage = (e) => {
      if (e.data.id !== id) return;
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      if (e.data.error) reject(new Error(e.data.error));
      else resolve(e.data.result);
    };
    const onError = (e) => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      workerBroken = true;
      worker = null;
      reject(Object.assign(new Error(e.message || "worker failed"), { workerFailure: true }));
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ id, plan: JSON.parse(JSON.stringify(plan)), options, ...payload(data, ctx) });
  });
}

/** Same result as solvePlan(); the page keeps working while it runs. */
export async function solveInBackground(plan, data, ctx, options) {
  if (!workerBroken && typeof Worker !== "undefined") {
    try {
      return await viaWorker(plan, data, ctx, options);
    } catch (e) {
      if (!e.workerFailure) throw e;          // a real solver error: report it
    }
  }
  return solvePlan(await getHighs(), plan, data, ctx, options);
}
