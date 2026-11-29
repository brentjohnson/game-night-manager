import { Game } from '../../domain/game/game.js';
import type { Actor } from '../auth.js';
import { NotFoundError } from '../errors.js';
import type { Clock } from '../ports/clock.js';
import type { GameRepository } from '../ports/game-repository.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

interface CatalogDeps {
  uow: UnitOfWork;
  games: GameRepository;
}

export const DEFAULT_SEARCH_LIMIT = 20;

/** Local catalog search. BGG search fills misses once the BGG slice lands (architecture §8). */
export class SearchGames {
  constructor(private readonly deps: CatalogDeps) {}

  execute(actor: Actor, query: { query: string; limit?: number }): Promise<Game[]> {
    const text = query.query.trim();
    if (text.length === 0) return Promise.resolve([]);
    return this.deps.uow.run((tx) =>
      this.deps.games.search(tx, {
        text,
        viewerId: actor.userId,
        limit: query.limit ?? DEFAULT_SEARCH_LIMIT,
      }),
    );
  }
}

export class GetGame {
  constructor(private readonly deps: CatalogDeps) {}

  execute(actor: Actor, gameId: string): Promise<Game> {
    return this.deps.uow.run(async (tx) => {
      const [game] = await this.deps.games.findVisible(tx, [gameId], actor.userId);
      if (!game) throw new NotFoundError('GAME_NOT_FOUND', 'Game not found.');
      return game;
    });
  }
}

export interface CreateCustomGameCommand {
  name: string;
  year?: number | null;
  minPlayers?: number | null;
  maxPlayers?: number | null;
  minPlaytime?: number | null;
  maxPlaytime?: number | null;
}

/** Any signed-in user can add a game that BGG doesn't have (ADR 0008). */
export class CreateCustomGame {
  constructor(private readonly deps: CatalogDeps & { clock: Clock; ids: IdGenerator }) {}

  execute(actor: Actor, cmd: CreateCustomGameCommand): Promise<Game> {
    const game = Game.createCustom({
      ...cmd,
      id: this.deps.ids.newId(),
      createdById: actor.userId,
      now: this.deps.clock.now(),
    });
    return this.deps.uow.run(async (tx) => {
      await this.deps.games.create(tx, game);
      return game;
    });
  }
}
