import type { User } from '../../domain/user/user.js';
import type { Actor } from '../auth.js';
import { NotFoundError } from '../errors.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';

export class GetCurrentUser {
  constructor(private readonly deps: { uow: UnitOfWork; users: UserRepository }) {}

  async execute(actor: Actor): Promise<User> {
    const user = await this.deps.uow.run((tx) => this.deps.users.findById(tx, actor.userId));
    if (!user) throw new NotFoundError('USER_NOT_FOUND', 'Your account no longer exists.');
    return user;
  }
}
