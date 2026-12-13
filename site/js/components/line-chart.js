// Small dependency-free SVG line chart. Colours come from the theme (CSS variables).
// series: [{label, values: [number|null], className}]; x labels align with values.
import { html } from "../lib/preact.js";

export function LineChart({ labels, series, height = 180, invert = false, format = (v) => String(v), logScale = false }) {
  const W = 640, H = height, padL = 54, padR = 12, padT = 12, padB = 24;
  const tf = (v) => (logScale ? Math.log10(Math.max(v, 1)) : v);
  const all = series.flatMap((s) => s.values).filter((v) => v != null).map(tf);
  if (!all.length) return null;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const x = (i) => padL + (labels.length === 1 ? 0 : (i * (W - padL - padR)) / (labels.length - 1));
  const y = (v) => { const r = (tf(v) - lo) / (hi - lo); return padT + (invert ? r : 1 - r) * (H - padT - padB); };
  const ticks = [0, 0.5, 1].map((r) => lo + r * (hi - lo)).map((t) => (logScale ? Math.pow(10, t) : t));
  return html`
    <svg class="line-chart" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${series.map((s) => s.label).join(", ")}>
      ${ticks.map((t) => html`<g><line x1=${padL} x2=${W - padR} y1=${y(t)} y2=${y(t)} class="lc-grid" /><text x=${padL - 6} y=${y(t) + 4} class="lc-tick" text-anchor="end">${format(t)}</text></g>`)}
      ${labels.map((l, i) => html`<text x=${x(i)} y=${H - 6} class="lc-tick" text-anchor="middle">${l}</text>`)}
      ${series.map((s) => {
        const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
        return html`<g class=${s.className || "lc-a"}>
          <polyline points=${pts.map((p) => p.join(",")).join(" ")} fill="none" />
          ${pts.map(([px, py], i) => html`<circle cx=${px} cy=${py} r="3.2"><title>${s.label} ${labels[i]}: ${format(s.values[i])}</title></circle>`)}
        </g>`;
      })}
    </svg>`;
}
