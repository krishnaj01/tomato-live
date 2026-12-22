import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Order, OrderDetail } from '../../src/modules/orders/order.schemas.js';
import { createActors, paymentEvent, request } from '../helpers/fixtures.js';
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

const place = async () =>
  (await api.placeOrder(actors.customer, actors.restaurant.id)).json<Order>();
const placePaid = async () => {
  const order = await place();
  expect((await api.webhook(paymentEvent(order.id, order.total))).statusCode).toBe(200);
  return order;
};
/** Stands in for dispatch until it exists: assigns the rider directly. */
const assignRider = async (orderId: string) => {
  await t.db.query('UPDATE riders SET active_orders = active_orders + 1 WHERE id = $1', [
    actors.rider.id,
  ]);
  await t.db.query('UPDATE orders SET rider_id = $2 WHERE id = $1', [orderId, actors.rider.id]);
};
const riderLoad = async () =>
  (
    await t.db.query<{ active_orders: number }>('SELECT active_orders FROM riders WHERE id = $1', [
      actors.rider.id,
    ])
  ).rows[0]?.active_orders;
const errorCode = (response: { json: () => unknown }) =>
  (response.json() as { error?: { code: string } }).error?.code;

describe('order lifecycle', () => {
  it('runs the full happy path and records every step', async () => {
    const order = await placePaid();
    expect((await api.setStatus(order.id, actors.restaurant, 'READY')).statusCode).toBe(200);
    await assignRider(order.id);
    expect(await riderLoad()).toBe(1);
    expect((await api.setStatus(order.id, actors.rider, 'PICKED_UP')).statusCode).toBe(200);
    const delivered = await api.setStatus(order.id, actors.rider, 'DELIVERED');
    expect(delivered.json<Order>().status).toBe('DELIVERED');
    expect(await riderLoad()).toBe(0);

    const detail = (await api.get(`/api/orders/${order.id}`, actors.customer)).json<OrderDetail>();
    expect(detail.history.map((h) => `${h.status}:${h.actor_role}`)).toEqual([
      'PLACED:customer',
      'ACCEPTED:system',
      'READY:restaurant',
      'PICKED_UP:rider',
      'DELIVERED:rider',
    ]);
  });

  it('will not accept an unpaid order', async () => {
    const order = await place();
    const response = await api.setStatus(order.id, actors.restaurant, 'ACCEPTED');
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('PAYMENT_REQUIRED');
  });

  it('treats a restaurant accepting a paid order as a no-op', async () => {
    const order = await placePaid();
    const response = await api.setStatus(order.id, actors.restaurant, 'ACCEPTED');
    expect(response.statusCode).toBe(200);
    expect(response.json<Order>().status).toBe('ACCEPTED');
  });

  it.each([
    ['PLACED', 'READY'],
    ['PLACED', 'DELIVERED'],
    ['PLACED', 'PLACED'],
  ])('rejects %s to %s', async (_from, to) => {
    const order = await place();
    const response = await api.setStatus(order.id, actors.admin, to);
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('INVALID_TRANSITION');
  });

  it('rejects any change to a finished order', async () => {
    const order = await place();
    await api.setStatus(order.id, actors.customer, 'CANCELLED', 'Changed my mind');
    for (const status of ['ACCEPTED', 'READY', 'CANCELLED']) {
      expect(errorCode(await api.setStatus(order.id, actors.admin, status))).toBe(
        'INVALID_TRANSITION',
      );
    }
  });

  it('enforces who may make each move', async () => {
    const order = await placePaid();
    expect(errorCode(await api.setStatus(order.id, actors.customer, 'READY'))).toBe('FORBIDDEN');
    expect(errorCode(await api.setStatus(order.id, actors.otherRestaurant, 'READY'))).toBe(
      'ORDER_NOT_FOUND',
    );
  });

  it('needs an assigned rider for pickup', async () => {
    const order = await placePaid();
    await api.setStatus(order.id, actors.restaurant, 'READY');
    expect(errorCode(await api.setStatus(order.id, actors.admin, 'PICKED_UP'))).toBe(
      'RIDER_NOT_ASSIGNED',
    );
  });

  it('applies exactly one of several racing identical changes', async () => {
    const order = await placePaid();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => api.setStatus(order.id, actors.restaurant, 'READY')),
    );
    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409, 409, 409, 409]);
    const { rows } = await t.db.query(
      "SELECT count(*)::int AS n FROM order_events WHERE order_id = $1 AND status = 'READY'",
      [order.id],
    );
    expect(rows[0]).toEqual({ n: 1 });
  });
});

describe('cancellation', () => {
  it('lets the customer cancel before the food is ready, with a reason', async () => {
    const order = await placePaid();
    const response = await api.setStatus(order.id, actors.customer, 'CANCELLED', 'Too slow');
    expect(response.json<Order>()).toMatchObject({
      status: 'CANCELLED',
      cancel_reason: 'Too slow',
    });
  });

  it('stops the customer cancelling once the food is ready', async () => {
    const order = await placePaid();
    await api.setStatus(order.id, actors.restaurant, 'READY');
    expect(errorCode(await api.setStatus(order.id, actors.customer, 'CANCELLED'))).toBe(
      'FORBIDDEN',
    );
  });

  it('frees the rider when an admin cancels after pickup', async () => {
    const order = await placePaid();
    await api.setStatus(order.id, actors.restaurant, 'READY');
    await assignRider(order.id);
    await api.setStatus(order.id, actors.rider, 'PICKED_UP');
    const before = await riderLoad();
    expect((await api.setStatus(order.id, actors.admin, 'CANCELLED')).statusCode).toBe(200);
    expect(await riderLoad()).toBe((before ?? 0) - 1);
  });
});
