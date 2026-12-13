// Tests for changelog.js. Run with `npm test` in backend/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { authorName, stampLog } from "./changelog.js";

test("authorName prefers the full name", () => {
  assert.equal(authorName({ username: "user-a", name: "User A" }), "User A");
  assert.equal(authorName({ username: "user-a" }), "user-a");
  assert.equal(authorName(null), null);
});

test("a new entry gets the signed-in user", () => {
  const out = stampLog({ log: [{ id: "a", label: "Huur" }] }, { log: [] }, "User A");
  assert.deepEqual(out.log, [{ id: "a", label: "Huur", by: "User A" }]);
});

test("a stored entry keeps its author, whatever the browser sends", () => {
  const prev = { log: [{ id: "a", by: "User B" }, { id: "b" }] };
  const next = { log: [{ id: "c" }, { id: "a", by: "User A" }, { id: "b", by: "User A" }] };
  const out = stampLog(next, prev, "User A");
  assert.deepEqual(out.log, [{ id: "c", by: "User A" }, { id: "a", by: "User B" }, { id: "b" }]);
});

test("without a personal sign-in a claimed author is dropped", () => {
  const out = stampLog({ log: [{ id: "a", by: "Someone" }] }, null, null);
  assert.deepEqual(out.log, [{ id: "a" }]);
});

test("values without a log are left alone", () => {
  const v = { months: {} };
  assert.equal(stampLog(v, null, "User A"), v);
  assert.equal(stampLog(null, null, "User A"), null);
  const arr = [1, 2];
  assert.equal(stampLog(arr, null, "User A"), arr);
});
