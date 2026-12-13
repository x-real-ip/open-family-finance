// Tests for encrypting secrets in settings.js, against a real Postgres
// (PGlite, in-process). Run with `npm test` in backend/.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { pool } from "./db.js";
import { initSettings, loadSettings, saveOverrides, setting, describeSettings, setKeyForTest, encryptValue, decryptValue, keyFrom, isEncrypted, encryptStoredSecrets } from "./settings.js";

const pg = new PGlite();
const stored = async () => (await pg.query("SELECT value FROM app_settings WHERE key = 'overrides'")).rows[0]?.value ?? {};
before(async () => {
  pool.query = async (sql, params) => { const r = await pg.query(sql, params); return { rows: r.rows, rowCount: r.rows.length || r.affectedRows || 0 }; };
  setKeyForTest(null);
  await initSettings();
});

test("encrypting and decrypting", () => {
  const k = keyFrom("a key");
  const enc = encryptValue("secret value", k);
  assert.ok(isEncrypted(enc) && !enc.includes("secret value"));
  assert.notEqual(encryptValue("secret value", k), enc, "a fresh IV every time");
  assert.equal(decryptValue(enc, k), "secret value");
  assert.throws(() => decryptValue(enc, keyFrom("another key")));
  assert.throws(() => decryptValue(enc, null), /SETTINGS_KEY/);
  assert.equal(decryptValue("plain", null), "plain");
});

test("without a key secrets are stored as they are; with one they are encrypted, also the old ones", async () => {
  await saveOverrides({ SMTP_PASS: "pw-1", SMTP_HOST: "mail.example.com" });
  assert.equal((await stored()).SMTP_PASS, "pw-1");

  setKeyForTest("the key");
  await encryptStoredSecrets(); // as at startup
  const s = await stored();
  assert.ok(isEncrypted(s.SMTP_PASS));
  assert.equal(s.SMTP_HOST, "mail.example.com", "only secrets are encrypted");
  await loadSettings();
  assert.equal(setting("SMTP_PASS"), "pw-1");

  await saveOverrides({ PAPERLESS_API_TOKEN: "token-1" });
  assert.ok(!JSON.stringify(await stored()).includes("token-1"));
  await loadSettings();
  assert.equal(setting("PAPERLESS_API_TOKEN"), "token-1");
});

test("with a wrong key a secret counts as not set, is kept, and can be replaced", async () => {
  setKeyForTest("a different key");
  await loadSettings();
  assert.equal(setting("SMTP_PASS"), "", "not usable");
  assert.equal(describeSettings().find((x) => x.name === "SMTP_PASS").locked, true);

  await saveOverrides({ SMTP_HOST: "other.example.com" }); // another change keeps it
  setKeyForTest("the key");
  await loadSettings();
  assert.equal(setting("SMTP_PASS"), "pw-1", "back with the right key");

  setKeyForTest("a different key");
  await loadSettings();
  await saveOverrides({ SMTP_PASS: "pw-2" }); // entered again
  await loadSettings();
  assert.equal(setting("SMTP_PASS"), "pw-2");
  assert.equal(describeSettings().find((x) => x.name === "SMTP_PASS").locked, undefined);
});
