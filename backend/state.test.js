// Tests for state.js against a real Postgres (PGlite, in-process). Run with
// `npm test` in backend/.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { initDb } from "./db.js";
import { readState, writeState, expectedRevision, ConflictError } from "./state.js";

const pg = new PGlite();
const db = { query: (sql, params) => pg.query(sql, params) };

before(async () => {
  // An install from before revisions: the column is added to it.
  await db.query("CREATE TABLE app_state (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  await db.query(`INSERT INTO app_state (key, value) VALUES ('old', '{"a":1}')`);
  await initDb(db);
  await initDb(db); // runs at every start
});

test("an existing install starts at revision 0", async () => {
  assert.deepEqual(await readState("old", db), { value: { a: 1 }, revision: 0 });
  assert.equal(await readState("missing", db), null);
});

test("each save adds one to the revision", async () => {
  assert.equal(await writeState("k1", { n: 1 }, null, db), 1);
  assert.equal(await writeState("k1", { n: 2 }, 1, db), 2);
  assert.equal(await writeState("k1", { n: 3 }, null, db), 3, "without a revision a save always goes through");
  assert.deepEqual(await readState("k1", db), { value: { n: 3 }, revision: 3 });
});

test("a save based on an older revision is refused and changes nothing", async () => {
  await writeState("k2", { who: "first" }, 0, db);
  await writeState("k2", { who: "second" }, 1, db);
  await assert.rejects(writeState("k2", { who: "stale" }, 1, db), (e) => e instanceof ConflictError && e.revision === 2);
  assert.deepEqual(await readState("k2", db), { value: { who: "second" }, revision: 2 });
});

test("two first saves of a new key: one wins, the other gets a conflict", async () => {
  assert.equal(await writeState("k3", { who: "a" }, 0, db), 1);
  await assert.rejects(writeState("k3", { who: "b" }, 0, db), ConflictError);
  assert.deepEqual((await readState("k3", db)).value, { who: "a" });
});

test("If-Match is read leniently", () => {
  assert.equal(expectedRevision(undefined), null);
  assert.equal(expectedRevision('"7"'), 7);
  assert.equal(expectedRevision('W/"7"'), 7);
  assert.equal(expectedRevision("0"), 0);
  assert.equal(expectedRevision("*"), null);
  assert.equal(expectedRevision("-1"), null);
});
