// Tests for auth.js. Run with `npm test` in backend/. No database needed:
// SESSION_SECRET is set, and a local OpenID provider plays Authentik.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import Provider from "oidc-provider";

process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
const { authConfig, authRoutes, initAuth, readAuthConfig, requireAuth, requireAdmin } = await import("./auth.js");

// ---------- A local OpenID provider ----------

const idp = http.createServer();
await new Promise((r) => idp.listen(0, "127.0.0.1", r));
const issuer = `http://127.0.0.1:${idp.address().port}`;

// ---------- The app under test ----------

const app = express();
app.use(express.json());
app.use("/api", requireAuth);
authRoutes(app);
app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.get("/api/state/:key", (req, res) => res.json({ key: req.params.key, user: req.user }));
app.get("/api/settings", requireAdmin, (_req, res) => res.json({ ok: true }));
const server = http.createServer(app);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const appUrl = `http://127.0.0.1:${server.address().port}`;

const accounts = {
  coen: { sub: "coen", preferred_username: "coen", email: "coen@example.com", name: "Coen", groups: ["family", "admins"] },
  guest: { sub: "guest", preferred_username: "guest", email: "guest@example.com", name: "Guest", groups: ["guests"] },
  admin: { sub: "admin", preferred_username: "admin", email: "admin@example.com", groups: ["family", "admins"] },
  member: { sub: "member", preferred_username: "member", email: "member@example.com", groups: ["family"] },
};
const provider = new Provider(issuer, {
  clients: [{
    client_id: "open-family-finance",
    client_secret: "client-secret",
    redirect_uris: [`${appUrl}/api/auth/oidc/callback`],
    post_logout_redirect_uris: [`${appUrl}/`],
  }],
  pkce: { required: () => true },
  claims: { openid: ["sub"], profile: ["preferred_username", "name", "groups"], email: ["email"] },
  conformIdTokenClaims: false, // put the profile claims in the id token, like Authentik does
  findAccount: (_ctx, id) => accounts[id] && { accountId: id, claims: () => accounts[id] },
});
idp.on("request", provider.callback());

function configure(env) {
  for (const k of ["AUTH_MODE", "API_TOKEN", "OIDC_ISSUER_URL", "OIDC_CLIENT_ID", "OIDC_CLIENT_SECRET", "OIDC_ALLOW_INSECURE", "APP_URL", "ALLOWED_USERS", "ALLOWED_GROUPS", "ADMIN_USERS", "ADMIN_GROUPS"]) {
    delete process.env[k];
  }
  Object.assign(process.env, env);
  Object.assign(authConfig, readAuthConfig());
}

const oidcEnv = {
  AUTH_MODE: "oidc",
  OIDC_ISSUER_URL: issuer,
  OIDC_CLIENT_ID: "open-family-finance",
  OIDC_CLIENT_SECRET: "client-secret",
  OIDC_ALLOW_INSECURE: "true",
  APP_URL: appUrl,
};

before(() => initAuth(null));
after(() => {
  server.close();
  idp.close();
});

// A tiny browser: follows redirects by hand and keeps cookies per host.
function browser() {
  const jar = new Map();
  const cookieHeader = (url) => [...(jar.get(new URL(url).host) ?? new Map())].map(([k, v]) => `${k}=${v}`).join("; ");
  async function go(url, { method = "GET", form, headers = {} } = {}) {
    const res = await fetch(url, {
      method,
      redirect: "manual",
      headers: { cookie: cookieHeader(url), ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...headers },
      body: form ? new URLSearchParams(form) : undefined,
    });
    const host = new URL(url).host;
    if (!jar.has(host)) jar.set(host, new Map());
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      const expired = attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a.trim())) || value === "";
      if (expired) jar.get(host).delete(name);
      else jar.get(host).set(name, value);
    }
    return res;
  }
  /** Signs in as `account`: login, consent, back to the app. Returns the app's final redirect. */
  async function signIn(account) {
    let res = await go(`${appUrl}/api/auth/oidc/login`);
    for (let i = 0; i < 10; i++) {
      const location = res.headers.get("location");
      if (!location) throw new Error(`no redirect (status ${res.status})`);
      const next = new URL(location, res.url || appUrl).href;
      if (next.startsWith(`${appUrl}/`) && !next.startsWith(`${appUrl}/api/`)) return next;
      res = await go(next);
      if (res.status === 200 && next.includes("/interaction/")) {
        const html = await res.text();
        const action = new URL(/action="([^"]+)"/.exec(html)[1], issuer).href;
        res = html.includes('name="login"')
          ? await go(action, { method: "POST", form: { prompt: "login", login: account, password: "x" } })
          : await go(action, { method: "POST", form: { prompt: "consent" } });
      }
    }
    throw new Error("too many redirects");
  }
  return { go, signIn, jar };
}

test("none: everything is open", async () => {
  configure({ AUTH_MODE: "none" });
  const res = await fetch(`${appUrl}/api/state/x`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.username, "local");
});

test("token: API_TOKEN alone turns it on, and only the right bearer token gets in", async () => {
  configure({ API_TOKEN: "s3cret" });
  assert.equal(authConfig.mode, "token");
  assert.equal((await fetch(`${appUrl}/api/state/x`)).status, 401);
  assert.equal((await fetch(`${appUrl}/api/state/x`, { headers: { authorization: "Bearer wrong" } })).status, 401);
  assert.equal((await fetch(`${appUrl}/api/state/x`, { headers: { authorization: "Bearer s3cret" } })).status, 200);
  assert.equal((await fetch(`${appUrl}/api/health`)).status, 200, "probes never need a token");
});

test("an unknown AUTH_MODE is refused", () => {
  assert.throws(() => configure({ AUTH_MODE: "password" }), /AUTH_MODE must be/);
  configure({ AUTH_MODE: "none" });
});

test("oidc: login redirects to the provider with PKCE, state and nonce", async () => {
  configure(oidcEnv);
  assert.equal((await fetch(`${appUrl}/api/state/x`)).status, 401);
  const me = await (await fetch(`${appUrl}/api/auth/me`)).json();
  assert.deepEqual(me, { mode: "oidc", user: null, admin: false, providerName: "Authentik" });

  const res = await fetch(`${appUrl}/api/auth/oidc/login`, { redirect: "manual" });
  assert.equal(res.status, 302);
  const location = new URL(res.headers.get("location"));
  assert.equal(location.origin, issuer);
  assert.equal(location.searchParams.get("client_id"), "open-family-finance");
  assert.equal(location.searchParams.get("redirect_uri"), `${appUrl}/api/auth/oidc/callback`);
  assert.equal(location.searchParams.get("code_challenge_method"), "S256");
  assert.ok(location.searchParams.get("state"));
  assert.ok(location.searchParams.get("nonce"));
});

test("oidc: a full sign-in gives a session; signing out ends it and points at the provider", async () => {
  configure(oidcEnv);
  const b = browser();
  const landed = await b.signIn("coen");
  assert.equal(landed, `${appUrl}/`);

  const me = await (await b.go(`${appUrl}/api/auth/me`)).json();
  assert.equal(me.user.username, "coen");
  assert.equal(me.user.email, "coen@example.com");
  assert.equal((await b.go(`${appUrl}/api/state/x`)).status, 200);

  const out = await (await b.go(`${appUrl}/api/auth/logout`, { method: "POST" })).json();
  assert.ok(out.redirect.startsWith(`${issuer}/session/end`), out.redirect);
  assert.ok(new URL(out.redirect).searchParams.get("id_token_hint"), "the id token goes along");
  assert.equal((await b.go(`${appUrl}/api/state/x`)).status, 401);
});

test("oidc: ALLOWED_GROUPS and ALLOWED_USERS decide who gets a session", async () => {
  configure({ ...oidcEnv, ALLOWED_GROUPS: "family" });
  assert.equal(await browser().signIn("guest"), `${appUrl}/?login_error=forbidden`);
  assert.equal(await browser().signIn("coen"), `${appUrl}/`);

  configure({ ...oidcEnv, ALLOWED_USERS: "Guest@Example.com" });
  assert.equal(await browser().signIn("guest"), `${appUrl}/`);
  assert.equal(await browser().signIn("coen"), `${appUrl}/?login_error=forbidden`);
});

test("oidc: a callback without a pending login, or a tampered session, gets nobody in", async () => {
  configure(oidcEnv);
  const cb = await fetch(`${appUrl}/api/auth/oidc/callback?code=abc&state=xyz`, { redirect: "manual" });
  assert.equal(cb.headers.get("location"), "/?login_error=expired");

  const b = browser();
  await b.signIn("coen");
  const session = b.jar.get(new URL(appUrl).host).get("off_session");
  const tampered = session.replace(/^./, (ch) => (ch === "e" ? "f" : "e"));
  assert.equal((await fetch(`${appUrl}/api/state/x`, { headers: { cookie: `off_session=${tampered}` } })).status, 401);
  assert.equal((await fetch(`${appUrl}/api/state/x`, { headers: { cookie: `off_session=${session}` } })).status, 200);
});

test("admin: ADMIN_GROUPS and ADMIN_USERS decide who may change the settings", async () => {
  configure({ ...oidcEnv, ADMIN_GROUPS: "admins" });
  const admin = browser();
  await admin.signIn("admin");
  assert.equal((await (await admin.go(`${appUrl}/api/auth/me`)).json()).admin, true);
  assert.equal((await admin.go(`${appUrl}/api/settings`)).status, 200);

  const member = browser();
  await member.signIn("member");
  assert.equal((await (await member.go(`${appUrl}/api/auth/me`)).json()).admin, false);
  assert.equal((await member.go(`${appUrl}/api/settings`)).status, 403);
  assert.equal((await member.go(`${appUrl}/api/state/x`)).status, 200, "a member still uses the app");

  configure({ ...oidcEnv, ADMIN_USERS: "Member@Example.com" });
  assert.equal((await member.go(`${appUrl}/api/settings`)).status, 200);
  assert.equal((await admin.go(`${appUrl}/api/settings`)).status, 403);
});

test("admin: without ADMIN_* everyone signed in is one; without oidc everyone is", async () => {
  configure(oidcEnv);
  const member = browser();
  await member.signIn("member");
  assert.equal((await member.go(`${appUrl}/api/settings`)).status, 200);
  assert.equal((await fetch(`${appUrl}/api/settings`)).status, 401, "but not someone signed out");

  configure({ AUTH_MODE: "none", ADMIN_GROUPS: "admins" });
  assert.equal((await fetch(`${appUrl}/api/settings`)).status, 200);
});
