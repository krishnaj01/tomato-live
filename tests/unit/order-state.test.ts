import { describe, expect, it } from 'vitest';
import type { Role } from '../../src/modules/auth/auth.schemas.js';
import {
  decideTransition,
  ORDER_STATUSES,
  type OrderStatus,
  type TransitionSubject,
} from '../../src/modules/orders/order.state.js';

const paid = (status: OrderStatus): TransitionSubject => ({
  status,
  payment_status: 'PAID',
  rider_id: 'rider-1',
});
const codeOf = (run: () => unknown): string | undefined => {
  try {
    run();
    return undefined;
  } catch (error) {
    return (error as { code: string }).code;
  }
};

describe('decideTransition', () => {
  const legal: [OrderStatus, OrderStatus, Role][] = [
    ['PLACED', 'ACCEPTED', 'restaurant'],
    ['ACCEPTED', 'READY', 'restaurant'],
    ['READY', 'PICKED_UP', 'rider'],
    ['PICKED_UP', 'DELIVERED', 'rider'],
    ['PLACED', 'CANCELLED', 'customer'],
    ['ACCEPTED', 'CANCELLED', 'restaurant'],
    ['PICKED_UP', 'CANCELLED', 'admin'],
  ];
  it.each(legal)('allows %s to %s by a %s', (from, to, role) => {
    expect(decideTransition(paid(from), to, role)).toBe('apply');
  });

  it('rejects every move outside the happy path and cancellation', () => {
    const allowed = new Set([
      'PLACED>ACCEPTED',
      'ACCEPTED>READY',
      'READY>PICKED_UP',
      'PICKED_UP>DELIVERED',
      'PLACED>CANCELLED',
      'ACCEPTED>CANCELLED',
      'READY>CANCELLED',
      'PICKED_UP>CANCELLED',
      'ACCEPTED>ACCEPTED',
    ]);
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        if (allowed.has(`${from}>${to}`)) continue;
        expect(
          codeOf(() => decideTransition(paid(from), to, 'admin')),
          `${from}>${to}`,
        ).toBe('INVALID_TRANSITION');
      }
    }
  });

  it('treats accepting an accepted order as a no-op', () => {
    expect(decideTransition(paid('ACCEPTED'), 'ACCEPTED', 'restaurant')).toBe('noop');
  });

  it.each([
    ['ACCEPTED', 'READY', 'customer'],
    ['READY', 'PICKED_UP', 'restaurant'],
    ['READY', 'CANCELLED', 'customer'],
    ['PICKED_UP', 'CANCELLED', 'rider'],
  ] as const)('forbids %s to %s by a %s', (from, to, role) => {
    expect(codeOf(() => decideTransition(paid(from), to, role))).toBe('FORBIDDEN');
  });

  it('requires payment before acceptance', () => {
    const unpaid = { ...paid('PLACED'), payment_status: 'PENDING' as const };
    expect(codeOf(() => decideTransition(unpaid, 'ACCEPTED', 'restaurant'))).toBe(
      'PAYMENT_REQUIRED',
    );
  });

  it('requires a rider before pickup', () => {
    const noRider = { ...paid('READY'), rider_id: null };
    expect(codeOf(() => decideTransition(noRider, 'PICKED_UP', 'admin'))).toBe(
      'RIDER_NOT_ASSIGNED',
    );
  });
});
