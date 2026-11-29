import type { Actor } from '../auth.js';
import { assertCanManageInvites, requireGroupMember } from '../authz/group-policy.js';
import type { GroupInviteRepository } from '../ports/group-invite-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import { usersById } from '../groups/shared.js';
import type { InviteView } from '../groups/views.js';

export class ListGroupInvites {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      invites: GroupInviteRepository;
      users: UserRepository;
    },
  ) {}

  async execute(actor: Actor, groupId: string): Promise<InviteView[]> {
    const { uow, groups, invites, users } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, groupId);
      requireGroupMember(group, actor);
      assertCanManageInvites(group, actor);
      const pending = await invites.listPendingForGroup(tx, groupId);
      const people = await usersById(
        users,
        tx,
        pending.flatMap((i) => [i.inviteeId, i.invitedById]),
      );
      return pending.flatMap((invite) => {
        const invitee = people.get(invite.inviteeId);
        const invitedBy = people.get(invite.invitedById);
        return invitee && invitedBy ? [{ invite, invitee, invitedBy }] : [];
      });
    });
  }
}
