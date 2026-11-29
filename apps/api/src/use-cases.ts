import { GetDashboard } from './application/dashboard/get-dashboard.js';
import { CreateEvent } from './application/events/create-event.js';
import {
  AddDateOption,
  RemoveDateOption,
  ReplaceInvitees,
  UpdateEvent,
} from './application/events/edit-event.js';
import { GetAvailability, GetEvent } from './application/events/get-event.js';
import {
  CancelEvent,
  CompleteEvent,
  ConfirmDate,
  DeleteEvent,
  PublishEvent,
} from './application/events/lifecycle.js';
import {
  AddCandidate,
  CastBallot,
  CloseVoting,
  GetVoteResults,
  OpenVoting,
  RemoveCandidate,
  SetSelectedGames,
} from './application/events/game-selection.js';
import { ListGroupEvents } from './application/events/list-group-events.js';
import { SetAvailability, SetRsvp } from './application/events/responses.js';
import { CreateCustomGame, GetGame, SearchGames } from './application/games/game-catalog.js';
import { ChangeMemberRole } from './application/groups/change-member-role.js';
import { CreateGroup } from './application/groups/create-group.js';
import { DeleteGroup } from './application/groups/delete-group.js';
import { GetGroup } from './application/groups/get-group.js';
import { ListMembers } from './application/groups/list-members.js';
import { ListMyGroups } from './application/groups/list-my-groups.js';
import { RemoveMember } from './application/groups/remove-member.js';
import { TransferOwnership } from './application/groups/transfer-ownership.js';
import { UpdateGroup } from './application/groups/update-group.js';
import { CreateInvite } from './application/invites/create-invite.js';
import { ListGroupInvites } from './application/invites/list-group-invites.js';
import { ListMyInvites } from './application/invites/list-my-invites.js';
import { AcceptInvite, DeclineInvite } from './application/invites/respond-to-invite.js';
import { RevokeInvite } from './application/invites/revoke-invite.js';
import { CreateJoinLink } from './application/join-links/create-join-link.js';
import { JoinGroup } from './application/join-links/join-group.js';
import { ListJoinLinks } from './application/join-links/list-join-links.js';
import { PreviewJoinLink } from './application/join-links/preview-join-link.js';
import { RevokeJoinLink } from './application/join-links/revoke-join-link.js';
import {
  ListMyNotifications,
  MarkNotificationsRead,
} from './application/notifications/my-notifications.js';
import { Notifier } from './application/notifications/notifier.js';
import {
  DeletePlay,
  GetPlay,
  ListGroupPlays,
  LogPlay,
  UpdatePlay,
} from './application/plays/plays.js';
import type { BggGateway } from './application/ports/bgg-gateway.js';
import type { Clock } from './application/ports/clock.js';
import type { EventRepository } from './application/ports/event-repository.js';
import type { GameRepository } from './application/ports/game-repository.js';
import type { GroupInviteRepository } from './application/ports/group-invite-repository.js';
import type { GroupRepository } from './application/ports/group-repository.js';
import type { IdGenerator } from './application/ports/id-generator.js';
import type { JoinLinkRepository } from './application/ports/join-link-repository.js';
import type { NotificationRepository } from './application/ports/notification-repository.js';
import type { PlayRepository } from './application/ports/play-repository.js';
import type { SecretTokens } from './application/ports/secret-tokens.js';
import type { UnitOfWork } from './application/ports/unit-of-work.js';
import type { UserRepository } from './application/ports/user-repository.js';
import { GetCurrentUser } from './application/users/get-current-user.js';
import { LookupUser } from './application/users/lookup-user.js';
import { ResolveActor } from './application/users/resolve-actor.js';
import { UpdateCurrentUser } from './application/users/update-current-user.js';

/** The driven adapters every use case is built from. */
export interface Adapters {
  uow: UnitOfWork;
  users: UserRepository;
  groups: GroupRepository;
  invites: GroupInviteRepository;
  joinLinks: JoinLinkRepository;
  events: EventRepository;
  games: GameRepository;
  notifications: NotificationRepository;
  plays: PlayRepository;
  /** Null when no BGG token is configured: game search is then local only. */
  bgg: BggGateway | null;
  tokens: SecretTokens;
  clock: Clock;
  ids: IdGenerator;
}

/**
 * Wire use cases from adapters. Shared by the composition root (real adapters) and the
 * HTTP tests (in-memory adapters), so both run exactly the same wiring.
 */
export function createUseCases(adapters: Adapters) {
  const a = { ...adapters, notifier: new Notifier(adapters) };
  return {
    resolveActor: new ResolveActor(a),
    getCurrentUser: new GetCurrentUser(a),
    updateCurrentUser: new UpdateCurrentUser(a),
    lookupUser: new LookupUser(a),

    createGroup: new CreateGroup(a),
    listMyGroups: new ListMyGroups(a),
    getGroup: new GetGroup(a),
    updateGroup: new UpdateGroup(a),
    deleteGroup: new DeleteGroup(a),
    transferOwnership: new TransferOwnership(a),
    listMembers: new ListMembers(a),
    changeMemberRole: new ChangeMemberRole(a),
    removeMember: new RemoveMember(a),

    createInvite: new CreateInvite(a),
    listGroupInvites: new ListGroupInvites(a),
    revokeInvite: new RevokeInvite(a),
    listMyInvites: new ListMyInvites(a),
    acceptInvite: new AcceptInvite(a),
    declineInvite: new DeclineInvite(a),

    createJoinLink: new CreateJoinLink(a),
    listJoinLinks: new ListJoinLinks(a),
    revokeJoinLink: new RevokeJoinLink(a),
    previewJoinLink: new PreviewJoinLink(a),
    joinGroup: new JoinGroup(a),

    createEvent: new CreateEvent(a),
    listGroupEvents: new ListGroupEvents(a),
    getEvent: new GetEvent(a),
    updateEvent: new UpdateEvent(a),
    deleteEvent: new DeleteEvent(a),
    publishEvent: new PublishEvent(a),
    cancelEvent: new CancelEvent(a),
    completeEvent: new CompleteEvent(a),
    replaceInvitees: new ReplaceInvitees(a),
    addDateOption: new AddDateOption(a),
    removeDateOption: new RemoveDateOption(a),
    getAvailability: new GetAvailability(a),
    setAvailability: new SetAvailability(a),
    confirmDate: new ConfirmDate(a),
    setRsvp: new SetRsvp(a),

    addCandidate: new AddCandidate(a),
    removeCandidate: new RemoveCandidate(a),
    openVoting: new OpenVoting(a),
    closeVoting: new CloseVoting(a),
    setSelectedGames: new SetSelectedGames(a),
    castBallot: new CastBallot(a),
    getVoteResults: new GetVoteResults(a),

    searchGames: new SearchGames(a),
    getGame: new GetGame(a),
    createCustomGame: new CreateCustomGame(a),

    getDashboard: new GetDashboard(a),
    listMyNotifications: new ListMyNotifications(a),
    markNotificationsRead: new MarkNotificationsRead(a),

    logPlay: new LogPlay(a),
    listGroupPlays: new ListGroupPlays(a),
    getPlay: new GetPlay(a),
    updatePlay: new UpdatePlay(a),
    deletePlay: new DeletePlay(a),
  };
}

export type UseCases = ReturnType<typeof createUseCases>;
