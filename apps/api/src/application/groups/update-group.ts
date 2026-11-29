import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { assertCanEditGroup, requireGroupMember } from '../authz/group-policy.js';
import { PreconditionFailedError } from '../errors.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { saveGroup } from './shared.js';

export interface UpdateGroupCommand {
  groupId: string;
  name?: string;
  description?: string | null;
  /** From If-Match. When set, the update only applies to that version of the group. */
  expectedVersion?: number;
}

export class UpdateGroup {
  constructor(private readonly deps: { uow: UnitOfWork; groups: GroupRepository; clock: Clock }) {}

  async execute(actor: Actor, cmd: UpdateGroupCommand): Promise<Group> {
    const { uow, groups, clock } = this.deps;
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, cmd.groupId);
      requireGroupMember(group, actor);
      assertCanEditGroup(group, actor);
      if (cmd.expectedVersion !== undefined && cmd.expectedVersion !== group.version) {
        throw new PreconditionFailedError();
      }
      group.edit({ name: cmd.name, description: cmd.description }, clock.now());
      await saveGroup(groups, tx, group, { expectedVersion: cmd.expectedVersion });
      return group;
    });
  }
}
