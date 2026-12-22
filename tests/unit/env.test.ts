import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/tomato',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
  PAYMENT_WEBHOOK_SECRET: 'whsec_test_secret_value',
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    expect(loadEnv(valid)).toMatchObject({ NODE_ENV: 'development', PORT: 3000 });
  });

  it('coerces the port to a number', () => {
    expect(loadEnv({ ...valid, PORT: '8080' }).PORT).toBe(8080);
  });

  it('keeps eval hooks off unless enabled', () => {
    expect(loadEnv(valid).EVAL_HOOKS_ENABLED).toBe(false);
    expect(loadEnv({ ...valid, EVAL_HOOKS_ENABLED: 'true' }).EVAL_HOOKS_ENABLED).toBe(true);
  });

  it.each([
    ['PORT', 'abc'],
    ['DATABASE_URL', 'https://example.com'],
    ['REDIS_URL', 'https://example.upstash.io'],
    ['JWT_SECRET', 'too-short'],
    ['EVAL_HOOKS_ENABLED', 'maybe'],
  ])('rejects an invalid %s', (name, value) => {
    expect(() => loadEnv({ ...valid, [name]: value })).toThrow(new RegExp(name));
  });
});
