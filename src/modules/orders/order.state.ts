import { AppError } from '../../lib/errors.js';
import type { Role } from '../auth/auth.schemas.js';

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'READY',
  'PICKED_UP',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Every legal move and who may make it. Anything not listed is illegal.
 * DELIVERED and CANCELLED are final.
 */
export const TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, readonly Role[]>>> = {
  PLACED: { ACCEPTED: ['restaurant', 'admin'], CANCELLED: ['customer', 'restaurant', 'admin'] },
  ACCEPTED: { READY: ['restaurant', 'admin'], CANCELLED: ['customer', 'restaurant', 'admin'] },
  READY: { PICKED_UP: ['rider', 'admin'], CANCELLED: ['admin'] },
  PICKED_UP: { DELIVERED: ['rider', 'admin'], CANCELLED: ['admin'] },
  DELIVERED: {},
  CANCELLED: {},
};

export interface TransitionSubject {
  status: OrderStatus;
  payment_status: 'PENDING' | 'PAID';
  rider_id: string | null;
}

/**
 * Decides whether `role` may move the order to `to`. Returns 'noop' when the
 * order is already ACCEPTED and is accepted again, because payment can accept
 * the order before the restaurant does. Throws for anything not allowed.
 */
export function decideTransition(
  order: TransitionSubject,
  to: OrderStatus,
  role: Role,
): 'apply' | 'noop' {
  const from = order.status;
  if (from === 'ACCEPTED' && to === 'ACCEPTED' && (role === 'restaurant' || role === 'admin')) {
    return 'noop';
  }

  const allowedRoles = TRANSITIONS[from][to];
  if (!allowedRoles) {
    throw new AppError(409, 'INVALID_TRANSITION', `Cannot move an order from ${from} to ${to}`, {
      from,
      to,
      allowed: Object.keys(TRANSITIONS[from]),
    });
  }
  if (!allowedRoles.includes(role)) {
    throw new AppError(403, 'FORBIDDEN', `A ${role} cannot move an order from ${from} to ${to}`);
  }
  if (to === 'ACCEPTED' && order.payment_status !== 'PAID') {
    throw new AppError(409, 'PAYMENT_REQUIRED', 'The order cannot be accepted before payment');
  }
  if (to === 'PICKED_UP' && !order.rider_id) {
    throw new AppError(409, 'RIDER_NOT_ASSIGNED', 'No rider is assigned to this order yet');
  }
  return 'apply';
}
