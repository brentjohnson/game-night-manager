import type { GroupRole } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { requireGroupMember } from '../authz/group-policy.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import { usersById } from './shared.js';
import type { MemberView } from './views.js';

const ROLE_ORDER: Record<GroupRole, number> = { owner: 0, admin: 1, member: 2 };

export class ListMembers {
  constructor(
    private readonly deps: { uow: UnitOfWork; groups: GroupRepository; users: UserRepository },
  ) {}

  /** Owner first, then admins, then members; each by display name. */
  async execute(actor: Actor, groupId: string): Promise<MemberView[]> {
    const { uow, groups, users } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, groupId);
      requireGroupMember(group, actor);
      const people = await usersById(
        users,
        tx,
        group.members.map((m) => m.userId),
      );
      return group.members
        .flatMap((membership) => {
          const user = people.get(membership.userId);
          return user ? [{ membership, user }] : [];
        })
        .sort(
          (a, b) =>
            ROLE_ORDER[a.membership.role] - ROLE_ORDER[b.membership.role] ||
            a.user.displayName.localeCompare(b.user.displayName),
        );
    });
  }
}
