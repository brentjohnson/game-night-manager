import { User } from '../../domain/user/user.js';
import type { Actor, AuthIdentity } from '../auth.js';
import type { Clock } from '../ports/clock.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { IdentityAlreadyLinkedError, type UserRepository } from '../ports/user-repository.js';

/**
 * Maps a verified identity to a local user, creating the user on first sign-in.
 * Runs on every authenticated request (it is cheap: one indexed lookup).
 */
export class ResolveActor {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      users: UserRepository;
      clock: Clock;
      ids: IdGenerator;
    },
  ) {}

  async execute(identity: AuthIdentity): Promise<Actor> {
    const { uow, users, clock, ids } = this.deps;
    const existing = await uow.run((tx) => users.findByIdentity(tx, identity.subject));
    if (existing) return { userId: existing.id };

    const user = User.provision({
      id: ids.newId(),
      displayName: identity.name,
      email: identity.email,
      emailVerified: identity.emailVerified,
      avatarUrl: identity.picture,
      now: clock.now(),
    });
    try {
      await uow.run((tx) => users.create(tx, user, identity.subject));
      return { userId: user.id };
    } catch (err) {
      // Two first requests raced; the other one created the user.
      if (!(err instanceof IdentityAlreadyLinkedError)) throw err;
      const winner = await uow.run((tx) => users.findByIdentity(tx, identity.subject));
      if (!winner) throw err;
      return { userId: winner.id };
    }
  }
}
