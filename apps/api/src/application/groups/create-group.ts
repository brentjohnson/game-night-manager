import { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import type { Clock } from '../ports/clock.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

export class CreateGroup {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      clock: Clock;
      ids: IdGenerator;
    },
  ) {}

  async execute(actor: Actor, cmd: { name: string; description?: string | null }): Promise<Group> {
    const group = Group.create({
      id: this.deps.ids.newId(),
      name: cmd.name,
      description: cmd.description,
      ownerId: actor.userId,
      now: this.deps.clock.now(),
    });
    await this.deps.uow.run((tx) => this.deps.groups.create(tx, group));
    return group;
  }
}
