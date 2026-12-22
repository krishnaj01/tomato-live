import { randomUUID } from 'node:crypto';
import type { Role } from '../../src/modules/auth/auth.schemas.js';
import { createUser } from '../../src/modules/auth/auth.service.js';
import { signWebhook } from '../../src/modules/payments/signature.js';
import { TEST_WEBHOOK_SECRET, type TestApp } from './test-app.js';

export interface Actor {
  id: string;
  role: Role;
  token: string;
}

const password = 'fixture-password';

/** Creates a user of each kind the order tests need, each with a token. */
export async function createActors(t: TestApp) {
  const make = async (input: Parameters<typeof createUser>[1]): Promise<Actor> => {
    const user = await createUser(t.db, input);
    return {
      id: user.id,
      role: user.role,
      token: t.app.jwt.sign({ sub: user.id, role: user.role }),
    };
  };
  const tag = randomUUID().slice(0, 8);
  const base = (name: string) => ({ name, email: `${name}-${tag}@x.test`, password });
  const location = { lat: 12.97, lng: 77.59 };

  const [customer, otherCustomer, restaurant, otherRestaurant, rider, admin] = await Promise.all([
    make({ ...base('customer'), role: 'customer' }),
    make({ ...base('other-customer'), role: 'customer' }),
    make({ ...base('restaurant'), role: 'restaurant', location }),
    make({ ...base('other-restaurant'), role: 'restaurant', location }),
    make({ ...base('rider'), role: 'rider', capacity: 2 }),
    make({ ...base('admin'), role: 'admin' }),
  ]);
  return { customer, otherCustomer, restaurant, otherRestaurant, rider, admin };
}

export const orderBody = (restaurantId: string) => ({
  restaurant_id: restaurantId,
  items: [
    { name: 'Paneer roll', quantity: 2, unit_price: 120 },
    { name: 'Lassi', quantity: 1, unit_price: 99.5 },
  ],
  delivery: { lat: 12.98, lng: 77.6 },
});

export function request(t: TestApp) {
  const send = (
    method: 'GET' | 'POST',
    url: string,
    actor?: Actor,
    payload?: object,
    headers = {},
  ) =>
    t.app.inject({
      method,
      url,
      payload,
      headers: { ...(actor ? { authorization: `Bearer ${actor.token}` } : {}), ...headers },
    });

  return {
    get: (url: string, actor?: Actor) => send('GET', url, actor),
    post: (url: string, actor?: Actor, payload?: object, headers?: object) =>
      send('POST', url, actor, payload, headers),
    placeOrder: (customer: Actor, restaurantId: string, key = randomUUID()) =>
      send('POST', '/api/orders', customer, orderBody(restaurantId), { 'idempotency-key': key }),
    setStatus: (orderId: string, actor: Actor, status: string, reason?: string) =>
      send('POST', `/api/orders/${orderId}/status`, actor, { status, reason }),
    webhook: (
      event: object,
      { timestamp = Math.floor(Date.now() / 1000), secret = TEST_WEBHOOK_SECRET } = {},
    ) => {
      const raw = JSON.stringify(event);
      return t.app.inject({
        method: 'POST',
        url: '/api/payments/webhook',
        payload: raw,
        headers: {
          'content-type': 'application/json',
          'x-signature': signWebhook(secret, raw, timestamp),
        },
      });
    },
  };
}

export const paymentEvent = (orderId: string, amount: number, id = `evt_${randomUUID()}`) => ({
  id,
  type: 'payment.succeeded',
  data: { order_id: orderId, amount },
});
