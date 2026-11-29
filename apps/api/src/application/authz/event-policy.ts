import type { Event } from '../../domain/event/event.js';
import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { ForbiddenError, NotFoundError } from '../errors.js';

/**
 * Authorization for events (BR-2, BR-3). Like groups, anything the caller may not see is a
 * 404: events in groups they're not in, and other people's drafts.
 */

export const eventNotFound = () =>
  new NotFoundError('EVENT_NOT_FOUND', 'Game night not found, or you cannot see it.');

export function requireVisibleEvent(
  event: Event | null,
  group: Group | null,
  actor: Actor,
): asserts event is Event {
  if (!event || !group || !group.isMember(actor.userId)) throw eventNotFound();
  if (event.status === 'draft' && event.hostId !== actor.userId) throw eventNotFound();
}

export function assertIsHost(event: Event, actor: Actor): void {
  if (event.hostId !== actor.userId) {
    throw new ForbiddenError('NOT_EVENT_HOST', 'Only the host can do that.');
  }
}

/** The host, or the group's owner or admins as moderators (BR-3). */
export function canCancel(event: Event, group: Group, actor: Actor): boolean {
  const role = group.roleOf(actor.userId);
  return event.hostId === actor.userId || role === 'owner' || role === 'admin';
}

export function assertCanCancel(event: Event, group: Group, actor: Actor): void {
  if (!canCancel(event, group, actor)) {
    throw new ForbiddenError(
      'NOT_EVENT_HOST',
      "Only the host or the group's owner and admins can cancel a game night.",
    );
  }
}

export function assertIsInvitee(event: Event, actor: Actor): void {
  if (!event.isInvitee(actor.userId)) {
    throw new ForbiddenError('NOT_INVITED', "You aren't invited to this game night.");
  }
}
