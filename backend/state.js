/**
 * Reading and saving a state blob, with a revision against lost updates.
 *
 * Every save of a key adds one to its revision. A save that says which
 * revision it was based on (If-Match) only goes through while that is still
 * the stored one; otherwise it is refused as a conflict, with the current
 * revision, so the app can tell the user someone else saved in between
 * instead of silently overwriting their changes. A save without one always
 * goes through (older clients, and the backend's own status keys).
 */
import { pool } from "./db.js";

export class ConflictError extends Error {
  constructor(revision) {
    super("conflict");
    this.revision = revision;
  }
}

const num = (v) => Number(v ?? 0);

/** { value, revision } or null when the key has never been saved. */
export async function readState(key, db = pool) {
  const r = await db.query("SELECT value, revision FROM app_state WHERE key = $1", [key]);
  return r.rows.length ? { value: r.rows[0].value, revision: num(r.rows[0].revision) } : null;
}

/**
 * Saves `value`; returns the new revision. With `expected` (a number), only
 * when the stored revision is still that one (0: the key does not exist
 * yet), else throws ConflictError.
 */
export async function writeState(key, value, expected = null, db = pool) {
  const json = JSON.stringify(value);
  if (expected === null) {
    const r = await db.query(`INSERT INTO app_state (key, value, revision) VALUES ($1, $2::jsonb, 1)
      ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now(), revision = app_state.revision + 1
      RETURNING revision`, [key, json]);
    return num(r.rows[0].revision);
  }
  const updated = await db.query(`UPDATE app_state SET value = $2::jsonb, updated_at = now(), revision = revision + 1
    WHERE key = $1 AND revision = $3 RETURNING revision`, [key, json, expected]);
  if (updated.rows.length) return num(updated.rows[0].revision);
  if (expected === 0) {
    const inserted = await db.query(`INSERT INTO app_state (key, value, revision) VALUES ($1, $2::jsonb, 1)
      ON CONFLICT (key) DO NOTHING RETURNING revision`, [key, json]);
    if (inserted.rows.length) return num(inserted.rows[0].revision);
  }
  throw new ConflictError((await readState(key, db))?.revision ?? 0);
}

/** The revision an If-Match header asks for, or null without (a valid) one. */
export function expectedRevision(header) {
  if (header === undefined) return null;
  const n = Number(String(header).trim().replace(/^W\//, "").replace(/"/g, ""));
  return Number.isInteger(n) && n >= 0 ? n : null;
}
