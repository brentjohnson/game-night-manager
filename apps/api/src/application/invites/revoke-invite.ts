import type { Actor } from '../auth.js';
import { assertCanManageInvites, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupInviteRepository } from '../ports/group-invite-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { inviteNotFound } from './errors.js';

export class RevokeInvite {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      invites: GroupInviteRepository;
      clock: Clock;
    },
  ) {}

  async execute(actor: Actor, cmd: { groupId: string; inviteId: string }): Promise<void> {
    const { uow, groups, invites, clock } = this.deps;
    await uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertCanManageInvites(group, actor);
      const invite = await invites.findById(tx, cmd.inviteId);
      if (!invite || invite.groupId !== group.id) throw inviteNotFound();
      invite.revoke(clock.now());
      await invites.save(tx, invite);
    });
  }
}
