import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeStates, changedBeyondView } from "./merge.js";

const base = {
  selectedMonth: "2027-01",
  months: { "2027-01": { a: 1 }, "2027-02": { a: 2 } },
  transferChecks: { "2027-01": { x: 10 } },
  log: [{ id: "l1", ts: 1 }],
  jointAccountName: "Joint",
};
const withChange = (patch) => ({ ...structuredClone(base), ...patch });

test("only the other device changed which month is selected: mine stands, no conflict", () => {
  const mine = withChange({ transferChecks: { "2027-01": { x: 10, y: 5 } } });
  const theirs = withChange({ selectedMonth: "2026-12" });
  const m = mergeStates(base, mine, theirs);
  assert.equal(m.selectedMonth, "2027-01");
  assert.deepEqual(m.transferChecks, mine.transferChecks);
});

test("changes to different months are combined", () => {
  const mine = withChange({ transferChecks: { "2027-01": { x: 10, y: 5 } } });
  const theirs = withChange({ months: { ...base.months, "2027-02": { a: 3 }, "2027-03": { a: 2 } } });
  const m = mergeStates(base, mine, theirs);
  assert.deepEqual(m.transferChecks["2027-01"], { x: 10, y: 5 });
  assert.deepEqual(m.months["2027-02"], { a: 3 });
  assert.deepEqual(m.months["2027-03"], { a: 2 }, "a month the other added (by browsing to it) is kept");
});

test("two people ticking different transfers in the same month: both kept", () => {
  const mine = withChange({ transferChecks: { "2027-01": { x: 10, y: 5 } } });
  const theirs = withChange({ transferChecks: { "2027-01": { z: 7 }, "2027-02": { q: 1 } } }); // also unticked x
  assert.deepEqual(mergeStates(base, mine, theirs).transferChecks, { "2027-01": { y: 5, z: 7 }, "2027-02": { q: 1 } });
  const other = withChange({ transferChecks: { "2027-01": { x: 11 } } });
  assert.equal(mergeStates(base, withChange({ transferChecks: { "2027-01": { x: 12 } } }), other), null, "same tick, different amount");
});

test("a month deleted on one side stays deleted", () => {
  const months = { ...base.months }; delete months["2027-02"];
  const m = mergeStates(base, withChange({ months }), withChange({ jointAccountName: "Other" }));
  assert.ok(!("2027-02" in m.months));
  assert.equal(m.jointAccountName, "Other");
});

test("both changed the same month differently: a real conflict", () => {
  const mine = withChange({ months: { ...base.months, "2027-01": { a: 5 } } });
  const theirs = withChange({ months: { ...base.months, "2027-01": { a: 6 } } });
  assert.equal(mergeStates(base, mine, theirs), null);
  assert.equal(mergeStates(base, withChange({ jointAccountName: "A" }), withChange({ jointAccountName: "B" })), null);
});

test("both made the same change: no conflict", () => {
  const x = { months: { ...base.months, "2027-01": { a: 5 } } };
  assert.deepEqual(mergeStates(base, withChange(x), withChange(x)).months["2027-01"], { a: 5 });
});

test("the log keeps both sides' entries, newest first, with the server's copy", () => {
  const mine = withChange({ log: [{ id: "m", ts: 3 }, ...base.log] });
  const theirs = withChange({ log: [{ id: "t", ts: 2, by: "User B" }, { id: "l1", ts: 1, by: "User A" }] });
  assert.deepEqual(mergeStates(base, mine, theirs).log, [{ id: "m", ts: 3 }, { id: "t", ts: 2, by: "User B" }, { id: "l1", ts: 1, by: "User A" }]);
});

test("browsing to another month alone is no change worth saving", () => {
  assert.equal(changedBeyondView(base, withChange({ selectedMonth: "2026-05" })), false);
  assert.equal(changedBeyondView(base, withChange({ jointAccountName: "X" })), true);
  assert.equal(changedBeyondView(null, base), true);
});
