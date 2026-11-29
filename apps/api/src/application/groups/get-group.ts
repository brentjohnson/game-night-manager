import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { requireGroupMember } from '../authz/group-policy.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

export class GetGroup {
  constructor(private readonly deps: { uow: UnitOfWork; groups: GroupRepository }) {}

  async execute(actor: Actor, groupId: string): Promise<Group> {
    const group = await this.deps.uow.run((tx) => this.deps.groups.findById(tx, groupId));
    requireGroupMember(group, actor);
    return group;
  }
}
