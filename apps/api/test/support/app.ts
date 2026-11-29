import type { BggGateway } from '../../src/application/ports/bgg-gateway.js';
import { buildApp } from '../../src/http/app.js';
import type { RateLimits } from '../../src/http/rate-limit.js';
import { createTokenVerifier } from '../../src/infrastructure/auth/token-verifier.js';
import { cryptoSecretTokens } from '../../src/infrastructure/system.js';
import { createUseCases } from '../../src/use-cases.js';
import {
  InMemoryEventRepository,
  InMemoryGameRepository,
  InMemoryGroupInviteRepository,
  InMemoryGroupRepository,
  InMemoryJoinLinkRepository,
  InMemoryNotificationRepository,
  InMemoryPlayRepository,
  InMemoryUnitOfWork,
  InMemoryUserRepository,
  mutableClock,
  sequentialIds,
} from './in-memory.js';
import { CLAIM_NS, TEST_SECRET } from './tokens.js';

/** The real HTTP app (spec routing, validation, auth) wired to in-memory adapters. */
export async function buildTestApp(
  opts: { rateLimits?: RateLimits; bgg?: BggGateway | null } = {},
) {
  const groups = new InMemoryGroupRepository();
  const adapters = {
    uow: new InMemoryUnitOfWork(),
    users: new InMemoryUserRepository(),
    groups,
    invites: new InMemoryGroupInviteRepository(),
    joinLinks: new InMemoryJoinLinkRepository(),
    events: new InMemoryEventRepository(),
    games: new InMemoryGameRepository(groups),
    notifications: new InMemoryNotificationRepository(),
    plays: new InMemoryPlayRepository(),
    bgg: opts.bgg ?? null,
    tokens: cryptoSecretTokens,
    clock: mutableClock(),
    ids: sequentialIds(),
  };
  const app = await buildApp({
    logLevel: 'silent',
    verifyToken: createTokenVerifier({ claimNamespace: CLAIM_NS, testSecret: TEST_SECRET }),
    useCases: createUseCases(adapters),
    isReady: async () => true,
    rateLimits: opts.rateLimits,
  });
  return { app, ...adapters };
}
