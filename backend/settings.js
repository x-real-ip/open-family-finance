/**
 * Settings that can be changed in the app and then override the env vars.
 *
 * Every setting in SETTINGS has the same name as its env var. Its value is
 * the one saved in the app, else the env var, else the default. Saving an
 * empty value removes the override, so the env var applies again.
 *
 * What is not here stays env-only: the database, SESSION_SECRET and signing
 * in (AUTH_MODE, OIDC_*, ALLOWED_*, ADMIN_*), so a wrong value in the app can
 * never lock anyone out.
 *
 * Overrides are kept in their own table, not in app_state, which the
 * frontend can read through /api/state: secrets (SMTP_PASS,
 * PAPERLESS_API_TOKEN) can be set in the app but are never sent back.
 * With SETTINGS_KEY set, secrets are stored encrypted (AES-256-GCM), so the
 * database alone does not reveal them; ones stored before are encrypted at
 * startup. A secret that cannot be decrypted (key missing or changed)
 * counts as not set, and is kept as it is for when the right key is back.
 *
 * Also kept here: the reminder e-mail's settings (see reminders.js), which
 * have no env var, and a history of who changed what (the last
 * HISTORY_SIZE saves; a secret only as "set" or "cleared").
 */
import crypto from "node:crypto";
import { pool } from "./db.js";

export const SETTINGS = [
  { name: "LANGUAGE", group: "general", type: "select", options: ["nl", "en"], default: "nl" },
  { name: "APP_TITLE", group: "general", type: "text", default: "" },
  { name: "TZ", group: "general", type: "text", default: "Europe/Amsterdam" },
  { name: "PAPERLESS_ENABLED", group: "paperless", type: "bool", default: "false" },
  { name: "PAPERLESS_URL", group: "paperless", type: "text", default: "" },
  { name: "PAPERLESS_PUBLIC_URL", group: "paperless", type: "text", default: "" },
  { name: "PAPERLESS_API_TOKEN", group: "paperless", type: "secret", default: "" },
  { name: "PAPERLESS_DOCUMENT_TYPE_PRIORITY", group: "paperless", type: "text", default: "" },
  { name: "SMTP_HOST", group: "smtp", type: "text", default: "" },
  { name: "SMTP_PORT", group: "smtp", type: "number", min: 1, max: 65535, default: "587" },
  { name: "SMTP_SECURE", group: "smtp", type: "bool", default: "false" },
  { name: "SMTP_USER", group: "smtp", type: "text", default: "" },
  { name: "SMTP_PASS", group: "smtp", type: "secret", default: "" },
  { name: "SMTP_FROM", group: "smtp", type: "text", default: "" },
  { name: "SMTP_TLS_REJECT_UNAUTHORIZED", group: "smtp", type: "bool", default: "true" },
];
const BY_NAME = new Map(SETTINGS.map((s) => [s.name, s]));

export const REMINDER_DEFAULTS = { enabled: false, daysBefore: 3, recipients: "", overdue: true, defaultDay: null };

export const HISTORY_SIZE = 50;
const SECRET_SET = "•••";

let overrides = {}; // in memory, secrets decrypted
let locked = {}; // secrets as stored that could not be decrypted
let reminders = { ...REMINDER_DEFAULTS };
let history = [];

// ---------- Encrypting secrets ----------

const ENC_PREFIX = "enc:v1:";
/** The key from SETTINGS_KEY (any string), or null when it is not set. */
export function keyFrom(raw) {
  const v = String(raw ?? "").trim();
  return v ? crypto.createHash("sha256").update(v).digest() : null;
}
let key = keyFrom(process.env.SETTINGS_KEY);
/** For tests: use another key (a string, or null for none). */
export function setKeyForTest(raw) { key = keyFrom(raw); }

export const isEncrypted = (v) => typeof v === "string" && v.startsWith(ENC_PREFIX);

export function encryptValue(plain, k) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", k, iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return `${ENC_PREFIX}${[iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(":")}`;
}

/** The plain value; throws when it cannot be decrypted with `k`. */
export function decryptValue(stored, k) {
  if (!isEncrypted(stored)) return stored;
  if (!k) throw new Error("SETTINGS_KEY is not set");
  const [iv, tag, data] = stored.slice(ENC_PREFIX.length).split(":").map((p) => Buffer.from(p, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", k, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

const isSecret = (name) => BY_NAME.get(name)?.type === "secret";

// Stored form of the overrides: secrets encrypted when there is a key, and
// the ones that could not be decrypted kept as they were.
function toStored(o) {
  const out = { ...locked };
  for (const [name, v] of Object.entries(o)) out[name] = isSecret(name) && key ? encryptValue(v, key) : v;
  return out;
}

const envValue = (name) => {
  const v = process.env[name];
  return v === undefined || v.trim() === "" ? undefined : v.trim();
};
const present = (v) => v !== undefined && v !== null && v !== "";

/** The value in force: the app's override, else the env var, else the default. */
export function setting(name) {
  const def = BY_NAME.get(name);
  if (!def) throw new Error(`unknown setting ${name}`);
  if (present(overrides[name])) return String(overrides[name]);
  return envValue(name) ?? def.default;
}
export const settingBool = (name) => ["true", "1", "yes"].includes(setting(name).toLowerCase());

/** The time zone in force, falling back to the default when it is not a valid one. */
export function timeZone() {
  const tz = setting("TZ");
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return "Europe/Amsterdam";
  }
}

export const reminderSettings = () => ({ ...reminders });
export const settingsHistory = () => history.map((h) => ({ ...h, changes: h.changes.map((c) => ({ ...c })) }));

/** Replaces the overrides in memory only; for tests, which have no database. */
export function setOverridesForTest(o) { overrides = { ...o }; }

// ---------- Storage ----------

async function readRow(key) {
  const r = await pool.query("SELECT value FROM app_settings WHERE key = $1", [key]);
  return r.rowCount ? r.rows[0].value : null;
}
async function writeRow(key, value) {
  await pool.query(`INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now()`, [key, JSON.stringify(value)]);
}

/** (Re)reads what was saved in the app. Also run regularly, for a second replica's changes. */
export async function loadSettings() {
  const [o, r, h] = await Promise.all([readRow("overrides"), readRow("reminders"), readRow("history")]);
  const next = {};
  const failed = {};
  for (const [name, v] of Object.entries(o && typeof o === "object" ? o : {})) {
    if (!isSecret(name)) { next[name] = v; continue; }
    try {
      next[name] = decryptValue(v, key);
    } catch {
      failed[name] = v;
    }
  }
  if (Object.keys(failed).length && Object.keys(failed).join() !== Object.keys(locked).join()) {
    console.error(`Settings: cannot decrypt ${Object.keys(failed).join(", ")}; SETTINGS_KEY is missing or not the one they were saved with. They count as not set.`);
  }
  overrides = next;
  locked = failed;
  reminders = cleanReminders(r ?? {});
  history = Array.isArray(h) ? h : [];
}

export async function initSettings() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key        TEXT PRIMARY KEY,
      value      JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await loadSettings();
  await encryptStoredSecrets();
  setInterval(() => loadSettings().catch((e) => console.error("Reloading settings failed:", e.message)), 60 * 1000).unref();
}

/** At startup: secrets stored before there was a key get encrypted now. */
export async function encryptStoredSecrets() {
  const stored = (await readRow("overrides")) ?? {};
  const plain = Object.keys(stored).filter((name) => isSecret(name) && !isEncrypted(stored[name]));
  if (!plain.length) return;
  if (!key) {
    console.warn(`Settings: ${plain.join(", ")} stored without encryption; set SETTINGS_KEY to encrypt them.`);
    return;
  }
  await writeRow("overrides", toStored(overrides));
  console.log(`Settings: encrypted ${plain.join(", ")}`);
}

// ---------- Checking and saving ----------

/** One value as it will be stored, or throws with a message for the user. */
export function cleanValue(def, raw) {
  const v = String(raw ?? "").trim();
  if (v === "") return "";
  switch (def.type) {
    case "bool":
      if (!["true", "false"].includes(v.toLowerCase())) throw new Error(`${def.name} must be true or false`);
      return v.toLowerCase();
    case "number": {
      const n = Number(v);
      if (!Number.isInteger(n) || n < def.min || n > def.max) throw new Error(`${def.name} must be a whole number from ${def.min} to ${def.max}`);
      return String(n);
    }
    case "select":
      if (!def.options.includes(v.toLowerCase())) throw new Error(`${def.name} must be one of ${def.options.join(", ")}`);
      return v.toLowerCase();
    default:
      if (def.name === "TZ") {
        try { new Intl.DateTimeFormat("en", { timeZone: v }); } catch { throw new Error(`TZ "${v}" is not a time zone`); }
      }
      if (/URL$/.test(def.name) && !/^https?:\/\/\S+$/i.test(v)) throw new Error(`${def.name} must start with http:// or https://`);
      return v;
  }
}

/**
 * Applies changes: { NAME: value }. An empty value or null removes the
 * override. For a secret, a value left out keeps the saved one.
 */
export function applyChanges(current, changes) {
  const next = { ...current };
  for (const [name, raw] of Object.entries(changes ?? {})) {
    const def = BY_NAME.get(name);
    if (!def) throw new Error(`${name} cannot be set in the app`);
    if (raw === undefined) continue;
    const v = cleanValue(def, raw);
    if (v === "") delete next[name];
    else next[name] = v;
  }
  return next;
}

/** What changed between two sets of overrides, for the history; secrets without their value. */
export function overrideChanges(before, after) {
  const out = [];
  for (const def of SETTINGS) {
    const from = before[def.name] ?? "";
    const to = after[def.name] ?? "";
    if (from === to) continue;
    out.push(def.type === "secret"
      ? { name: def.name, from: from ? SECRET_SET : "", to: to ? SECRET_SET : "" }
      : { name: def.name, from: String(from), to: String(to) });
  }
  return out;
}

/** Saves changes to the overrides; returns what changed (see overrideChanges). */
export async function saveOverrides(changes) {
  const next = applyChanges(overrides, changes);
  const changed = overrideChanges(overrides, next);
  // A secret set or cleared again no longer needs its undecryptable old value.
  for (const name of Object.keys(changes ?? {})) delete locked[name];
  if (changed.length || Object.keys(changes ?? {}).some((n) => isSecret(n))) await writeRow("overrides", toStored(next));
  overrides = next;
  return changed;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const parseRecipients = (s) => String(s || "").split(/[,;\s]+/).map((x) => x.trim()).filter((x) => EMAIL.test(x));

export function cleanReminders(r) {
  const days = Math.round(Number(r?.daysBefore));
  const defaultDay = Number(r?.defaultDay); // "", null and undefined are not a day
  return {
    enabled: Boolean(r?.enabled),
    daysBefore: Number.isFinite(days) ? Math.min(14, Math.max(1, days)) : REMINDER_DEFAULTS.daysBefore,
    recipients: String(r?.recipients ?? "").trim(),
    overdue: r?.overdue === undefined ? REMINDER_DEFAULTS.overdue : Boolean(r.overdue),
    // The day for transfers without one of their own (e.g. payday); null: those are left out.
    defaultDay: Number.isInteger(defaultDay) && defaultDay >= 1 && defaultDay <= 31 ? defaultDay : null,
  };
}

/** Saves reminder settings; returns what changed, named "reminders.<field>". */
export async function saveReminders(patch) {
  const next = cleanReminders({ ...reminders, ...patch });
  const show = (v) => v === null || v === undefined ? "" : String(v);
  const changed = Object.keys(next).filter((k) => show(next[k]) !== show(reminders[k]))
    .map((k) => ({ name: `reminders.${k}`, from: show(reminders[k]), to: show(next[k]) }));
  if (changed.length) await writeRow("reminders", next);
  reminders = next;
  return changed;
}

/** Adds one save to the history (newest first), when anything changed. */
export async function recordHistory(by, changes, now = new Date()) {
  if (!changes.length) return;
  const stored = await readRow("history");
  history = [{ ts: now.toISOString(), by: by || null, changes }, ...(Array.isArray(stored) ? stored : [])].slice(0, HISTORY_SIZE);
  await writeRow("history", history);
}

// ---------- For the settings page ----------

/**
 * Every setting with where its value comes from. A secret only says whether
 * it is set, never its value.
 */
export function describeSettings() {
  return SETTINGS.map((def) => {
    const override = overrides[def.name];
    const env = envValue(def.name);
    const source = present(override) ? "app" : env !== undefined ? "env" : "default";
    const base = { name: def.name, group: def.group, type: def.type, source, ...(def.options ? { options: def.options } : {}) };
    if (def.type === "secret") return { ...base, set: source !== "default", envSet: env !== undefined, ...(locked[def.name] ? { locked: true } : {}) };
    return { ...base, value: present(override) ? String(override) : "", env: env ?? "", default: def.default };
  });
}

/**
 * What the browser may know before signing in: nothing secret. Language and
 * title only when set in the app (null otherwise): the web container has its
 * own LANGUAGE and APP_TITLE env vars, which then apply as before. Paperless
 * is on in the browser exactly when the backend can use it.
 */
export const publicConfig = (paperlessEnabled) => ({
  language: present(overrides.LANGUAGE) ? String(overrides.LANGUAGE) : null,
  appTitle: present(overrides.APP_TITLE) ? String(overrides.APP_TITLE) : null,
  paperlessEnabled,
});
