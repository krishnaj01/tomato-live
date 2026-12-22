import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import type { Database } from '../../db/postgres.js';
import { AppError, errorSchema } from '../../lib/errors.js';
import { processPaymentEvent } from './payment.service.js';
import { verifyWebhookSignature } from './signature.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Exact request bytes, kept for signature verification. */
    rawBody?: Buffer;
    /** Timestamp from a verified X-Signature header. */
    signedAt?: number;
  }
}

const eventSchema = z.object({
  id: z.string().min(1).max(255),
  type: z.string().min(1).max(100),
  data: z.object({ order_id: z.uuid(), amount: z.number().positive() }),
});

interface Deps {
  db: Database;
  env: Pick<Env, 'PAYMENT_WEBHOOK_SECRET' | 'WEBHOOK_TOLERANCE_SECONDS'>;
}

export async function paymentRoutes(root: FastifyInstance, { db, env }: Deps): Promise<void> {
  // Registered as a plugin, so the raw-body JSON parser applies to this route only.
  await root.register((scope) => {
    // The signature covers the exact bytes sent, so keep them before parsing.
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer', bodyLimit: 64 * 1024 },
      (request, body: Buffer, done) => {
        request.rawBody = body;
        try {
          done(null, JSON.parse(body.toString('utf8')));
        } catch {
          done(new AppError(400, 'BAD_REQUEST', 'Body is not valid JSON'), undefined);
        }
      },
    );

    const app = scope.withTypeProvider<ZodTypeProvider>();
    app.post(
      '/api/payments/webhook',
      {
        // Before body validation, so an unsigned request learns nothing.
        preValidation: (request, _reply, done) => {
          const check = verifyWebhookSignature(
            request.headers['x-signature'],
            request.rawBody ?? Buffer.alloc(0),
            env.PAYMENT_WEBHOOK_SECRET,
            env.WEBHOOK_TOLERANCE_SECONDS,
          );
          if (!check.ok) return done(new AppError(401, 'INVALID_SIGNATURE', check.reason));
          request.signedAt = check.timestamp;
          done();
        },
        schema: {
          tags: ['payments'],
          summary: 'Payment provider webhook',
          description:
            'Signed with X-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>. ' +
            'payment.succeeded marks the order paid and moves it from PLACED to ACCEPTED.',
          headers: z.looseObject({ 'x-signature': z.string() }),
          body: eventSchema,
          response: {
            200: z.object({
              received: z.literal(true),
              outcome: z.enum(['accepted', 'paid', 'already_paid', 'duplicate', 'ignored']),
            }),
            400: errorSchema,
            401: errorSchema,
            409: errorSchema,
            422: errorSchema,
          },
        },
      },
      async (request) => ({
        received: true as const,
        outcome: await processPaymentEvent(db, request.body, request.signedAt ?? 0),
      }),
    );
    return Promise.resolve();
  });
}
