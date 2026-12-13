// Number, money and date formatting. Keep ALL display formatting here so the
// whole site stays consistent.
const LOCALE = undefined;   // undefined = the browser's own locale

/** 55 -> "£5.5m" (prices are stored in tenths of a million, like the FPL API) */
export function money(tenths) {
  return tenths == null ? "–" : `£${(tenths / 10).toFixed(1)}m`;
}

/** 1558819 -> "1,558,819" */
export function int(n) {
  return n == null ? "–" : Math.round(n).toLocaleString(LOCALE);
}

/** 0.4333 -> "0.43" */
export function dec(n, places = 2) {
  return n == null || Number.isNaN(n) ? "–" : Number(n).toFixed(places);
}

/** 48 -> "48.0%" */
export function pct(n, places = 1) {
  return n == null ? "–" : `${Number(n).toFixed(places)}%`;
}

/** 26 -> "26th" */
export function ordinal(n) {
  if (n == null) return "–";
  const rule = new Intl.PluralRules("en", { type: "ordinal" }).select(n);
  return `${n.toLocaleString(LOCALE)}${{ one: "st", two: "nd", few: "rd", other: "th" }[rule]}`;
}

/** "2026-11-21T11:00:00Z" -> "Sat 21 Nov, 10:00 pm" in the viewer's own time zone */
export function dateTime(iso) {
  if (!iso) return "–";
  return new Date(iso).toLocaleString(LOCALE, {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  });
}

/** Date only: "17 November 2026" */
export function dateLong(iso) {
  if (!iso) return "–";
  return new Date(iso).toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });
}

/** Long form for headings: "Saturday 21 November, 10:00 pm" */
export function dateTimeLong(iso) {
  if (!iso) return "–";
  return new Date(iso).toLocaleString(LOCALE, {
    weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit",
  });
}

/** Milliseconds until a deadline -> {days, hours, minutes}, or null once it has passed */
export function countdownParts(iso, now = Date.now()) {
  const ms = new Date(iso).getTime() - now;
  if (!(ms > 0)) return null;
  const minutes = Math.floor(ms / 60000);
  return { days: Math.floor(minutes / 1440), hours: Math.floor((minutes % 1440) / 60), minutes: minutes % 60 };
}

/** "5 minutes ago", "2 days ago" */
export function timeAgo(iso, now = Date.now()) {
  if (!iso) return "never";
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const steps = [[60, "minute"], [24, "hour"], [7, "day"], [4.35, "week"], [12, "month"], [Infinity, "year"]];
  let value = seconds / 60;
  for (const [size, unit] of steps) {
    if (value < size) {
      const v = Math.floor(value);
      return `${v} ${unit}${v === 1 ? "" : "s"} ago`;
    }
    value /= size;
  }
  return "a long time ago";
}

/** Signed difference: 12 -> "+12", -3 -> "−3" */
export function signed(n) {
  if (n == null) return "–";
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0";
}
