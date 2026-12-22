import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).default(20),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  JWT_SECRET: z.string().min(32),
  JWT_TTL_SECONDS: z.coerce.number().int().positive().default(86_400),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16),
  WEBHOOK_TOLERANCE_SECONDS: z.coerce.number().int().positive().default(300),
  // Enables POST /api/eval/actors, which creates accounts without authentication.
  EVAL_HOOKS_ENABLED: z.stringbool().default(false),
});

export type Env = z.infer<typeof envSchema>;

/** Validates configuration once at boot so a bad deployment fails immediately. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
