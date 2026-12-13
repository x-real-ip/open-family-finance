// Tests for the settings history (settings.js) against a real Postgres
// (PGlite, in-process). Run with `npm test` in backend/.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { pool } from "./db.js";
import { initSettings, loadSettings, saveOverrides, saveReminders, recordHistory, settingsHistory, overrideChanges, HISTORY_SIZE } from "./settings.js";

const pg = new PGlite();
before(async () => {
  pool.query = async (sql, params) => { const r = await pg.query(sql, params); return { rows: r.rows, rowCount: r.rows.length || r.affectedRows || 0 }; };
  await initSettings();
});

test("a secret appears in the history only as set or cleared", () => {
  assert.deepEqual(overrideChanges({ SMTP_PASS: "old" }, { SMTP_PASS: "new" }), [{ name: "SMTP_PASS", from: "•••", to: "•••" }]);
  assert.deepEqual(overrideChanges({ SMTP_PASS: "old" }, {}), [{ name: "SMTP_PASS", from: "•••", to: "" }]);
  assert.deepEqual(overrideChanges({ SMTP_HOST: "a" }, { SMTP_HOST: "b" }), [{ name: "SMTP_HOST", from: "a", to: "b" }]);
  assert.deepEqual(overrideChanges({ SMTP_HOST: "a" }, { SMTP_HOST: "a" }), []);
});

test("each save is recorded with who made it and what changed, newest first", async () => {
  const first = await saveOverrides({ SMTP_HOST: "mail.example.com", SMTP_PASS: "pw" });
  await recordHistory("User A", first, new Date("2026-12-01T10:00:00Z"));
  const second = [...(await saveOverrides({ SMTP_HOST: "" })), ...(await saveReminders({ enabled: true, daysBefore: 5 }))];
  await recordHistory("User B", second, new Date("2026-12-02T10:00:00Z"));
  await recordHistory("User B", await saveOverrides({}), new Date()); // nothing changed: nothing recorded

  await loadSettings(); // as another replica would see it
  const h = settingsHistory();
  assert.equal(h.length, 2);
  assert.deepEqual(h[0], { ts: "2026-12-02T10:00:00.000Z", by: "User B", changes: [
    { name: "SMTP_HOST", from: "mail.example.com", to: "" },
    { name: "reminders.enabled", from: "false", to: "true" },
    { name: "reminders.daysBefore", from: "3", to: "5" },
  ] });
  assert.equal(h[1].by, "User A");
  assert.ok(!JSON.stringify(h).includes("pw"), "no secret in the history");
});

test("the history keeps the last saves only", async () => {
  for (let i = 0; i < HISTORY_SIZE + 5; i++) await recordHistory("User A", [{ name: "APP_TITLE", from: String(i), to: String(i + 1) }]);
  assert.equal(settingsHistory().length, HISTORY_SIZE);
  assert.equal(settingsHistory()[0].changes[0].to, String(HISTORY_SIZE + 5));
});
