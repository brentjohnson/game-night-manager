import type { JoinLink } from '../../domain/group/join-link.js';
import type { Tx } from './unit-of-work.js';

export interface JoinLinkRepository {
  findById(tx: Tx, id: string): Promise<JoinLink | null>;
  /**
   * Look a link up by the hash of its token or of its short code. With `forUpdate`, the row
   * stays locked until the transaction ends, so concurrent joins can't overrun `maxUses`.
   */
  findBySecretHash(tx: Tx, hash: string, opts?: { forUpdate?: boolean }): Promise<JoinLink | null>;
  /** Newest first. */
  listForGroup(tx: Tx, groupId: string): Promise<JoinLink[]>;
  create(tx: Tx, link: JoinLink): Promise<void>;
  save(tx: Tx, link: JoinLink): Promise<void>;
}
