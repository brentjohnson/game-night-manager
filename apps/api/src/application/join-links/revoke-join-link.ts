import type { Actor } from '../auth.js';
import { assertCanManageInvites, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { JoinLinkRepository } from '../ports/join-link-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { joinLinkNotFound } from './shared.js';

export class RevokeJoinLink {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      joinLinks: JoinLinkRepository;
      clock: Clock;
    },
  ) {}

  async execute(actor: Actor, cmd: { groupId: string; linkId: string }): Promise<void> {
    const { uow, groups, joinLinks, clock } = this.deps;
    await uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertCanManageInvites(group, actor);
      const link = await joinLinks.findById(tx, cmd.linkId);
      if (!link || link.groupId !== group.id) throw joinLinkNotFound();
      link.revoke(clock.now());
      await joinLinks.save(tx, link);
    });
  }
}
