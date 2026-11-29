import { parseUsername, type User } from '../../domain/user/user.js';
import type { Actor } from '../auth.js';
import { BadRequestError, NotFoundError } from '../errors.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';

/**
 * Exact-match lookup for inviting people. No partial or fuzzy search, so emails and
 * usernames can't be browsed (feature doc §4.4.3).
 */
export class LookupUser {
  constructor(private readonly deps: { uow: UnitOfWork; users: UserRepository }) {}

  async execute(_actor: Actor, query: { username?: string; email?: string }): Promise<User> {
    if ((query.username === undefined) === (query.email === undefined)) {
      throw new BadRequestError(
        'LOOKUP_QUERY_INVALID',
        'Pass exactly one of "username" or "email".',
      );
    }
    const { uow, users } = this.deps;
    const user = await uow.run((tx) =>
      query.username !== undefined
        ? users.findByUsername(tx, parseUsername(query.username))
        : users.findByEmail(tx, query.email!.trim().toLowerCase()),
    );
    if (!user) throw new NotFoundError('USER_NOT_FOUND', 'No user matches that exactly.');
    return user;
  }
}
