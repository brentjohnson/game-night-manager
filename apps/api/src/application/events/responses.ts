import type { Availability } from '../../domain/event/event.js';
import type { Actor } from '../auth.js';
import { assertIsInvitee } from '../authz/event-policy.js';
import { runEventCommand, type EventDeps } from './shared.js';
import type { EventView } from './views.js';

/** Invitee answers. They don't bump the event's version (ETag), which tracks host edits. */

export class SetAvailability {
  constructor(private readonly deps: EventDeps) {}

  execute(
    actor: Actor,
    cmd: { eventId: string; answers: { dateOptionId: string; availability: Availability }[] },
  ): Promise<EventView> {
    return runEventCommand(
      this.deps,
      actor,
      cmd.eventId,
      ({ event, now }) => {
        assertIsInvitee(event, actor);
        event.setAvailability(actor.userId, cmd.answers, now);
      },
      { save: 'responses' },
    );
  }
}

export class SetRsvp {
  constructor(private readonly deps: EventDeps) {}

  execute(
    actor: Actor,
    cmd: { eventId: string; rsvp: 'going' | 'maybe' | 'declined' },
  ): Promise<EventView> {
    return runEventCommand(
      this.deps,
      actor,
      cmd.eventId,
      ({ event, now }) => {
        assertIsInvitee(event, actor);
        event.setRsvp(actor.userId, cmd.rsvp, now);
      },
      { save: 'responses' },
    );
  }
}
