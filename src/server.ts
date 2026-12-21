import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDatabase } from './db/postgres.js';
import { createRedis } from './db/redis.js';

const env = loadEnv();
const db = createDatabase({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX });
const redis = createRedis(env.REDIS_URL);
const app = await buildApp({ env, db, redis });

// Without these listeners a dropped idle connection would crash the process.
db.on('error', (error) => app.log.error({ err: error }, 'postgres connection error'));
redis.on('error', (error) => app.log.error({ err: error }, 'redis connection error'));

// Stop taking requests first, then close what those requests depend on.
app.addHook('onClose', async () => {
  redis.disconnect();
  await db.end();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    app.close().then(
      () => process.exit(0),
      (error: unknown) => {
        app.log.error(error, 'shutdown failed');
        process.exit(1);
      },
    );
  });
}

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (error) {
  app.log.error(error, 'failed to start');
  process.exit(1);
}
