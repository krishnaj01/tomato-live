import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Order, OrderDetail } from '../../src/modules/orders/order.schemas.js';
import { createActors, orderBody, request } from '../helpers/fixtures.js';
import { createTestApp, type TestApp } from '../helpers/test-app.js';

let t: TestApp;
let actors: Awaited<ReturnType<typeof createActors>>;
let api: ReturnType<typeof request>;
beforeAll(async () => {
  t = await createTestApp();
  actors = await createActors(t);
  api = request(t);
});
afterAll(() => t?.close());

describe('POST /api/orders', () => {
  it('creates an order with a server-computed total', async () => {
    const response = await api.placeOrder(actors.customer, actors.restaurant.id);
    expect(response.statusCode).toBe(201);
    expect(response.json<Order>()).toMatchObject({
      status: 'PLACED',
      payment_status: 'PENDING',
      total: 339.5,
      customer_id: actors.customer.id,
      rider_id: null,
    });
  });

  it('returns the original order when retried with the same key and body', async () => {
    const key = randomUUID();
    const first = await api.placeOrder(actors.customer, actors.restaurant.id, key);
    const retry = await api.placeOrder(actors.customer, actors.restaurant.id, key);
    expect(retry.statusCode).toBe(200);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.json<Order>().id).toBe(first.json<Order>().id);
  });

  it('creates exactly one order when the same request races', async () => {
    const key = randomUUID();
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => api.placeOrder(actors.customer, actors.restaurant.id, key)),
    );
    expect(new Set(responses.map((r) => r.json<Order>().id)).size).toBe(1);
    expect(responses.filter((r) => r.statusCode === 201)).toHaveLength(1);
    const { rows } = await t.db.query(
      'SELECT count(*)::int AS n FROM orders WHERE idempotency_key = $1',
      [key],
    );
    expect(rows[0]).toEqual({ n: 1 });
  });

  it('rejects a reused key with a different body', async () => {
    const key = randomUUID();
    await api.placeOrder(actors.customer, actors.restaurant.id, key);
    const response = await api.post(
      '/api/orders',
      actors.customer,
      { ...orderBody(actors.restaurant.id), items: [{ name: 'Tea', quantity: 1, unit_price: 20 }] },
      { 'idempotency-key': key },
    );
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'IDEMPOTENCY_KEY_REUSED' } });
  });

  it('scopes keys to the customer', async () => {
    const key = randomUUID();
    const mine = await api.placeOrder(actors.customer, actors.restaurant.id, key);
    const theirs = await api.placeOrder(actors.otherCustomer, actors.restaurant.id, key);
    expect(theirs.statusCode).toBe(201);
    expect(theirs.json<Order>().id).not.toBe(mine.json<Order>().id);
  });

  it('requires the Idempotency-Key header', async () => {
    const response = await api.post(
      '/api/orders',
      actors.customer,
      orderBody(actors.restaurant.id),
    );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR', details: [{ path: 'headers/idempotency-key' }] },
    });
  });

  it('validates the body', async () => {
    const response = await api.post(
      '/api/orders',
      actors.customer,
      { restaurant_id: 'nope', items: [{ name: 'Tea', quantity: 0, unit_price: 1.234 }] },
      { 'idempotency-key': randomUUID() },
    );
    expect(response.statusCode).toBe(400);
    const paths = response
      .json<{ error: { details: { path: string }[] } }>()
      .error.details.map((d) => d.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        'body/restaurant_id',
        'body/items/0/quantity',
        'body/items/0/unit_price',
        'body/delivery',
      ]),
    );
  });

  it('rejects an unknown restaurant', async () => {
    const response = await api.placeOrder(actors.customer, randomUUID());
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ error: { code: 'RESTAURANT_NOT_FOUND' } });
  });

  it('only lets customers place orders', async () => {
    const response = await api.placeOrder(actors.restaurant, actors.restaurant.id);
    expect(response.statusCode).toBe(403);
  });
});

describe('GET /api/orders/:id', () => {
  let order: Order;
  beforeAll(async () => {
    order = (await api.placeOrder(actors.customer, actors.restaurant.id)).json<Order>();
  });

  it('shows the order and its history to the parties', async () => {
    for (const actor of [actors.customer, actors.restaurant, actors.admin]) {
      const response = await api.get(`/api/orders/${order.id}`, actor);
      expect(response.statusCode).toBe(200);
      expect(response.json<OrderDetail>()).toMatchObject({
        id: order.id,
        status: 'PLACED',
        total: 339.5,
        history: [{ status: 'PLACED', actor_role: 'customer' }],
      });
    }
  });

  it('hides the order from everyone else', async () => {
    for (const actor of [actors.otherCustomer, actors.otherRestaurant, actors.rider]) {
      const response = await api.get(`/api/orders/${order.id}`, actor);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: { code: 'ORDER_NOT_FOUND' } });
    }
    expect((await api.get(`/api/orders/${order.id}`)).statusCode).toBe(401);
  });
});
