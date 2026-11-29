import type { GameMode, VoteMethod } from '../../domain/event/game-selection.js';
import type { Actor } from '../auth.js';
import { assertIsHost } from '../authz/event-policy.js';
import { NotFoundError } from '../errors.js';
import type { IdGenerator } from '../ports/id-generator.js';
import { assertMembers, runEventCommand, type EventDeps } from './shared.js';
import type { EventView } from './views.js';

export interface UpdateEventCommand {
  eventId: string;
  title?: string;
  description?: string | null;
  location?: string | null;
  timeZone?: string;
  availabilityDeadline?: Date | null;
  gameMode?: GameMode;
  voteMethod?: VoteMethod;
  votingDeadline?: Date | null;
  liveResults?: boolean;
  /** From If-Match. */
  expectedVersion?: number;
}

export class UpdateEvent {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, cmd: UpdateEventCommand): Promise<EventView> {
    const {
      eventId,
      expectedVersion,
      gameMode,
      voteMethod,
      votingDeadline,
      liveResults,
      ...changes
    } = cmd;
    const settings = { mode: gameMode, voteMethod, votingDeadline, liveResults };
    return runEventCommand(
      this.deps,
      actor,
      eventId,
      ({ event, now }) => {
        assertIsHost(event, actor);
        if (Object.values(changes).some((v) => v !== undefined)) event.edit(changes, now);
        if (Object.values(settings).some((v) => v !== undefined)) {
          event.configureGameSelection(settings, now);
        }
      },
      { expectedVersion },
    );
  }
}

export class ReplaceInvitees {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, cmd: { eventId: string; userIds: string[] }): Promise<EventView> {
    return runEventCommand(this.deps, actor, cmd.eventId, async ({ event, group, now, tx }) => {
      assertIsHost(event, actor);
      assertMembers(group, cmd.userIds);
      const before = new Set(event.invitees.map((i) => i.userId));
      event.setInvitees(cmd.userIds, now);
      const added = event.invitees.map((i) => i.userId).filter((id) => !before.has(id));
      if (event.status !== 'draft' && added.length > 0) {
        await this.deps.notifier.notify(tx, {
          type: 'event_invite',
          actorId: actor.userId,
          group,
          event,
          recipientIds: added,
        });
      }
    });
  }
}

export class AddDateOption {
  constructor(private readonly deps: EventDeps & { ids: IdGenerator }) {}

  execute(
    actor: Actor,
    cmd: { eventId: string; startsAt: Date; endsAt?: Date | null },
  ): Promise<EventView> {
    return runEventCommand(this.deps, actor, cmd.eventId, ({ event, now }) => {
      assertIsHost(event, actor);
      event.addDateOption(
        { id: this.deps.ids.newId(), startsAt: cmd.startsAt, endsAt: cmd.endsAt ?? null },
        now,
      );
    });
  }
}

export class RemoveDateOption {
  constructor(private readonly deps: EventDeps) {}

  async execute(actor: Actor, cmd: { eventId: string; optionId: string }): Promise<void> {
    await runEventCommand(this.deps, actor, cmd.eventId, ({ event, now }) => {
      assertIsHost(event, actor);
      if (!event.dateOptions.some((o) => o.id === cmd.optionId)) {
        throw new NotFoundError('DATE_OPTION_NOT_FOUND', 'That date is not part of this event.');
      }
      event.removeDateOption(cmd.optionId, now);
    });
  }
}
