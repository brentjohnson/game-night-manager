import type { Group } from '../../domain/group/group.js';
import type { User } from '../../domain/user/user.js';
import { ConflictError, PreconditionFailedError } from '../errors.js';
import { StaleGroupError, type GroupRepository } from '../ports/group-repository.js';
import type { Tx } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';

/**
 * Save a group, translating a lost optimistic-concurrency race into an API error:
 * 412 when the client sent If-Match (it asked for that check), otherwise 409 (retry).
 */
export async function saveGroup(
  groups: GroupRepository,
  tx: Tx,
  group: Group,
  opts: { expectedVersion?: number } = {},
): Promise<void> {
  try {
    await groups.save(tx, group);
  } catch (err) {
    if (!(err instanceof StaleGroupError)) throw err;
    if (opts.expectedVersion !== undefined) throw new PreconditionFailedError();
    throw new ConflictError(
      'GROUP_CHANGED',
      'Someone else changed this group at the same moment. Please try again.',
    );
  }
}

/** Load users by ID into a map, for building views that show people. */
export async function usersById(
  users: UserRepository,
  tx: Tx,
  ids: Iterable<string>,
): Promise<Map<string, User>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const found = await users.findByIds(tx, unique);
  return new Map(found.map((u) => [u.id, u]));
}
