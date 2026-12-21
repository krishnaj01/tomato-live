import Fastify, { type FastifyInstance } from 'fastify';
import type { Env } from './config/env.js';
import { healthRoutes } from './modules/health/health.routes.js';

/** Builds the HTTP app without listening, so tests can drive it with `inject`. */
export function buildApp(env: Pick<Env, 'LOG_LEVEL'>): FastifyInstance {
  const app = Fastify({ logger: { level: env.LOG_LEVEL } });

  healthRoutes(app);

  return app;
}
