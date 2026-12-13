// Colour themes. The <html data-theme="..."> attribute picks a block in css/themes.css.
//
// To add a theme: add its colour block to css/themes.css, then one line here.
// The choice is stored as a plain string (not JSON) because index.html reads
// it before the app loads, to avoid a flash of the wrong colours.
export const THEMES = [
  { id: "floodlight", label: "Floodlight" },
  { id: "chalk", label: "Chalk" },
  { id: "midnight", label: "Midnight" },
  { id: "claret", label: "Claret" },
  { id: "programme", label: "Programme" },
  { id: "cyber", label: "Cyber" },
];
const KEY = "underlap.theme";
const LEGACY = { dark: "floodlight", light: "chalk" };     // names used by version 0.1
const known = (id) => THEMES.some((t) => t.id === id);

function stored() {
  try {
    const raw = localStorage.getItem(KEY);
    const id = LEGACY[raw] || raw;
    return known(id) ? id : null;
  } catch (e) {
    return null;
  }
}

export function currentTheme() {
  const id = document.documentElement.dataset.theme;
  return known(id) ? id : THEMES[0].id;
}

/** Switch theme now and remember it for next time. */
export function setTheme(id) {
  if (!known(id)) return;
  document.documentElement.dataset.theme = id;
  try { localStorage.setItem(KEY, id); } catch (e) { /* storage unavailable: theme lasts for this visit */ }
}

/** Called once data has loaded: use the default from config.json unless the user has picked a theme here. */
export function applyDefaultTheme(defaultId) {
  if (!stored() && known(defaultId)) document.documentElement.dataset.theme = defaultId;
}
