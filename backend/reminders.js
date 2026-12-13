/**
 * Reminder e-mail: transfers coming up that are not ticked off yet.
 *
 * A transfer counts when it has a day of the month (a fixed-cost account, or
 * a fixed standing order to a sub-account; the others, such as the monthly
 * contribution and savings, get `defaultDay` when one is set), is not ticked
 * off on the
 * transfers page for that month, and its day is from today up to
 * `daysBefore` days ahead; next month's transfers count too, near the end of
 * a month. Day 31 in a shorter month means its last day.
 *
 * When `overdue` is on, a transfer still open the day after its day is
 * announced once more, up to OVERDUE_DAYS later (also into the next month).
 *
 * Each transfer is announced once per month before its day (and once after,
 * when overdue): the e-mail goes out when at least one transfer is newly in
 * the window, and lists every open one in it.
 * Recipients, the number of days and on/off are set on the settings page
 * (settings.js). What was sent is kept under its own key in app_state, like
 * the monthly report's status. A failed send is retried after an hour.
 */
import { reminderSettings, parseRecipients, setting } from "./settings.js";
import { sendMail, smtpConfigured, loadState, readKey, mergeKey, today } from "./report/mail.js";
import { monthTransfers, localeFor } from "./report/content.js";
import { shiftMonth } from "../frontend/src/finance.js";
import { authConfig } from "./auth.js";

export const REMINDER_STATUS_KEY = "open-family-finance:reminder-status";

const daysIn = (month) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const dayNumber = (month, day) => { const [y, m] = month.split("-").map(Number); return Date.UTC(y, m - 1, day) / 86_400_000; };

export const OVERDUE_DAYS = 7;

/**
 * The open transfers due from `now` (a { month, day }) up to `daysBefore`
 * days ahead, soonest first; with `overdue`, also those whose day was 1 to
 * OVERDUE_DAYS days ago (daysLeft negative).
 */
export function dueTransfers(data, now, daysBefore, lang = "nl", { overdue = false, defaultDay = null } = {}) {
  const start = dayNumber(now.month, now.day);
  const from = overdue ? -OVERDUE_DAYS : 0;
  const out = [];
  for (const month of [shiftMonth(now.month, -1), now.month, shiftMonth(now.month, 1)]) {
    for (const tr of monthTransfers(data, month, lang)) {
      const own = Math.round(Number(tr.day));
      const day = Number.isFinite(own) && own >= 1 ? own : defaultDay;
      if (tr.ticked || !day) continue;
      const due = Math.min(day, daysIn(month));
      const daysLeft = dayNumber(month, due) - start;
      if (daysLeft < from || daysLeft > daysBefore) continue;
      out.push({ id: `${month}|${tr.key}`, month, day: due, daysLeft, from: tr.from, to: tr.to, amount: tr.amount, purpose: tr.purpose });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** The e-mail for a list of due transfers (an empty list: the test e-mail saying nothing is open). */
export function reminderMail(items, { lang = "nl", appTitle = "", daysBefore = 3, appUrl = "", test = false } = {}) {
  const L = localeFor(lang);
  const title = appTitle || L.text.appTitle;
  const when = (i) => i.daysLeft === 0 ? L.text.reminderToday : i.daysLeft === 1 ? L.text.reminderTomorrow
    : i.daysLeft === -1 ? L.text.reminderYesterday : i.daysLeft < 0 ? L.t("reminderDaysAgo", { n: -i.daysLeft }) : L.t("reminderInDays", { n: i.daysLeft });
  const lines = items.map((i) => {
    const line = L.t("reminderMailLine", { date: L.dayMonth(i.month, i.day), when: when(i), amount: L.eur(i.amount), from: i.from, to: i.to });
    return `- ${line}${i.purpose ? `\n  ${i.purpose}` : ""}`;
  });
  const subject = test ? L.t("reminderTestSubject", { title })
    : L.t(items.length === 1 ? "reminderMailSubjectOne" : "reminderMailSubject", { title, count: items.length });
  const body = items.length
    ? [L.text.reminderMailIntro, "", ...lines, "", appUrl ? L.t("reminderMailOutroLink", { url: appUrl }) : L.text.reminderMailOutro]
    : [L.t("reminderMailNone", { days: daysBefore })];
  return { subject, text: body.join("\n") };
}

const mailOptions = (daysBefore) => ({
  lang: setting("LANGUAGE"), appTitle: setting("APP_TITLE"), daysBefore, appUrl: authConfig.publicUrl ? `${authConfig.publicUrl}/` : "",
});

export const readReminderStatus = async () => (await readKey(REMINDER_STATUS_KEY)) || {};

let running = false;
export async function checkReminders(now = new Date()) {
  const settings = reminderSettings();
  const recipients = parseRecipients(settings.recipients);
  if (running || !smtpConfigured() || !settings.enabled || !recipients.length) return;
  running = true;
  try {
    const status = await readReminderStatus();
    if (status.lastErrorAt && now - new Date(status.lastErrorAt) < 60 * 60 * 1000) return;
    const data = await loadState();
    if (!data) return;
    const day = today(now);
    const items = dueTransfers(data, day, settings.daysBefore, setting("LANGUAGE"), { overdue: settings.overdue, defaultDay: settings.defaultDay });
    const notified = status.notified || {};
    // Before its day and after it are two announcements of the same transfer.
    const noticeId = (i) => i.daysLeft < 0 ? `${i.id}|overdue` : i.id;
    const fresh = items.filter((i) => !notified[noticeId(i)]);
    if (!fresh.length) return;
    try {
      await sendMail({ to: recipients.join(", "), ...reminderMail(items, mailOptions(settings.daysBefore)) });
    } catch (e) {
      await mergeKey(REMINDER_STATUS_KEY, { lastError: e.message, lastErrorAt: now.toISOString() });
      console.error("Reminder e-mail failed:", e.message);
      return;
    }
    // Forget months long gone, so the list stays small.
    const oldest = shiftMonth(day.month, -2);
    const keep = Object.fromEntries(Object.entries(notified).filter(([id]) => id.slice(0, 7) >= oldest));
    for (const i of fresh) keep[noticeId(i)] = now.toISOString();
    await mergeKey(REMINDER_STATUS_KEY, { notified: keep, lastSentAt: now.toISOString(), lastCount: items.length, lastRecipients: recipients, lastError: null, lastErrorAt: null });
    console.log(`Reminder sent: ${items.length} open transfer(s) to ${recipients.length} recipient(s)`);
  } catch (e) {
    console.error("Reminder check failed:", e.message);
  } finally {
    running = false;
  }
}

/** "Send a test now" from the settings page: what is open right now, without counting as announced. */
export async function sendReminderNow() {
  const settings = reminderSettings();
  const recipients = parseRecipients(settings.recipients);
  if (!recipients.length) throw new Error("no recipients");
  const data = await loadState();
  const items = data ? dueTransfers(data, today(), settings.daysBefore, setting("LANGUAGE"), { overdue: settings.overdue, defaultDay: settings.defaultDay }) : [];
  await sendMail({ to: recipients.join(", "), ...reminderMail(items, { ...mailOptions(settings.daysBefore), test: true }) });
  return { count: items.length, recipients };
}

export function startReminders() {
  setTimeout(checkReminders, 45 * 1000);
  setInterval(checkReminders, 10 * 60 * 1000);
}

