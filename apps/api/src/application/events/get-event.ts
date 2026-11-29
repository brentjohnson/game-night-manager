import { tallyDatePoll } from '../../domain/event/date-poll-tally.js';
import type { Actor } from '../auth.js';
import { usersById } from '../groups/shared.js';
import { buildEventView, loadVisibleEvent, type EventDeps } from './shared.js';
import type { AvailabilityView, EventView } from './views.js';

export class GetEvent {
  constructor(private readonly deps: Omit<EventDeps, 'clock'>) {}

  async execute(actor: Actor, eventId: string): Promise<EventView> {
    return this.deps.uow.run(async (tx) => {
      const { event, group } = await loadVisibleEvent(this.deps, tx, actor, eventId);
      return buildEventView(this.deps.users, tx, event, group, actor.userId);
    });
  }
}

/** The date poll matrix. Everyone who can see the event can see the answers. */
export class GetAvailability {
  constructor(private readonly deps: Omit<EventDeps, 'clock'>) {}

  async execute(actor: Actor, eventId: string): Promise<AvailabilityView> {
    return this.deps.uow.run(async (tx) => {
      const { event } = await loadVisibleEvent(this.deps, tx, actor, eventId);
      const people = await usersById(
        this.deps.users,
        tx,
        event.invitees.map((i) => i.userId),
      );
      return { event, tally: tallyDatePoll(event), people };
    });
  }
}
