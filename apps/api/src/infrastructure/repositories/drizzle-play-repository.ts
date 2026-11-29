import { and, asc, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import type { PlayRepository } from '../../application/ports/play-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { Play, type Participant } from '../../domain/play/play.js';
import { playParticipants, plays } from '../db/schema.js';
import { asDbTx, type DbTx } from '../db/unit-of-work.js';

type PlayRow = typeof plays.$inferSelect;

async function hydrate(db: DbTx, rows: PlayRow[]): Promise<Play[]> {
  if (rows.length === 0) return [];
  const people = await db
    .select()
    .from(playParticipants)
    .where(
      inArray(
        playParticipants.playId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(playParticipants.playId), asc(playParticipants.seat));
  const byPlay = new Map<string, Participant[]>();
  for (const { playId, seat: _seat, ...p } of people) {
    const list = byPlay.get(playId) ?? [];
    list.push(p);
    byPlay.set(playId, list);
  }
  return rows.map((row) => Play.rehydrate({ ...row, participants: byPlay.get(row.id) ?? [] }));
}

async function writeParticipants(db: DbTx, play: Play): Promise<void> {
  await db
    .insert(playParticipants)
    .values(play.participants.map((p, seat) => ({ ...p, playId: play.id, seat })));
}

export class DrizzlePlayRepository implements PlayRepository {
  async findById(tx: Tx, id: string, opts: { forUpdate?: boolean } = {}): Promise<Play | null> {
    const db = asDbTx(tx);
    const query = db.select().from(plays).where(eq(plays.id, id)).limit(1);
    const [row] = opts.forUpdate ? await query.for('update') : await query;
    return row ? ((await hydrate(db, [row]))[0] ?? null) : null;
  }

  async listForGroup(
    tx: Tx,
    groupId: string,
    query: { eventId?: string; gameId?: string; limit: number; afterId?: string },
  ): Promise<Play[]> {
    const db = asDbTx(tx);
    // Keyset pagination on (played_at, id), continuing after the cursor's play.
    const cursor = query.afterId
      ? db.select({ playedAt: plays.playedAt }).from(plays).where(eq(plays.id, query.afterId))
      : null;
    const rows = await db
      .select()
      .from(plays)
      .where(
        and(
          eq(plays.groupId, groupId),
          query.eventId ? eq(plays.eventId, query.eventId) : undefined,
          query.gameId ? eq(plays.gameId, query.gameId) : undefined,
          cursor
            ? or(
                lt(plays.playedAt, sql`(${cursor})`),
                and(eq(plays.playedAt, sql`(${cursor})`), lt(plays.id, query.afterId!)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(plays.playedAt), desc(plays.id))
      .limit(query.limit);
    return hydrate(db, rows);
  }

  async listRecentForGroups(tx: Tx, groupIds: readonly string[], limit: number): Promise<Play[]> {
    if (groupIds.length === 0) return [];
    const db = asDbTx(tx);
    const rows = await db
      .select()
      .from(plays)
      .where(inArray(plays.groupId, [...groupIds]))
      .orderBy(desc(plays.playedAt), desc(plays.id))
      .limit(limit);
    return hydrate(db, rows);
  }

  async create(tx: Tx, play: Play): Promise<void> {
    const db = asDbTx(tx);
    const { participants: _p, ...row } = play.toProps();
    await db.insert(plays).values(row);
    await writeParticipants(db, play);
  }

  async save(tx: Tx, play: Play): Promise<void> {
    const db = asDbTx(tx);
    const { participants: _p, id, version, createdAt: _c, ...changes } = play.toProps();
    // Callers hold the row lock, so the version always matches; it feeds the ETag.
    const [updated] = await db
      .update(plays)
      .set({ ...changes, version: version + 1 })
      .where(eq(plays.id, id))
      .returning({ version: plays.version });
    await db.delete(playParticipants).where(eq(playParticipants.playId, id));
    await writeParticipants(db, play);
    play.markSaved(updated!.version);
  }

  async delete(tx: Tx, id: string): Promise<void> {
    await asDbTx(tx).delete(plays).where(eq(plays.id, id));
  }
}
