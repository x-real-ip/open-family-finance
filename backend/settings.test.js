// Tests for settings.js. Run with `npm test` in backend/. No database needed.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { setting, settingBool, applyChanges, cleanReminders, describeSettings, parseRecipients, setOverridesForTest, timeZone } from "./settings.js";

afterEach(() => {
  setOverridesForTest({});
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PASS;
});

test("the app's value goes before the env var, which goes before the default", () => {
  assert.equal(setting("SMTP_PORT"), "587");
  process.env.SMTP_HOST = "env.example.com";
  assert.equal(setting("SMTP_HOST"), "env.example.com");
  setOverridesForTest({ SMTP_HOST: "app.example.com" });
  assert.equal(setting("SMTP_HOST"), "app.example.com");
  setOverridesForTest({ SMTP_HOST: "" });
  assert.equal(setting("SMTP_HOST"), "env.example.com", "an empty override does not count");
});

test("unknown names are refused, for reading and for saving", () => {
  assert.throws(() => setting("DATABASE_URL"), /unknown setting/);
  assert.throws(() => applyChanges({}, { SESSION_SECRET: "x" }), /cannot be set in the app/);
  assert.throws(() => applyChanges({}, { AUTH_MODE: "none" }), /cannot be set in the app/);
});

test("values are checked by type", () => {
  assert.deepEqual(applyChanges({}, { SMTP_PORT: " 465 ", SMTP_SECURE: "TRUE", LANGUAGE: "EN" }), { SMTP_PORT: "465", SMTP_SECURE: "true", LANGUAGE: "en" });
  assert.throws(() => applyChanges({}, { SMTP_PORT: "70000" }), /SMTP_PORT/);
  assert.throws(() => applyChanges({}, { SMTP_SECURE: "maybe" }), /SMTP_SECURE/);
  assert.throws(() => applyChanges({}, { LANGUAGE: "fr" }), /LANGUAGE/);
  assert.throws(() => applyChanges({}, { TZ: "Mars/Olympus" }), /TZ/);
  assert.throws(() => applyChanges({}, { PAPERLESS_URL: "paperless.local" }), /http/);
});

test("an empty value removes an override; a secret left out keeps it", () => {
  const current = { SMTP_HOST: "a.example.com", SMTP_PASS: "pw" };
  assert.deepEqual(applyChanges(current, { SMTP_HOST: "", SMTP_PASS: undefined }), { SMTP_PASS: "pw" });
  assert.deepEqual(applyChanges(current, { SMTP_PASS: null }), { SMTP_HOST: "a.example.com" });
});

test("the settings page never gets a secret's value", () => {
  process.env.SMTP_PASS = "from-env";
  setOverridesForTest({ PAPERLESS_API_TOKEN: "from-app" });
  const list = describeSettings();
  const pass = list.find((s) => s.name === "SMTP_PASS");
  const token = list.find((s) => s.name === "PAPERLESS_API_TOKEN");
  assert.deepEqual(pass, { name: "SMTP_PASS", group: "smtp", type: "secret", source: "env", set: true, envSet: true });
  assert.deepEqual(token, { name: "PAPERLESS_API_TOKEN", group: "paperless", type: "secret", source: "app", set: true, envSet: false });
  assert.ok(!JSON.stringify(list).includes("from-"), "no secret anywhere in the list");
});

test("booleans, time zone and reminder settings are read safely", () => {
  setOverridesForTest({ PAPERLESS_ENABLED: "true" });
  assert.equal(settingBool("PAPERLESS_ENABLED"), true);
  assert.equal(settingBool("SMTP_SECURE"), false);
  setOverridesForTest({ TZ: "UTC" });
  assert.equal(timeZone(), "UTC");
  setOverridesForTest({ TZ: "Not/AZone" });
  assert.equal(timeZone(), "Europe/Amsterdam", "an invalid zone falls back to the default");
  assert.deepEqual(cleanReminders({ enabled: 1, daysBefore: "40", recipients: " a@example.com ", overdue: false }), { enabled: true, daysBefore: 14, recipients: "a@example.com", overdue: false, defaultDay: null });
  assert.deepEqual(cleanReminders({}), { enabled: false, daysBefore: 3, recipients: "", overdue: true, defaultDay: null }, "overdue reminders are on unless turned off");
  for (const [given, kept] of [["25", 25], [31, 31], ["", null], [null, null], [0, null], [32, null], ["2.5", null]]) {
    assert.equal(cleanReminders({ defaultDay: given }).defaultDay, kept, `defaultDay ${JSON.stringify(given)}`);
  }
  assert.deepEqual(parseRecipients("a@example.com; not-an-address, b@example.org"), ["a@example.com", "b@example.org"]);
});
