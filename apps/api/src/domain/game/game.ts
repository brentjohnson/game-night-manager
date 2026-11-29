import { DomainValidationError } from '../shared/errors.js';
import type { UserId } from '../user/user.js';

export type GameId = string;

/** Must match the API spec (GameName). */
export const GAME_NAME_MAX = 200;

export interface GameProps {
  id: GameId;
  /** BoardGameGeek thing ID; null for custom games. */
  bggId: number | null;
  name: string;
  year: number | null;
  minPlayers: number | null;
  maxPlayers: number | null;
  minPlaytime: number | null;
  maxPlaytime: number | null;
  weight: number | null;
  thumbnailUrl: string | null;
  imageUrl: string | null;
  isCustom: boolean;
  createdById: UserId | null;
  createdAt: Date;
}

export interface CustomGameInput {
  id: GameId;
  name: string;
  year?: number | null;
  minPlayers?: number | null;
  maxPlayers?: number | null;
  minPlaytime?: number | null;
  maxPlaytime?: number | null;
  createdById: UserId;
  now: Date;
}

/** BoardGameGeek's details for a game, as fetched (see the BGG gateway port). */
export interface BggGameInput {
  id: GameId;
  bggId: number;
  name: string;
  year: number | null;
  minPlayers: number | null;
  maxPlayers: number | null;
  minPlaytime: number | null;
  maxPlaytime: number | null;
  weight: number | null;
  thumbnailUrl: string | null;
  imageUrl: string | null;
  now: Date;
}

/** BGG data is user-entered upstream, so tidy rather than reject: swap reversed ranges. */
function ordered(min: number | null, max: number | null): [number | null, number | null] {
  return min !== null && max !== null && min > max ? [max, min] : [min, max];
}

function checkRange(min: number | null, max: number | null, code: string, what: string) {
  if (min !== null && max !== null && min > max) {
    throw new DomainValidationError(code, `The minimum ${what} can't be more than the maximum.`);
  }
}

/** A catalog entry. BGG games are reference data; custom games are added by users (P1, ADR 0008). */
export class Game {
  private constructor(private readonly props: GameProps) {}

  static createCustom(input: CustomGameInput): Game {
    const name = input.name.trim();
    if (name.length === 0 || name.length > GAME_NAME_MAX) {
      throw new DomainValidationError(
        'INVALID_GAME_NAME',
        `Game names are 1–${GAME_NAME_MAX} characters.`,
        'name',
      );
    }
    const minPlayers = input.minPlayers ?? null;
    const maxPlayers = input.maxPlayers ?? null;
    const minPlaytime = input.minPlaytime ?? null;
    const maxPlaytime = input.maxPlaytime ?? null;
    checkRange(minPlayers, maxPlayers, 'INVALID_PLAYER_COUNT', 'player count');
    checkRange(minPlaytime, maxPlaytime, 'INVALID_PLAYTIME', 'playing time');
    return new Game({
      id: input.id,
      bggId: null,
      name,
      year: input.year ?? null,
      minPlayers,
      maxPlayers,
      minPlaytime,
      maxPlaytime,
      weight: null,
      thumbnailUrl: null,
      imageUrl: null,
      isCustom: true,
      createdById: input.createdById,
      createdAt: input.now,
    });
  }

  /** A catalog entry for a BoardGameGeek game. */
  static fromBgg(input: BggGameInput): Game {
    const [minPlayers, maxPlayers] = ordered(input.minPlayers, input.maxPlayers);
    const [minPlaytime, maxPlaytime] = ordered(input.minPlaytime, input.maxPlaytime);
    const weight =
      input.weight !== null && input.weight >= 1 && input.weight <= 5 ? input.weight : null;
    return new Game({
      id: input.id,
      bggId: input.bggId,
      name: input.name.trim().slice(0, GAME_NAME_MAX) || `BoardGameGeek #${input.bggId}`,
      year: input.year,
      minPlayers,
      maxPlayers,
      minPlaytime,
      maxPlaytime,
      weight,
      thumbnailUrl: input.thumbnailUrl,
      imageUrl: input.imageUrl,
      isCustom: false,
      createdById: null,
      createdAt: input.now,
    });
  }

  static rehydrate(props: GameProps): Game {
    return new Game({ ...props });
  }

  get id(): GameId {
    return this.props.id;
  }
  get bggId(): number | null {
    return this.props.bggId;
  }
  get name(): string {
    return this.props.name;
  }
  get isCustom(): boolean {
    return this.props.isCustom;
  }
  get createdById(): UserId | null {
    return this.props.createdById;
  }

  toProps(): Readonly<GameProps> {
    return { ...this.props };
  }
}
