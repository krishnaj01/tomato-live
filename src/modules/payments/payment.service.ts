import type { Database } from '../../db/postgres.js';
import { withTransaction } from '../../db/postgres.js';
import { AppError } from '../../lib/errors.js';

export interface PaymentEvent {
  id: string;
  type: string;
  data: { order_id: string; amount: number };
}

export type PaymentOutcome = 'accepted' | 'paid' | 'already_paid' | 'duplicate' | 'ignored';

const toPaise = (amount: number | string) => Math.round(Number(amount) * 100);

/**
 * Records the event and applies it in one transaction, keyed by event id.
 * A retry of a processed event (new signature, same id) is acknowledged without
 * effect; the exact same signed request sent again is rejected as a replay.
 * A rejected event is rolled back, so a corrected retry can still succeed.
 */
export async function processPaymentEvent(
  db: Database,
  event: PaymentEvent,
  signedAt: number,
): Promise<PaymentOutcome> {
  return withTransaction(db, async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO payment_events (id, type, order_id, amount, signed_at, payload)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO NOTHING`,
      [
        event.id,
        event.type,
        event.data.order_id,
        event.data.amount,
        signedAt,
        JSON.stringify(event),
      ],
    );
    if (inserted.rowCount === 0) {
      const { rows } = await tx.query<{ signed_at: string }>(
        'SELECT signed_at FROM payment_events WHERE id = $1',
        [event.id],
      );
      if (Number(rows[0]?.signed_at) === signedAt) {
        throw new AppError(409, 'WEBHOOK_REPLAYED', 'This signed request was already received');
      }
      return 'duplicate';
    }

    if (event.type !== 'payment.succeeded') return 'ignored';

    const { rows } = await tx.query<{ status: string; payment_status: string; total: string }>(
      'SELECT status, payment_status, total FROM orders WHERE id = $1 FOR UPDATE',
      [event.data.order_id],
    );
    const order = rows[0];
    if (!order) throw new AppError(422, 'ORDER_NOT_FOUND', 'The payment is for an unknown order');
    if (toPaise(order.total) !== toPaise(event.data.amount)) {
      throw new AppError(422, 'AMOUNT_MISMATCH', 'Payment amount does not match the order total', {
        expected: Number(order.total),
        received: event.data.amount,
      });
    }
    if (order.payment_status === 'PAID') return 'already_paid';

    const accept = order.status === 'PLACED';
    await tx.query(
      `UPDATE orders
       SET payment_status = 'PAID', paid_at = now(), updated_at = now(),
           status = CASE WHEN $2 THEN 'ACCEPTED' ELSE status END
       WHERE id = $1`,
      [event.data.order_id, accept],
    );
    if (accept) {
      await tx.query(
        `INSERT INTO order_events (order_id, status, actor_role, note)
         VALUES ($1, 'ACCEPTED', 'system', 'Payment succeeded')`,
        [event.data.order_id],
      );
    }
    return accept ? 'accepted' : 'paid';
  });
}
