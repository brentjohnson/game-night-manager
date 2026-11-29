import type { GameId } from '../game/game.js';
import { DomainValidationError } from '../shared/errors.js';
import type { UserId } from '../user/user.js';

/** Limits shared with the API spec (PlayParticipantsInput, GuestName, PlayNotes, ...). */
export const MAX_PARTICIPANTS = 30;
export const GUEST_NAME_MAX = 50;
export const PLAY_NOTES_MAX = 2000;
export const MAX_DURATION_MINUTES = 1440;
/** Allow a little clock skew between the browser and the server. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

/** A member (`userId`) or a guest recorded by name (`guestName`): exactly one is set. */
export interface Participant {
  userId: UserId | null;
  guestName: string | null;
  score: number | null;
  position: number | null;
  isWinner: boolean;
}

export type ParticipantInput = Partial<Omit<Participant, 'isWinner'>> & { isWinner?: boolean };

export interface PlayProps {
  id: string;
  groupId: string;
  eventId: string | null;
  gameId: GameId;
  playedAt: Date;
  durationMinutes: number | null;
  notes: string | null;
  recordedById: UserId | null;
  participants: Participant[];
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface PlayDetails {
  gameId: GameId;
  playedAt: Date;
  durationMinutes?: number | null;
  notes?: string | null;
  participants: readonly ParticipantInput[];
}

const invalid = (code: string, message: string, field?: string) =>
  new DomainValidationError(code, message, field);

function normalizeParticipants(inputs: readonly ParticipantInput[]): Participant[] {
  if (inputs.length === 0) {
    throw invalid('PLAY_NEEDS_PLAYERS', 'Add at least one player.', 'participants');
  }
  if (inputs.length > MAX_PARTICIPANTS) {
    throw invalid(
      'TOO_MANY_PLAYERS',
      `A play can have at most ${MAX_PARTICIPANTS} players.`,
      'participants',
    );
  }
  const seen = new Set<string>();
  return inputs.map((input) => {
    const userId = input.userId ?? null;
    const guestName = input.guestName?.trim().replace(/\s+/g, ' ') ?? null;
    if ((userId === null) === (guestName === null)) {
      throw invalid(
        'INVALID_PARTICIPANT',
        'Each player is either a member or a guest.',
        'participants',
      );
    }
    if (guestName !== null && (guestName.length === 0 || guestName.length > GUEST_NAME_MAX)) {
      throw invalid(
        'INVALID_GUEST_NAME',
        `Guest names are 1–${GUEST_NAME_MAX} characters.`,
        'participants',
      );
    }
    const key = userId ? `u:${userId}` : `g:${guestName!.toLocaleLowerCase()}`;
    if (seen.has(key)) {
      throw invalid(
        'DUPLICATE_PARTICIPANT',
        'Each player can only be listed once.',
        'participants',
      );
    }
    seen.add(key);
    const score = input.score ?? null;
    if (score !== null && !Number.isFinite(score)) {
      throw invalid('INVALID_SCORE', 'Scores must be numbers.', 'participants');
    }
    const position = input.position ?? null;
    if (position !== null && (!Number.isInteger(position) || position < 1)) {
      throw invalid('INVALID_POSITION', 'Places start at 1.', 'participants');
    }
    return { userId, guestName, score, position, isWinner: input.isWinner ?? false };
  });
}

function checkPlayedAt(playedAt: Date, now: Date): void {
  if (playedAt.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
    throw invalid('PLAYED_IN_FUTURE', "A play can't be logged before it happens.", 'playedAt');
  }
}

function checkDuration(minutes: number | null): number | null {
  if (
    minutes !== null &&
    (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_DURATION_MINUTES)
  ) {
    throw invalid(
      'INVALID_DURATION',
      `Durations are 1–${MAX_DURATION_MINUTES} minutes.`,
      'durationMinutes',
    );
  }
  return minutes;
}

function normalizeNotes(notes: string | null): string | null {
  const trimmed = notes?.trim() ?? '';
  if (trimmed.length > PLAY_NOTES_MAX) {
    throw invalid('INVALID_NOTES', `Notes are at most ${PLAY_NOTES_MAX} characters.`, 'notes');
  }
  return trimmed.length === 0 ? null : trimmed;
}

/**
 * One game being played (feature doc §4.8.1): who played, scores, places and winners. Ties
 * and "nobody won" are allowed, so winners aren't derived from scores. Membership of the
 * players is checked by the application layer, which knows the group.
 */
export class Play {
  private constructor(private readonly props: PlayProps) {}

  static log(
    input: PlayDetails & {
      id: string;
      groupId: string;
      eventId: string | null;
      recordedById: UserId;
      now: Date;
    },
  ): Play {
    checkPlayedAt(input.playedAt, input.now);
    return new Play({
      id: input.id,
      groupId: input.groupId,
      eventId: input.eventId,
      gameId: input.gameId,
      playedAt: input.playedAt,
      durationMinutes: checkDuration(input.durationMinutes ?? null),
      notes: normalizeNotes(input.notes ?? null),
      recordedById: input.recordedById,
      participants: normalizeParticipants(input.participants),
      createdAt: input.now,
      updatedAt: input.now,
      version: 1,
    });
  }

  static rehydrate(props: PlayProps): Play {
    return new Play({ ...props, participants: props.participants.map((p) => ({ ...p })) });
  }

  get id(): string {
    return this.props.id;
  }
  get groupId(): string {
    return this.props.groupId;
  }
  get eventId(): string | null {
    return this.props.eventId;
  }
  get gameId(): GameId {
    return this.props.gameId;
  }
  get playedAt(): Date {
    return this.props.playedAt;
  }
  get durationMinutes(): number | null {
    return this.props.durationMinutes;
  }
  get notes(): string | null {
    return this.props.notes;
  }
  get recordedById(): UserId | null {
    return this.props.recordedById;
  }
  get participants(): readonly Readonly<Participant>[] {
    return this.props.participants.map((p) => ({ ...p }));
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }
  get version(): number {
    return this.props.version;
  }

  memberIds(): UserId[] {
    return this.props.participants.flatMap((p) => p.userId ?? []);
  }

  edit(changes: Partial<PlayDetails>, now: Date): void {
    if (changes.playedAt !== undefined) checkPlayedAt(changes.playedAt, now);
    const next = {
      gameId: changes.gameId ?? this.props.gameId,
      playedAt: changes.playedAt ?? this.props.playedAt,
      durationMinutes:
        changes.durationMinutes === undefined
          ? this.props.durationMinutes
          : checkDuration(changes.durationMinutes),
      notes: changes.notes === undefined ? this.props.notes : normalizeNotes(changes.notes),
      participants: changes.participants
        ? normalizeParticipants(changes.participants)
        : this.props.participants,
    };
    Object.assign(this.props, next, { updatedAt: now });
  }

  markSaved(version: number): void {
    this.props.version = version;
  }

  toProps(): Readonly<PlayProps> {
    return { ...this.props, participants: this.participants.map((p) => ({ ...p })) };
  }
}
