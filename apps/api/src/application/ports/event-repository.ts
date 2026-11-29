import type { Event } from '../../domain/event/event.js';
import type { Tx } from './unit-of-work.js';

/** Thrown by `save` when the event changed since it was loaded. */
export class StaleEventError extends Error {}

export type EventScope = 'upcoming' | 'past';

export interface EventRepository {
  /**
   * With `forUpdate`, the event row stays locked until the transaction ends. Every command
   * loads this way, so concurrent writers (say, ten people answering the poll at once)
   * queue up instead of failing.
   */
  findById(tx: Tx, id: string, opts?: { forUpdate?: boolean }): Promise<Event | null>;
  /**
   * A group's events, newest first. `upcoming` = draft (only the viewer's own), date_polling
   * and scheduled; `past` = completed and cancelled.
   */
  listForGroup(
    tx: Tx,
    groupId: string,
    query: { viewerId: string; scope: EventScope; limit: number; afterId?: string },
  ): Promise<Event[]>;
  /** Draft, polling and scheduled events of a group, locked for update. */
  listOpenForGroup(tx: Tx, groupId: string): Promise<Event[]>;
  /** Polling and scheduled events the user is invited to, plus drafts they host. Not locked. */
  listOpenForUser(tx: Tx, userId: string): Promise<Event[]>;
  create(tx: Tx, event: Event): Promise<void>;
  /** Persist everything and bump the version (host changes). Throws StaleEventError. */
  save(tx: Tx, event: Event): Promise<void>;
  /** Persist one invitee's availability and RSVP only. The version is unchanged. */
  saveResponses(tx: Tx, event: Event, userId: string): Promise<void>;
  delete(tx: Tx, id: string): Promise<void>;
}
