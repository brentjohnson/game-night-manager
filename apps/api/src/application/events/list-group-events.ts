import type { Actor } from '../auth.js';
import { requireGroupMember } from '../authz/group-policy.js';
import { decodeCursor, DEFAULT_PAGE_SIZE, encodeCursor, type Page } from '../pagination.js';
import type { EventScope } from '../ports/event-repository.js';
import { gamesById } from '../games/shared.js';
import { usersById } from '../groups/shared.js';
import type { EventDeps } from './shared.js';
import type { EventSummaryView } from './views.js';

export class ListGroupEvents {
  constructor(private readonly deps: Omit<EventDeps, 'clock'>) {}

  async execute(
    actor: Actor,
    query: { groupId: string; scope?: EventScope; limit?: number; cursor?: string },
  ): Promise<Page<EventSummaryView>> {
    const { uow, groups, events, users, games } = this.deps;
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const afterId = decodeCursor(query.cursor);
    return uow.run(async (tx) => {
      const group = await groups.findById(tx, query.groupId);
      requireGroupMember(group, actor);
      const rows = await events.listForGroup(tx, group.id, {
        viewerId: actor.userId,
        scope: query.scope ?? 'upcoming',
        limit: limit + 1,
        afterId,
      });
      const page = rows.slice(0, limit);
      const [hosts, gameMap] = await Promise.all([
        usersById(
          users,
          tx,
          page.map((e) => e.hostId),
        ),
        gamesById(
          games,
          tx,
          page.flatMap((e) => e.gameSelection.selectedGameIds),
        ),
      ]);
      const last = page.at(-1);
      return {
        items: page.flatMap((event) => {
          const host = hosts.get(event.hostId);
          const selectedGames = event.gameSelection.selectedGameIds.flatMap((id) => {
            const game = gameMap.get(id);
            return game ? [game] : [];
          });
          return host ? [{ event, host, selectedGames, viewerId: actor.userId }] : [];
        }),
        nextCursor: rows.length > limit && last ? encodeCursor(last.id) : null,
      };
    });
  }
}
