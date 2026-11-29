import type { Game } from '../../domain/game/game.js';
import type { Tx } from './unit-of-work.js';

/**
 * The game catalog. A custom game is visible to its creator and to anyone who shares a group
 * with them (in the spirit of BR-9); BGG games are visible to everyone.
 */
export interface GameRepository {
  findByIds(tx: Tx, ids: readonly string[]): Promise<Game[]>;
  /** The subset of `ids` the viewer may see. */
  findVisible(tx: Tx, ids: readonly string[], viewerId: string): Promise<Game[]>;
  /** Case-insensitive name match: exact, then prefix, then substring; then by name. */
  search(tx: Tx, query: { text: string; viewerId: string; limit: number }): Promise<Game[]>;
  create(tx: Tx, game: Game): Promise<void>;
  findByBggIds(tx: Tx, bggIds: readonly number[]): Promise<Game[]>;
  /**
   * Insert BoardGameGeek games, or refresh the details of ones already in the catalog (matched
   * by `bggId`, keeping their ID). Returns the stored games.
   */
  upsertBggGames(tx: Tx, games: readonly Game[], now: Date): Promise<Game[]>;
}
