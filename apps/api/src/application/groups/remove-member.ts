import type { Actor } from '../auth.js';
import { assertCanRemoveMember, requireGroupMember } from '../authz/group-policy.js';
import { saveEvent } from '../events/shared.js';
import type { Notifier } from '../notifications/notifier.js';
import type { Clock } from '../ports/clock.js';
import type { EventRepository } from '../ports/event-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { saveGroup } from './shared.js';

/** Remove someone from a group, or leave it when the target is the actor. */
export class RemoveMember {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      events: EventRepository;
      notifier: Notifier;
      clock: Clock;
    },
  ) {}

  async execute(actor: Actor, cmd: { groupId: string; userId: string }): Promise<void> {
    const { uow, groups, events, notifier, clock } = this.deps;
    await uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertCanRemoveMember(group, actor, cmd.userId);
      const now = clock.now();
      group.removeMember(cmd.userId, now);
      await saveGroup(groups, tx, group);

      // BR-5: they leave the group's open events. Past plays stay attributed to them.
      // Events they host can't carry on without a host, so those are cancelled.
      for (const event of await events.listOpenForGroup(tx, group.id)) {
        if (!event.isInvitee(cmd.userId)) continue;
        if (event.hostId === cmd.userId) {
          const wasDraft = event.status === 'draft';
          event.cancel(now);
          if (!wasDraft) {
            await notifier.notify(tx, {
              type: 'event_cancelled',
              actorId: actor.userId,
              group,
              event,
            });
          }
        } else {
          event.removeInvitee(cmd.userId, now);
        }
        await saveEvent(events, tx, event);
      }
    });
  }
}
