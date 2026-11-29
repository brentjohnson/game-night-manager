import type { User } from '../../domain/user/user.js';
import type { Actor } from '../auth.js';
import { ConflictError, NotFoundError } from '../errors.js';
import type { Clock } from '../ports/clock.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { UsernameTakenError, type UserRepository } from '../ports/user-repository.js';

export interface UpdateCurrentUserCommand {
  username?: string;
  displayName?: string;
  timeZone?: string;
  bggUsername?: string | null;
}

const usernameTaken = () => new ConflictError('USERNAME_TAKEN', 'That username is already taken.');

export class UpdateCurrentUser {
  constructor(private readonly deps: { uow: UnitOfWork; users: UserRepository; clock: Clock }) {}

  async execute(actor: Actor, cmd: UpdateCurrentUserCommand): Promise<User> {
    const { uow, users, clock } = this.deps;
    try {
      return await uow.run(async (tx) => {
        const user = await users.findById(tx, actor.userId);
        if (!user) throw new NotFoundError('USER_NOT_FOUND', 'Your account no longer exists.');
        const now = clock.now();

        if (cmd.username !== undefined) {
          user.chooseUsername(cmd.username, now);
          if (await users.isUsernameTaken(tx, user.username!, user.id)) throw usernameTaken();
        }
        if (cmd.displayName !== undefined) user.rename(cmd.displayName, now);
        if (cmd.timeZone !== undefined) user.changeTimeZone(cmd.timeZone, now);
        if (cmd.bggUsername !== undefined) user.setBggUsername(cmd.bggUsername, now);

        await users.save(tx, user);
        return user;
      });
    } catch (err) {
      // The pre-check can lose a race; the unique index is the real guarantee.
      if (err instanceof UsernameTakenError) throw usernameTaken();
      throw err;
    }
  }
}
