import pg from 'pg';

export type Database = pg.Pool;
export type Queryable = Pick<pg.PoolClient, 'query'>;

export function createDatabase(config: pg.PoolConfig): Database {
  return new pg.Pool({ connectionTimeoutMillis: 10_000, ...config });
}

/** Runs `work` in one transaction: commits on success, rolls back on any error. */
export async function withTransaction<T>(
  db: Database,
  work: (tx: Queryable) => Promise<T>,
): Promise<T> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      // Discard the connection: its transaction state is unknown.
      broken = rollbackError as Error;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}
