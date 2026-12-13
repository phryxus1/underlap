// The frame around every page: side rail (desktop) / bottom tabs (phone),
// the top bar with "last updated" and the Refresh button, the status banner
// and the footer.
import { html, useEffect, useRef, useState } from "../lib/preact.js";
import { dateLong, dateTime, timeAgo } from "../lib/format.js";
import { THEMES, currentTheme, setTheme } from "../lib/theme.js";
import { Logo, IconRefresh, IconPalette } from "./icons.js";

/** Palette button with a small menu of themes. Each swatch previews its theme's own colours. */
function ThemePicker() {
  const [open, setOpen] = useState(false);
  const [theme, setLocal] = useState(currentTheme());
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (e.type === "keydown" ? e.key === "Escape" : !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", close); };
  }, [open]);
  const pick = (id) => { setTheme(id); setLocal(id); setOpen(false); };
  return html`
    <div class="theme-picker" ref=${box}>
      <button class="btn btn-icon" onClick=${() => setOpen(!open)} aria-haspopup="true" aria-expanded=${open}
              aria-label="Change colour theme" title="Change colour theme"><${IconPalette} /></button>
      ${open && html`
        <div class="theme-menu" role="menu" aria-label="Colour theme">
          ${THEMES.map((t) => html`
            <button role="menuitemradio" aria-checked=${t.id === theme} class=${`theme-option ${t.id === theme ? "is-on" : ""}`}
                    onClick=${() => pick(t.id)}>
              <span class="theme-swatch" data-theme=${t.id} aria-hidden="true"><i></i></span>${t.label}
            </button>`)}
        </div>`}
    </div>`;
}

function RefreshControl({ data, refresh }) {
  const updated = data.meta.data_fetched_at;
  const schedule = refresh.schedule || data.meta.refresh_schedule || "";
  // On GitHub Pages there is no server, so no button: say when the data updates instead.
  const label = data.meta.source === "sample" ? "Sample data"
    : `Updated ${timeAgo(updated)}${!refresh.available && data.meta.refresh_schedule ? ` · refreshes ${data.meta.refresh_schedule}` : ""}`;
  return html`
    <div class="refresh">
      <span class="refresh-time" title=${`Data from ${dateTime(updated)}` + (schedule ? `. Refreshes automatically ${schedule}.` : "")}>
        ${refresh.running ? refresh.label || "Refreshing" : refresh.label || label}
      </span>
      ${refresh.available && html`
        <button class="btn btn-primary" onClick=${refresh.start} disabled=${refresh.running} aria-busy=${refresh.running}>
          <span class=${refresh.running ? "spin" : ""}><${IconRefresh} /></span>
          <span class="btn-label">${refresh.running ? "Refreshing" : "Refresh data"}</span>
        </button>`}
    </div>`;
}

/** Explains sample data and failed refreshes. Says what happened and what to do about it. */
function StatusBanner({ data, refresh }) {
  const [open, setOpen] = useState(false);
  const { status, meta } = data;
  const errors = (status && status.errors) || [];
  let tone = null;
  let text = "";
  if (status && status.ok === false) {
    tone = "warn";
    text = meta.source === "sample"
      ? "Couldn't reach the FPL API, so you're seeing the sample data that came with the planner. Check your internet connection, then refresh."
      : `Couldn't reach the FPL API. You're seeing the last good data, from ${dateTime(meta.data_fetched_at)}.`;
  } else if (meta.source === "sample") {
    tone = "info";
    text = refresh.available
      ? `This is sample data from ${dateLong(meta.data_fetched_at)}. Refresh to load your live FPL data.`
      : `This is sample data from ${dateLong(meta.data_fetched_at)}.`;
  } else if (errors.length) {
    tone = "info";
    text = "Some data couldn't be updated and is showing older values.";
  }
  if (!tone) return null;
  return html`
    <div class=${`banner banner-${tone}`} role="status">
      <p>${text}</p>
      ${errors.length > 0 && html`
        <button class="btn btn-quiet" onClick=${() => setOpen(!open)} aria-expanded=${open}>
          ${open ? "Hide details" : "Show details"}
        </button>`}
      ${open && html`<ul class="banner-details">${errors.map((e) => html`<li>${String(e.message).split("\n")[0]}</li>`)}</ul>`}
    </div>`;
}

export function Shell({ data, pages, route, refresh, children }) {
  const navLinks = (cls) => pages.map((p) => html`
    <a class=${`${cls} ${p.id === route ? "is-active" : ""}`} href=${`#/${p.path}`}
       aria-current=${p.id === route ? "page" : null}>
      <${p.icon} /><span>${p.label}</span>
    </a>`);
  return html`
    <div class="app">
      <a class="skip-link" href="#page">Skip to content</a>
      <aside class="rail">
        <a class="brand" href="#/" aria-label="Underlap, overview">
          <${Logo} /><span class="brand-name">Underlap</span>
        </a>
        <nav class="rail-nav" aria-label="Pages">${navLinks("rail-link")}</nav>
        <div class="rail-foot">
          <p class="rail-season">${data.meta.season} season</p>
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <a class="brand brand-mobile" href="#/" aria-label="Underlap, overview"><${Logo} size=${24} /><span class="brand-name">Underlap</span></a>
          <${RefreshControl} data=${data} refresh=${refresh} />
          <${ThemePicker} />
        </header>
        <${StatusBanner} data=${data} refresh=${refresh} />
        <main id="page" class="page" tabindex="-1">${children}</main>
        <footer class="footer">
          <p>Underlap is a personal project. It is not affiliated with the Premier League or Fantasy Premier League.</p>
          <p>Data comes from the public FPL API. Version ${data.meta.app.version}.</p>
        </footer>
      </div>

      <nav class="tabbar" aria-label="Pages">${navLinks("tab-link")}</nav>
    </div>`;
}
