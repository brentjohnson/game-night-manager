import type { Actor } from '../auth.js';
import { assertCanManageInvites, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { JoinLinkRepository } from '../ports/join-link-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import { usersById } from '../groups/shared.js';
import type { JoinLinkView } from '../groups/views.js';

export class ListJoinLinks {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      joinLinks: JoinLinkRepository;
      users: UserRepository;
      clock: Clock;
    },
  ) {}

  async execute(actor: Actor, groupId: string): Promise<JoinLinkView[]> {
    const { uow, groups, joinLinks, users, clock } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, groupId);
      requireGroupMember(group, actor);
      assertCanManageInvites(group, actor);
      const links = await joinLinks.listForGroup(tx, groupId);
      const people = await usersById(
        users,
        tx,
        links.map((l) => l.createdById),
      );
      const now = clock.now();
      return links.flatMap((link) => {
        const createdBy = people.get(link.createdById);
        return createdBy ? [{ link, status: link.statusAt(now), createdBy }] : [];
      });
    });
  }
}
