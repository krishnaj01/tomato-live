import { createHash } from 'node:crypto';
import { type Database, type Queryable, withTransaction } from '../../db/postgres.js';
import { AppError } from '../../lib/errors.js';
import type { TokenClaims } from '../auth/auth.guard.js';
import type { NewOrder, Order, OrderDetail, OrderItem } from './order.schemas.js';
import { decideTransition, type OrderStatus } from './order.state.js';

interface OrderRow {
  id: string;
  customer_id: string;
  restaurant_id: string;
  rider_id: string | null;
  status: OrderStatus;
  payment_status: 'PENDING' | 'PAID';
  items: OrderItem[];
  total: string;
  delivery_lat: number;
  delivery_lng: number;
  cancel_reason: string | null;
  request_hash: string;
  created_at: Date;
  updated_at: Date;
}

function toOrder(row: OrderRow): Order {
  return {
    id: row.id,
    status: row.status,
    payment_status: row.payment_status,
    total: Number(row.total),
    customer_id: row.customer_id,
    restaurant_id: row.restaurant_id,
    rider_id: row.rider_id,
    items: row.items,
    delivery: { lat: row.delivery_lat, lng: row.delivery_lng },
    cancel_reason: row.cancel_reason,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
}

/** Whether this user is a party to the order. Others are told it does not exist. */
function canAccess(order: OrderRow, user: TokenClaims): boolean {
  switch (user.role) {
    case 'admin':
      return true;
    case 'customer':
      return order.customer_id === user.sub;
    case 'restaurant':
      return order.restaurant_id === user.sub;
    case 'rider':
      return order.rider_id === user.sub;
  }
}

const notFound = () => new AppError(404, 'ORDER_NOT_FOUND', 'Order does not exist');

/** Totals are computed in paise, so no floating point error reaches the bill. */
function totalOf(items: OrderItem[]): string {
  const paise = items.reduce(
    (sum, item) => sum + Math.round(item.unit_price * 100) * item.quantity,
    0,
  );
  return (paise / 100).toFixed(2);
}

/**
 * Creates the order, or returns the one already created with this key.
 * The unique (customer, key) constraint decides between parallel retries,
 * so exactly one order exists however many requests race.
 */
export async function createOrder(
  db: Database,
  customerId: string,
  idempotencyKey: string,
  input: NewOrder,
): Promise<{ order: Order; replayed: boolean }> {
  const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');

  const restaurant = await db.query('SELECT 1 FROM restaurants WHERE id = $1', [
    input.restaurant_id,
  ]);
  if (restaurant.rowCount === 0) {
    throw new AppError(422, 'RESTAURANT_NOT_FOUND', 'Restaurant does not exist');
  }

  // One statement, so the order and its first history entry are written together.
  const created = await db.query<OrderRow>(
    `WITH created AS (
       INSERT INTO orders (customer_id, restaurant_id, items, total, delivery_lat, delivery_lng,
                           idempotency_key, request_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT ON CONSTRAINT orders_idempotency DO NOTHING
       RETURNING *
     ), logged AS (
       INSERT INTO order_events (order_id, status, actor_role, actor_id)
       SELECT id, status, 'customer', customer_id FROM created
     )
     SELECT * FROM created`,
    [
      customerId,
      input.restaurant_id,
      JSON.stringify(input.items),
      totalOf(input.items),
      input.delivery.lat,
      input.delivery.lng,
      idempotencyKey,
      requestHash,
    ],
  );
  if (created.rows[0]) return { order: toOrder(created.rows[0]), replayed: false };

  const existing = await db.query<OrderRow>(
    'SELECT * FROM orders WHERE customer_id = $1 AND idempotency_key = $2',
    [customerId, idempotencyKey],
  );
  const row = existing.rows[0];
  if (!row) throw new Error('Idempotency conflict without an existing order');
  if (row.request_hash !== requestHash) {
    throw new AppError(
      409,
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different order',
    );
  }
  return { order: toOrder(row), replayed: true };
}

async function historyOf(db: Queryable, orderId: string): Promise<OrderDetail['history']> {
  const { rows } = await db.query<{
    status: OrderStatus;
    actor_role: string;
    note: string | null;
    created_at: Date;
  }>(
    'SELECT status, actor_role, note, created_at FROM order_events WHERE order_id = $1 ORDER BY id',
    [orderId],
  );
  return rows.map(({ created_at, ...event }) => ({ ...event, at: created_at.toISOString() }));
}

export async function getOrder(db: Database, id: string, user: TokenClaims): Promise<OrderDetail> {
  const { rows } = await db.query<OrderRow>('SELECT * FROM orders WHERE id = $1', [id]);
  const row = rows[0];
  if (!row || !canAccess(row, user)) throw notFound();
  return { ...toOrder(row), history: await historyOf(db, id) };
}

/**
 * Applies a status change under a row lock, so concurrent requests on the same
 * order are decided one at a time against its latest state.
 */
export async function changeStatus(
  db: Database,
  id: string,
  user: TokenClaims,
  to: OrderStatus,
  reason?: string,
): Promise<{ order: Order; changed: boolean }> {
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<OrderRow>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [
      id,
    ]);
    const current = rows[0];
    if (!current || !canAccess(current, user)) throw notFound();

    if (decideTransition(current, to, user.role) === 'noop') {
      return { order: toOrder(current), changed: false };
    }

    const updated = await tx.query<OrderRow>(
      `UPDATE orders
       SET status = $2, cancel_reason = COALESCE($3, cancel_reason), updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [id, to, to === 'CANCELLED' ? (reason ?? 'No reason given') : null],
    );
    await tx.query(
      `INSERT INTO order_events (order_id, status, actor_role, actor_id, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, to, user.role, user.sub, reason ?? null],
    );

    // A finished order no longer counts towards its rider's capacity.
    if ((to === 'DELIVERED' || to === 'CANCELLED') && current.rider_id) {
      await tx.query('UPDATE riders SET active_orders = active_orders - 1 WHERE id = $1', [
        current.rider_id,
      ]);
    }

    const row = updated.rows[0];
    if (!row) throw new Error('Locked order disappeared');
    return { order: toOrder(row), changed: true };
  });
}
