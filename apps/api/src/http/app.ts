import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import helmet from '@fastify/helmet';
import scalar from '@scalar/fastify-api-reference';
import Fastify, { type FastifyInstance } from 'fastify';
import openapiGlue from 'fastify-openapi-glue';
import type { VerifyAccessToken } from '../application/auth.js';
import type { UseCases } from '../use-cases.js';
import { eventHandlers } from './handlers/events.js';
import { gameHandlers } from './handlers/games.js';
import { groupHandlers } from './handlers/groups.js';
import { notificationHandlers } from './handlers/notifications.js';
import { playHandlers } from './handlers/plays.js';
import { inviteHandlers } from './handlers/invites.js';
import { joinLinkHandlers } from './handlers/join-links.js';
import { meHandlers } from './handlers/me.js';
import { userHandlers } from './handlers/users.js';
import type { ServiceHandlers } from './openapi-types.js';
import { errorHandler, problem } from './problem.js';
import { DEFAULT_RATE_LIMITS, registerRateLimits, type RateLimits } from './rate-limit.js';
import { securityHandlers } from './security.js';

export const API_PREFIX = '/api/v1';

/**
 * Proxies whose `X-Forwarded-For` / `X-Forwarded-Proto` headers are believed, so `request.ip`
 * is the visitor rather than Caddy. Only private and loopback addresses: Caddy reaches the API
 * over the Compose network (and Vite over localhost in development), while a client on the
 * internet can't connect from one of these addresses to spoof the header. Also fits a
 * Kubernetes ingress, which reaches pods from cluster-internal addresses.
 */
export const TRUSTED_PROXIES = 'loopback, linklocal, uniquelocal';
export const specPath = fileURLToPath(import.meta.resolve('@gnm/api-spec/openapi.yaml'));

export interface AppDeps {
  logLevel: string;
  verifyToken: VerifyAccessToken;
  useCases: UseCases;
  /** Readiness probe: resolves true when dependencies (the database) are reachable. */
  isReady: () => Promise<boolean>;
  /** Per-user request limits; defaults to `DEFAULT_RATE_LIMITS`. */
  rateLimits?: RateLimits;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: TRUSTED_PROXIES,
    logger: {
      level: deps.logLevel,
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    },
    ajv: { customOptions: { removeAdditional: false } },
  });

  // The API serves JSON only; the SPA's CSP is set by Caddy.
  await app.register(helmet, { contentSecurityPolicy: false });

  // PATCH bodies use JSON Merge Patch (RFC 7396), which is plain JSON on the wire.
  app.addContentTypeParser(
    'application/merge-patch+json',
    { parseAs: 'string' },
    app.getDefaultJsonParser('error', 'error'),
  );

  app.setErrorHandler(errorHandler);
  await registerRateLimits(app, API_PREFIX, deps.rateLimits ?? DEFAULT_RATE_LIMITS);
  app.setNotFoundHandler((request, reply) =>
    reply
      .status(404)
      .type('application/problem+json')
      .send(problem(404, 'ROUTE_NOT_FOUND', `No route for ${request.method} ${request.url}.`)),
  );

  // Operational endpoints: unauthenticated and outside the versioned API.
  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/health/ready', async (_request, reply) => {
    const ready = await deps.isReady().catch(() => false);
    return reply.status(ready ? 200 : 503).send({ status: ready ? 'ready' : 'unavailable' });
  });

  // The contract itself, plus interactive docs.
  const specYaml = readFileSync(specPath, 'utf8');
  app.get(`${API_PREFIX}/openapi.yaml`, async (_request, reply) =>
    reply.type('application/yaml').send(specYaml),
  );
  await app.register(scalar, {
    routePrefix: '/api/docs',
    configuration: { content: specYaml },
  });

  const serviceHandlers = {
    ...meHandlers(deps.useCases),
    ...userHandlers(deps.useCases),
    ...groupHandlers(deps.useCases),
    ...inviteHandlers(deps.useCases),
    ...joinLinkHandlers(deps.useCases),
    ...eventHandlers(deps.useCases),
    ...gameHandlers(deps.useCases),
    ...notificationHandlers(deps.useCases),
    ...playHandlers(deps.useCases),
  } satisfies ServiceHandlers;

  await app.register(openapiGlue, {
    specification: specPath,
    prefix: API_PREFIX,
    serviceHandlers,
    securityHandlers: securityHandlers({
      verifyToken: deps.verifyToken,
      resolveActor: deps.useCases.resolveActor,
    }),
  });

  return app;
}
