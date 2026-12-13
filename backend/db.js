import pg from "pg";

const { Pool } = pg;

// Connection via DATABASE_URL — no credentials in the code.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Create the table if it does not exist yet (idempotent, runs at startup).
// `revision` counts the saves of a key, so a save based on an older version
// can be refused (see state.js). Takes the pool so tests can pass their own.
export async function initDb(db = pool) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS app_state (
      key        TEXT PRIMARY KEY,
      value      JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  await db.query(`ALTER TABLE app_state ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 0`);
}
