import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../src/db/migrate.js';
import { withTransaction } from '../../src/db/postgres.js';
import { createTestApp, type TestApp } from '../helpers/test-app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

describe('health', () => {
  it('reports liveness', async () => {
    const response = await t.app.inject({ url: '/health' });
    expect(response.json()).toEqual({ status: 'ok' });
  });

  it('reports readiness of Postgres and Redis', async () => {
    const response = await t.app.inject({ url: '/ready' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', postgres: 'up', redis: 'up' });
  });
});

describe('database', () => {
  it('applies each migration only once', async () => {
    expect(await migrate(t.db)).toEqual([]);
  });

  it('rolls back a failed transaction', async () => {
    await t.db.query('CREATE TABLE scratch (id int)');
    const failing = withTransaction(t.db, async (tx) => {
      await tx.query('INSERT INTO scratch VALUES (1)');
      throw new Error('boom');
    });
    await expect(failing).rejects.toThrow('boom');
    expect((await t.db.query('SELECT * FROM scratch')).rowCount).toBe(0);
  });
});

describe('errors and docs', () => {
  it('uses the standard format for unknown routes', async () => {
    const response = await t.app.inject({ url: '/nope' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('uses the standard format for malformed JSON', async () => {
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{oops',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'BAD_REQUEST' } });
  });

  it('serves OpenAPI docs', async () => {
    expect((await t.app.inject({ url: '/docs/' })).statusCode).toBe(200);
    const spec = (await t.app.inject({ url: '/docs/json' })).json<{ paths: object }>();
    expect(Object.keys(spec.paths)).toContain('/api/auth/login');
  });
});
