import type { Actor } from '../auth.js';
import { assertCanCancel, assertIsHost } from '../authz/event-policy.js';
import { ConflictError } from '../errors.js';
import { loadVisibleEvent, runEventCommand, type EventDeps } from './shared.js';
import type { EventView } from './views.js';

/** Host transitions through the event lifecycle (feature doc §4.5.2, BR-3). */

export class PublishEvent {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, eventId: string): Promise<EventView> {
    return runEventCommand(this.deps, actor, eventId, async ({ event, group, now, tx }) => {
      assertIsHost(event, actor);
      event.publish(now);
      await this.deps.notifier.notify(tx, {
        type: 'event_invite',
        actorId: actor.userId,
        group,
        event,
      });
    });
  }
}

export class ConfirmDate {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, cmd: { eventId: string; dateOptionId: string }): Promise<EventView> {
    return runEventCommand(this.deps, actor, cmd.eventId, async ({ event, group, now, tx }) => {
      assertIsHost(event, actor);
      event.confirmDate(cmd.dateOptionId, now);
      await this.deps.notifier.notify(tx, {
        type: 'date_confirmed',
        actorId: actor.userId,
        group,
        event,
      });
    });
  }
}

export class CancelEvent {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, eventId: string): Promise<EventView> {
    return runEventCommand(this.deps, actor, eventId, async ({ event, group, now, tx }) => {
      assertCanCancel(event, group, actor);
      const wasDraft = event.status === 'draft';
      event.cancel(now);
      if (!wasDraft) {
        await this.deps.notifier.notify(tx, {
          type: 'event_cancelled',
          actorId: actor.userId,
          group,
          event,
        });
      }
    });
  }
}

export class CompleteEvent {
  constructor(private readonly deps: EventDeps) {}

  execute(actor: Actor, eventId: string): Promise<EventView> {
    return runEventCommand(this.deps, actor, eventId, ({ event, now }) => {
      assertIsHost(event, actor);
      event.complete(now);
    });
  }
}

/** Only drafts can be deleted; published events are cancelled so invitees see what happened. */
export class DeleteEvent {
  constructor(private readonly deps: EventDeps) {}

  async execute(actor: Actor, eventId: string): Promise<void> {
    await this.deps.uow.run(async (tx) => {
      const { event } = await loadVisibleEvent(this.deps, tx, actor, eventId, { forUpdate: true });
      assertIsHost(event, actor);
      if (event.status !== 'draft') {
        throw new ConflictError(
          'EVENT_NOT_DRAFT',
          'Only drafts can be deleted. Cancel the game night instead.',
        );
      }
      await this.deps.events.delete(tx, event.id);
    });
  }
}
