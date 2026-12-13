// Underlap hosted mode: one Cloudflare Worker that
//   1. optionally keeps the site private (password, or Cloudflare Access, or both; with neither the site is
//      open to anyone with the address, which is the default the user chose), and protects the actions
//      that change things (Refresh, plan sync) with an optional EDIT_KEY plus a cooldown,
//   2. serves the static site from ../site (Workers static assets),
//   3. answers the same /api/status and /api/refresh calls as the laptop server,
//      by asking GitHub Actions to run the refresh workflow,
//   4. syncs saved plans between devices through a file in the private repo (/api/plans),
//   5. on an hourly timer, asks for extra refreshes in the 24 hours before a deadline.
//
// No build step: plain ES module. Configuration (see wrangler.toml and SETUP_WEBSITE.md):
//   vars    GITHUB_REPO ("owner/name"), WORKFLOW_FILE ("refresh.yml"), BRANCH ("main"),
//           ACCESS_TEAM_DOMAIN (optional, e.g. "anish.cloudflareaccess.com"), ALLOWED_EMAILS (optional, comma list)
//   secrets GH_TOKEN (fine-grained token: Actions + Contents read/write),
//           EDIT_KEY (optional: needed for Refresh / plan saving; the site asks for it once per device),
//           SITE_PASSWORD (optional: password for the whole site)
// Every secret stays here; the browser never sees a token.

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const PLANS_PATH = "plans/plans.json";
const PLANS_MAX_BYTES = 900_000;          // GitHub's contents API is happy well past this; keeps the file sane
const POLL_MS = 8000;                     // the site asks for progress this often while a refresh runs
const DEADLINE_WINDOW_H = 24;             // hourly refreshes start this long before a deadline
const GITHUB_SCHEDULE_EVERY_H = 1;        // must match the cron in .github/workflows/refresh.yml (hourly: no extra runs needed)
const REFRESH_COOLDOWN_MIN = 5;           // a new manual refresh is refused this soon after the last run started

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

/** Constant-time string comparison (no early exit), so timing doesn't leak the password. */
function sameText(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function passwordOk(request, env) {
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Basic ")) return false;
  let decoded = "";
  try { decoded = atob(header.slice(6)); } catch { return false; }
  const password = decoded.slice(decoded.indexOf(":") + 1);   // any user name is accepted
  return sameText(password, env.SITE_PASSWORD);
}

const b64urlBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

let certCache = { at: 0, keys: [] };
async function accessKeys(team) {
  if (Date.now() - certCache.at < 3600_000 && certCache.keys.length) return certCache.keys;
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) return [];
  certCache = { at: Date.now(), keys: (await res.json()).keys || [] };
  return certCache.keys;
}

/** Checks the token Cloudflare Access adds to every request it lets through. Returns the email or null. */
export async function accessEmail(request, env, keysFor = accessKeys) {
  const team = (env.ACCESS_TEAM_DOMAIN || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!team || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const head = b64urlJson(parts[0]);
    const body = b64urlJson(parts[1]);
    if (head.alg !== "RS256") return null;
    if (body.iss !== `https://${team}`) return null;
    if (!body.exp || body.exp * 1000 < Date.now()) return null;
    const jwk = (await keysFor(team)).find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const email = String(body.email || "").toLowerCase();
    const allowed = (env.ALLOWED_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
    if (allowed.length && !allowed.includes(email)) return null;
    return email || "access";
  } catch {
    return null;
  }
}

/** null when the request may go ahead, otherwise the Response to send instead. */
export async function guard(request, env) {
  if (await accessEmail(request, env)) return null;
  if (env.SITE_PASSWORD) {
    if (passwordOk(request, env)) return null;
    return new Response("Password needed.", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Underlap", charset="UTF-8"', "Cache-Control": "no-store" },
    });
  }
  if (env.ACCESS_TEAM_DOMAIN) return new Response("Sign in through Cloudflare Access.", { status: 403 });
  return null;                     // no password and no Access: the site is open (the user's choice)
}

/** Changing actions need the EDIT_KEY (header X-Underlap-Key) when one is set. */
export function editAllowed(request, env) {
  if (!env.EDIT_KEY) return true;
  return sameText(request.headers.get("X-Underlap-Key") || "", env.EDIT_KEY);
}

// ---------------------------------------------------------------------------
// GitHub
// ---------------------------------------------------------------------------

async function gh(env, path, init = {}) {
  return fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GH_TOKEN}`,
      "User-Agent": "underlap-worker",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
}

async function latestRun(env) {
  const res = await gh(env, `/actions/workflows/${env.WORKFLOW_FILE}/runs?per_page=1&branch=${env.BRANCH}`);
  if (!res.ok) throw new Error(`GitHub said ${res.status}`);
  return ((await res.json()).workflow_runs || [])[0] || null;
}

async function currentStep(env, run) {
  try {
    const res = await gh(env, `/actions/runs/${run.id}/jobs`);
    const jobs = (await res.json()).jobs || [];
    for (const job of jobs) {
      const step = (job.steps || []).find((s) => s.status === "in_progress");
      if (step) return step.name;
    }
  } catch { /* the label is only cosmetic */ }
  return run.status === "queued" ? "Waiting for GitHub" : "Working";
}

export async function dispatch(env, inputs = {}) {
  const res = await gh(env, `/actions/workflows/${env.WORKFLOW_FILE}/dispatches`, {
    method: "POST", body: JSON.stringify({ ref: env.BRANCH, inputs }),
  });
  return res.status === 204;
}

const running = (run) => !!run && (run.status === "queued" || run.status === "in_progress" || run.status === "waiting");

// ---------------------------------------------------------------------------
// /api
// ---------------------------------------------------------------------------

async function readAsset(env, request, path) {
  const res = await env.ASSETS.fetch(new Request(new URL(path, request.url)));
  return res.ok ? res.json() : null;
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || origin === new URL(request.url).origin;
}

async function handleApi(request, env, url) {
  const route = `${request.method} ${url.pathname}`;
  if (request.method === "POST" || request.method === "PUT") {
    if (!sameOrigin(request)) return json(403, { error: "Refused: request did not come from the site." });
    if (!editAllowed(request, env)) return json(401, { error: "Wrong or missing edit key.", need_key: true });
  }
  if (!env.GH_TOKEN || !env.GITHUB_REPO) {
    if (route === "GET /api/status") return json(200, { app: "underlap-fpl", server: true, hosted: true, configured: false, refreshing: false, progress: { label: "" } });
    return json(503, { error: "GH_TOKEN isn't set, so the site can't talk to GitHub." });
  }

  if (route === "GET /api/status") {
    let run = null;
    let error = "";
    try { run = await latestRun(env); } catch (e) { error = String(e.message || e); }
    const busy = running(run);
    return json(200, {
      app: "underlap-fpl", server: true, hosted: true, configured: true, poll_ms: POLL_MS,
      refreshing: busy,
      progress: { label: busy ? await currentStep(env, run) : "" },
      last_run: run ? { status: run.status, conclusion: run.conclusion, started_at: run.run_started_at, url: run.html_url } : null,
      schedule: GITHUB_SCHEDULE_EVERY_H === 1 ? "every hour" : `every ${GITHUB_SCHEDULE_EVERY_H} hours, hourly in the ${DEADLINE_WINDOW_H} hours before a deadline`,
      plans_sync: true,
      edit_key: !!env.EDIT_KEY,
      top1k: { running: false, enabled: true, hosted: true },
      status: (await readAsset(env, request, "/data/status.json")) || {},
      error,
    });
  }

  if (route === "POST /api/refresh" || route === "POST /api/top1k") {
    try {
      const last = await latestRun(env);
      if (running(last)) return json(409, { started: false, refreshing: true });
      const ago = last ? (Date.now() - Date.parse(last.run_started_at || last.created_at)) / 60000 : Infinity;
      if (ago < REFRESH_COOLDOWN_MIN) {
        return json(429, { started: false, error: `The data was refreshed ${Math.max(1, Math.round(ago))} min ago. Try again in a few minutes.` });
      }
    } catch { /* try the dispatch anyway */ }
    const ok = await dispatch(env, route === "POST /api/top1k" ? { top1k: "true" } : {});
    return json(ok ? 202 : 502, { started: ok, refreshing: ok });
  }

  if (route === "GET /api/plans") {
    const res = await gh(env, `/contents/${PLANS_PATH}?ref=${env.BRANCH}`);
    if (res.status === 404) return json(200, { plans: {}, sha: null });
    if (!res.ok) return json(502, { error: `GitHub said ${res.status}` });
    const file = await res.json();
    const text = new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\n/g, "")), (c) => c.charCodeAt(0)));
    let plans = {};
    try { plans = JSON.parse(text); } catch { /* a broken file is treated as empty */ }
    return json(200, { plans, sha: file.sha });
  }

  if (route === "PUT /api/plans") {
    const raw = await request.text();
    if (raw.length > PLANS_MAX_BYTES) return json(413, { error: "Too many saved plans to sync." });
    let body;
    try { body = JSON.parse(raw); } catch { return json(400, { error: "Not JSON." }); }
    if (!body || typeof body.plans !== "object" || Array.isArray(body.plans)) return json(400, { error: "Expected {plans, sha}." });
    const bytes = new TextEncoder().encode(JSON.stringify(body.plans, null, 1));
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    const res = await gh(env, `/contents/${PLANS_PATH}`, {
      method: "PUT",
      body: JSON.stringify({ message: "Sync saved plans [skip ci]", content: btoa(bin), branch: env.BRANCH, ...(body.sha ? { sha: body.sha } : {}) }),
    });
    if (res.status === 409 || res.status === 422) return json(409, { error: "Plans changed on another device. Reload and try again." });
    if (!res.ok) return json(502, { error: `GitHub said ${res.status}` });
    return json(200, { sha: (await res.json()).content.sha });
  }

  return json(404, { error: "Unknown endpoint." });
}

// ---------------------------------------------------------------------------
// Hourly timer
// ---------------------------------------------------------------------------

/**
 * Should this hour get an extra refresh? Yes when the next deadline is less than
 * DEADLINE_WINDOW_H away and GitHub's own 3-hourly schedule isn't already running this hour.
 */
export function wantExtraRefresh(gameweeks, now = new Date(), everyH = GITHUB_SCHEDULE_EVERY_H) {
  if (now.getUTCHours() % everyH === 0) return false;
  const next = (gameweeks || [])
    .map((g) => Date.parse(g.deadline_time))
    .filter((t) => t > now.getTime())
    .sort((a, b) => a - b)[0];
  return next !== undefined && next - now.getTime() <= DEADLINE_WINDOW_H * 3600_000;
}

// ---------------------------------------------------------------------------

export default {
  async fetch(request, env) {
    const blocked = await guard(request, env);
    if (blocked) return blocked;
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url);

    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set("X-Robots-Tag", "noindex, nofollow");
    out.headers.set("Referrer-Policy", "no-referrer");
    if (url.pathname.startsWith("/data/")) out.headers.set("Cache-Control", "no-store");
    return out;
  },

  async scheduled(event, env, ctx) {
    if (!env.GH_TOKEN || !env.GITHUB_REPO) return;
    const res = await env.ASSETS.fetch(new Request("https://assets.invalid/data/gameweeks.json"));
    if (!res.ok) return;
    if (!wantExtraRefresh(await res.json(), new Date(event.scheduledTime))) return;
    try {
      if (running(await latestRun(env))) return;
    } catch { /* dispatch anyway */ }
    ctx.waitUntil(dispatch(env));
  },
};
