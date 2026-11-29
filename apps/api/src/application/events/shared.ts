import type { Event } from '../../domain/event/event.js';
import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { requireVisibleEvent } from '../authz/event-policy.js';
import { BadRequestError, ConflictError, PreconditionFailedError } from '../errors.js';
import type { Clock } from '../ports/clock.js';
import { StaleEventError, type EventRepository } from '../ports/event-repository.js';
import type { Notifier } from '../notifications/notifier.js';
import type { GameRepository } from '../ports/game-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { Tx, UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import { gamesById } from '../games/shared.js';
import { usersById } from '../groups/shared.js';
import type { EventView } from './views.js';

export interface EventDeps {
  uow: UnitOfWork;
  events: EventRepository;
  groups: GroupRepository;
  users: UserRepository;
  games: GameRepository;
  notifier: Notifier;
  clock: Clock;
}

/** Load an event and its group for the caller, or 404. */
export async function loadVisibleEvent(
  deps: Pick<EventDeps, 'events' | 'groups'>,
  tx: Tx,
  actor: Actor,
  eventId: string,
  opts: { forUpdate?: boolean } = {},
): Promise<{ event: Event; group: Group }> {
  const event = await deps.events.findById(tx, eventId, opts);
  const group = event ? await deps.groups.findById(tx, event.groupId) : null;
  requireVisibleEvent(event, group, actor);
  return { event, group: group! };
}

export async function buildEventView(
  deps: Pick<EventDeps, 'users' | 'games'>,
  tx: Tx,
  event: Event,
  group: Group,
  viewerId: string,
): Promise<EventView> {
  const selection = event.gameSelection;
  const [people, games] = await Promise.all([
    usersById(deps.users, tx, [
      event.hostId,
      ...event.invitees.map((i) => i.userId),
      ...selection.candidates.map((c) => c.addedById),
    ]),
    gamesById(deps.games, tx, selection.gameIds),
  ]);
  return { event, group, people, games, viewerId };
}

/** BR-1: invitees must be current members of the event's group. */
export function assertMembers(group: Group, userIds: readonly string[]): void {
  const outsider = userIds.find((id) => !group.isMember(id));
  if (outsider) {
    throw new BadRequestError('INVITEE_NOT_MEMBER', 'Only members of the group can be invited.');
  }
}

/**
 * The common shape of an event command: lock and load, authorize and mutate, save, and
 * return the updated view. `save: 'responses'` persists only the actor's answers and RSVP.
 */
export async function runEventCommand(
  deps: EventDeps,
  actor: Actor,
  eventId: string,
  work: (ctx: { event: Event; group: Group; now: Date; tx: Tx }) => void | Promise<void>,
  opts: { save?: 'event' | 'responses'; expectedVersion?: number } = {},
): Promise<EventView> {
  return deps.uow.run(async (tx) => {
    const { event, group } = await loadVisibleEvent(deps, tx, actor, eventId, { forUpdate: true });
    if (opts.expectedVersion !== undefined && opts.expectedVersion !== event.version) {
      throw new PreconditionFailedError();
    }
    await work({ event, group, now: deps.clock.now(), tx });
    if (opts.save === 'responses') {
      await deps.events.saveResponses(tx, event, actor.userId);
    } else {
      await saveEvent(deps.events, tx, event);
    }
    return buildEventView(deps, tx, event, group, actor.userId);
  });
}

export async function saveEvent(events: EventRepository, tx: Tx, event: Event): Promise<void> {
  try {
    await events.save(tx, event);
  } catch (err) {
    // Commands hold a row lock, so this only happens if something skipped the lock.
    if (err instanceof StaleEventError) {
      throw new ConflictError('EVENT_CHANGED', 'This game night changed meanwhile. Please retry.');
    }
    throw err;
  }
}
