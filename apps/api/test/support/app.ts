import { GetCurrentUser } from '../../src/application/users/get-current-user.js';
import { ResolveActor } from '../../src/application/users/resolve-actor.js';
import { UpdateCurrentUser } from '../../src/application/users/update-current-user.js';
import { buildApp } from '../../src/http/app.js';
import { createTokenVerifier } from '../../src/infrastructure/auth/token-verifier.js';
import {
  fixedClock,
  InMemoryUnitOfWork,
  InMemoryUserRepository,
  sequentialIds,
} from './in-memory.js';
import { CLAIM_NS, TEST_SECRET } from './tokens.js';

/** The real HTTP app (spec routing, validation, auth) wired to in-memory adapters. */
export async function buildTestApp() {
  const uow = new InMemoryUnitOfWork();
  const users = new InMemoryUserRepository();
  const clock = fixedClock();
  const ids = sequentialIds();
  const app = await buildApp({
    logLevel: 'silent',
    verifyToken: createTokenVerifier({ claimNamespace: CLAIM_NS, testSecret: TEST_SECRET }),
    useCases: {
      resolveActor: new ResolveActor({ uow, users, clock, ids }),
      getCurrentUser: new GetCurrentUser({ uow, users }),
      updateCurrentUser: new UpdateCurrentUser({ uow, users, clock }),
    },
    isReady: async () => true,
  });
  return { app, users };
}
