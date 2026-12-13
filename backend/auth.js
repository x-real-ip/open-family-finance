/**
 * Who may use the API. AUTH_MODE picks one of:
 *   none   everything is open (fine behind a VPN, or for local use)
 *   token  every /api request needs "Authorization: Bearer <API_TOKEN>"
 *          (the default when API_TOKEN is set, so older setups keep working)
 *   oidc   OpenID Connect login (an Authentik OAuth2/OpenID provider, or any
 *          other), then a signed session cookie
 *
 * Open without a login, in every mode: /api/health (Kubernetes probes),
 * /api/auth/* (the login itself) and /api/public-config (title and language
 * for the login screen; nothing secret).
 *
 * Admins may change the settings (settings.js). With oidc, ADMIN_GROUPS and
 * ADMIN_USERS say who is one; both empty means everyone who may sign in. With
 * none or token there is no one to tell apart, so everyone is.
 *
 * The same setting names as Open Strength and Open Nutrilog are used, so a
 * deployment of the three looks alike.
 */
import crypto from "node:crypto";
import * as oidc from "openid-client";

const str = (name) => {
  const v = process.env[name];
  return v === undefined || v.trim() === "" ? undefined : v.trim();
};
const list = (name) => (str(name) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const bool = (name, fallback) => {
  const v = str(name)?.toLowerCase();
  return v === undefined ? fallback : v === "true" || v === "1" || v === "yes";
};

/** Reads the configuration from the environment. Exported so tests can reload it. */
export function readAuthConfig() {
  const apiToken = str("API_TOKEN") ?? "";
  const requested = str("AUTH_MODE")?.toLowerCase();
  const mode = ["none", "token", "oidc"].includes(requested) ? requested : apiToken ? "token" : "none";
  if (requested && requested !== mode) throw new Error(`AUTH_MODE must be none, token or oidc, not "${requested}"`);
  return {
    mode,
    apiToken,
    sessionSecret: str("SESSION_SECRET") ?? "",
    sessionDays: Number(str("SESSION_DAYS") ?? 30),
    // Public address of the app, e.g. https://geldzaken.lan.stamx.nl. Needed for
    // the OIDC redirect URI; PUBLIC_URL is accepted too.
    publicUrl: (str("APP_URL") ?? str("PUBLIC_URL") ?? "").replace(/\/$/, ""),
    oidcIssuer: str("OIDC_ISSUER_URL") ?? "",
    oidcClientId: str("OIDC_CLIENT_ID") ?? "",
    oidcClientSecret: str("OIDC_CLIENT_SECRET") ?? "",
    oidcScopes: str("OIDC_SCOPES") ?? "openid profile email",
    oidcProviderName: str("OIDC_PROVIDER_NAME") ?? "Authentik",
    oidcAllowInsecure: bool("OIDC_ALLOW_INSECURE", false),
    // Optional allowlists. ALLOWED_USERS matches the username or e-mail address,
    // ALLOWED_GROUPS the groups claim. Both empty: everyone the provider lets in.
    allowedUsers: list("ALLOWED_USERS").map((u) => u.toLowerCase()),
    allowedGroups: list("ALLOWED_GROUPS"),
    // Who may change the settings: same matching as the allowlists above.
    adminUsers: list("ADMIN_USERS").map((u) => u.toLowerCase()),
    adminGroups: list("ADMIN_GROUPS"),
  };
}

export const authConfig = readAuthConfig();

const SESSION_COOKIE = "off_session";
const OIDC_COOKIE = "off_oidc";
const ID_TOKEN_COOKIE = "off_idt";

let secret = "";

/**
 * Checks the configuration and loads the secret that signs the session cookie:
 * SESSION_SECRET, or else one generated once and kept in the database, so every
 * replica and every restart uses the same one.
 */
export async function initAuth(pool) {
  const c = authConfig;
  if (c.mode === "token" && !c.apiToken) throw new Error("AUTH_MODE=token requires API_TOKEN");
  if (c.mode === "oidc") {
    if (!c.oidcIssuer || !c.oidcClientId) throw new Error("AUTH_MODE=oidc requires OIDC_ISSUER_URL and OIDC_CLIENT_ID");
    if (!c.publicUrl) throw new Error("AUTH_MODE=oidc requires APP_URL (the address the app is reached at)");
    if (c.apiToken) console.warn("AUTH_MODE=oidc: API_TOKEN is ignored. Remove it, also from the web container.");
    if (!c.adminUsers.length && !c.adminGroups.length) console.warn("AUTH_MODE=oidc without ADMIN_GROUPS or ADMIN_USERS: everyone who signs in may change the settings.");
  }
  secret = c.sessionSecret || (pool ? await storedSecret(pool) : "");
  if (c.mode === "oidc" && !secret) throw new Error("AUTH_MODE=oidc needs SESSION_SECRET or a database to keep one in");
  console.log(`Authentication: ${c.mode}`);
}

async function storedSecret(pool) {
  // Not in app_state: that table is readable through /api/state.
  await pool.query(`CREATE TABLE IF NOT EXISTS app_secret (name TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  await pool.query(`INSERT INTO app_secret (name, value) VALUES ('session_secret', $1) ON CONFLICT (name) DO NOTHING`, [
    crypto.randomBytes(32).toString("hex"),
  ]);
  const r = await pool.query(`SELECT value FROM app_secret WHERE name = 'session_secret'`);
  return r.rows[0].value;
}

// ---------- Signed cookies ----------

function sign(payload) {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

export function seal(data, maxAgeSeconds) {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + maxAgeSeconds * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function unseal(token) {
  if (!token || !secret) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return typeof data.exp === "number" && data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

/** The cookies of a request, without a cookie-parser dependency. */
export function readCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[name] = part.slice(i + 1).trim();
    }
  }
  return out;
}

const secure = () => authConfig.publicUrl.startsWith("https://");
const cookieOptions = (path, maxAgeSeconds) => ({
  path,
  httpOnly: true,
  sameSite: "lax",
  secure: secure(),
  ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds * 1000 } : {}),
});

// ---------- Who is asking ----------

// Whether a user is on a list of names (username or e-mail) or groups.
function matches(user, groups, users, groupList) {
  const names = [user.username, user.email].filter(Boolean).map((n) => n.toLowerCase());
  return users.some((u) => names.includes(u)) || groupList.some((g) => groups.includes(g));
}

export function isAllowed(user, groups) {
  const { allowedUsers, allowedGroups } = authConfig;
  if (!allowedUsers.length && !allowedGroups.length) return true;
  return matches(user, groups, allowedUsers, allowedGroups);
}

/** Whether a signed-in user may change the settings. */
export function isAdmin(user, groups = []) {
  if (!user) return false;
  if (authConfig.mode !== "oidc") return true;
  const { adminUsers, adminGroups } = authConfig;
  if (!adminUsers.length && !adminGroups.length) return true;
  return matches(user, groups, adminUsers, adminGroups);
}

function bearerMatches(header, token) {
  const given = /^Bearer\s+(.+)$/i.exec(header ?? "")?.[1]?.trim() ?? "";
  // Hashed first, so the comparison is constant-time whatever the lengths.
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(token).digest();
  return given.length > 0 && crypto.timingSafeEqual(a, b);
}

/** The signed-in user and their groups: { user, groups }, with user null when nobody is. */
export function resolveSession(req) {
  switch (authConfig.mode) {
    case "none":
      return { user: { username: "local" }, groups: [] };
    case "token":
      return { user: bearerMatches(req.headers.authorization, authConfig.apiToken) ? { username: "token" } : null, groups: [] };
    default: {
      const session = unseal(readCookies(req)[SESSION_COOKIE]);
      return { user: session?.u ?? null, groups: Array.isArray(session?.g) ? session.g : [] };
    }
  }
}

/** The signed-in user, { username: "local" } when everything is open, or null. */
export const resolveUser = (req) => resolveSession(req).user;

/** Express middleware for /api: lets the request through or answers 401. */
export function requireAuth(req, res, next) {
  if (req.path === "/health" || req.path === "/public-config" || req.path.startsWith("/auth/")) return next();
  const { user, groups } = resolveSession(req);
  if (!user) return res.status(401).json({ error: "unauthorized" });
  req.user = user;
  req.groups = groups;
  next();
}

/** Express middleware after requireAuth: only admins get through, others get 403. */
export function requireAdmin(req, res, next) {
  if (!isAdmin(req.user, req.groups)) return res.status(403).json({ error: "forbidden" });
  next();
}

// ---------- OIDC ----------

let discovered = null;

function oidcConfiguration() {
  const c = authConfig;
  discovered ??= oidc
    .discovery(new URL(c.oidcIssuer), c.oidcClientId, c.oidcClientSecret || undefined, undefined, {
      execute: c.oidcAllowInsecure ? [oidc.allowInsecureRequests] : [],
    })
    .catch((err) => {
      discovered = null; // try discovery again on the next login
      throw new Error(`OIDC discovery failed: ${err.message}`);
    });
  return discovered;
}

const redirectUri = () => `${authConfig.publicUrl}/api/auth/oidc/callback`;

async function login(_req, res) {
  const cfg = await oidcConfiguration();
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const url = oidc.buildAuthorizationUrl(cfg, {
    redirect_uri: redirectUri(),
    scope: authConfig.oidcScopes,
    code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
    code_challenge_method: "S256",
    state,
    nonce,
  });
  res.cookie(OIDC_COOKIE, seal({ codeVerifier, state, nonce }, 600), cookieOptions("/api/auth/oidc", 600));
  res.redirect(url.href);
}

async function callback(req, res) {
  const pending = unseal(readCookies(req)[OIDC_COOKIE]);
  res.clearCookie(OIDC_COOKIE, cookieOptions("/api/auth/oidc"));
  if (!pending) return res.redirect("/?login_error=expired");

  let claims;
  let idToken;
  try {
    const cfg = await oidcConfiguration();
    const tokens = await oidc.authorizationCodeGrant(cfg, new URL(req.originalUrl, authConfig.publicUrl), {
      pkceCodeVerifier: pending.codeVerifier,
      expectedState: pending.state,
      expectedNonce: pending.nonce,
      idTokenExpected: true,
    });
    claims = tokens.claims();
    idToken = tokens.id_token;
  } catch (err) {
    console.warn(`OIDC callback failed: ${err.message}`);
    return res.redirect("/?login_error=failed");
  }
  if (!claims) return res.redirect("/?login_error=failed");

  const user = {
    username: String(claims.preferred_username ?? claims.email ?? claims.sub),
    ...(typeof claims.email === "string" ? { email: claims.email } : {}),
    ...(typeof claims.name === "string" ? { name: claims.name } : {}),
  };
  const groups = Array.isArray(claims.groups) ? claims.groups.map(String) : [];
  if (!isAllowed(user, groups)) return res.redirect("/?login_error=forbidden");

  const maxAge = authConfig.sessionDays * 86_400;
  // The groups are kept to tell admins apart (ADMIN_GROUPS).
  res.cookie(SESSION_COOKIE, seal({ u: user, g: groups }, maxAge), cookieOptions("/", maxAge));
  // Kept for signing out at the provider too (RP-initiated logout).
  if (idToken) res.cookie(ID_TOKEN_COOKIE, idToken, cookieOptions("/api/auth", maxAge));
  res.redirect("/");
}

/** Ends the session; answers with the provider's sign-out URL, if it has one. */
async function logout(req, res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions("/"));
  if (authConfig.mode !== "oidc") return res.json({ redirect: null });
  const idToken = readCookies(req)[ID_TOKEN_COOKIE];
  res.clearCookie(ID_TOKEN_COOKIE, cookieOptions("/api/auth"));
  try {
    const cfg = await oidcConfiguration();
    if (!cfg.serverMetadata().end_session_endpoint) return res.json({ redirect: null });
    const url = oidc.buildEndSessionUrl(cfg, {
      post_logout_redirect_uri: `${authConfig.publicUrl}/`,
      ...(idToken ? { id_token_hint: idToken } : {}),
    });
    res.json({ redirect: url.href });
  } catch {
    res.json({ redirect: null });
  }
}

/** Adds the /api/auth routes. They are open: requireAuth lets /auth/* through. */
export function authRoutes(app) {
  // What the frontend needs to decide between the app and the login screen.
  app.get("/api/auth/me", (req, res) => {
    const { user, groups } = resolveSession(req);
    res.json({
      mode: authConfig.mode,
      user,
      admin: isAdmin(user, groups),
      providerName: authConfig.mode === "oidc" ? authConfig.oidcProviderName : null,
    });
  });

  app.get("/api/auth/oidc/login", async (req, res) => {
    if (authConfig.mode !== "oidc") return res.status(404).json({ error: "OIDC is not enabled" });
    try {
      await login(req, res);
    } catch (e) {
      console.error(e.message);
      res.redirect("/?login_error=unavailable");
    }
  });

  app.get("/api/auth/oidc/callback", async (req, res) => {
    if (authConfig.mode !== "oidc") return res.status(404).json({ error: "OIDC is not enabled" });
    await callback(req, res);
  });

  app.post("/api/auth/logout", (req, res) => logout(req, res));
}
