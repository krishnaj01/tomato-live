import { afterAll, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';

const app = buildApp({ LOG_LEVEL: 'silent' });
afterAll(() => app.close());

it('GET /health reports ok', async () => {
  const response = await app.inject({ method: 'GET', url: '/health' });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});
