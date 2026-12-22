import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Database } from '../../db/postgres.js';
import { errorSchema } from '../../lib/errors.js';
import { requireAuth } from '../auth/auth.guard.js';
import {
  createOrderSchema,
  idempotencyHeadersSchema,
  orderDetailSchema,
  orderIdParamsSchema,
  orderSchema,
  statusChangeSchema,
} from './order.schemas.js';
import { changeStatus, createOrder, getOrder } from './order.service.js';

export function orderRoutes(root: FastifyInstance, { db }: { db: Database }): void {
  const app = root.withTypeProvider<ZodTypeProvider>();
  const security = [{ bearerAuth: [] }];
  const errors = { 400: errorSchema, 401: errorSchema, 403: errorSchema, 404: errorSchema };

  app.post(
    '/api/orders',
    {
      onRequest: requireAuth('customer'),
      schema: {
        tags: ['orders'],
        summary: 'Place an order',
        description:
          'Retrying with the same Idempotency-Key and body returns the original order with ' +
          'status 200. The same key with a different body is rejected with 409.',
        security,
        headers: idempotencyHeadersSchema,
        body: createOrderSchema,
        response: {
          201: orderSchema,
          200: orderSchema,
          409: errorSchema,
          422: errorSchema,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const { order, replayed } = await createOrder(
        db,
        request.user.sub,
        request.headers['idempotency-key'],
        request.body,
      );
      if (replayed) reply.header('idempotent-replayed', 'true');
      return reply.code(replayed ? 200 : 201).send(order);
    },
  );

  app.get(
    '/api/orders/:id',
    {
      onRequest: requireAuth(),
      schema: {
        tags: ['orders'],
        summary: 'Get an order with its status history',
        security,
        params: orderIdParamsSchema,
        response: { 200: orderDetailSchema, ...errors },
      },
    },
    (request) => getOrder(db, request.params.id, request.user),
  );

  app.post(
    '/api/orders/:id/status',
    {
      onRequest: requireAuth(),
      schema: {
        tags: ['orders'],
        summary: 'Move an order to its next status',
        description:
          'PLACED → ACCEPTED → READY → PICKED_UP → DELIVERED, or CANCELLED. ' +
          'Illegal moves return 409 INVALID_TRANSITION. ACCEPTED needs a successful payment.',
        security,
        params: orderIdParamsSchema,
        body: statusChangeSchema,
        response: { 200: orderSchema, 409: errorSchema, ...errors },
      },
    },
    async (request) =>
      (
        await changeStatus(
          db,
          request.params.id,
          request.user,
          request.body.status,
          request.body.reason,
        )
      ).order,
  );
}
