// Web Worker: runs the HiGHS solve off the main thread so the page stays responsive.
// Receives plain data (Maps and functions can't be posted), rebuilds what solvePlan needs, posts the result back.
import { getHighs } from "./highs-loader.js";
import { solvePlan } from "./solve.js";

self.onmessage = async (e) => {
  const { id, plan, options, players, rules, events, xpts } = e.data;
  try {
    const playerById = new Map(players.map((p) => [p.id, p]));
    const table = new Map(xpts);
    const ctx = { rules, events, players: playerById, xpts: (pid, i) => table.get(pid)?.[i] ?? 0 };
    const highs = await getHighs();
    const result = await solvePlan(highs, plan, { players, playerById }, ctx, options);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
