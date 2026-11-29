import type { Event } from '../../domain/event/event.js';
import { Play, type ParticipantInput } from '../../domain/play/play.js';
import type { Actor } from '../auth.js';
import { requireGroupMember } from '../authz/group-policy.js';
import { eventNotFound, requireVisibleEvent } from '../authz/event-policy.js';
import { ConflictError, PreconditionFailedError } from '../errors.js';
import { saveEvent } from '../events/shared.js';
import { requireVisibleGames } from '../games/shared.js';
import { decodeCursor, DEFAULT_PAGE_SIZE, toPage, type Page } from '../pagination.js';
import type { Tx } from '../ports/unit-of-work.js';
import {
  assertCanEditPlay,
  assertParticipantsAreMembers,
  buildPlayViews,
  loadVisiblePlay,
  type LogPlayDeps,
  type PlayDeps,
  type PlayView,
} from './shared.js';

async function viewOf(deps: PlayDeps, tx: Tx, play: Play, actor: Actor, known: Event[] = []) {
  const group = (await deps.groups.findById(tx, play.groupId))!;
  const [view] = await buildPlayViews(deps, tx, [play], group, actor, known);
  return view!;
}

export interface LogPlayCommand {
  groupId: string;
  eventId?: string;
  gameId: string;
  playedAt?: Date;
  durationMinutes?: number | null;
  notes?: string | null;
  participants: ParticipantInput[];
}

/**
 * Any member can log a play (feature doc §4.8.1). Against a game night, it must have started;
 * logging the first play of a scheduled night that has started marks it completed (§4.5.2).
 */
export class LogPlay {
  constructor(private readonly deps: LogPlayDeps) {}

  execute(actor: Actor, cmd: LogPlayCommand): Promise<PlayView> {
    const { uow, groups, events, games, plays, clock, ids } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      const now = clock.now();

      let event: Event | null = null;
      if (cmd.eventId) {
        event = await events.findById(tx, cmd.eventId, { forUpdate: true });
        requireVisibleEvent(event, group, actor);
        if (event.groupId !== group.id) throw eventNotFound();
        const started =
          event.confirmedDate && event.confirmedDate.startsAt.getTime() <= now.getTime();
        if (event.status === 'scheduled' && started) {
          event.complete(now);
          await saveEvent(events, tx, event);
        } else if (event.status !== 'completed') {
          throw new ConflictError(
            'EVENT_NOT_PLAYED',
            'Plays can be logged once the game night has started.',
          );
        }
      }

      await requireVisibleGames(games, tx, [cmd.gameId], actor.userId);
      assertParticipantsAreMembers(group, cmd.participants);
      const play = Play.log({
        id: ids.newId(),
        groupId: group.id,
        eventId: event?.id ?? null,
        gameId: cmd.gameId,
        playedAt: cmd.playedAt ?? event?.confirmedDate?.startsAt ?? now,
        durationMinutes: cmd.durationMinutes,
        notes: cmd.notes,
        participants: cmd.participants,
        recordedById: actor.userId,
        now,
      });
      await plays.create(tx, play);
      return viewOf(this.deps, tx, play, actor, event ? [event] : []);
    });
  }
}

export class GetPlay {
  constructor(private readonly deps: PlayDeps) {}

  execute(actor: Actor, playId: string): Promise<PlayView> {
    return this.deps.uow.run(async (tx) => {
      const { play } = await loadVisiblePlay(this.deps, tx, actor, playId);
      return viewOf(this.deps, tx, play, actor);
    });
  }
}

export class ListGroupPlays {
  constructor(private readonly deps: PlayDeps) {}

  execute(
    actor: Actor,
    query: { groupId: string; eventId?: string; gameId?: string; limit?: number; cursor?: string },
  ): Promise<Page<PlayView>> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const afterId = decodeCursor(query.cursor);
    return this.deps.uow.run(async (tx) => {
      const group = await this.deps.groups.findById(tx, query.groupId);
      requireGroupMember(group, actor);
      const rows = await this.deps.plays.listForGroup(tx, group.id, {
        eventId: query.eventId,
        gameId: query.gameId,
        limit: limit + 1,
        afterId,
      });
      const page = toPage(rows, limit);
      return {
        items: await buildPlayViews(this.deps, tx, page.items, group, actor),
        nextCursor: page.nextCursor,
      };
    });
  }
}

export interface UpdatePlayCommand {
  playId: string;
  gameId?: string;
  playedAt?: Date;
  durationMinutes?: number | null;
  notes?: string | null;
  participants?: ParticipantInput[];
  expectedVersion?: number;
}

export class UpdatePlay {
  constructor(private readonly deps: PlayDeps) {}

  execute(actor: Actor, cmd: UpdatePlayCommand): Promise<PlayView> {
    const { uow, events, games, plays, clock } = this.deps;
    return uow.run(async (tx) => {
      const { play, group } = await loadVisiblePlay(this.deps, tx, actor, cmd.playId, {
        forUpdate: true,
      });
      const event = play.eventId ? await events.findById(tx, play.eventId) : null;
      assertCanEditPlay(play, group, event, actor);
      if (cmd.expectedVersion !== undefined && cmd.expectedVersion !== play.version) {
        throw new PreconditionFailedError();
      }
      if (cmd.gameId !== undefined && cmd.gameId !== play.gameId) {
        await requireVisibleGames(games, tx, [cmd.gameId], actor.userId);
      }
      if (cmd.participants) {
        assertParticipantsAreMembers(group, cmd.participants, play.memberIds());
      }
      play.edit(
        {
          gameId: cmd.gameId,
          playedAt: cmd.playedAt,
          durationMinutes: cmd.durationMinutes,
          notes: cmd.notes,
          participants: cmd.participants,
        },
        clock.now(),
      );
      await plays.save(tx, play);
      return viewOf(this.deps, tx, play, actor, event ? [event] : []);
    });
  }
}

export class DeletePlay {
  constructor(private readonly deps: PlayDeps) {}

  async execute(actor: Actor, playId: string): Promise<void> {
    await this.deps.uow.run(async (tx) => {
      const { play, group } = await loadVisiblePlay(this.deps, tx, actor, playId, {
        forUpdate: true,
      });
      const event = play.eventId ? await this.deps.events.findById(tx, play.eventId) : null;
      assertCanEditPlay(play, group, event, actor);
      await this.deps.plays.delete(tx, play.id);
    });
  }
}
