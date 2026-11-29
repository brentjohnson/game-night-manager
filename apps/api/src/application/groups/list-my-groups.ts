import type { Group } from '../../domain/group/group.js';
import type { Actor } from '../auth.js';
import { decodeCursor, DEFAULT_PAGE_SIZE, toPage, type Page } from '../pagination.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

export class ListMyGroups {
  constructor(private readonly deps: { uow: UnitOfWork; groups: GroupRepository }) {}

  async execute(actor: Actor, query: { limit?: number; cursor?: string }): Promise<Page<Group>> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const afterId = decodeCursor(query.cursor);
    const rows = await this.deps.uow.run((tx) =>
      this.deps.groups.listForMember(tx, actor.userId, { limit: limit + 1, afterId }),
    );
    return toPage(rows, limit);
  }
}
