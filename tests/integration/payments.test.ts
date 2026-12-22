import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Order, OrderDetail } from '../../src/modules/orders/order.schemas.js';
import { signWebhook } from '../../src/modules/payments/signature.js';
import { createActors, paymentEvent, request } from '../helpers/fixtures.js';
import { createTestApp, TEST_WEBHOOK_SECRET, type TestApp } from '../helpers/test-app.js';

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
const statusOf = async (id: string) =>
  (await api.get(`/api/orders/${id}`, actors.admin)).json<OrderDetail>();
const now = () => Math.floor(Date.now() / 1000);
const raw = (body: string, header: string) =>
  t.app.inject({
    method: 'POST',
    url: '/api/payments/webhook',
    payload: body,
    headers: { 'content-type': 'application/json', 'x-signature': header },
  });

describe('payment webhook', () => {
  it('marks the order paid and accepts it', async () => {
    const order = await place();
    const response = await api.webhook(paymentEvent(order.id, order.total));
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true, outcome: 'accepted' });
    expect(await statusOf(order.id)).toMatchObject({ status: 'ACCEPTED', payment_status: 'PAID' });
  });

  describe('rejects forgeries without touching the order', () => {
    it.each([
      ['a wrong secret', { secret: 'whsec_attacker' }],
      ['an expired timestamp', { timestamp: now() - 600 }],
      ['a future timestamp', { timestamp: now() + 600 }],
    ])('signed with %s', async (_name, options) => {
      const order = await place();
      const response = await api.webhook(paymentEvent(order.id, order.total), options);
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ error: { code: 'INVALID_SIGNATURE' } });
      expect((await statusOf(order.id)).payment_status).toBe('PENDING');
    });

    it('with a body changed after signing', async () => {
      const order = await place();
      const signed = JSON.stringify(paymentEvent(order.id, 1));
      const tampered = signed.replace('"amount":1', `"amount":${order.total}`);
      const response = await raw(tampered, signWebhook(TEST_WEBHOOK_SECRET, signed, now()));
      expect(response.statusCode).toBe(401);
    });

    it('with the signature missing', async () => {
      const order = await place();
      const response = await t.app.inject({
        method: 'POST',
        url: '/api/payments/webhook',
        payload: paymentEvent(order.id, order.total),
      });
      expect(response.statusCode).toBe(401);
    });
  });

  it('rejects the exact same signed request sent twice', async () => {
    const order = await place();
    const body = JSON.stringify(paymentEvent(order.id, order.total));
    const header = signWebhook(TEST_WEBHOOK_SECRET, body, now());
    expect((await raw(body, header)).statusCode).toBe(200);
    const replay = await raw(body, header);
    expect(replay.statusCode).toBe(409);
    expect(replay.json()).toMatchObject({ error: { code: 'WEBHOOK_REPLAYED' } });
  });

  it('acknowledges a provider retry of the same event without applying it twice', async () => {
    const order = await place();
    const event = paymentEvent(order.id, order.total);
    await api.webhook(event, { timestamp: now() - 5 });
    const retry = await api.webhook(event);
    expect(retry.json()).toEqual({ received: true, outcome: 'duplicate' });
    const accepted = (await statusOf(order.id)).history.filter((h) => h.status === 'ACCEPTED');
    expect(accepted).toHaveLength(1);
  });

  it('applies a racing burst of retries exactly once', async () => {
    const order = await place();
    const event = paymentEvent(order.id, order.total);
    const responses = await Promise.all(
      [0, 1, 2, 3, 4].map((i) => api.webhook(event, { timestamp: now() - i })),
    );
    const outcomes = responses.map((r) => r.json<{ outcome: string }>().outcome).sort();
    expect(outcomes).toEqual(['accepted', 'duplicate', 'duplicate', 'duplicate', 'duplicate']);
  });

  it('rejects a wrong amount and still accepts the corrected event', async () => {
    const order = await place();
    const wrong = await api.webhook(paymentEvent(order.id, order.total + 1, 'evt_fix_me'));
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json()).toMatchObject({ error: { code: 'AMOUNT_MISMATCH' } });
    expect((await statusOf(order.id)).status).toBe('PLACED');

    // Fresh event id: the rejected one was rolled back and never recorded.
    const right = await api.webhook(paymentEvent(order.id, order.total, 'evt_fix_me'));
    expect(right.json()).toEqual({ received: true, outcome: 'accepted' });
  });

  it('rejects an event for an unknown order', async () => {
    const response = await api.webhook(paymentEvent('00000000-0000-4000-8000-000000000000', 10));
    expect(response.statusCode).toBe(422);
  });

  it('records other event types without acting on them', async () => {
    const order = await place();
    const response = await api.webhook({
      ...paymentEvent(order.id, order.total),
      type: 'payment.failed',
    });
    expect(response.json()).toEqual({ received: true, outcome: 'ignored' });
    expect((await statusOf(order.id)).status).toBe('PLACED');
  });

  it('marks a cancelled order paid without reviving it', async () => {
    const order = await place();
    await api.setStatus(order.id, actors.customer, 'CANCELLED');
    const response = await api.webhook(paymentEvent(order.id, order.total));
    expect(response.json()).toEqual({ received: true, outcome: 'paid' });
    expect(await statusOf(order.id)).toMatchObject({ status: 'CANCELLED', payment_status: 'PAID' });
  });
});
