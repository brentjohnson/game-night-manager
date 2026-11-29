import type { Event } from '../../domain/event/event.js';
import type { Game } from '../../domain/game/game.js';
import type { Group } from '../../domain/group/group.js';
import type { ParticipantInput, Play } from '../../domain/play/play.js';
import type { User } from '../../domain/user/user.js';
import type { Actor } from '../auth.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors.js';
import { gamesById } from '../games/shared.js';
import { usersById } from '../groups/shared.js';
import type { Clock } from '../ports/clock.js';
import type { EventRepository } from '../ports/event-repository.js';
import type { GameRepository } from '../ports/game-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { PlayRepository } from '../ports/play-repository.js';
import type { Tx, UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';

export interface PlayDeps {
  uow: UnitOfWork;
  plays: PlayRepository;
  groups: GroupRepository;
  events: EventRepository;
  users: UserRepository;
  games: GameRepository;
  clock: Clock;
}

export interface PlayView {
  play: Play;
  game: Game;
  event: { id: string; title: string } | null;
  people: Map<string, User>;
  canEdit: boolean;
}

export type LogPlayDeps = PlayDeps & { ids: IdGenerator };

export const playNotFound = () =>
  new NotFoundError('PLAY_NOT_FOUND', 'Play not found, or you cannot see it.');

/** Load a play and its group for a member of that group, or 404. */
export async function loadVisiblePlay(
  deps: Pick<PlayDeps, 'plays' | 'groups'>,
  tx: Tx,
  actor: Actor,
  playId: string,
  opts: { forUpdate?: boolean } = {},
): Promise<{ play: Play; group: Group }> {
  const play = await deps.plays.findById(tx, playId, opts);
  const group = play ? await deps.groups.findById(tx, play.groupId) : null;
  if (!play || !group || !group.isMember(actor.userId)) throw playNotFound();
  return { play, group };
}

/** The recorder, the game night's host, and the group's owner and admins (feature doc §4.8.1). */
export function canEditPlay(play: Play, group: Group, event: Event | null, actor: Actor): boolean {
  const role = group.roleOf(actor.userId);
  return (
    play.recordedById === actor.userId ||
    event?.hostId === actor.userId ||
    role === 'owner' ||
    role === 'admin'
  );
}

export function assertCanEditPlay(
  play: Play,
  group: Group,
  event: Event | null,
  actor: Actor,
): void {
  if (!canEditPlay(play, group, event, actor)) {
    throw new ForbiddenError(
      'NOT_PLAY_EDITOR',
      "Only the person who logged this play, the game night's host, or the group's owner and admins can change it.",
    );
  }
}

/**
 * Players who are members must belong to the group. `alreadyListed` (on edits) keeps people
 * who have left since: their past plays stay theirs (BR-5).
 */
export function assertParticipantsAreMembers(
  group: Group,
  participants: readonly ParticipantInput[],
  alreadyListed: readonly string[] = [],
): void {
  const keep = new Set(alreadyListed);
  const outsider = participants.find(
    (p) => p.userId && !group.isMember(p.userId) && !keep.has(p.userId),
  );
  if (outsider) {
    throw new BadRequestError(
      'PARTICIPANT_NOT_MEMBER',
      'Players must be members of the group. Add anyone else as a guest.',
    );
  }
}

/** Build views for a batch of plays with one lookup per kind of thing. */
export async function buildPlayViews(
  deps: Pick<PlayDeps, 'users' | 'games' | 'events'>,
  tx: Tx,
  plays: readonly Play[],
  group: Group,
  actor: Actor,
  knownEvents: readonly Event[] = [],
): Promise<PlayView[]> {
  const eventIds = [...new Set(plays.flatMap((p) => p.eventId ?? []))];
  const events = new Map(knownEvents.map((e) => [e.id, e]));
  for (const id of eventIds) {
    if (!events.has(id)) {
      const event = await deps.events.findById(tx, id);
      if (event) events.set(id, event);
    }
  }
  const [people, games] = await Promise.all([
    usersById(
      deps.users,
      tx,
      plays.flatMap((p) => [...p.memberIds(), ...(p.recordedById ? [p.recordedById] : [])]),
    ),
    gamesById(
      deps.games,
      tx,
      plays.map((p) => p.gameId),
    ),
  ]);
  return plays.flatMap((play): PlayView[] => {
    const game = games.get(play.gameId);
    if (!game) return [];
    const event = play.eventId ? (events.get(play.eventId) ?? null) : null;
    return [
      {
        play,
        game,
        event: event ? { id: event.id, title: event.title } : null,
        people,
        canEdit: canEditPlay(play, group, event, actor),
      },
    ];
  });
}
