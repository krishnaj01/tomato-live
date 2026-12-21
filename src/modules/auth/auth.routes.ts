import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Database } from '../../db/postgres.js';
import { errorSchema } from '../../lib/errors.js';
import { requireAuth } from './auth.guard.js';
import {
  createUserSchema,
  loginSchema,
  registerSchema,
  sessionSchema,
  type User,
  userSchema,
} from './auth.schemas.js';
import { authenticate, createUser, getUser } from './auth.service.js';

export function authRoutes(root: FastifyInstance, { db }: { db: Database }): void {
  const app = root.withTypeProvider<ZodTypeProvider>();
  const security = [{ bearerAuth: [] }];
  const startSession = (user: User) => ({
    token: app.jwt.sign({ sub: user.id, role: user.role }),
    user,
  });

  app.post(
    '/api/auth/register',
    {
      schema: {
        tags: ['auth'],
        summary: 'Register as a customer',
        body: registerSchema,
        response: { 201: sessionSchema, 400: errorSchema, 409: errorSchema },
      },
    },
    async (request, reply) => {
      const user = await createUser(db, { ...request.body, role: 'customer' });
      return reply.code(201).send(startSession(user));
    },
  );

  app.post(
    '/api/auth/login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Log in with email and password',
        body: loginSchema,
        response: { 200: sessionSchema, 400: errorSchema, 401: errorSchema },
      },
    },
    async (request) =>
      startSession(await authenticate(db, request.body.email, request.body.password)),
  );

  app.get(
    '/api/auth/me',
    {
      onRequest: requireAuth(),
      schema: {
        tags: ['auth'],
        summary: 'Current user',
        security,
        response: { 200: userSchema, 401: errorSchema, 404: errorSchema },
      },
    },
    (request) => getUser(db, request.user.sub),
  );

  app.post(
    '/api/users',
    {
      onRequest: requireAuth('admin'),
      schema: {
        tags: ['auth'],
        summary: 'Create a user with any role (admin only)',
        security,
        body: createUserSchema,
        response: {
          201: userSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
        },
      },
    },
    async (request, reply) => reply.code(201).send(await createUser(db, request.body)),
  );
}
