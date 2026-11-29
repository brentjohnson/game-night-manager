import { sql } from 'drizzle-orm';
import type { AppDeps } from './http/app.js';
import type { Config } from './config.js';
import { createTokenVerifier } from './infrastructure/auth/token-verifier.js';
import { createDatabase } from './infrastructure/db/client.js';
import { XmlBggGateway } from './infrastructure/bgg/xml-bgg-gateway.js';
import { DrizzleUnitOfWork } from './infrastructure/db/unit-of-work.js';
import { DrizzlePlayRepository } from './infrastructure/repositories/drizzle-play-repository.js';
import { DrizzleNotificationRepository } from './infrastructure/repositories/drizzle-notification-repository.js';
import { DrizzleGameRepository } from './infrastructure/repositories/drizzle-game-repository.js';
import { DrizzleEventRepository } from './infrastructure/repositories/drizzle-event-repository.js';
import { DrizzleGroupInviteRepository } from './infrastructure/repositories/drizzle-group-invite-repository.js';
import { DrizzleGroupRepository } from './infrastructure/repositories/drizzle-group-repository.js';
import { DrizzleJoinLinkRepository } from './infrastructure/repositories/drizzle-join-link-repository.js';
import { DrizzleUserRepository } from './infrastructure/repositories/drizzle-user-repository.js';
import { cryptoSecretTokens, systemClock, uuidV7Generator } from './infrastructure/system.js';
import { createUseCases } from './use-cases.js';

/**
 * Composition root: the one place that picks concrete adapters and wires them into
 * use cases. No DI framework, so the dependency graph is plain to read.
 */
export function createContainer(config: Config) {
  const { db, pool } = createDatabase(config.DATABASE_URL);
  const ids = uuidV7Generator;
  const warn = (msg: string, details: Record<string, unknown>) =>
    console.warn(JSON.stringify({ level: 40, time: Date.now(), msg, ...details }));
  const bgg = config.BGG_API_TOKEN
    ? new XmlBggGateway({
        baseUrl: config.BGG_BASE_URL,
        token: config.BGG_API_TOKEN,
        minIntervalMs: config.BGG_MIN_INTERVAL_MS,
        log: warn,
      })
    : null;

  const deps: AppDeps = {
    logLevel: config.LOG_LEVEL,
    rateLimits: {
      perMinute: config.RATE_LIMIT_PER_MINUTE,
      lookupsPerMinute: config.RATE_LIMIT_LOOKUPS_PER_MINUTE,
    },
    verifyToken: createTokenVerifier({
      auth0Domain: config.AUTH0_DOMAIN,
      audience: config.AUTH0_AUDIENCE,
      claimNamespace: config.AUTH_CLAIM_NAMESPACE,
      testSecret: config.AUTH_TEST_SECRET,
    }),
    useCases: createUseCases({
      uow: new DrizzleUnitOfWork(db),
      users: new DrizzleUserRepository(ids),
      groups: new DrizzleGroupRepository(),
      invites: new DrizzleGroupInviteRepository(),
      joinLinks: new DrizzleJoinLinkRepository(),
      events: new DrizzleEventRepository(),
      games: new DrizzleGameRepository(),
      notifications: new DrizzleNotificationRepository(),
      plays: new DrizzlePlayRepository(),
      bgg,
      tokens: cryptoSecretTokens,
      clock: systemClock,
      ids,
    }),
    isReady: async () => {
      await db.execute(sql`select 1`);
      return true;
    },
  };

  return { deps, close: () => pool.end() };
}
