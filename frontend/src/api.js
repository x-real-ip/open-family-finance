/**
 * API client. Keeps the same interface as the previous storage (get/set/delete),
 * but talks to the backend at /api. nginx (production) or the Vite proxy (local)
 * forwards /api to the backend service. No hosts are hardcoded.
 *
 * Signing in is up to the backend (AUTH_MODE): with "oidc" the browser has a
 * session cookie, with "token" every request carries the bearer token read at
 * runtime from window.__ENV__ (see env.js, rendered from the API_TOKEN env var;
 * it must match the backend's API_TOKEN). A 401 fires UNAUTHORIZED_EVENT, so
 * the login screen can take over when a session has ended.
 *
 * PAPERLESS_ENABLED gates the paperless-ngx correspondent integration on the
 * frontend. The backend has its own PAPERLESS_ENABLED (plus the paperless
 * URL and token, which never reach the browser) — both must be turned on for
 * the integration to actually work; the frontend flag alone only controls
 * whether the UI for it renders at all. When the backend's public config
 * can be read (see main.jsx), it sets this flag to whether the backend can
 * use paperless, so turning it on or off on the settings page is enough.
 */
const TOKEN = window.__ENV__?.API_TOKEN;
export const UNAUTHORIZED_EVENT = "off:unauthorized";
export const PAPERLESS_ENABLED = String(window.__ENV__?.PAPERLESS_ENABLED || "").toLowerCase() === "true";

/** A save refused because someone else saved in between; `revision` is theirs. */
export class ConflictError extends Error {
  constructor(revision) {
    super("conflict");
    this.revision = revision;
  }
}

async function req(method, path, body, extraHeaders = {}) {
  const headers = { "Content-Type": "application/json", ...extraHeaders };
  if (TOKEN) headers["Authorization"] = `Bearer ${TOKEN}`;
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  if (res.status === 404) return null;
  if (res.status === 204) return null;
  if (res.status === 409) {
    const detail = await res.json().catch(() => null);
    throw new ConflictError(Number(detail?.revision ?? 0));
  }
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.error || `API ${method} ${path} -> ${res.status}`);
  }
  return res.json();
}

// The state blob. `revision` is the version it was loaded or last saved at:
// set() passes it along, so the backend refuses (ConflictError) a save when
// someone else saved in between, instead of overwriting their changes.
export const storage = {
  async get(key) {
    const data = await req("GET", `/api/state/${encodeURIComponent(key)}`);
    if (!data) return null;
    // App expects { value } as a JSON string
    return { key, value: JSON.stringify(data.value), revision: Number(data.revision ?? 0) };
  },
  async set(key, value, revision = null) {
    const obj = typeof value === "string" ? JSON.parse(value) : value;
    const headers = revision === null || revision === undefined ? {} : { "If-Match": `"${revision}"` };
    const data = await req("PUT", `/api/state/${encodeURIComponent(key)}`, obj, headers);
    return { key, value, revision: Number(data?.revision ?? 0) };
  },
  async delete(key) {
    await req("DELETE", `/api/state/${encodeURIComponent(key)}`);
    return { key, deleted: true };
  },
};

export const paperless = {
  // Resolves to [] if the integration is disabled or unreachable — callers
  // never need to branch on that, typing your own value keeps working either way.
  async listCorrespondents() {
    try {
      return (await req("GET", "/api/paperless/correspondents")) || [];
    } catch (e) {
      console.warn("paperless: could not load correspondents", e);
      return [];
    }
  },
  // Best-effort: failures are swallowed so a paperless hiccup never blocks
  // saving the entry itself (the typed value is already stored locally).
  async ensureCorrespondent(name) {
    try {
      return await req("POST", "/api/paperless/correspondents", { name });
    } catch (e) {
      console.warn("paperless: could not sync correspondent", e);
      return null;
    }
  },
  // Resolves to null if there's no document, the integration is disabled, or
  // paperless is unreachable — callers treat all three the same way.
  // `label`, if given, is { kind: "type" | "tag", id } chosen for this entry.
  async latestDocument(correspondentId, label) {
    try {
      const q = label?.kind && label?.id ? `?labelKind=${encodeURIComponent(label.kind)}&labelId=${encodeURIComponent(label.id)}` : "";
      return await req("GET", `/api/paperless/correspondents/${encodeURIComponent(correspondentId)}/latest-document${q}`);
    } catch (e) {
      console.warn("paperless: could not load latest document", e);
      return null;
    }
  },
  // Resolves to { types: [], tags: [] } if disabled/unreachable.
  async listLabels() {
    try {
      return (await req("GET", "/api/paperless/labels")) || { types: [], tags: [] };
    } catch (e) {
      console.warn("paperless: could not load labels", e);
      return { types: [], tags: [] };
    }
  },
  async searchDocuments(correspondentId, query) {
    try {
      return (await req("GET", `/api/paperless/documents?correspondentId=${encodeURIComponent(correspondentId)}&query=${encodeURIComponent(query)}`)) || [];
    } catch (e) {
      console.warn("paperless: could not search documents", e);
      return [];
    }
  },
  async getDocument(id) {
    try {
      return await req("GET", `/api/paperless/documents/${encodeURIComponent(id)}`);
    } catch (e) {
      console.warn("paperless: could not load document", e);
      return null;
    }
  },
};

// Who is signed in, and signing out (see backend/auth.js).
export const auth = {
  // { mode: "none" | "token" | "oidc", user: { username, email?, name? } | null, admin, providerName }
  me: () => req("GET", "/api/auth/me"),
  // Resolves to the provider's sign-out URL, or null.
  async logout() {
    const r = await req("POST", "/api/auth/logout");
    return r?.redirect ?? null;
  },
};

// Settings that override the env vars, and the transfer reminder (admins only; see backend/settings.js).
export const settings = {
  // { settings: [{ name, group, type, source, value?, env?, default?, set?, envSet?, options? }], reminders, reminderStatus, smtpConfigured }
  get: () => req("GET", "/api/settings"),
  // values: { NAME: string } ("" removes an override; a secret left out stays as it is)
  save: (values, reminders) => req("PUT", "/api/settings", { values, reminders }),
  sendReminder: () => req("POST", "/api/settings/reminders/send"),
};

// The monthly e-mail report (built and sent by the backend).
export const report = {
  status: () => req("GET", "/api/report/status"),
  send: (month) => req("POST", "/api/report/send", { month }),
  // The PDF as a blob URL (a plain link can't carry the bearer token).
  async pdfUrl(month) {
    const headers = TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {};
    const res = await fetch(`/api/report/pdf?month=${encodeURIComponent(month)}`, { headers });
    if (!res.ok) throw new Error(`${res.status}`);
    return URL.createObjectURL(await res.blob());
  },
};
