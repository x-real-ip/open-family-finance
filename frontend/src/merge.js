/*
 * Merging two saves that started from the same version (see App.jsx).
 *
 * When a save is refused because someone else saved in between, most of the
 * time the two did not touch the same thing: one ticked a transfer in
 * January, the other changed an amount in March. mergeStates combines such
 * saves instead of asking the user to pick one.
 *
 * Parts compared, each as a whole: every top-level field, `months[m]` per
 * month, and each tick `transferChecks[m][transfer]`. A part that only one side changed
 * takes that side's version; a part both changed differently is a real
 * conflict (null). The log is the union of both, by entry id. Which month
 * is selected is per device and never conflicts: it stays "mine".
 */

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const LOG_SIZE = 300;
// Fields compared per month (and how deep) instead of as a whole.
const PER_MONTH = { months: 1, transferChecks: 2 };

// One part: base → mine and base → theirs. `undefined` means absent (deleted).
function pick(base, mine, theirs) {
  if (same(mine, theirs) || same(theirs, base)) return { value: mine };
  if (same(mine, base)) return { value: theirs };
  return null;
}

// `depth` 2: merge one level further down (month → transfer).
function mergeKeyed(base = {}, mine = {}, theirs = {}, depth = 1) {
  const out = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
    if (depth > 1 && mine[k] !== undefined && theirs[k] !== undefined) {
      const inner = mergeKeyed(base[k], mine[k], theirs[k], depth - 1);
      if (!inner) return null;
      out[k] = inner;
      continue;
    }
    const r = pick(base[k], mine[k], theirs[k]);
    if (!r) return null;
    if (r.value !== undefined) out[k] = r.value;
  }
  return out;
}

function mergeLog(mine = [], theirs = []) {
  const byId = new Map();
  // Theirs first: the server stamps who made an entry, so its copy is the better one.
  for (const e of [...theirs, ...mine]) if (e && !byId.has(e.id)) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, LOG_SIZE);
}

/** The two saves combined, or null when both changed the same part. */
export function mergeStates(base, mine, theirs) {
  if (!base || !mine || !theirs) return null;
  const out = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)]);
  for (const k of keys) {
    if (k === "selectedMonth") continue;
    if (k === "log") { out.log = mergeLog(mine.log, theirs.log); continue; }
    if (PER_MONTH[k]) {
      const merged = mergeKeyed(base[k], mine[k], theirs[k], PER_MONTH[k]);
      if (!merged) return null;
      out[k] = merged;
      continue;
    }
    const r = pick(base[k], mine[k], theirs[k]);
    if (!r) return null;
    if (r.value !== undefined) out[k] = r.value;
  }
  out.selectedMonth = mine.selectedMonth ?? theirs.selectedMonth;
  return out;
}

/** Whether `mine` differs from `base` in more than which month is selected. */
export function changedBeyondView(base, mine) {
  if (!base) return true;
  return !same({ ...mine, selectedMonth: null }, { ...base, selectedMonth: null });
}
