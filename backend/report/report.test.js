// Tests for the monthly report. Run with `npm test` in backend/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReportContent, logTable, localeFor } from "./content.js";
import { renderReportPdf } from "./pdf.js";
import { isDue, parseRecipients, reportSettings } from "./mail.js";
import { sample } from "./fixture.js";


test("report content compares the new month with the previous one", () => {
  const R = buildReportContent(sample(), "2026-11", "nl");
  assert.equal(R.previous.key, "2026-10");
  const kinds = Object.fromEntries(R.changes.map((c) => [c.label, c.kind]));
  assert.equal(kinds.Huur, "changed");
  assert.equal(kinds.Energie, "added");
  assert.equal(kinds.Sportschool, "removed");
  assert.equal(kinds.Telefoon, "added");
  const expenses = R.comparison.find((r) => r.id === "expenses");
  assert.equal(expenses.value, 1120); assert.equal(expenses.previous, 990);
  assert.equal(R.current.log.length, 1);
});

test("report transfers name the pot and flag a missing day", () => {
  const R = buildReportContent(sample(), "2026-11", "nl");
  const raisin = R.current.transfers.rows.find((r) => r.to.startsWith("Raisin"));
  assert.ok(raisin, "transfer to the sub-account");
  assert.match(raisin.purpose, /Buffer/);
  assert.equal(raisin.day, "", "fixed amount without a day");
  assert.equal(raisin.reference, "PLAN123");
});

test("the first month has nothing to look back on", () => {
  const R = buildReportContent(sample(), "2026-10", "en");
  assert.equal(R.previous, null);
  assert.deepEqual(R.changes, []);
});

test("renders a PDF", async () => {
  const pdf = await renderReportPdf(sample(), "2026-11", { lang: "nl", appTitle: "Familie" });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 2000);
});

test("recipients and settings are cleaned up", () => {
  assert.deepEqual(parseRecipients("a@b.nl, c@d.com;  nope, e@f.org"), ["a@b.nl", "c@d.com", "e@f.org"]);
  assert.deepEqual(reportSettings({ report: { enabled: true, recipients: "a@b.nl", day: "31" } }), { enabled: true, recipients: ["a@b.nl"], day: 28 });
  assert.equal(reportSettings({}).enabled, false);
});

test("the report is due once per month, from the chosen day", () => {
  const settings = { enabled: true, recipients: ["a@b.nl"], day: 3 };
  const at = (d) => new Date(`2026-11-${d}T10:00:00Z`);
  assert.equal(isDue(settings, {}, at("02")), null, "before the day");
  assert.equal(isDue(settings, {}, at("03")), "2026-11");
  assert.equal(isDue(settings, {}, at("20")), "2026-11", "a missed day is caught up");
  assert.equal(isDue(settings, { lastSentMonth: "2026-11" }, at("20")), null, "already sent");
  assert.equal(isDue(settings, { lastSentMonth: "2026-10" }, at("03")), "2026-11");
  assert.equal(isDue({ ...settings, enabled: false }, {}, at("03")), null);
  assert.equal(isDue(settings, { lastAttemptMonth: "2026-11", lastAttemptAt: "2026-11-03T09:30:00Z" }, at("03")), null, "a failed try waits an hour");
});

test("the edits table shows who made them, when known", () => {
  const L = localeFor("en", "UTC");
  const ts = Date.UTC(2026, 10, 2, 9);
  const plain = logTable([{ ts, label: "Rent", old: "950", next: "1000" }], L);
  assert.deepEqual(plain.columns.map((c) => c.label), ["When", L.text.sheetColLabel, "From → to"], "no who column without authors");
  assert.equal(plain.rows[0].cells.length, 3);
  const withWho = logTable([{ ts, label: "Rent", old: "950", next: "1000", by: "User A" }, { ts, label: "Energy", old: "", next: "120" }], L);
  assert.equal(withWho.columns[1].label, "Who");
  assert.deepEqual(withWho.rows.map((r) => r.cells[1]), ["User A", "—"]);
  assert.equal(withWho.rows[1].cells[3], "— → 120");
});

test("a report with authors in the log still renders", async () => {
  const data = sample();
  data.log[0].by = "User A";
  const pdf = await renderReportPdf(data, "2026-11", { lang: "en", timeZone: "UTC" });
  assert.ok(pdf.length > 1000);
});
