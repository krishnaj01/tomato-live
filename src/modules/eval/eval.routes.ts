import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { type Database, withTransaction } from '../../db/postgres.js';
import { errorSchema } from '../../lib/errors.js';
import { type Location, locationSchema } from '../../lib/geo.js';
import type { Role } from '../auth/auth.schemas.js';

const actorsSchema = z.object({
  riders: z.number().int().min(0).max(1000).default(0),
  restaurants: z.number().int().min(0).max(500).default(0),
  customers: z.number().int().min(0).max(1000).default(0),
  near: locationSchema.default({ lat: 12.9716, lng: 77.5946 }),
  rider_capacity: z.number().int().min(1).max(10).default(2),
});

const actorSchema = z.object({ id: z.uuid(), token: z.string() });
const actorsResponseSchema = z.object({
  riders: z.array(actorSchema.extend({ capacity: z.number() })),
  restaurants: z.array(actorSchema),
  customers: z.array(actorSchema),
});

/** A point within about 2 km of `near`. */
function scatter(near: Location): Location {
  const offset = () => (Math.random() * 2 - 1) * 0.018;
  return { lat: near.lat + offset(), lng: near.lng + offset() };
}

/**
 * Test hook for automated evaluation: creates token-only accounts in bulk.
 * Only registered when EVAL_HOOKS_ENABLED is true.
 */
export function evalRoutes(root: FastifyInstance, { db }: { db: Database }): void {
  const app = root.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/api/eval/actors',
    {
      schema: {
        tags: ['eval'],
        summary: 'Create test riders, restaurants and customers (test deployments only)',
        body: actorsSchema,
        response: { 201: actorsResponseSchema, 400: errorSchema },
      },
    },
    async (request, reply) => {
      const input = request.body;
      const batch = randomUUID().slice(0, 8);
      const make = (role: Role, count: number) =>
        Array.from({ length: count }, (_, index) => ({
          id: randomUUID(),
          role,
          name: `Eval ${role} ${batch}-${index + 1}`,
          email: `eval-${role}-${batch}-${index + 1}@eval.tomato.test`,
        }));
      const riders = make('rider', input.riders);
      const restaurants = make('restaurant', input.restaurants).map((actor) => ({
        ...actor,
        location: scatter(input.near),
      }));
      const customers = make('customer', input.customers);
      const everyone = [...riders, ...restaurants, ...customers];

      // Bulk inserts with unnest: three round trips however many actors are requested.
      await withTransaction(db, async (tx) => {
        await tx.query(
          `INSERT INTO users (id, role, name, email)
           SELECT * FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[])`,
          [
            everyone.map((a) => a.id),
            everyone.map((a) => a.role),
            everyone.map((a) => a.name),
            everyone.map((a) => a.email),
          ],
        );
        await tx.query(
          `INSERT INTO riders (id, capacity) SELECT id, $2 FROM unnest($1::uuid[]) AS t (id)`,
          [riders.map((r) => r.id), input.rider_capacity],
        );
        await tx.query(
          `INSERT INTO restaurants (id, lat, lng)
           SELECT * FROM unnest($1::uuid[], $2::float8[], $3::float8[])`,
          [
            restaurants.map((r) => r.id),
            restaurants.map((r) => r.location.lat),
            restaurants.map((r) => r.location.lng),
          ],
        );
      });

      const withToken = (actor: { id: string; role: Role }) => ({
        id: actor.id,
        token: app.jwt.sign({ sub: actor.id, role: actor.role }),
      });
      return reply.code(201).send({
        riders: riders.map((r) => ({ ...withToken(r), capacity: input.rider_capacity })),
        restaurants: restaurants.map(withToken),
        customers: customers.map(withToken),
      });
    },
  );
}
