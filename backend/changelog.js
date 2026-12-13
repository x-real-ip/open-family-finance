/**
 * Who made each change in the log ("Logboek").
 *
 * The frontend appends log entries to the saved state; the server decides who
 * made them. On every save, an entry the server has not seen before gets the
 * signed-in user as its author ("by"); an entry it already has keeps the
 * author it was stored with. So a browser cannot put a name on a change, nor
 * rewrite the name on an earlier one. Without a personal sign-in (AUTH_MODE
 * none or token) new entries get no author.
 */

/** The name to show for a user: their full name, else their username. */
export function authorName(user) {
  return user?.name || user?.username || null;
}

/**
 * Returns `next` with the authors in its log settled against `prev` (the
 * stored state). Values without a log array are returned unchanged.
 */
export function stampLog(next, prev, author) {
  if (!next || typeof next !== "object" || !Array.isArray(next.log)) return next;
  const stored = new Map();
  for (const e of Array.isArray(prev?.log) ? prev.log : []) {
    if (e && typeof e === "object" && e.id != null) stored.set(e.id, e.by);
  }
  const log = next.log.map((e) => {
    if (!e || typeof e !== "object") return e;
    const { by: _claimed, ...rest } = e;
    const by = stored.has(e.id) ? stored.get(e.id) : author;
    return typeof by === "string" && by ? { ...rest, by } : rest;
  });
  return { ...next, log };
}
