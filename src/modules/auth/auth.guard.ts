import type { FastifyRequest } from 'fastify';
import { AppError } from '../../lib/errors.js';
import type { Role } from './auth.schemas.js';

export interface TokenClaims {
  sub: string;
  role: Role;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: TokenClaims;
    user: TokenClaims;
  }
}

/** Route guard: requires a valid token and, when roles are listed, one of those roles. */
export function requireAuth(...roles: Role[]) {
  return async (request: FastifyRequest): Promise<void> => {
    try {
      await request.jwtVerify();
    } catch {
      throw new AppError(401, 'UNAUTHORIZED', 'A valid bearer token is required');
    }
    if (roles.length > 0 && !roles.includes(request.user.role)) {
      throw new AppError(403, 'FORBIDDEN', `Requires role: ${roles.join(' or ')}`);
    }
  };
}
