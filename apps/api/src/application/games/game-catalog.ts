import { Game } from '../../domain/game/game.js';
import type { Actor } from '../auth.js';
import { NotFoundError } from '../errors.js';
import { BGG_THINGS_PER_CALL, type BggGateway, type BggSearchHit } from '../ports/bgg-gateway.js';
import type { Clock } from '../ports/clock.js';
import type { GameRepository } from '../ports/game-repository.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

interface CatalogDeps {
  uow: UnitOfWork;
  games: GameRepository;
}

export const DEFAULT_SEARCH_LIMIT = 20;
/** Shorter queries match too much on BoardGameGeek to be worth a call. */
export const BGG_MIN_QUERY_LENGTH = 3;

const rankName = (name: string, text: string) =>
  name === text ? 0 : name.startsWith(text) ? 1 : name.includes(text) ? 2 : 3;

/** BGG hits best first, like local search: exact, prefix, substring, then by name. */
export function rankBggHits(hits: readonly BggSearchHit[], text: string): BggSearchHit[] {
  const needle = text.toLowerCase();
  const unique = [...new Map(hits.map((h) => [h.bggId, h])).values()];
  return unique
    .map((hit) => ({ hit, name: hit.name.toLowerCase() }))
    .sort(
      (a, b) =>
        rankName(a.name, needle) - rankName(b.name, needle) ||
        a.name.localeCompare(b.name) ||
        a.hit.bggId - b.hit.bggId,
    )
    .map(({ hit }) => hit);
}

/**
 * Catalog search. Local games come first; when they don't settle it (too few results and no
 * exact name match), BoardGameGeek fills the gap and its games are added to the catalog
 * (architecture §8). If BGG is unavailable the local results stand on their own.
 */
export class SearchGames {
  constructor(
    private readonly deps: CatalogDeps & {
      bgg: BggGateway | null;
      clock: Clock;
      ids: IdGenerator;
    },
  ) {}

  async execute(actor: Actor, query: { query: string; limit?: number }): Promise<Game[]> {
    const text = query.query.trim().replace(/\s+/g, ' ');
    if (text.length === 0) return [];
    const limit = query.limit ?? DEFAULT_SEARCH_LIMIT;
    const searchLocal = () =>
      this.deps.uow.run((tx) =>
        this.deps.games.search(tx, { text, viewerId: actor.userId, limit }),
      );

    const local = await searchLocal();
    const settled =
      local.length >= limit || local.some((g) => g.name.toLowerCase() === text.toLowerCase());
    if (!this.deps.bgg || settled || text.length < BGG_MIN_QUERY_LENGTH) return local;

    let fromBgg: Game[];
    try {
      fromBgg = await this.searchBgg(this.deps.bgg, text, limit);
    } catch {
      return local; // The gateway logs the failure; search still works without BGG.
    }
    if (fromBgg.length === 0) return local;

    // Search again so new games that match by name take their proper place; BGG games that
    // matched only by an alternate name follow.
    const merged = await searchLocal();
    const seen = new Set(merged.map((g) => g.id));
    return [...merged, ...fromBgg.filter((g) => !seen.has(g.id))].slice(0, limit);
  }

  /** The best BGG matches as catalog games, fetching details for ones not yet cached. */
  private async searchBgg(bgg: BggGateway, text: string, limit: number): Promise<Game[]> {
    const ranked = rankBggHits(await bgg.search(text), text).slice(
      0,
      Math.min(limit, BGG_THINGS_PER_CALL),
    );
    if (ranked.length === 0) return [];
    const bggIds = ranked.map((h) => h.bggId);
    const known = await this.deps.uow.run((tx) => this.deps.games.findByBggIds(tx, bggIds));
    const knownIds = new Set(known.map((g) => g.bggId));
    const missing = bggIds.filter((id) => !knownIds.has(id));

    let stored: Game[] = [];
    if (missing.length > 0) {
      const things = await bgg.fetchThings(missing);
      const now = this.deps.clock.now();
      const games = things.map((t) => Game.fromBgg({ ...t, id: this.deps.ids.newId(), now }));
      if (games.length > 0) {
        stored = await this.deps.uow.run((tx) => this.deps.games.upsertBggGames(tx, games, now));
      }
    }

    const byBggId = new Map([...known, ...stored].map((g) => [g.bggId, g]));
    return bggIds.flatMap((id) => byBggId.get(id) ?? []);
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
