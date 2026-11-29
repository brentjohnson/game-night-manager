/** A BoardGameGeek search result: just enough to rank it and fetch the details. */
export interface BggSearchHit {
  bggId: number;
  /** The name that matched, which may be an alternate (translated) name. */
  name: string;
  year: number | null;
}

/** BoardGameGeek's details for one game. Unknown values (BGG sends 0) are null. */
export interface BggThing {
  bggId: number;
  /** The primary name. */
  name: string;
  year: number | null;
  minPlayers: number | null;
  maxPlayers: number | null;
  minPlaytime: number | null;
  maxPlaytime: number | null;
  /** Complexity, 1–5. */
  weight: number | null;
  thumbnailUrl: string | null;
  imageUrl: string | null;
}

/** Most IDs `fetchThings` takes in one call. */
export const BGG_THINGS_PER_CALL = 20;

/**
 * BoardGameGeek, in domain terms (ADR 0008). Only `infrastructure/bgg/` knows it speaks XML,
 * needs a token and must be rate limited. Calls may be slow; they throw when BGG is down,
 * refuses, or the request budget is used up.
 */
export interface BggGateway {
  /** Board games whose name matches, in no particular order. */
  search(query: string): Promise<BggSearchHit[]>;
  /** Details for up to {@link BGG_THINGS_PER_CALL} games; unknown IDs are left out. */
  fetchThings(bggIds: readonly number[]): Promise<BggThing[]>;
}
