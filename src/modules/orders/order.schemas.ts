import { z } from 'zod';
import { locationSchema } from '../../lib/geo.js';
import { ORDER_STATUSES } from './order.state.js';

export const orderStatusSchema = z.enum(ORDER_STATUSES);

const priceSchema = z
  .number()
  .positive()
  .max(100_000)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: 'Use at most 2 decimal places',
  });

export const orderItemSchema = z.object({
  name: z.string().trim().min(1).max(100),
  quantity: z.number().int().min(1).max(50),
  unit_price: priceSchema,
});
export type OrderItem = z.infer<typeof orderItemSchema>;

export const createOrderSchema = z.object({
  restaurant_id: z.uuid(),
  items: z.array(orderItemSchema).min(1).max(50),
  delivery: locationSchema,
});
export type NewOrder = z.infer<typeof createOrderSchema>;

// Loose, so validation does not strip the other headers from the request.
export const idempotencyHeadersSchema = z.looseObject({
  'idempotency-key': z.string().trim().min(1).max(255),
});

export const orderIdParamsSchema = z.object({ id: z.uuid() });

export const statusChangeSchema = z.object({
  status: orderStatusSchema,
  reason: z.string().trim().min(1).max(500).optional(),
});

export const orderSchema = z.object({
  id: z.uuid(),
  status: orderStatusSchema,
  payment_status: z.enum(['PENDING', 'PAID']),
  total: z.number(),
  customer_id: z.uuid(),
  restaurant_id: z.uuid(),
  rider_id: z.uuid().nullable(),
  items: z.array(z.object({ name: z.string(), quantity: z.number(), unit_price: z.number() })),
  delivery: locationSchema,
  cancel_reason: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Order = z.infer<typeof orderSchema>;

export const orderDetailSchema = orderSchema.extend({
  history: z.array(
    z.object({
      status: orderStatusSchema,
      actor_role: z.string(),
      note: z.string().nullable(),
      at: z.string(),
    }),
  ),
});
export type OrderDetail = z.infer<typeof orderDetailSchema>;
