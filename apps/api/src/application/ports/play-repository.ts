import type { Play } from '../../domain/play/play.js';
import type { Tx } from './unit-of-work.js';

export interface PlayRepository {
  /** With `forUpdate`, the play row stays locked until the transaction ends. */
  findById(tx: Tx, id: string, opts?: { forUpdate?: boolean }): Promise<Play | null>;
  /** Most recently played first (ties by ID). `afterId` continues after that play. */
  listForGroup(
    tx: Tx,
    groupId: string,
    query: { eventId?: string; gameId?: string; limit: number; afterId?: string },
  ): Promise<Play[]>;
  /** The latest plays across several groups, most recently played first. */
  listRecentForGroups(tx: Tx, groupIds: readonly string[], limit: number): Promise<Play[]>;
  create(tx: Tx, play: Play): Promise<void>;
  /** Persist an edit (participants are replaced) and bump the version. */
  save(tx: Tx, play: Play): Promise<void>;
  delete(tx: Tx, id: string): Promise<void>;
}
