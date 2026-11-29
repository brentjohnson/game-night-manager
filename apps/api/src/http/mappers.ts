import { canCancel } from '../application/authz/event-policy.js';
import type {
  AvailabilityView,
  EventSummaryView,
  EventView,
  VoteResultsView,
} from '../application/events/views.js';
import type {
  DashboardEventView,
  DashboardPlayView,
  DashboardView,
} from '../application/dashboard/get-dashboard.js';
import type { Game } from '../domain/game/game.js';
import type { Notification } from '../domain/notification/notification.js';
import type { PlayView } from '../application/plays/shared.js';
import type { Event } from '../domain/event/event.js';
import type { Group } from '../domain/group/group.js';
import type { User } from '../domain/user/user.js';
import type {
  InviteView,
  JoinLinkView,
  MemberView,
  MyInviteView,
} from '../application/groups/views.js';
import type { Schemas } from './openapi-types.js';

const iso = (d: Date) => d.toISOString();
const isoOrNull = (d: Date | null) => (d ? d.toISOString() : null);

export function toUserDto(user: User): Schemas['User'] {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    timeZone: user.timeZone,
    bggUsername: user.bggUsername,
    needsOnboarding: user.needsOnboarding,
    createdAt: iso(user.createdAt),
  };
}

/** What other people may see of a user: never the email. */
export function toPublicUserDto(user: User): Schemas['PublicUser'] {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
  };
}

/** A group as seen by one of its members. */
export function toGroupDto(group: Group, viewerId: string): Schemas['Group'] {
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    myRole: group.roleOf(viewerId) ?? 'member',
    memberCount: group.memberCount,
    createdAt: iso(group.createdAt),
    updatedAt: iso(group.updatedAt),
  };
}

export function toGroupSummaryDto(group: Group): Schemas['GroupSummary'] {
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    memberCount: group.memberCount,
  };
}

/** Strong ETag from the group's version. */
export const groupEtag = (group: Group) => `"${group.version}"`;

/**
 * The version an If-Match header asks for. `*` or no header means "any version". A value
 * that isn't one of our ETags can never match, so it maps to -1 (and a 412).
 */
export function expectedVersionFrom(ifMatch: string | undefined): number | undefined {
  if (ifMatch === undefined) return undefined;
  const tags = ifMatch.split(',').map((t) => t.trim());
  if (tags.includes('*')) return undefined;
  const match = tags.map((t) => /^"(\d+)"$/.exec(t)).find(Boolean);
  return match ? Number(match[1]) : -1;
}

export function toMemberDto({ membership, user }: MemberView): Schemas['GroupMember'] {
  return { user: toPublicUserDto(user), role: membership.role, joinedAt: iso(membership.joinedAt) };
}

export function toGroupInviteDto({
  invite,
  invitee,
  invitedBy,
}: InviteView): Schemas['GroupInvite'] {
  return {
    id: invite.id,
    groupId: invite.groupId,
    invitee: toPublicUserDto(invitee),
    invitedBy: toPublicUserDto(invitedBy),
    status: invite.status,
    createdAt: iso(invite.createdAt),
  };
}

export function toMyGroupInviteDto({
  invite,
  group,
  invitedBy,
}: MyInviteView): Schemas['MyGroupInvite'] {
  return {
    id: invite.id,
    group: toGroupSummaryDto(group),
    invitedBy: toPublicUserDto(invitedBy),
    createdAt: iso(invite.createdAt),
  };
}

export function toJoinLinkDto({ link, status, createdBy }: JoinLinkView): Schemas['JoinLink'] {
  return {
    id: link.id,
    groupId: link.groupId,
    status,
    expiresAt: isoOrNull(link.expiresAt),
    maxUses: link.maxUses,
    useCount: link.useCount,
    createdBy: toPublicUserDto(createdBy),
    createdAt: iso(link.createdAt),
    revokedAt: isoOrNull(link.revokedAt),
  };
}

// ---- Events ----

const placeholderUser = (id: string): Schemas['PublicUser'] => ({
  id,
  username: null,
  displayName: 'Former member',
  avatarUrl: null,
});

function personDto(people: Map<string, User>, id: string): Schemas['PublicUser'] {
  const user = people.get(id);
  return user ? toPublicUserDto(user) : placeholderUser(id);
}

function toDateOptionDto(o: {
  id: string;
  startsAt: Date;
  endsAt: Date | null;
}): Schemas['DateOption'] {
  return { id: o.id, startsAt: iso(o.startsAt), endsAt: isoOrNull(o.endsAt) };
}

/** Strong ETag from the event's version (host edits; invitee answers don't change it). */
export const eventEtag = (event: Event) => `"${event.version}"`;

export function toEventDto({ event, group, people, games, viewerId }: EventView): Schemas['Event'] {
  const confirmed = event.confirmedDate;
  const selection = event.gameSelection;
  const invitees = [...event.invitees].sort((a, b) => {
    if (a.userId === event.hostId) return -1;
    if (b.userId === event.hostId) return 1;
    return (people.get(a.userId)?.displayName ?? '').localeCompare(
      people.get(b.userId)?.displayName ?? '',
    );
  });
  return {
    id: event.id,
    groupId: event.groupId,
    groupName: group.name,
    host: personDto(people, event.hostId),
    title: event.title,
    description: event.description,
    location: event.location,
    timeZone: event.timeZone,
    status: event.status,
    availabilityDeadline: isoOrNull(event.availabilityDeadline),
    dateOptions: event.dateOptions.map(toDateOptionDto),
    confirmedDateOptionId: event.confirmedDateOptionId,
    startsAt: confirmed ? iso(confirmed.startsAt) : null,
    endsAt: confirmed ? isoOrNull(confirmed.endsAt) : null,
    invitees: invitees.map((i) => ({
      user: personDto(people, i.userId),
      rsvp: i.rsvp,
      answeredAllDates: event.hasAnsweredAllDates(i.userId),
      voted: selection.ballotOf(i.userId) !== null,
    })),
    respondedCount: event.respondedCount,
    gameSelection: toGameSelectionDto({ event, group, people, games, viewerId }),
    viewer: {
      isHost: event.hostId === viewerId,
      isInvitee: event.isInvitee(viewerId),
      canCancel: event.isOpen && canCancel(event, group, { userId: viewerId }),
      rsvp: event.rsvpOf(viewerId),
      availability: event
        .answersOf(viewerId)
        .map((a) => ({ dateOptionId: a.dateOptionId, availability: a.availability })),
    },
    createdAt: iso(event.createdAt),
    updatedAt: iso(event.updatedAt),
  };
}

export function toEventSummaryDto({
  event,
  host,
  selectedGames,
  viewerId,
}: EventSummaryView): Schemas['EventSummary'] {
  const confirmed = event.confirmedDate;
  return {
    id: event.id,
    groupId: event.groupId,
    title: event.title,
    status: event.status,
    host: toPublicUserDto(host),
    startsAt: confirmed ? iso(confirmed.startsAt) : null,
    endsAt: confirmed ? isoOrNull(confirmed.endsAt) : null,
    dateOptionCount: event.dateOptions.length,
    inviteeCount: event.invitees.length,
    respondedCount: event.respondedCount,
    myRsvp: event.rsvpOf(viewerId),
    gameMode: event.gameSelection.mode,
    gameSelectionStatus: event.gameSelection.status,
    selectedGameNames: selectedGames.map((g) => g.name),
    createdAt: iso(event.createdAt),
  };
}

export function toAvailabilityTallyDto({
  event,
  tally,
  people,
}: AvailabilityView): Schemas['AvailabilityTally'] {
  return {
    options: tally.options.map((o) => ({
      dateOption: toDateOptionDto(o.dateOption),
      yes: o.yes,
      ifNeeded: o.ifNeeded,
      no: o.no,
      noResponse: o.noResponse,
    })),
    bestDateOptionId: tally.bestDateOptionId,
    rows: event.invitees.map((i) => ({
      user: personDto(people, i.userId),
      answers: event
        .answersOf(i.userId)
        .map((a) => ({ dateOptionId: a.dateOptionId, availability: a.availability })),
    })),
  };
}

// ---- Games and game selection ----

export function toGameDto(game: Game): Schemas['Game'] {
  const { createdById: _by, createdAt: _at, ...dto } = game.toProps();
  return dto;
}

function toGameSelectionDto({
  event,
  people,
  games,
  viewerId,
}: EventView): Schemas['GameSelection'] {
  const selection = event.gameSelection;
  const ballot = selection.ballotOf(viewerId);
  return {
    mode: selection.mode,
    voteMethod: selection.voteMethod,
    status: selection.status,
    votingDeadline: isoOrNull(selection.votingDeadline),
    liveResults: selection.liveResults,
    candidates: selection.candidates.flatMap((c) => {
      const game = games.get(c.gameId);
      return game
        ? [
            {
              id: c.id,
              game: toGameDto(game),
              addedBy: personDto(people, c.addedById),
              createdAt: iso(c.createdAt),
            },
          ]
        : [];
    }),
    selectedGames: selection.selectedGameIds.flatMap((id) => {
      const game = games.get(id);
      return game ? [toGameDto(game)] : [];
    }),
    ballotCount: selection.ballots.length,
    myBallot: ballot
      ? { method: ballot.method, approvedCandidateIds: [...ballot.approvedCandidateIds] }
      : null,
    canVote: event.isOpen && selection.status === 'voting' && event.isInvitee(viewerId),
  };
}

export function toVoteResultsDto({
  event,
  tally,
  visible,
  games,
}: VoteResultsView): Schemas['VoteResults'] {
  const selection = event.gameSelection;
  const gameOf = new Map(selection.candidates.map((c) => [c.id, games.get(c.gameId)]));
  return {
    visible,
    method: selection.voteMethod,
    ballotCount: selection.ballots.length,
    voterCount: event.invitees.length,
    results: (tally?.results ?? []).flatMap((r) => {
      const game = gameOf.get(r.candidateId);
      return game ? [{ ...r, game: toGameDto(game) }] : [];
    }),
    winnerCandidateIds: tally?.winnerCandidateIds ?? [],
  };
}

// ---- Notifications and the dashboard ----

export function toNotificationDto(n: Notification): Schemas['Notification'] {
  return {
    id: n.id,
    type: n.type,
    ...n.payload,
    gameNames: [...n.payload.gameNames],
    readAt: isoOrNull(n.readAt),
    createdAt: iso(n.createdAt),
  };
}

function toDashboardEventDto(
  { event, group, host, selectedGames }: DashboardEventView,
  viewerId: string,
): Schemas['DashboardEvent'] {
  const confirmed = event.confirmedDate;
  const selection = event.gameSelection;
  return {
    id: event.id,
    groupId: group.id,
    groupName: group.name,
    title: event.title,
    status: event.status,
    host: toPublicUserDto(host),
    isHost: event.hostId === viewerId,
    startsAt: confirmed ? iso(confirmed.startsAt) : null,
    endsAt: confirmed ? isoOrNull(confirmed.endsAt) : null,
    timeZone: event.timeZone,
    location: event.location,
    dateOptionCount: event.dateOptions.length,
    myRsvp: event.rsvpOf(viewerId) ?? 'pending',
    gameSelectionStatus: selection.status,
    candidateCount: selection.candidates.length,
    selectedGameNames: selectedGames.map((g) => g.name),
  };
}

export function toDashboardDto(view: DashboardView): Schemas['Dashboard'] {
  const ev = (e: DashboardEventView) => toDashboardEventDto(e, view.viewerId);
  return {
    needsResponse: view.needsResponse.map((item) =>
      item.kind === 'group_invite'
        ? { kind: item.kind, invite: toMyGroupInviteDto(item.invite), event: null, deadline: null }
        : {
            kind: item.kind,
            invite: null,
            event: ev(item.event),
            deadline: isoOrNull(item.deadline),
          },
    ),
    upcoming: view.upcoming.map(ev),
    groups: view.groups.map(({ group, nextEvent }) => ({
      group: toGroupDto(group, view.viewerId),
      nextEvent: nextEvent ? ev(nextEvent) : null,
    })),
    recentPlays: view.recentPlays.map((p) => toDashboardPlayDto(p, view.viewerId)),
    unreadNotificationCount: view.unreadNotificationCount,
  };
}

function toDashboardPlayDto(
  { play, group, game, event, winnerNames }: DashboardPlayView,
  viewerId: string,
): Schemas['DashboardPlay'] {
  const mine = play.participants.find((p) => p.userId === viewerId);
  return {
    id: play.id,
    groupId: group.id,
    groupName: group.name,
    game: toGameDto(game),
    playedAt: iso(play.playedAt),
    event,
    playerCount: play.participants.length,
    winnerNames,
    myResult: mine ? (mine.isWinner ? 'won' : 'played') : null,
  };
}

// ---- Plays ----

export const playEtag = (view: PlayView) => `"${view.play.version}"`;

export function toPlayDto({ play, game, event, people, canEdit }: PlayView): Schemas['Play'] {
  const recorder = play.recordedById ? people.get(play.recordedById) : undefined;
  return {
    id: play.id,
    groupId: play.groupId,
    event,
    game: toGameDto(game),
    playedAt: iso(play.playedAt),
    durationMinutes: play.durationMinutes,
    notes: play.notes,
    participants: play.participants.map((p) => {
      const user = p.userId ? people.get(p.userId) : undefined;
      return {
        user: user ? toPublicUserDto(user) : null,
        guestName: p.guestName,
        name: user?.displayName ?? p.guestName ?? 'Former member',
        score: p.score,
        position: p.position,
        isWinner: p.isWinner,
      };
    }),
    recordedBy: recorder ? toPublicUserDto(recorder) : null,
    canEdit,
    createdAt: iso(play.createdAt),
    updatedAt: iso(play.updatedAt),
  };
}
