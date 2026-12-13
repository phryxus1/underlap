// Entry point. Loads the data once, then renders the shell and the current page.
import { html, render, useCallback, useEffect, useRef, useState } from "./lib/preact.js";
import { loadData, getServerStatus, startRefresh } from "./lib/data.js";
import { applyImported, loadImported } from "./lib/imported.js";
import { useRoute } from "./lib/router.js";
import { applyDefaultTheme } from "./lib/theme.js";
import { PAGES, pageForRoute } from "./pages/index.js";
import { Shell } from "./components/shell.js";

const POLL_MS = 700;            // how often to ask the laptop server for refresh progress (hosted mode sends its own)
const HOSTED_GRACE_MS = 60000;  // hosted: how long to wait for GitHub to start a requested run

/**
 * Everything about the "Refresh data" button.
 * available: false when there is no server -> the button hides itself.
 * hosted: true on the website, where the button asks GitHub Actions to run the refresh workflow.
 */
function useRefresh(reload) {
  const [state, setState] = useState({ available: false, running: false, label: "" });
  const polling = useRef(false);

  const poll = useCallback(async (startedAt = 0) => {
    if (polling.current) return;
    polling.current = true;
    try {
      let seenRunning = false;
      let wait = POLL_MS;
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        const s = await getServerStatus();
        if (!s) { setState({ available: false, running: false, label: "" }); return; }   // server was closed
        wait = s.poll_ms || POLL_MS;
        if (s.refreshing) seenRunning = true;
        // Hosted: GitHub takes a few seconds to list a run it was just asked for, so keep
        // waiting for it to appear (up to HOSTED_GRACE_MS) before deciding it has finished.
        const waitingForStart = s.hosted && startedAt && !seenRunning && Date.now() - startedAt < HOSTED_GRACE_MS;
        if (!s.refreshing && !waitingForStart) break;
        setState({ available: true, hosted: !!s.hosted, running: true, label: s.refreshing ? s.progress.label : "Starting", schedule: s.schedule });
      }
      await reload();
      setState((old) => ({ ...old, available: true, running: false, label: "" }));
    } finally {
      polling.current = false;
    }
  }, [reload]);

  // On page load: is there a server, and is a refresh already under way (e.g. started in another tab)?
  useEffect(() => {
    getServerStatus().then((s) => {
      if (!s || s.configured === false) return;
      setState({ available: true, hosted: !!s.hosted, schedule: s.schedule, running: s.refreshing, label: s.refreshing ? s.progress.label : "" });
      if (s.refreshing) poll();
    });
  }, [poll]);

  const start = useCallback(async () => {
    setState((old) => ({ ...old, available: true, running: true, label: "Starting" }));
    try {
      const started = await startRefresh();
      if (!started.ok) {
        setState((old) => ({ ...old, running: false, label: started.error }));
        setTimeout(() => setState((old) => (old.running ? old : { ...old, label: "" })), 6000);
        return;
      }
      poll(Date.now());
    } catch (e) {
      setState({ available: false, running: false, label: "" });
    }
  }, [poll]);

  return { ...state, start };
}

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const route = useRoute();

  const reload = useCallback(async () => {
    try {
      const loaded = applyImported(await loadData(), loadImported());   // outside projections, if the user imported some
      applyDefaultTheme(loaded.meta.default_theme);
      setData(loaded);
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  // Pages that change stored inputs (e.g. imported projections) ask for a reload with this event.
  useEffect(() => {
    const on = () => reload();
    window.addEventListener("underlap:reload", on);
    return () => window.removeEventListener("underlap:reload", on);
  }, [reload]);
  const refresh = useRefresh(reload);

  // Hooks must run in the same order on every render, so this sits above the early returns.
  const page = pageForRoute(route);
  useEffect(() => { document.title = `${page.label} – Underlap`; }, [page.id]);

  if (error && !data) {
    return html`
      <div class="boot">
        <p class="boot-title">Underlap</p>
        <p>The data files couldn't be loaded. Start the planner with start.command (Mac) or start.bat (Windows), then reload this page.</p>
        <p class="boot-detail">${error.message}</p>
      </div>`;
  }
  if (!data) {
    // Skeleton of the page frame while the data files load.
    return html`
      <div class="app" aria-busy="true">
        <aside class="rail"><div class="skeleton" style="height:2rem;width:9rem"></div>
          ${[1, 2, 3, 4, 5].map(() => html`<div class="skeleton" style="height:1.4rem;width:8rem"></div>`)}</aside>
        <div class="main"><div class="page">
          <div class="skeleton" style="height:13rem"></div>
          <div class="skeleton" style="height:5rem"></div>
          <div class="skeleton" style="height:18rem"></div>
          <span class="visually-hidden">Loading your FPL data</span>
        </div></div>
      </div>`;
  }

  return html`
    <${Shell} data=${data} pages=${PAGES} route=${page.id} refresh=${refresh}>
      <div class="page-enter" key=${page.id}><${page.component} data=${data} /></div>
    <//>`;
}

const root = document.getElementById("app");
root.textContent = "";            // remove the static "Loading" placeholder from index.html
render(html`<${App} />`, root);
