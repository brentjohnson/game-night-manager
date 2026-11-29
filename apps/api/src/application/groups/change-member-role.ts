import type { Actor } from '../auth.js';
import { assertCanChangeRoles, memberNotFound, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import { saveGroup } from './shared.js';
import type { MemberView } from './views.js';

export class ChangeMemberRole {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      users: UserRepository;
      clock: Clock;
    },
  ) {}

  async execute(
    actor: Actor,
    cmd: { groupId: string; userId: string; role: 'admin' | 'member' },
  ): Promise<MemberView> {
    const { uow, groups, users, clock } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertCanChangeRoles(group, actor);
      const user = group.isMember(cmd.userId) ? await users.findById(tx, cmd.userId) : null;
      if (!user) throw memberNotFound();
      group.changeRole(cmd.userId, cmd.role, clock.now());
      await saveGroup(groups, tx, group);
      return { membership: group.membership(cmd.userId)!, user };
    });
  }
}
