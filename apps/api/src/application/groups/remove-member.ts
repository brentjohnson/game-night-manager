import type { Actor } from '../auth.js';
import { assertCanRemoveMember, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { saveGroup } from './shared.js';

/** Remove someone from a group, or leave it when the target is the actor. */
export class RemoveMember {
  constructor(private readonly deps: { uow: UnitOfWork; groups: GroupRepository; clock: Clock }) {}

  async execute(actor: Actor, cmd: { groupId: string; userId: string }): Promise<void> {
    const { uow, groups, clock } = this.deps;
    await uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertCanRemoveMember(group, actor, cmd.userId);
      group.removeMember(cmd.userId, clock.now());
      await saveGroup(groups, tx, group);
      // BR-5 (drop them from the group's future events) is added with events.
    });
  }
}
