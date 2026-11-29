import { and, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import { StaleGroupError, type GroupRepository } from '../../application/ports/group-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { Group, type Membership } from '../../domain/group/group.js';
import { groupMembers, groups } from '../db/schema.js';
import { asDbTx, type DbTx } from '../db/unit-of-work.js';

type GroupRow = typeof groups.$inferSelect;
type MemberRow = typeof groupMembers.$inferSelect;

const toMembership = (row: MemberRow): Membership => ({
  userId: row.userId,
  role: row.role,
  joinedAt: row.joinedAt,
});

const toDomain = (row: GroupRow, members: MemberRow[]): Group =>
  Group.rehydrate({
    id: row.id,
    name: row.name,
    description: row.description,
    members: members.map(toMembership),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
    version: row.version,
  });

async function membersByGroup(db: DbTx, groupIds: string[]): Promise<Map<string, MemberRow[]>> {
  const map = new Map<string, MemberRow[]>(groupIds.map((id) => [id, []]));
  if (groupIds.length === 0) return map;
  const rows = await db.select().from(groupMembers).where(inArray(groupMembers.groupId, groupIds));
  for (const row of rows) map.get(row.groupId)!.push(row);
  return map;
}

export class DrizzleGroupRepository implements GroupRepository {
  async findById(tx: Tx, id: string): Promise<Group | null> {
    const db = asDbTx(tx);
    const [row] = await db
      .select()
      .from(groups)
      .where(and(eq(groups.id, id), isNull(groups.archivedAt)))
      .limit(1);
    if (!row) return null;
    const members = await membersByGroup(db, [row.id]);
    return toDomain(row, members.get(row.id)!);
  }

  async listForMember(
    tx: Tx,
    userId: string,
    page: { limit: number; afterId?: string },
  ): Promise<Group[]> {
    const db = asDbTx(tx);
    const rows = await db
      .select({ group: groups })
      .from(groups)
      .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
      .where(
        and(
          eq(groupMembers.userId, userId),
          isNull(groups.archivedAt),
          page.afterId ? lt(groups.id, page.afterId) : undefined,
        ),
      )
      .orderBy(desc(groups.id))
      .limit(page.limit);
    const members = await membersByGroup(
      db,
      rows.map((r) => r.group.id),
    );
    return rows.map((r) => toDomain(r.group, members.get(r.group.id)!));
  }

  async create(tx: Tx, group: Group): Promise<void> {
    const db = asDbTx(tx);
    const { members, ...row } = group.toProps();
    await db.insert(groups).values(row);
    await db.insert(groupMembers).values(members.map((m) => ({ groupId: group.id, ...m })));
  }

  async save(tx: Tx, group: Group): Promise<void> {
    const db = asDbTx(tx);
    const { id, members, version, name, description, updatedAt, archivedAt } = group.toProps();

    const [updated] = await db
      .update(groups)
      .set({ name, description, updatedAt, archivedAt, version: version + 1 })
      .where(and(eq(groups.id, id), eq(groups.version, version)))
      .returning({ version: groups.version });
    if (!updated) throw new StaleGroupError(id);

    // Sync memberships with the aggregate. The version check above serializes writers.
    const existing = new Map(
      (await db.select().from(groupMembers).where(eq(groupMembers.groupId, id))).map((r) => [
        r.userId,
        r,
      ]),
    );
    const wanted = new Map(members.map((m) => [m.userId, m]));

    const removed = [...existing.keys()].filter((userId) => !wanted.has(userId));
    if (removed.length > 0) {
      await db
        .delete(groupMembers)
        .where(and(eq(groupMembers.groupId, id), inArray(groupMembers.userId, removed)));
    }
    // Demote before promoting, so the one-owner unique index never sees two owners.
    const changed = members
      .filter((m) => existing.has(m.userId) && existing.get(m.userId)!.role !== m.role)
      .sort((a, b) => Number(a.role === 'owner') - Number(b.role === 'owner'));
    for (const m of changed) {
      await db
        .update(groupMembers)
        .set({ role: m.role })
        .where(and(eq(groupMembers.groupId, id), eq(groupMembers.userId, m.userId)));
    }
    const added = members.filter((m) => !existing.has(m.userId));
    if (added.length > 0) {
      await db.insert(groupMembers).values(added.map((m) => ({ groupId: id, ...m })));
    }

    group.markSaved(updated.version);
  }
}
