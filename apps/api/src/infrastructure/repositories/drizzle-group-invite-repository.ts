import { and, desc, eq } from 'drizzle-orm';
import {
  InviteAlreadyPendingError,
  type GroupInviteRepository,
} from '../../application/ports/group-invite-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { GroupInvite } from '../../domain/group/group-invite.js';
import { uniqueViolation } from '../db/client.js';
import { groupInvites } from '../db/schema.js';
import { asDbTx } from '../db/unit-of-work.js';

const toDomain = (row: typeof groupInvites.$inferSelect): GroupInvite =>
  GroupInvite.rehydrate({ ...row });

export class DrizzleGroupInviteRepository implements GroupInviteRepository {
  async findById(tx: Tx, id: string): Promise<GroupInvite | null> {
    const [row] = await asDbTx(tx)
      .select()
      .from(groupInvites)
      .where(eq(groupInvites.id, id))
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async findPending(tx: Tx, groupId: string, inviteeId: string): Promise<GroupInvite | null> {
    const [row] = await asDbTx(tx)
      .select()
      .from(groupInvites)
      .where(
        and(
          eq(groupInvites.groupId, groupId),
          eq(groupInvites.inviteeId, inviteeId),
          eq(groupInvites.status, 'pending'),
        ),
      )
      .limit(1);
    return row ? toDomain(row) : null;
  }

  async listPendingForGroup(tx: Tx, groupId: string): Promise<GroupInvite[]> {
    const rows = await asDbTx(tx)
      .select()
      .from(groupInvites)
      .where(and(eq(groupInvites.groupId, groupId), eq(groupInvites.status, 'pending')))
      .orderBy(desc(groupInvites.id));
    return rows.map(toDomain);
  }

  async listPendingForInvitee(tx: Tx, inviteeId: string): Promise<GroupInvite[]> {
    const rows = await asDbTx(tx)
      .select()
      .from(groupInvites)
      .where(and(eq(groupInvites.inviteeId, inviteeId), eq(groupInvites.status, 'pending')))
      .orderBy(desc(groupInvites.id));
    return rows.map(toDomain);
  }

  async create(tx: Tx, invite: GroupInvite): Promise<void> {
    try {
      await asDbTx(tx).insert(groupInvites).values(invite.toProps());
    } catch (err) {
      if (uniqueViolation(err)) throw new InviteAlreadyPendingError(invite.id, { cause: err });
      throw err;
    }
  }

  async save(tx: Tx, invite: GroupInvite): Promise<void> {
    const { id, status, respondedAt } = invite.toProps();
    await asDbTx(tx)
      .update(groupInvites)
      .set({ status, respondedAt })
      .where(eq(groupInvites.id, id));
  }
}
