// Motion helpers. Everything here turns itself off when the system asks for reduced motion.
import { html, useEffect, useRef, useState } from "../lib/preact.js";

export const reducedMotion = () => {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
};

/** A number that counts up to its value (and glides between values when it changes). */
export function AnimatedNumber({ value, format = (v) => String(Math.round(v)), duration = 700 }) {
  const [shown, setShown] = useState(reducedMotion() ? value : 0);
  const from = useRef(reducedMotion() ? value : 0);
  useEffect(() => {
    if (value == null || Number.isNaN(value)) return undefined;
    if (reducedMotion()) { setShown(value); from.current = value; return undefined; }
    const start = performance.now(), a = from.current, b = value;
    let frame;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(a + (b - a) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
      else from.current = b;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return html`<span class="tabular">${value == null ? "–" : format(shown)}</span>`;
}
