import { Event } from '../../domain/event/event.js';
import type { GameMode, VoteMethod } from '../../domain/event/game-selection.js';
import type { Actor } from '../auth.js';
import { requireGroupMember } from '../authz/group-policy.js';
import { requireVisibleGames } from '../games/shared.js';
import type { IdGenerator } from '../ports/id-generator.js';
import { assertMembers, buildEventView, saveEvent, type EventDeps } from './shared.js';
import type { EventView } from './views.js';

export interface CreateEventCommand {
  groupId: string;
  title?: string;
  description?: string | null;
  location?: string | null;
  timeZone?: string;
  /** Omit to invite every member. */
  inviteeIds?: string[];
  dateOptions?: { startsAt: Date; endsAt?: Date | null }[];
  availabilityDeadline?: Date | null;
  gameMode?: GameMode;
  voteMethod?: VoteMethod;
  votingDeadline?: Date | null;
  liveResults?: boolean;
  /** The night's games (`fixed`) or the shortlist (`host_list`). */
  gameIds?: string[];
  publish?: boolean;
}

/** Any member may host (BR-2). */
export class CreateEvent {
  constructor(private readonly deps: EventDeps & { ids: IdGenerator }) {}

  async execute(actor: Actor, cmd: CreateEventCommand): Promise<EventView> {
    const { uow, groups, users, events, games, clock, ids } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      const inviteeIds = cmd.inviteeIds ?? group.members.map((m) => m.userId);
      assertMembers(group, inviteeIds);
      const host = (await users.findById(tx, actor.userId))!;

      const now = clock.now();
      const event = Event.create({
        id: ids.newId(),
        groupId: group.id,
        hostId: actor.userId,
        title: cmd.title,
        description: cmd.description,
        location: cmd.location,
        timeZone: cmd.timeZone ?? host.timeZone,
        inviteeIds,
        dateOptions: (cmd.dateOptions ?? []).map((o) => ({
          id: ids.newId(),
          startsAt: o.startsAt,
          endsAt: o.endsAt ?? null,
        })),
        availabilityDeadline: cmd.availabilityDeadline,
        gameSelection: {
          mode: cmd.gameMode,
          voteMethod: cmd.voteMethod,
          votingDeadline: cmd.votingDeadline,
          liveResults: cmd.liveResults,
        },
        now,
      });
      const gameIds = cmd.gameIds ?? [];
      if (gameIds.length > 0) {
        await requireVisibleGames(games, tx, gameIds, actor.userId);
        if (event.gameSelection.mode === 'host_list') {
          for (const gameId of gameIds) {
            event.addCandidate(
              { id: ids.newId(), gameId, addedById: actor.userId, createdAt: now },
              now,
            );
          }
        } else {
          event.selectGames(gameIds, now);
        }
      }
      await events.create(tx, event);
      if (cmd.publish) {
        event.publish(now);
        await saveEvent(events, tx, event);
        await this.deps.notifier.notify(tx, {
          type: 'event_invite',
          actorId: actor.userId,
          group,
          event,
        });
      }
      return buildEventView(this.deps, tx, event, group, actor.userId);
    });
  }
}
