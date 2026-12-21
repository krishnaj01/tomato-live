import { readdir, readFile } from 'node:fs/promises';
import { type Database, withTransaction } from './postgres.js';

const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url);
const LOCK_ID = 727_001;

/**
 * Applies pending SQL files in name order and returns the ones applied.
 * Everything runs in one transaction under an advisory lock, so parallel
 * deployments cannot collide and a failure leaves the schema unchanged.
 */
export async function migrate(db: Database): Promise<string[]> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith('.sql')).sort();

  return withTransaction(db, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [LOCK_ID]);
    await tx.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);

    const { rows } = await tx.query<{ name: string }>('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((row) => row.name));
    const pending = files.filter((name) => !done.has(name));

    for (const name of pending) {
      await tx.query(await readFile(new URL(name, MIGRATIONS_DIR), 'utf8'));
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    return pending;
  });
}
