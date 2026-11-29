import type { Game } from '../../domain/game/game.js';
import { BadRequestError } from '../errors.js';
import type { GameRepository } from '../ports/game-repository.js';
import type { Tx } from '../ports/unit-of-work.js';

/** Load games by ID for the viewer, keyed by ID. */
export async function gamesById(
  games: GameRepository,
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, Game>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  return new Map((await games.findByIds(tx, unique)).map((g) => [g.id, g]));
}

/** Every ID must be a game the viewer can see, or it's a bad request. */
export async function requireVisibleGames(
  games: GameRepository,
  tx: Tx,
  ids: readonly string[],
  viewerId: string,
): Promise<void> {
  const unique = [...new Set(ids)];
  const found = await games.findVisible(tx, unique, viewerId);
  if (found.length !== unique.length) {
    throw new BadRequestError('UNKNOWN_GAME', 'One of the games is not in the catalog.');
  }
}
