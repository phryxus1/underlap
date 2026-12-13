// Team shirt image from the official FPL image server, with a fallback.
// If the image cannot load (offline, or the address changes next season) a
// plain badge with the club's short name is shown instead, so nothing breaks.
// Address templates live in config.json -> "images" and reach us via meta.json.
import { html, useState } from "../lib/preact.js";

export function Kit({ data, teamId, goalkeeper = false, size = 28 }) {
  const [failed, setFailed] = useState(false);
  const team = data.teamById.get(teamId);
  const images = data.meta.images || {};
  const template = (goalkeeper && images.kit_goalkeeper) || images.kit;
  if (!team) return null;
  if (failed || !template) {
    return html`<span class="kit kit-fallback" style=${{ width: size + "px", height: size + "px" }} aria-hidden="true">${team.short_name}</span>`;
  }
  return html`<img class="kit" src=${template.replace("{team_code}", team.code)} alt="" width=${size} height=${size}
                   loading="lazy" decoding="async" onError=${() => setFailed(true)} />`;
}
