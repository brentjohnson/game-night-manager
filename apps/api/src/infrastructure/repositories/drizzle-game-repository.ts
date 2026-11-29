import { and, asc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { GameRepository } from '../../application/ports/game-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { Game } from '../../domain/game/game.js';
import { games, groupMembers } from '../db/schema.js';
import { asDbTx } from '../db/unit-of-work.js';

type GameRow = typeof games.$inferSelect;

const toGame = ({ metadataRefreshedAt: _m, ...row }: GameRow) => Game.rehydrate(row);

/** BGG games, plus custom games by the viewer or anyone sharing a group with them. */
function visibleTo(viewerId: string): SQL {
  const coMembers = sql`(
    select other.user_id from ${groupMembers} mine
    join ${groupMembers} other on other.group_id = mine.group_id
    where mine.user_id = ${viewerId}
  )`;
  return or(
    eq(games.isCustom, false),
    eq(games.createdById, viewerId),
    sql`${games.createdById} in ${coMembers}`,
  )!;
}

/** Escape LIKE wildcards so user input matches literally. */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

export class DrizzleGameRepository implements GameRepository {
  async findByIds(tx: Tx, ids: readonly string[]): Promise<Game[]> {
    if (ids.length === 0) return [];
    const rows = await asDbTx(tx)
      .select()
      .from(games)
      .where(inArray(games.id, [...ids]));
    return rows.map(toGame);
  }

  async findVisible(tx: Tx, ids: readonly string[], viewerId: string): Promise<Game[]> {
    if (ids.length === 0) return [];
    const rows = await asDbTx(tx)
      .select()
      .from(games)
      .where(and(inArray(games.id, [...ids]), visibleTo(viewerId)));
    return rows.map(toGame);
  }

  async search(tx: Tx, query: { text: string; viewerId: string; limit: number }): Promise<Game[]> {
    const text = query.text.toLowerCase();
    const escaped = likeEscape(text);
    const rows = await asDbTx(tx)
      .select()
      .from(games)
      .where(and(ilike(games.name, `%${escaped}%`), visibleTo(query.viewerId)))
      .orderBy(
        sql`case when lower(${games.name}) = ${text} then 0
                 when lower(${games.name}) like ${`${escaped}%`} then 1
                 else 2 end`,
        asc(sql`lower(${games.name})`),
        asc(games.id),
      )
      .limit(query.limit);
    return rows.map(toGame);
  }

  async create(tx: Tx, game: Game): Promise<void> {
    await asDbTx(tx).insert(games).values(game.toProps());
  }

  async findByBggIds(tx: Tx, bggIds: readonly number[]): Promise<Game[]> {
    if (bggIds.length === 0) return [];
    const rows = await asDbTx(tx)
      .select()
      .from(games)
      .where(inArray(games.bggId, [...bggIds]));
    return rows.map(toGame);
  }

  async upsertBggGames(tx: Tx, list: readonly Game[], now: Date): Promise<Game[]> {
    if (list.length === 0) return [];
    const rows = await asDbTx(tx)
      .insert(games)
      .values(list.map((g) => ({ ...g.toProps(), metadataRefreshedAt: now })))
      .onConflictDoUpdate({
        target: games.bggId,
        set: {
          name: sql`excluded.name`,
          year: sql`excluded.year`,
          minPlayers: sql`excluded.min_players`,
          maxPlayers: sql`excluded.max_players`,
          minPlaytime: sql`excluded.min_playtime`,
          maxPlaytime: sql`excluded.max_playtime`,
          weight: sql`excluded.weight`,
          thumbnailUrl: sql`excluded.thumbnail_url`,
          imageUrl: sql`excluded.image_url`,
          metadataRefreshedAt: sql`excluded.metadata_refreshed_at`,
        },
      })
      .returning();
    return rows.map(toGame);
  }
}
