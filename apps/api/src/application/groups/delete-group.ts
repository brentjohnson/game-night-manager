import type { Actor } from '../auth.js';
import { assertIsOwner, requireGroupMember } from '../authz/group-policy.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';
import { saveGroup } from './shared.js';

/** Archives the group; it then disappears for every member. Hard delete arrives in Phase 3. */
export class DeleteGroup {
  constructor(private readonly deps: { uow: UnitOfWork; groups: GroupRepository; clock: Clock }) {}

  async execute(actor: Actor, groupId: string): Promise<void> {
    const { uow, groups, clock } = this.deps;
    await uow.run(async (tx) => {
      const group = await groups.findById(tx, groupId);
      requireGroupMember(group, actor);
      assertIsOwner(group, actor);
      group.archive(clock.now());
      await saveGroup(groups, tx, group);
    });
  }
}
