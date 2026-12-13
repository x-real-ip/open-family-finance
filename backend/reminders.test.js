// Tests for reminders.js. Run with `npm test` in backend/. No database needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dueTransfers, reminderMail, OVERDUE_DAYS } from "./reminders.js";

// A household with two transfers that have a day: fixed costs to an account
// (day 5) and a fixed standing order to a savings sub-account (day 31).
const household = (checks = {}) => ({
  selectedMonth: "2026-12",
  months: {
    "2026-12": {
      partners: [{ id: "a", name: "Person A", income: "3000" }],
      expenses: [{ id: "e1", label: "Rent", amount: "1000", transferAccountId: "t1" }],
      savings: [{ id: "s1", label: "Buffer", amount: "200" }],
      margePct: "0",
    },
  },
  transferAccounts: [{ id: "t1", name: "Bills account", day: "5" }],
  savingsGoals: [{ entryId: "s1", forwarded: true, mainBank: "Main bank",
    subAccounts: [{ id: "r1", bank: "Savings bank", transferMode: "amount", transferAmounts: { "0000-01": "150" }, transferDay: "31" }] }],
  transferChecks: checks,
});

test("an open transfer within the window is due; one further away is not", () => {
  const due = dueTransfers(household(), { month: "2026-12", day: 3 }, 3);
  assert.equal(due.length, 1);
  assert.equal(due[0].to, "Bills account");
  assert.equal(due[0].day, 5);
  assert.equal(due[0].daysLeft, 2);
  assert.equal(due[0].amount, 1000);
  assert.equal(due[0].month, "2026-12");
});

test("a ticked-off transfer is not due", () => {
  const [open] = dueTransfers(household(), { month: "2026-12", day: 3 }, 3);
  const key = open.id.slice("2026-12|".length);
  assert.deepEqual(dueTransfers(household({ "2026-12": { [key]: 1000 } }), { month: "2026-12", day: 3 }, 3), []);
});

test("a day that has passed is not due", () => {
  assert.deepEqual(dueTransfers(household(), { month: "2026-12", day: 6 }, 3), []);
});

test("near the end of a month, next month's transfers count too", () => {
  const due = dueTransfers(household(), { month: "2026-12", day: 30 }, 7);
  assert.deepEqual(due.map((d) => [d.month, d.day, d.daysLeft]), [["2026-12", 31, 1], ["2027-01", 5, 6]]);
});

test("day 31 in a shorter month means its last day", () => {
  const data = household();
  data.months["2027-02"] = data.months["2026-12"];
  const due = dueTransfers(data, { month: "2027-02", day: 26 }, 3);
  assert.deepEqual(due.map((d) => [d.month, d.day, d.daysLeft]), [["2027-02", 28, 2]]);
});

test("the e-mail lists every open transfer, with a link when the app's address is known", () => {
  const due = dueTransfers(household(), { month: "2026-12", day: 30 }, 7);
  const mail = reminderMail(due, { lang: "en", appTitle: "Family money", appUrl: "https://app.example.com/" });
  assert.equal(mail.subject, "Family money: 2 transfers not ticked off yet");
  assert.match(mail.text, /\(tomorrow\): €150\.00 from .+ to Savings bank/);
  assert.match(mail.text, /\(in 6 days\): €1,000\.00 from .+ to Bills account/);
  assert.match(mail.text, /https:\/\/app\.example\.com\//);
  const one = reminderMail(due.slice(0, 1), { lang: "nl" });
  assert.match(one.subject, /1 overboeking nog niet afgevinkt/);
  assert.match(one.text, /\(morgen\)/);
});

test("the test e-mail says so when nothing is open", () => {
  const mail = reminderMail([], { lang: "en", daysBefore: 3, test: true });
  assert.match(mail.subject, /test of the transfer reminder/);
  assert.match(mail.text, /No transfers are open in the next 3 days/);
});

test("with overdue on, a transfer still open after its day is due, up to a week", () => {
  const overdue = { overdue: true };
  const [late] = dueTransfers(household(), { month: "2026-12", day: 6 }, 3, "nl", overdue);
  assert.deepEqual([late.to, late.daysLeft], ["Bills account", -1]);
  assert.equal(dueTransfers(household(), { month: "2026-12", day: 5 + OVERDUE_DAYS }, 3, "nl", overdue).filter((d) => d.day === 5).length, 1);
  assert.equal(dueTransfers(household(), { month: "2026-12", day: 6 + OVERDUE_DAYS }, 3, "nl", overdue).filter((d) => d.day === 5).length, 0);
});

test("an overdue transfer from last month counts, unless it was ticked off", () => {
  const due = dueTransfers(household(), { month: "2027-01", day: 2 }, 1, "nl", { overdue: true });
  assert.deepEqual(due.map((d) => [d.month, d.day, d.daysLeft]), [["2026-12", 31, -2]]);
  const key = due[0].id.slice("2026-12|".length);
  assert.deepEqual(dueTransfers(household({ "2026-12": { [key]: 150 } }), { month: "2027-01", day: 2 }, 1, "nl", { overdue: true }), []);
});

test("the e-mail says how long ago an overdue transfer was", () => {
  const due = dueTransfers(household(), { month: "2026-12", day: 8 }, 3, "en", { overdue: true });
  const mail = reminderMail(due, { lang: "en" });
  assert.match(mail.text, /\(3 days ago\): €1,000\.00/);
  const yesterday = reminderMail(dueTransfers(household(), { month: "2026-12", day: 6 }, 3, "en", { overdue: true }), { lang: "en" });
  assert.match(yesterday.text, /\(yesterday\)/);
});

test("a default day brings in the transfers without a day of their own", () => {
  // The contribution to the joint account and the savings have no day.
  assert.equal(dueTransfers(household(), { month: "2026-12", day: 23 }, 3).length, 0);
  const due = dueTransfers(household(), { month: "2026-12", day: 23 }, 3, "en", { defaultDay: 25 });
  assert.ok(due.length >= 1);
  assert.ok(due.every((d) => d.day === 25 && d.daysLeft === 2));
  assert.ok(due.some((d) => /joint/i.test(d.to)), "the contribution to the joint account");
  // A transfer's own day still wins.
  assert.deepEqual(dueTransfers(household(), { month: "2026-12", day: 3 }, 3, "en", { defaultDay: 25 }).map((d) => d.day), [5]);
});
