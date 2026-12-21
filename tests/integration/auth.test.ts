import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { User } from '../../src/modules/auth/auth.schemas.js';
import { createUser } from '../../src/modules/auth/auth.service.js';
import { createTestApp, type TestApp } from '../helpers/test-app.js';

const password = 'correct-horse';
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
  await createUser(t.db, { role: 'admin', name: 'Admin', email: 'admin@x.test', password });
  await createUser(t.db, { role: 'customer', name: 'Cust', email: 'cust@x.test', password });
});
afterAll(() => t?.close());

const post = (url: string, payload: object, token?: string) =>
  t.app.inject({
    method: 'POST',
    url,
    payload,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
const me = (token: string) =>
  t.app.inject({ url: '/api/auth/me', headers: { authorization: `Bearer ${token}` } });
const login = async (email: string) =>
  (await post('/api/auth/login', { email, password })).json<{ token: string; user: User }>();

describe('register', () => {
  it('creates a customer, whatever role is requested', async () => {
    const response = await post('/api/auth/register', {
      name: 'Asha',
      email: ' Asha@X.test ',
      password,
      role: 'admin',
    });
    expect(response.statusCode).toBe(201);
    const { token, user } = response.json<{ token: string; user: User }>();
    expect(user).toMatchObject({ role: 'customer', email: 'asha@x.test' });
    expect(response.body).not.toContain('password');
    expect((await me(token)).json()).toEqual(user);
  });

  it('lets only one of several parallel signups take an email', async () => {
    const body = { name: 'Dup', email: 'dup@x.test', password };
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => post('/api/auth/register', body)),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it('names the invalid fields', async () => {
    const response = await post('/api/auth/register', { name: 'A', email: 'bad', password: 'x' });
    expect(response.statusCode).toBe(400);
    const { error } = response.json<{ error: { code: string; details: { path: string }[] } }>();
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details.map((d) => d.path)).toEqual(['body/email', 'body/password']);
  });
});

describe('login', () => {
  it('gives the same error for a wrong password and an unknown email', async () => {
    const wrong = await post('/api/auth/login', { email: 'cust@x.test', password: 'nope' });
    const unknown = await post('/api/auth/login', { email: 'ghost@x.test', password: 'nope' });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({ error: { code: 'INVALID_CREDENTIALS' } });
    expect(unknown.json()).toEqual(wrong.json());
  });
});

describe('tokens', () => {
  it('rejects missing, tampered, unsigned and expired tokens', async () => {
    const { token, user } = await login('cust@x.test');
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const claims = { sub: user.id, role: 'admin' };
    const [header, , signature] = token.split('.');
    const now = Math.floor(Date.now() / 1000);
    const bad = [
      '',
      `${header}.${encode(claims)}.${signature}`,
      `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`,
      t.app.jwt.sign({ sub: user.id, role: 'customer', iat: now - 7200 } as never),
    ];
    for (const value of bad) {
      const response = await me(value);
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
    }
  });
});

describe('roles', () => {
  const rider = { role: 'rider', name: 'Ravi', email: 'ravi@x.test', password };

  it('blocks non-admins from creating users', async () => {
    const { token } = await login('cust@x.test');
    const response = await post('/api/users', rider, token);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
  });

  it('lets an admin create a rider who can log in', async () => {
    const { token } = await login('admin@x.test');
    expect((await post('/api/users', rider, token)).statusCode).toBe(201);
    expect((await login('ravi@x.test')).user.role).toBe('rider');
  });
});
