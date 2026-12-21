import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { Database } from '../../db/postgres.js';

export function healthRoutes(app: FastifyInstance, deps: { db: Database; redis: Redis }): void {
  // Liveness: the process is up. Does not touch dependencies.
  app.get('/health', { schema: { tags: ['health'] } }, () => ({ status: 'ok' }));

  // Readiness: the process can serve real requests.
  app.get('/ready', { schema: { tags: ['health'] } }, async (request, reply) => {
    const checks = { postgres: deps.db.query('SELECT 1'), redis: deps.redis.ping() };
    const results = await Promise.allSettled(Object.values(checks));

    const report: Record<string, 'up' | 'down'> = {};
    Object.keys(checks).forEach((name, index) => {
      const result = results[index];
      report[name] = result?.status === 'fulfilled' ? 'up' : 'down';
      if (result?.status === 'rejected') {
        request.log.error({ err: result.reason as unknown, dependency: name }, 'not ready');
      }
    });

    const ready = results.every((result) => result.status === 'fulfilled');
    return reply.code(ready ? 200 : 503).send({ status: ready ? 'ok' : 'unavailable', ...report });
  });
}
