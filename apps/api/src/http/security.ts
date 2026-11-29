import type { FastifyRequest } from 'fastify';
import type { Actor, VerifyAccessToken } from '../application/auth.js';
import { UnauthorizedError } from '../application/errors.js';
import type { ResolveActor } from '../application/users/resolve-actor.js';

declare module 'fastify' {
  interface FastifyRequest {
    actor?: Actor;
  }
}

/**
 * Security handlers keyed by the scheme names in the spec's `components.securitySchemes`.
 * fastify-openapi-glue runs them before any operation that requires that scheme.
 */
export function securityHandlers(deps: {
  verifyToken: VerifyAccessToken;
  resolveActor: ResolveActor;
}) {
  return {
    async bearerAuth(request: FastifyRequest) {
      const header = request.headers.authorization;
      const match = header?.match(/^Bearer\s+(.+)$/i);
      if (!match?.[1])
        throw new UnauthorizedError('Send an access token as "Authorization: Bearer <token>".');
      const identity = await deps.verifyToken(match[1]);
      request.actor = await deps.resolveActor.execute(identity);
    },
  };
}

export function requireActor(request: FastifyRequest): Actor {
  if (!request.actor) throw new UnauthorizedError();
  return request.actor;
}
