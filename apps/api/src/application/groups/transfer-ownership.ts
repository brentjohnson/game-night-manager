import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { assertIsOwner, memberNotFound, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { saveGroup } from './shared.js';

export class TransferOwnership {
  constructor(private readonly deps: { uow: UnitOfWork; groups: GroupRepository; clock: Clock }) {}

  async execute(actor: Actor, cmd: { groupId: string; userId: string }): Promise<Group> {
    const { uow, groups, clock } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertIsOwner(group, actor);
      if (!group.isMember(cmd.userId)) throw memberNotFound();
      group.transferOwnership(cmd.userId, clock.now());
      await saveGroup(groups, tx, group);
      return group;
    });
  }
}
