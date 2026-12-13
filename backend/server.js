/**
 * Open Family Finance — backend API.
 *
 * A tiny JSON-blob store on top of Postgres:
 *   GET    /api/state/:key   -> { key, value, revision } | 404
 *   PUT    /api/state/:key   -> { key, value, revision }   (body: { value }; new log entries get the signed-in user as "by")
 *          with If-Match: <revision> -> 409 { error: "conflict", revision } when someone else saved in between
 *   DELETE /api/state/:key   -> { key, deleted }
 *   GET    /api/health       -> { ok: true }
 *
 * Optional paperless-ngx integration (see paperless.js), enabled with
 * PAPERLESS_ENABLED + PAPERLESS_URL + PAPERLESS_API_TOKEN:
 *   GET  /api/paperless/correspondents                          -> [{ id, name }] | 404 when disabled
 *   POST /api/paperless/correspondents { name }                  -> { id, name }   | 404 when disabled
 *   GET  /api/paperless/labels                                   -> { types: [{id,name}], tags: [{id,name}] } | 404 when disabled
 *   GET  /api/paperless/correspondents/:id/latest-document
 *        [?labelKind=type|tag&labelId=]                          -> { id, title, created, documentType, url } | null | 404 when disabled
 *   GET  /api/paperless/documents?correspondentId=[&query=]       -> [{ id, title, created, documentType, url }] | 404 when disabled
 *   GET  /api/paperless/documents/:id                             -> { id, title, created, documentType, url } | null | 404 when disabled
 *
 * Monthly report (see report/): a PDF of the month, e-mailed on a set day
 * when SMTP_HOST is configured; recipients and day are set in the app.
 *   GET  /api/report/status              -> { smtpConfigured, today, status }
 *   GET  /api/report/pdf?month=YYYY-MM    -> application/pdf (from the saved state)
 *   POST /api/report/send { month }       -> status | 400/503
 *
 * Authentication (see auth.js): AUTH_MODE none, token (API_TOKEN as a bearer
 * token) or oidc (login through Authentik or another OpenID provider).
 *   GET  /api/auth/me                    -> { mode, user, providerName }
 *   GET  /api/auth/oidc/login            -> redirect to the provider
 *   GET  /api/auth/oidc/callback         -> sets the session cookie, redirect to /
 *   POST /api/auth/logout                -> { redirect } (the provider's sign-out URL, or null)
 *
 * Settings (see settings.js) override the env vars; changing them needs an
 * admin (ADMIN_GROUPS / ADMIN_USERS). The reminder e-mail is in reminders.js.
 *   GET  /api/public-config              -> { language, appTitle, paperlessEnabled } (open, nothing secret)
 *   GET  /api/settings                   -> { settings, reminders, reminderStatus, smtpConfigured, history }
 *   PUT  /api/settings { values, reminders } -> same as GET | 400
 *   POST /api/settings/reminders/send    -> { count, recipients } | 400/503
 * Startup retries the database connection, so boot order does not matter.
 */
import express from "express";
import { pool, initDb } from "./db.js";
import { authConfig, authRoutes, initAuth, requireAuth, requireAdmin } from "./auth.js";
import { initSettings, loadSettings, describeSettings, reminderSettings, saveOverrides, saveReminders, recordHistory, settingsHistory, publicConfig } from "./settings.js";
import { readReminderStatus, sendReminderNow, startReminders } from "./reminders.js";
import { authorName, stampLog } from "./changelog.js";
import { readState, writeState, expectedRevision, ConflictError } from "./state.js";
import {
  paperlessEnabled, listCorrespondents, ensureCorrespondent, listDocumentTypes, listTags,
  latestDocumentForCorrespondent, searchDocuments, getDocument,
} from "./paperless.js";
import { smtpConfigured, readStatus, loadState, reportPdf, reportFileName, sendNow, startSchedule, today } from "./report/mail.js";

const isMonth = (k) => typeof k === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(k);

const app = express();
app.use(express.json({ limit: "5mb" }));

const PORT = process.env.PORT || 8080;

// Every /api route needs a signed-in user, except /api/health (Kubernetes
// probes, no data) and /api/auth/* (the login itself).
app.use("/api", requireAuth);
authRoutes(app);

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (e) {
    res.status(503).json({ status: "db-unavailable" });
  }
});

// Get state
app.get("/api/state/:key", async (req, res) => {
  try {
    const state = await readState(req.params.key);
    if (!state) return res.status(404).json({ error: "not found" });
    res.set("ETag", `"${state.revision}"`).json({ key: req.params.key, ...state });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server error" });
  }
});

// Save state (upsert). Log entries get their author here (see changelog.js).
app.put("/api/state/:key", async (req, res) => {
  try {
    let value = req.body ?? {};
    if (Array.isArray(value?.log)) {
      const stored = await readState(req.params.key);
      const author = authConfig.mode === "oidc" ? authorName(req.user) : null;
      value = stampLog(value, stored?.value, author);
    }
    const revision = await writeState(req.params.key, value, expectedRevision(req.get("If-Match")));
    res.set("ETag", `"${revision}"`).json({ key: req.params.key, value, revision });
  } catch (e) {
    if (e instanceof ConflictError) return res.status(409).json({ error: "conflict", revision: e.revision });
    console.error(e);
    res.status(500).json({ error: "server error" });
  }
});

// Delete state
app.delete("/api/state/:key", async (req, res) => {
  try {
    await pool.query("DELETE FROM app_state WHERE key = $1", [req.params.key]);
    res.status(204).end();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server error" });
  }
});

// List paperless-ngx correspondents, for the entry autocomplete.
app.get("/api/paperless/correspondents", async (_req, res) => {
  if (!paperlessEnabled()) return res.status(404).json({ error: "paperless integration disabled" });
  try {
    res.json(await listCorrespondents());
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "paperless unavailable" });
  }
});

// Look up a correspondent by name, creating it in paperless if it doesn't exist yet.
app.post("/api/paperless/correspondents", async (req, res) => {
  if (!paperlessEnabled()) return res.status(404).json({ error: "paperless integration disabled" });
  try {
    res.json(await ensureCorrespondent(req.body?.name));
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "paperless unavailable" });
  }
});

// Document types and tags, for the per-entry "preferred label" picker.
app.get("/api/paperless/labels", async (_req, res) => {
  if (!paperlessEnabled()) return res.status(404).json({ error: "paperless integration disabled" });
  try {
    const [types, tags] = await Promise.all([listDocumentTypes(), listTags()]);
    res.json({ types, tags });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "paperless unavailable" });
  }
});

// Most relevant document (invoice, contract, ...) linked to a correspondent.
// ?labelKind=type|tag&labelId=<id> prefers a document with that label for
// this specific entry, ahead of the site-wide PAPERLESS_DOCUMENT_TYPE_PRIORITY.
app.get("/api/paperless/correspondents/:id/latest-document", async (req, res) => {
  if (!paperlessEnabled()) return res.status(404).json({ error: "paperless integration disabled" });
  try {
    const { labelKind, labelId } = req.query;
    const label = labelKind && labelId ? { kind: labelKind, id: labelId } : null;
    res.json(await latestDocumentForCorrespondent(req.params.id, label));
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "paperless unavailable" });
  }
});

// A correspondent's documents (newest first), optionally narrowed by text,
// for manually picking one.
app.get("/api/paperless/documents", async (req, res) => {
  if (!paperlessEnabled()) return res.status(404).json({ error: "paperless integration disabled" });
  const { correspondentId, query } = req.query;
  if (!correspondentId) return res.json([]);
  try {
    res.json(await searchDocuments(correspondentId, query));
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "paperless unavailable" });
  }
});

// A single document, to display one that was manually pinned to an entry.
app.get("/api/paperless/documents/:id", async (req, res) => {
  if (!paperlessEnabled()) return res.status(404).json({ error: "paperless integration disabled" });
  try {
    res.json(await getDocument(req.params.id));
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "paperless unavailable" });
  }
});

app.get("/api/report/status", async (_req, res) => {
  try {
    res.json({ smtpConfigured: smtpConfigured(), today: today(), status: await readStatus() });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server error" });
  }
});

app.get("/api/report/pdf", async (req, res) => {
  const month = req.query.month || today().month;
  if (!isMonth(month)) return res.status(400).json({ error: "month must be YYYY-MM" });
  try {
    const data = await loadState();
    if (!data) return res.status(404).json({ error: "no data saved yet" });
    const pdf = await reportPdf(data, month);
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${reportFileName(month)}"` });
    res.send(pdf);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server error" });
  }
});

app.post("/api/report/send", async (req, res) => {
  const month = req.body?.month || today().month;
  if (!isMonth(month)) return res.status(400).json({ error: "month must be YYYY-MM" });
  if (!smtpConfigured()) return res.status(503).json({ error: "smtp not configured" });
  try {
    res.json(await sendNow(month));
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: e.message });
  }
});

// ---------- Settings ----------

app.get("/api/public-config", (_req, res) => {
  res.json(publicConfig(paperlessEnabled()));
});

async function settingsResponse() {
  await loadSettings();
  return { settings: describeSettings(), reminders: reminderSettings(), reminderStatus: await readReminderStatus(), smtpConfigured: smtpConfigured(), history: settingsHistory() };
}

app.get("/api/settings", requireAdmin, async (_req, res) => {
  try {
    res.json(await settingsResponse());
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server error" });
  }
});

app.put("/api/settings", requireAdmin, async (req, res) => {
  let changed;
  try {
    changed = await saveOverrides(req.body?.values ?? {});
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  try {
    if (req.body?.reminders) changed = [...changed, ...(await saveReminders(req.body.reminders))];
    await recordHistory(authorName(req.user), changed);
    if (changed.length) console.log(`Settings changed by ${req.user.username}: ${changed.map((c) => c.name).join(", ")}`);
    res.json(await settingsResponse());
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server error" });
  }
});

app.post("/api/settings/reminders/send", requireAdmin, async (_req, res) => {
  if (!smtpConfigured()) return res.status(503).json({ error: "smtp not configured" });
  try {
    res.json(await sendReminderNow());
  } catch (e) {
    console.error(e);
    res.status(e.message === "no recipients" ? 400 : 502).json({ error: e.message });
  }
});

// Try to initialize the database, retrying while it is still starting up.
// This makes the API resilient to startup ordering (Compose, Kubernetes, ...).
async function start() {
  const maxAttempts = 30;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await initDb();
      await initSettings();
      await initAuth(pool);
      app.listen(PORT, () => console.log(`Open Family Finance API listening on port ${PORT}`));
      startSchedule();
      startReminders();
      return;
    } catch (e) {
      console.error(`Database not ready (attempt ${attempt}/${maxAttempts}): ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  console.error("Database still unavailable after retries, exiting.");
  process.exit(1);
}

start();
