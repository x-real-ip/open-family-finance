/**
 * Sending the monthly report, and the schedule that does it by itself.
 *
 * SMTP comes from the settings (settings.js: set in the app, else the env
 * vars; SMTP_HOST is the on/off switch); who gets it and on which day is set
 * in the app and stored in the state blob as `report: { enabled, recipients,
 * day }`. What was last sent is kept under its own key, so the frontend
 * saving its blob never overwrites it.
 *
 * Which month: the one that starts — on (or after) the chosen day of a
 * month, that month's report goes out once, with a look back at the month
 * before. Missed days (server down) are caught up on the next check.
 */
import nodemailer from "nodemailer";
import { pool } from "../db.js";
import { renderReportPdf } from "./pdf.js";
import { localeFor } from "./content.js";
import { setting, settingBool, timeZone } from "../settings.js";

export const STATE_KEY = "open-family-finance:v1";
export const STATUS_KEY = "open-family-finance:report-status";
const lang = () => setting("LANGUAGE");
const appTitle = () => setting("APP_TITLE");

export const smtpConfigured = () => Boolean(setting("SMTP_HOST"));

// One transport per SMTP configuration: made again when a setting changes.
let transport = null;
let transportFor = "";
function smtpTransport() {
  if (!smtpConfigured()) return null;
  const options = {
    host: setting("SMTP_HOST"),
    port: Number(setting("SMTP_PORT") || 587),
    // "true": TLS from the start (port 465); otherwise STARTTLS when offered.
    secure: settingBool("SMTP_SECURE"),
    auth: setting("SMTP_USER") ? { user: setting("SMTP_USER"), pass: setting("SMTP_PASS") } : undefined,
    // Self-signed certificates, e.g. Proton Mail Bridge inside the cluster.
    tls: setting("SMTP_TLS_REJECT_UNAUTHORIZED").toLowerCase() === "false" ? { rejectUnauthorized: false } : undefined,
  };
  const key = JSON.stringify(options);
  if (key !== transportFor) {
    transport?.close();
    transport = nodemailer.createTransport(options);
    transportFor = key;
  }
  return transport;
}

/** Sends one e-mail with the SMTP settings in force. */
export async function sendMail(message) {
  const t = smtpTransport();
  if (!t) throw new Error("SMTP is not configured (SMTP_HOST)");
  await t.sendMail({ from: setting("SMTP_FROM") || setting("SMTP_USER"), ...message });
}

export const parseRecipients = (s) => String(s || "").split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
export const reportSettings = (data) => ({
  enabled: Boolean(data?.report?.enabled),
  recipients: parseRecipients(data?.report?.recipients),
  day: Math.min(28, Math.max(1, Math.round(Number(data?.report?.day) || 1))),
});

export async function readKey(key) {
  const r = await pool.query("SELECT value FROM app_state WHERE key = $1", [key]);
  return r.rowCount ? r.rows[0].value : null;
}
/** Merges `patch` into the object stored under `key`; returns the result. */
export async function mergeKey(key, patch) {
  const current = (await readKey(key)) || {};
  const next = { ...current, ...patch };
  await pool.query(`INSERT INTO app_state (key, value) VALUES ($1, $2::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now()`, [key, JSON.stringify(next)]);
  return next;
}
const writeStatus = (patch) => mergeKey(STATUS_KEY, patch);
export const readStatus = async () => (await readKey(STATUS_KEY)) || {};
export const loadState = () => readKey(STATE_KEY);

export const reportPdf = (data, month) => renderReportPdf(data, month, { lang: lang(), appTitle: appTitle(), timeZone: timeZone() });
export const reportFileName = (month) => `${(appTitle() || "open-family-finance").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${month}.pdf`;

export async function sendReport(data, month, recipients) {
  if (!recipients.length) throw new Error("no recipients");
  const L = localeFor(lang(), timeZone());
  const pdf = await reportPdf(data, month);
  const title = appTitle() || L.text.appTitle;
  await sendMail({
    to: recipients.join(", "),
    subject: L.t("reportMailSubject", { title, month: L.monthLong(month) }),
    text: L.t("reportMailBody", { month: L.monthLong(month) }),
    attachments: [{ filename: reportFileName(month), content: pdf, contentType: "application/pdf" }],
  });
}

// Today in the household's time zone, as { month: "YYYY-MM", day }.
export function today(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timeZone(), year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now).map((p) => [p.type, p.value]));
  return { month: `${parts.year}-${parts.month}`, day: Number(parts.day) };
}

// Whether this month's report is due: enabled, someone to send it to, the
// day has come and it hasn't gone out yet (failed attempts retry hourly).
export function isDue(settings, status, now = new Date()) {
  const { month, day } = today(now);
  if (!settings.enabled || !settings.recipients.length || day < settings.day) return null;
  if (status.lastSentMonth === month) return null;
  if (status.lastAttemptMonth === month && status.lastAttemptAt && now - new Date(status.lastAttemptAt) < 60 * 60 * 1000) return null;
  return month;
}

let running = false;
export async function checkSchedule(now = new Date()) {
  if (!smtpConfigured() || running) return;
  running = true;
  try {
    const data = await loadState();
    if (!data) return;
    const settings = reportSettings(data);
    const month = isDue(settings, await readStatus(), now);
    if (!month) return;
    await writeStatus({ lastAttemptMonth: month, lastAttemptAt: now.toISOString() });
    try {
      await sendReport(data, month, settings.recipients);
      await writeStatus({ lastSentMonth: month, lastSentAt: new Date().toISOString(), lastRecipients: settings.recipients, lastError: null });
      console.log(`Monthly report for ${month} sent to ${settings.recipients.length} recipient(s)`);
    } catch (e) {
      await writeStatus({ lastError: e.message, lastErrorAt: new Date().toISOString() });
      console.error(`Monthly report for ${month} failed:`, e.message);
    }
  } catch (e) {
    console.error("Report schedule check failed:", e.message);
  } finally {
    running = false;
  }
}

// Runs whether or not SMTP is set up now: it can be set in the app later.
export function startSchedule() {
  if (!smtpConfigured()) console.log("Monthly report: SMTP_HOST not set, e-mailing off until it is");
  setTimeout(checkSchedule, 30 * 1000);
  setInterval(checkSchedule, 10 * 60 * 1000);
}

// Manual "send now" from the app (e.g. to try it out). It doesn't count as
// the scheduled send, so that one still goes out with the latest numbers.
export async function sendNow(month) {
  const data = await loadState();
  if (!data) throw new Error("no data saved yet");
  const settings = reportSettings(data);
  await sendReport(data, month, settings.recipients);
  return writeStatus({ lastManualAt: new Date().toISOString(), lastManualMonth: month, lastManualRecipients: settings.recipients });
}
