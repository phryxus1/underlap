// Inline SVG icons (no icon font, nothing to download). All draw with
// currentColor so they follow the text colour and the theme.
import { html } from "../lib/preact.js";

const Icon = (paths, size = 18) => html`
  <svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
       stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const Logo = ({ size = 28 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M24 27V6" stroke="var(--text-muted)" stroke-width="2.5" stroke-dasharray="1 5.2" />
    <path d="M7 27c0-10 9-9 9-19" stroke="var(--accent)" stroke-width="3.2" />
    <path d="M11.5 11.5 16 7l4.5 4.5" stroke="var(--accent)" stroke-width="3.2" />
  </svg>`;

export const IconOverview = () => Icon(html`<rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16" /><circle cx="12" cy="12" r="2.6" />`);
export const IconPlayers = () => Icon(html`<circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.6c1.8.9 3 2.8 3 5.4" />`);
export const IconPlanner = () => Icon(html`<rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 12h16" /><circle cx="12" cy="12" r="2.6" /><path d="M9 3v3h6V3M9 21v-3h6v3" />`);
export const IconFixtures = () => Icon(html`<rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /><path d="M7 13h3M14 13h3M7 17h3" />`);
export const IconChart = () => Icon(html`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />`);
export const IconHistory = () => Icon(html`<path d="M3 3v18h18" /><path d="M7 15l4-5 3 3 5-7" />`);
export const IconTrophy = () => Icon(html`<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" /><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9 17h6" />`);
export const IconWhistle = () => Icon(html`<circle cx="9" cy="14" r="6" /><path d="M13.5 10 21 6v4l-5.5 2" /><circle cx="9" cy="14" r="1.6" />`);
export const IconTag = () => Icon(html`<path d="M3 12V4h8l10 10-8 8L3 12Z" /><circle cx="7.5" cy="8.5" r="1.4" />`);
export const IconStar = () => Icon(html`<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" />`);
export const IconShirt = () => Icon(html`<path d="M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c0 1.7-1.8 3-4 3S8 4.7 8 3Z" />`);
export const IconRefresh = () => Icon(html`<path d="M20 11a8 8 0 0 0-14.3-4.3L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M4 13a8 8 0 0 0 14.3 4.3l1.7-1.8" /><path d="M20 20v-4.5h-4.5" />`);
export const IconPalette = () => Icon(html`<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2 0-1.6-1-1.9-1-3 0-1 .8-1.6 2-1.6h1.6A4.4 4.4 0 0 0 21 10c0-3.9-4-7-9-7Z" /><circle cx="7.6" cy="11.4" r="0.9" /><circle cx="10" cy="7.6" r="0.9" /><circle cx="14.4" cy="7.4" r="0.9" />`);
export const IconSearch = () => Icon(html`<circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" />`, 16);
export const IconClose = () => Icon(html`<path d="M6 6l12 12M18 6 6 18" />`, 16);
