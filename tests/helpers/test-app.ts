import { randomBytes } from 'node:crypto';
import { type AppDeps, buildApp } from '../../src/app.js';
import { migrate } from '../../src/db/migrate.js';
import { createDatabase } from '../../src/db/postgres.js';
import { createRedis } from '../../src/db/redis.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set to run integration tests`);
  return value;
}

export const TEST_WEBHOOK_SECRET = 'whsec_test_secret_value';

/** Builds the app on a throwaway Postgres schema, so tests never touch real data. */
export async function createTestApp(overrides: Partial<AppDeps['env']> = {}) {
  // Poolers such as Neon's reject the search_path startup option: connect directly.
  const url = new URL(required('DATABASE_URL'));
  url.hostname = url.hostname.replace('-pooler.', '.');
  const schema = `test_${randomBytes(6).toString('hex')}`;

  const db = createDatabase({
    connectionString: url.toString(),
    options: `-c search_path=${schema}`,
    max: 5,
  });
  const redis = createRedis(required('REDIS_URL'));
  const env: AppDeps['env'] = {
    LOG_LEVEL: 'silent',
    JWT_SECRET: 'test-secret-that-is-at-least-32-chars',
    JWT_TTL_SECONDS: 3600,
    PAYMENT_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    WEBHOOK_TOLERANCE_SECONDS: 300,
    EVAL_HOOKS_ENABLED: true,
    ...overrides,
  };

  await db.query(`CREATE SCHEMA ${schema}`);
  await migrate(db);
  const app = await buildApp({ env, db, redis });

  return {
    app,
    db,
    async close() {
      await app.close();
      redis.disconnect();
      await db.query(`DROP SCHEMA ${schema} CASCADE`);
      await db.end();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
