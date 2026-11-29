import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { problem } from './problem.js';

export interface RateLimits {
  /** Requests per user per minute, across the whole API. */
  perMinute: number;
  /** Requests per user per minute to guessable lookups (join links/codes, users by email). */
  lookupsPerMinute: number;
}

export const DEFAULT_RATE_LIMITS: RateLimits = { perMinute: 300, lookupsPerMinute: 10 };

/**
 * Per-user rate limits (architecture §3, "Rate limiting"). They run as a preHandler, after
 * fastify-openapi-glue has authenticated the request, so the key is the user rather than an IP
 * (several friends may share one). Every API operation requires a token, so the IP fallback
 * (the visitor's, see `TRUSTED_PROXIES`) only covers routes without one. Counters live in memory: fine for the single API
 * instance in the Compose deployment; several instances would need a shared store (Redis).
 */
export async function registerRateLimits(
  app: FastifyInstance,
  apiPrefix: string,
  limits: RateLimits,
): Promise<void> {
  const lookups = new Set([`${apiPrefix}/join/:token`, `${apiPrefix}/users/lookup`]);
  const isLookup = (request: FastifyRequest) => lookups.has(request.routeOptions.url ?? '');

  await app.register(rateLimit, {
    global: true,
    hook: 'preHandler',
    timeWindow: '1 minute',
    // Health checks, the spec and the docs aren't part of the API.
    allowList: (request) => !request.url.startsWith(`${apiPrefix}/`),
    max: (request) => (isLookup(request) ? limits.lookupsPerMinute : limits.perMinute),
    // Separate buckets, so lookups don't eat into the general allowance or the other way round.
    keyGenerator: (request) =>
      `${isLookup(request) ? 'lookup' : 'api'}:${request.actor?.userId ?? `ip:${request.ip}`}`,
    errorResponseBuilder: (_request, context) => {
      const body = problem(
        429,
        'RATE_LIMITED',
        `Too many requests. Try again in ${context.after}.`,
      );
      // Thrown, so the shared error handler renders it as a problem response.
      return Object.assign(new Error(body.detail), { statusCode: 429, code: body.code });
    },
  });
}
