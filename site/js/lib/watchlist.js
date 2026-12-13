// Watchlist: players you want to keep an eye on. Kept in this browser (localStorage "underlap.watchlist").
import { useState } from "./preact.js";
import { loadSetting, saveSetting } from "./storage.js";

export const getWatchlist = () => new Set(loadSetting("watchlist", []) || []);

/** [Set of player ids, toggle(id)] — every component using it re-reads on its own toggles. */
export function useWatchlist() {
  const [ids, setIds] = useState(getWatchlist);
  const toggle = (id) => {
    const next = getWatchlist();
    if (next.has(id)) next.delete(id); else next.add(id);
    saveSetting("watchlist", [...next]);
    setIds(next);
  };
  return [ids, toggle];
}
