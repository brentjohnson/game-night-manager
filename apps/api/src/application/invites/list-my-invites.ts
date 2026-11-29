import type { Actor } from '../auth.js';
import type { GroupInviteRepository } from '../ports/group-invite-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import { usersById } from '../groups/shared.js';
import type { MyInviteView } from '../groups/views.js';

export class ListMyInvites {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      invites: GroupInviteRepository;
      users: UserRepository;
    },
  ) {}

  async execute(actor: Actor): Promise<MyInviteView[]> {
    const { uow, groups, invites, users } = this.deps;
    return uow.run(async (tx) => {
      const pending = await invites.listPendingForInvitee(tx, actor.userId);
      const people = await usersById(
        users,
        tx,
        pending.map((i) => i.invitedById),
      );
      const views: MyInviteView[] = [];
      for (const invite of pending) {
        // Invites to deleted groups simply disappear.
        const group = await groups.findById(tx, invite.groupId);
        const invitedBy = people.get(invite.invitedById);
        if (group && invitedBy) views.push({ invite, group, invitedBy });
      }
      return views;
    });
  }
}
