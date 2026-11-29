import { desc, eq, or } from 'drizzle-orm';
import type { JoinLinkRepository } from '../../application/ports/join-link-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { JoinLink } from '../../domain/group/join-link.js';
import { groupJoinLinks } from '../db/schema.js';
import { asDbTx } from '../db/unit-of-work.js';

const toDomain = (row: typeof groupJoinLinks.$inferSelect): JoinLink =>
  JoinLink.rehydrate({ ...row });

export class DrizzleJoinLinkRepository implements JoinLinkRepository {
  async findById(tx: Tx, id: string): Promise<JoinLink | null> {
    const [row] = await asDbTx(tx)
      .select()
      .from(groupJoinLinks)
      .where(eq(groupJoinLinks.id, id))
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async findBySecretHash(
    tx: Tx,
    hash: string,
    opts: { forUpdate?: boolean } = {},
  ): Promise<JoinLink | null> {
    const query = asDbTx(tx)
      .select()
      .from(groupJoinLinks)
      .where(or(eq(groupJoinLinks.tokenHash, hash), eq(groupJoinLinks.codeHash, hash)))
      .limit(1);
    const [row] = opts.forUpdate ? await query.for('update') : await query;
    return row ? toDomain(row) : null;
  }

  async listForGroup(tx: Tx, groupId: string): Promise<JoinLink[]> {
    const rows = await asDbTx(tx)
      .select()
      .from(groupJoinLinks)
      .where(eq(groupJoinLinks.groupId, groupId))
      .orderBy(desc(groupJoinLinks.id));
    return rows.map(toDomain);
  }

  async create(tx: Tx, link: JoinLink): Promise<void> {
    await asDbTx(tx).insert(groupJoinLinks).values(link.toProps());
  }

  async save(tx: Tx, link: JoinLink): Promise<void> {
    const { id, useCount, revokedAt } = link.toProps();
    await asDbTx(tx)
      .update(groupJoinLinks)
      .set({ useCount, revokedAt })
      .where(eq(groupJoinLinks.id, id));
  }
}
