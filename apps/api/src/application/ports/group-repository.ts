import type { Group } from '../../domain/group/group.js';
import type { Tx } from './unit-of-work.js';

/** Thrown by `save` when the group changed since it was loaded (optimistic concurrency). */
export class StaleGroupError extends Error {}

export interface GroupRepository {
  /** Archived groups are treated as gone. */
  findById(tx: Tx, id: string): Promise<Group | null>;
  /** Groups the user belongs to, newest first, starting after `afterId` (exclusive). */
  listForMember(
    tx: Tx,
    userId: string,
    page: { limit: number; afterId?: string },
  ): Promise<Group[]>;
  create(tx: Tx, group: Group): Promise<void>;
  /** Persist changes, including memberships. Bumps the version; throws StaleGroupError. */
  save(tx: Tx, group: Group): Promise<void>;
}
