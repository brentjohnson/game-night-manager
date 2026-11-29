import { sql } from 'drizzle-orm';
import type { AppDeps } from './http/app.js';
import type { Config } from './config.js';
import { GetCurrentUser } from './application/users/get-current-user.js';
import { ResolveActor } from './application/users/resolve-actor.js';
import { UpdateCurrentUser } from './application/users/update-current-user.js';
import { createTokenVerifier } from './infrastructure/auth/token-verifier.js';
import { createDatabase } from './infrastructure/db/client.js';
import { DrizzleUnitOfWork } from './infrastructure/db/unit-of-work.js';
import { DrizzleUserRepository } from './infrastructure/repositories/drizzle-user-repository.js';
import { systemClock, uuidV7Generator } from './infrastructure/system.js';

/**
 * Composition root: the one place that picks concrete adapters and wires them into
 * use cases. No DI framework, so the dependency graph is plain to read.
 */
export function createContainer(config: Config) {
  const { db, pool } = createDatabase(config.DATABASE_URL);
  const uow = new DrizzleUnitOfWork(db);
  const clock = systemClock;
  const ids = uuidV7Generator;
  const users = new DrizzleUserRepository(ids);

  const deps: AppDeps = {
    logLevel: config.LOG_LEVEL,
    verifyToken: createTokenVerifier({
      auth0Domain: config.AUTH0_DOMAIN,
      audience: config.AUTH0_AUDIENCE,
      claimNamespace: config.AUTH_CLAIM_NAMESPACE,
      testSecret: config.AUTH_TEST_SECRET,
    }),
    useCases: {
      resolveActor: new ResolveActor({ uow, users, clock, ids }),
      getCurrentUser: new GetCurrentUser({ uow, users }),
      updateCurrentUser: new UpdateCurrentUser({ uow, users, clock }),
    },
    isReady: async () => {
      await db.execute(sql`select 1`);
      return true;
    },
  };

  return { deps, close: () => pool.end() };
}
