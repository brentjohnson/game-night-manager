import { and, desc, eq, inArray, lt, ne, or } from 'drizzle-orm';
import {
  StaleEventError,
  type EventRepository,
  type EventScope,
} from '../../application/ports/event-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { Event, type EventStatus } from '../../domain/event/event.js';
import { availabilityResponses, eventDateOptions, eventInvitees, events } from '../db/schema.js';
import { asDbTx, type DbTx } from '../db/unit-of-work.js';

type EventRow = typeof events.$inferSelect;

const SCOPES: Record<EventScope, EventStatus[]> = {
  upcoming: ['draft', 'date_polling', 'scheduled'],
  past: ['completed', 'cancelled'],
};

/** Load the children of several events at once and assemble aggregates. */
async function hydrate(db: DbTx, rows: EventRow[]): Promise<Event[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [options, invitees, answers] = await Promise.all([
    db.select().from(eventDateOptions).where(inArray(eventDateOptions.eventId, ids)),
    db.select().from(eventInvitees).where(inArray(eventInvitees.eventId, ids)),
    db.select().from(availabilityResponses).where(inArray(availabilityResponses.eventId, ids)),
  ]);
  return rows.map((row) =>
    Event.rehydrate({
      ...row,
      dateOptions: options
        .filter((o) => o.eventId === row.id)
        .map(({ id, startsAt, endsAt }) => ({ id, startsAt, endsAt })),
      invitees: invitees
        .filter((i) => i.eventId === row.id)
        .map(({ userId, rsvp, rsvpAt }) => ({ userId, rsvp, rsvpAt })),
      availability: answers
        .filter((a) => a.eventId === row.id)
        .map(({ dateOptionId, userId, availability, updatedAt }) => ({
          dateOptionId,
          userId,
          availability,
          updatedAt,
        })),
    }),
  );
}

export class DrizzleEventRepository implements EventRepository {
  async findById(tx: Tx, id: string, opts: { forUpdate?: boolean } = {}): Promise<Event | null> {
    const db = asDbTx(tx);
    const query = db.select().from(events).where(eq(events.id, id)).limit(1);
    const [row] = opts.forUpdate ? await query.for('update') : await query;
    return row ? ((await hydrate(db, [row]))[0] ?? null) : null;
  }

  async listForGroup(
    tx: Tx,
    groupId: string,
    query: { viewerId: string; scope: EventScope; limit: number; afterId?: string },
  ): Promise<Event[]> {
    const db = asDbTx(tx);
    const rows = await db
      .select()
      .from(events)
      .where(
        and(
          eq(events.groupId, groupId),
          inArray(events.status, SCOPES[query.scope]),
          // Drafts are visible only to their host.
          or(ne(events.status, 'draft'), eq(events.hostId, query.viewerId)),
          query.afterId ? lt(events.id, query.afterId) : undefined,
        ),
      )
      .orderBy(desc(events.id))
      .limit(query.limit);
    return hydrate(db, rows);
  }

  async listOpenForGroup(tx: Tx, groupId: string): Promise<Event[]> {
    const db = asDbTx(tx);
    const rows = await db
      .select()
      .from(events)
      .where(and(eq(events.groupId, groupId), inArray(events.status, SCOPES.upcoming)))
      .for('update');
    return hydrate(db, rows);
  }

  async create(tx: Tx, event: Event): Promise<void> {
    const db = asDbTx(tx);
    const { dateOptions: _o, invitees: _i, availability: _a, ...row } = event.toProps();
    await db.insert(events).values(row);
    await this.writeChildren(db, event);
  }

  async save(tx: Tx, event: Event): Promise<void> {
    const db = asDbTx(tx);
    const {
      id,
      version,
      dateOptions: _o,
      invitees: _i,
      availability: _a,
      createdAt: _c,
      ...changes
    } = event.toProps();
    const [updated] = await db
      .update(events)
      .set({ ...changes, version: version + 1 })
      .where(and(eq(events.id, id), eq(events.version, version)))
      .returning({ version: events.version });
    if (!updated) throw new StaleEventError(id);

    // Children are small, so replace them wholesale inside the transaction.
    await db.delete(availabilityResponses).where(eq(availabilityResponses.eventId, id));
    await db.delete(eventInvitees).where(eq(eventInvitees.eventId, id));
    await db.delete(eventDateOptions).where(eq(eventDateOptions.eventId, id));
    await this.writeChildren(db, event);
    event.markSaved(updated.version);
  }

  async saveResponses(tx: Tx, event: Event, userId: string): Promise<void> {
    const db = asDbTx(tx);
    const invitee = event.invitees.find((i) => i.userId === userId);
    if (invitee) {
      await db
        .update(eventInvitees)
        .set({ rsvp: invitee.rsvp, rsvpAt: invitee.rsvpAt })
        .where(and(eq(eventInvitees.eventId, event.id), eq(eventInvitees.userId, userId)));
    }
    await db
      .delete(availabilityResponses)
      .where(
        and(eq(availabilityResponses.eventId, event.id), eq(availabilityResponses.userId, userId)),
      );
    const answers = event.answersOf(userId);
    if (answers.length > 0) {
      await db
        .insert(availabilityResponses)
        .values(answers.map((a) => ({ ...a, eventId: event.id })));
    }
  }

  async delete(tx: Tx, id: string): Promise<void> {
    await asDbTx(tx).delete(events).where(eq(events.id, id));
  }

  private async writeChildren(db: DbTx, event: Event): Promise<void> {
    const { id: eventId, dateOptions, invitees, availability } = event.toProps();
    if (dateOptions.length > 0) {
      await db.insert(eventDateOptions).values(dateOptions.map((o) => ({ ...o, eventId })));
    }
    if (invitees.length > 0) {
      await db.insert(eventInvitees).values(invitees.map((i) => ({ ...i, eventId })));
    }
    if (availability.length > 0) {
      await db.insert(availabilityResponses).values(availability.map((a) => ({ ...a, eventId })));
    }
  }
}
