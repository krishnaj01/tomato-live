import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../helpers/test-app.js';

interface Actors {
  riders: { id: string; token: string; capacity: number }[];
  restaurants: { id: string; token: string }[];
  customers: { id: string; token: string }[];
}

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const near = { lat: 12.9716, lng: 77.5946 };

describe('POST /api/eval/actors', () => {
  it('creates working actors in the documented shape', async () => {
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/eval/actors',
      payload: { riders: 3, restaurants: 2, customers: 4, near, rider_capacity: 2 },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json<Actors>();
    expect(body.riders).toHaveLength(3);
    expect(body.restaurants).toHaveLength(2);
    expect(body.customers).toHaveLength(4);
    expect(Object.keys(body.riders[0] ?? {}).sort()).toEqual(['capacity', 'id', 'token']);
    expect(body.riders.every((r) => r.capacity === 2)).toBe(true);

    const me = await t.app.inject({
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${body.riders[0]?.token}` },
    });
    expect(me.json()).toMatchObject({ id: body.riders[0]?.id, role: 'rider' });

    const { rows } = await t.db.query<{ lat: number; lng: number }>(
      'SELECT lat, lng FROM restaurants WHERE id = ANY($1)',
      [body.restaurants.map((r) => r.id)],
    );
    for (const row of rows) {
      expect(Math.abs(row.lat - near.lat)).toBeLessThan(0.02);
      expect(Math.abs(row.lng - near.lng)).toBeLessThan(0.02);
    }
  });

  it('lets eval customers order from eval restaurants', async () => {
    const { restaurants, customers } = (
      await t.app.inject({
        method: 'POST',
        url: '/api/eval/actors',
        payload: { riders: 0, restaurants: 1, customers: 1, near, rider_capacity: 2 },
      })
    ).json<Actors>();
    const response = await t.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: { authorization: `Bearer ${customers[0]?.token}`, 'idempotency-key': 'k1' },
      payload: {
        restaurant_id: restaurants[0]?.id,
        items: [{ name: 'Dosa', quantity: 1, unit_price: 80 }],
        delivery: near,
      },
    });
    expect(response.statusCode).toBe(201);
  });
});

describe('when disabled', () => {
  it('does not exist', async () => {
    const off = await createTestApp({ EVAL_HOOKS_ENABLED: false });
    try {
      const response = await off.app.inject({
        method: 'POST',
        url: '/api/eval/actors',
        payload: {},
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await off.close();
    }
  });
});
