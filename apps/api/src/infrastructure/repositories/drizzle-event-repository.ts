import { and, asc, desc, eq, inArray, lt, ne, or } from 'drizzle-orm';
import {
  StaleEventError,
  type EventRepository,
  type EventScope,
} from '../../application/ports/event-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { Event, type EventProps, type EventStatus } from '../../domain/event/event.js';
import type { Ballot } from '../../domain/event/game-selection.js';
import {
  availabilityResponses,
  ballotEntries,
  ballots,
  eventCandidates,
  eventDateOptions,
  eventInvitees,
  events,
  eventSelectedGames,
} from '../db/schema.js';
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
  const [options, invitees, answers, candidates, ballotRows, entries, selected] = await Promise.all(
    [
      db.select().from(eventDateOptions).where(inArray(eventDateOptions.eventId, ids)),
      db.select().from(eventInvitees).where(inArray(eventInvitees.eventId, ids)),
      db.select().from(availabilityResponses).where(inArray(availabilityResponses.eventId, ids)),
      db.select().from(eventCandidates).where(inArray(eventCandidates.eventId, ids)),
      db.select().from(ballots).where(inArray(ballots.eventId, ids)),
      db.select().from(ballotEntries).where(inArray(ballotEntries.eventId, ids)),
      db
        .select()
        .from(eventSelectedGames)
        .where(inArray(eventSelectedGames.eventId, ids))
        .orderBy(asc(eventSelectedGames.position)),
    ],
  );
  return rows.map(
    ({ gameMode, voteMethod, gameSelectionStatus, votingDeadline, liveResults, ...row }) =>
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
        gameSelection: {
          mode: gameMode,
          voteMethod,
          status: gameSelectionStatus,
          votingDeadline,
          liveResults,
          candidates: candidates
            .filter((c) => c.eventId === row.id)
            .map(({ id, gameId, addedById, createdAt }) => ({ id, gameId, addedById, createdAt })),
          ballots: ballotRows
            .filter((b) => b.eventId === row.id)
            .map(({ userId, method, updatedAt }) => ({
              userId,
              method,
              updatedAt,
              approvedCandidateIds: entries
                .filter((e) => e.eventId === row.id && e.userId === userId)
                .map((e) => e.candidateId),
            })),
          selectedGameIds: selected.filter((g) => g.eventId === row.id).map((g) => g.gameId),
        },
      }),
  );
}

/** The `events` row for an aggregate: scalar fields plus the game selection settings. */
function eventRow(props: Readonly<EventProps>) {
  const {
    dateOptions: _o,
    invitees: _i,
    availability: _a,
    gameSelection: { mode, voteMethod, status, votingDeadline, liveResults },
    ...row
  } = props;
  return {
    ...row,
    gameMode: mode,
    voteMethod,
    gameSelectionStatus: status,
    votingDeadline,
    liveResults,
  };
}

async function insertBallots(
  db: DbTx,
  eventId: string,
  list: readonly Readonly<Ballot>[],
): Promise<void> {
  if (list.length === 0) return;
  await db
    .insert(ballots)
    .values(list.map(({ userId, method, updatedAt }) => ({ eventId, userId, method, updatedAt })));
  const entries = list.flatMap((b) =>
    b.approvedCandidateIds.map((candidateId) => ({
      eventId,
      userId: b.userId,
      candidateId,
      value: 1,
    })),
  );
  if (entries.length > 0) await db.insert(ballotEntries).values(entries);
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

  async listOpenForUser(tx: Tx, userId: string): Promise<Event[]> {
    const db = asDbTx(tx);
    const rows = await db
      .select({ event: events })
      .from(events)
      .innerJoin(
        eventInvitees,
        and(eq(eventInvitees.eventId, events.id), eq(eventInvitees.userId, userId)),
      )
      .where(
        and(
          inArray(events.status, SCOPES.upcoming),
          or(ne(events.status, 'draft'), eq(events.hostId, userId)),
        ),
      );
    return hydrate(
      db,
      rows.map((r) => r.event),
    );
  }

  async create(tx: Tx, event: Event): Promise<void> {
    const db = asDbTx(tx);
    await db.insert(events).values(eventRow(event.toProps()));
    await this.writeChildren(db, event);
  }

  async save(tx: Tx, event: Event): Promise<void> {
    const db = asDbTx(tx);
    const { id, version, createdAt: _c, ...changes } = eventRow(event.toProps());
    const [updated] = await db
      .update(events)
      .set({ ...changes, version: version + 1 })
      .where(and(eq(events.id, id), eq(events.version, version)))
      .returning({ version: events.version });
    if (!updated) throw new StaleEventError(id);

    // Children are small, so replace them wholesale inside the transaction.
    // Ballots (and their entries, by cascade) go before the candidates they point at.
    await db.delete(ballots).where(eq(ballots.eventId, id));
    await db.delete(eventCandidates).where(eq(eventCandidates.eventId, id));
    await db.delete(eventSelectedGames).where(eq(eventSelectedGames.eventId, id));
    await db.delete(availabilityResponses).where(eq(availabilityResponses.eventId, id));
    await db.delete(eventInvitees).where(eq(eventInvitees.eventId, id));
    await db.delete(eventDateOptions).where(eq(eventDateOptions.eventId, id));
    await this.writeChildren(db, event);
    event.markSaved(updated.version);
  }

  /** One invitee's responses: RSVP, availability and ballot. Leaves the version alone. */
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
    await db.delete(ballots).where(and(eq(ballots.eventId, event.id), eq(ballots.userId, userId)));
    const ballot = event.gameSelection.ballotOf(userId);
    if (ballot) await insertBallots(db, event.id, [ballot]);
  }

  async delete(tx: Tx, id: string): Promise<void> {
    await asDbTx(tx).delete(events).where(eq(events.id, id));
  }

  private async writeChildren(db: DbTx, event: Event): Promise<void> {
    const { id: eventId, dateOptions, invitees, availability, gameSelection } = event.toProps();
    if (dateOptions.length > 0) {
      await db.insert(eventDateOptions).values(dateOptions.map((o) => ({ ...o, eventId })));
    }
    if (invitees.length > 0) {
      await db.insert(eventInvitees).values(invitees.map((i) => ({ ...i, eventId })));
    }
    if (availability.length > 0) {
      await db.insert(availabilityResponses).values(availability.map((a) => ({ ...a, eventId })));
    }
    if (gameSelection.candidates.length > 0) {
      await db
        .insert(eventCandidates)
        .values(gameSelection.candidates.map((c) => ({ ...c, eventId })));
    }
    await insertBallots(db, eventId, gameSelection.ballots);
    if (gameSelection.selectedGameIds.length > 0) {
      await db
        .insert(eventSelectedGames)
        .values(
          gameSelection.selectedGameIds.map((gameId, position) => ({ eventId, gameId, position })),
        );
    }
  }
}
