import jwt from '@fastify/jwt';
import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type { Env } from './config/env.js';
import type { Database } from './db/postgres.js';
import { registerErrorHandling } from './lib/errors.js';
import { registerOpenApi } from './lib/openapi.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { evalRoutes } from './modules/eval/eval.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { orderRoutes } from './modules/orders/order.routes.js';
import { paymentRoutes } from './modules/payments/payment.routes.js';

export interface AppDeps {
  env: Pick<
    Env,
    | 'LOG_LEVEL'
    | 'JWT_SECRET'
    | 'JWT_TTL_SECONDS'
    | 'PAYMENT_WEBHOOK_SECRET'
    | 'WEBHOOK_TOLERANCE_SECONDS'
    | 'EVAL_HOOKS_ENABLED'
  >;
  db: Database;
  redis: Redis;
}

/** Builds the HTTP app without listening, so tests can drive it with `inject`. */
export async function buildApp({ env, db, redis }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: env.LOG_LEVEL } });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerErrorHandling(app);
  await registerOpenApi(app);
  await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: { algorithm: 'HS256', expiresIn: env.JWT_TTL_SECONDS },
    verify: { algorithms: ['HS256'] },
  });

  healthRoutes(app, { db, redis });
  authRoutes(app, { db });
  orderRoutes(app, { db });
  await paymentRoutes(app, { db, env });
  if (env.EVAL_HOOKS_ENABLED) evalRoutes(app, { db });

  return app;
}
