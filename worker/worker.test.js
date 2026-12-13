// node --test worker/worker.test.js   (also picked up by the normal node test command)
import test from "node:test";
import assert from "node:assert/strict";
import worker, { guard, accessEmail, wantExtraRefresh } from "./index.js";

const basic = (pw) => ({ Authorization: "Basic " + btoa(`me:${pw}`) });
const req = (path = "/", headers = {}, init = {}) => new Request(`https://underlap.example.workers.dev${path}`, { headers, ...init });

test("no password and no Access: the site is open", async () => {
  assert.equal(await guard(req(), {}), null);
});

test("edit key: changing actions need it when set", async () => {
  const env = { EDIT_KEY: "k", GH_TOKEN: "t", GITHUB_REPO: "o/r", WORKFLOW_FILE: "refresh.yml", BRANCH: "main",
    ASSETS: { fetch: async () => new Response("{}") } };
  const without = await worker.fetch(req("/api/refresh", {}, { method: "POST" }), env);
  assert.equal(without.status, 401);
  assert.equal((await without.json()).need_key, true);
  const wrong = await worker.fetch(req("/api/plans", { "X-Underlap-Key": "nope" }, { method: "PUT", body: "{}" }), env);
  assert.equal(wrong.status, 401);
});

test("password: right one passes, wrong or missing asks again", async () => {
  const env = { SITE_PASSWORD: "correct horse" };
  assert.equal(await guard(req("/", basic("correct horse")), env), null);
  assert.equal((await guard(req("/", basic("wrong")), env)).status, 401);
  const missing = await guard(req(), env);
  assert.equal(missing.status, 401);
  assert.match(missing.headers.get("WWW-Authenticate"), /Basic/);
});

async function signedToken(claims, kid = "k1") {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const head = enc({ alg: "RS256", kid });
  const body = enc(claims);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid };
  return { token: `${head}.${body}.${Buffer.from(sig).toString("base64url")}`, jwk };
}

test("Cloudflare Access token: checked signature, issuer, expiry and email", async () => {
  const team = "anish.cloudflareaccess.com";
  const env = { ACCESS_TEAM_DOMAIN: team, ALLOWED_EMAILS: "me@example.com" };
  const exp = Math.floor(Date.now() / 1000) + 600;
  const good = await signedToken({ iss: `https://${team}`, email: "Me@example.com", exp });
  const keys = async () => [good.jwk];
  const r = (t) => req("/", { "Cf-Access-Jwt-Assertion": t });
  assert.equal(await accessEmail(r(good.token), env, keys), "me@example.com");

  const otherEmail = await signedToken({ iss: `https://${team}`, email: "x@example.com", exp });
  assert.equal(await accessEmail(r(otherEmail.token), env, async () => [otherEmail.jwk]), null);

  const otherTeam = await signedToken({ iss: "https://evil.cloudflareaccess.com", email: "me@example.com", exp });
  assert.equal(await accessEmail(r(otherTeam.token), env, async () => [otherTeam.jwk]), null);

  const expired = await signedToken({ iss: `https://${team}`, email: "me@example.com", exp: 1000 });
  assert.equal(await accessEmail(r(expired.token), env, async () => [expired.jwk]), null);

  // Signed by a different key than the one Access publishes.
  assert.equal(await accessEmail(r(otherEmail.token.split(".").slice(0, 2).join(".") + "." + good.token.split(".")[2]), env, keys), null);
});

test("extra refreshes only in the 24 hours before a deadline, never on GitHub's own hours", () => {
  const gws = [{ deadline_time: "2026-12-26T11:00:00Z" }, { deadline_time: "2026-12-29T18:30:00Z" }];
  assert.equal(wantExtraRefresh(gws, new Date("2026-12-25T14:40:00Z"), 3), true);
  assert.equal(wantExtraRefresh(gws, new Date("2026-12-25T15:40:00Z"), 3), false);   // 15 % 3 == 0
  assert.equal(wantExtraRefresh(gws, new Date("2026-12-24T10:40:00Z"), 3), false);   // 48 h away
  assert.equal(wantExtraRefresh(gws, new Date("2026-12-26T11:40:00Z"), 3), false);   // next is 3 days away
  assert.equal(wantExtraRefresh([], new Date(), 3), false);
  assert.equal(wantExtraRefresh(gws, new Date("2026-12-25T14:40:00Z")), false, "hourly GitHub schedule: never needed");
});

test("serves the site with noindex once the password is given; API refuses foreign POSTs", async () => {
  const env = {
    SITE_PASSWORD: "pw", GH_TOKEN: "t", GITHUB_REPO: "o/r", WORKFLOW_FILE: "refresh.yml", BRANCH: "main",
    ASSETS: { fetch: async () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }) },
  };
  const page = await worker.fetch(req("/", basic("pw")), env);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("X-Robots-Tag"), "noindex, nofollow");
  const post = await worker.fetch(req("/api/refresh", { ...basic("pw"), Origin: "https://evil.example" }, { method: "POST" }), env);
  assert.equal(post.status, 403);
});
