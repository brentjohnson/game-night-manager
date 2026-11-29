import type { Event } from '../../domain/event/event.js';
import type { Game } from '../../domain/game/game.js';
import type { Group } from '../../domain/group/group.js';
import type { Play } from '../../domain/play/play.js';
import type { User } from '../../domain/user/user.js';
import type { Actor } from '../auth.js';
import { gamesById } from '../games/shared.js';
import { usersById } from '../groups/shared.js';
import type { MyInviteView } from '../groups/views.js';
import type { Clock } from '../ports/clock.js';
import type { EventRepository } from '../ports/event-repository.js';
import type { GameRepository } from '../ports/game-repository.js';
import type { GroupInviteRepository } from '../ports/group-invite-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { NotificationRepository } from '../ports/notification-repository.js';
import type { PlayRepository } from '../ports/play-repository.js';
import type { Tx, UnitOfWork } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';

export interface DashboardEventView {
  event: Event;
  group: Group;
  host: User;
  selectedGames: Game[];
}

export type NeedsResponse =
  | { kind: 'group_invite'; invite: MyInviteView; deadline: null }
  | { kind: 'mark_dates' | 'vote' | 'rsvp'; event: DashboardEventView; deadline: Date | null };

export interface DashboardPlayView {
  play: Play;
  group: Group;
  game: Game;
  event: { id: string; title: string } | null;
  /** Display names of the winners, guests by name, in seat order. */
  winnerNames: string[];
}

export interface DashboardView {
  needsResponse: NeedsResponse[];
  upcoming: DashboardEventView[];
  groups: { group: Group; nextEvent: DashboardEventView | null }[];
  recentPlays: DashboardPlayView[];
  unreadNotificationCount: number;
  viewerId: string;
}

/** A scheduled night still shows for a while after it starts (it's tonight, after all). */
const STILL_UPCOMING_MS = 12 * 3_600_000;
/** Enough for anyone's groups at this scale; the dashboard isn't paged. */
const MAX_GROUPS = 200;
/** "Recent results" (feature doc §4.7, item 4). */
const RECENT_PLAYS = 5;

/** Upcoming order: scheduled by start, then polling by creation, then drafts. */
function upcomingOrder(a: Event, b: Event): number {
  const rank = (e: Event) => (e.status === 'scheduled' ? 0 : e.status === 'date_polling' ? 1 : 2);
  const key = (e: Event) => (e.confirmedDate?.startsAt ?? e.createdAt).getTime();
  return rank(a) - rank(b) || key(a) - key(b);
}

/**
 * The read-optimized home screen (architecture §4.4, feature doc §4.7). The "needs your
 * response" rules live here, on the server, so every client agrees on them.
 */
export class GetDashboard {
  constructor(
    private readonly deps: {
      uow: UnitOfWork;
      groups: GroupRepository;
      events: EventRepository;
      invites: GroupInviteRepository;
      users: UserRepository;
      games: GameRepository;
      notifications: NotificationRepository;
      plays: PlayRepository;
      clock: Clock;
    },
  ) {}

  execute(actor: Actor): Promise<DashboardView> {
    const { uow, groups, events, invites, users, games, notifications, clock } = this.deps;
    const me = actor.userId;
    return uow.run(async (tx) => {
      const now = clock.now();
      const [myGroups, openEvents, pending, unreadNotificationCount] = await Promise.all([
        groups.listForMember(tx, me, { limit: MAX_GROUPS }),
        events.listOpenForUser(tx, me),
        invites.listPendingForInvitee(tx, me),
        notifications.countUnread(tx, me),
      ]);

      // Events of groups the user is still in (archived groups have gone).
      const groupById = new Map(myGroups.map((g) => [g.id, g]));
      const recentPlays = await this.recentPlays(tx, [...groupById.values()]);
      const relevant = openEvents
        .filter((e) => groupById.has(e.groupId))
        .filter(
          (e) =>
            e.status !== 'scheduled' ||
            e.confirmedDate!.startsAt.getTime() >= now.getTime() - STILL_UPCOMING_MS,
        )
        .sort(upcomingOrder);

      const [people, gameMap] = await Promise.all([
        usersById(users, tx, [
          ...relevant.map((e) => e.hostId),
          ...pending.map((i) => i.invitedById),
        ]),
        gamesById(
          games,
          tx,
          relevant.flatMap((e) => e.gameSelection.selectedGameIds),
        ),
      ]);
      const upcoming = relevant.flatMap((event): DashboardEventView[] => {
        const host = people.get(event.hostId);
        if (!host) return [];
        const selectedGames = event.gameSelection.selectedGameIds.flatMap(
          (id) => gameMap.get(id) ?? [],
        );
        return [{ event, group: groupById.get(event.groupId)!, host, selectedGames }];
      });

      const inviteItems: NeedsResponse[] = [];
      for (const invite of pending) {
        const group = await groups.findById(tx, invite.groupId);
        const invitedBy = people.get(invite.invitedById);
        if (group && invitedBy) {
          inviteItems.push({
            kind: 'group_invite',
            invite: { invite, group, invitedBy },
            deadline: null,
          });
        }
      }

      const eventItems: NeedsResponse[] = [];
      for (const view of upcoming) {
        const { event } = view;
        if (event.status === 'date_polling' && !event.hasAnsweredAllDates(me)) {
          eventItems.push({
            kind: 'mark_dates',
            event: view,
            deadline: event.availabilityDeadline,
          });
        }
        const selection = event.gameSelection;
        if (event.status !== 'draft' && selection.status === 'voting' && !selection.ballotOf(me)) {
          eventItems.push({ kind: 'vote', event: view, deadline: selection.votingDeadline });
        }
        if (
          event.status === 'scheduled' &&
          event.rsvpOf(me) === 'pending' &&
          event.confirmedDate!.startsAt.getTime() > now.getTime()
        ) {
          eventItems.push({ kind: 'rsvp', event: view, deadline: null });
        }
      }
      // Soonest deadline first; items without one keep their upcoming order, last.
      const byDeadline = (a: NeedsResponse, b: NeedsResponse) =>
        (a.deadline?.getTime() ?? Infinity) - (b.deadline?.getTime() ?? Infinity);
      eventItems.sort((a, b) => byDeadline(a, b) || 0);

      return {
        needsResponse: [...inviteItems, ...eventItems],
        upcoming,
        groups: myGroups.map((group) => ({
          group,
          nextEvent: upcoming.find((v) => v.group.id === group.id) ?? null,
        })),
        recentPlays,
        unreadNotificationCount,
        viewerId: me,
      };
    });
  }

  private async recentPlays(tx: Tx, myGroups: Group[]): Promise<DashboardPlayView[]> {
    const { plays, users, games, events } = this.deps;
    const recent = await plays.listRecentForGroups(
      tx,
      myGroups.map((g) => g.id),
      RECENT_PLAYS,
    );
    const eventIds = [...new Set(recent.flatMap((p) => p.eventId ?? []))];
    const [people, gameMap, nights] = await Promise.all([
      usersById(
        users,
        tx,
        recent.flatMap((p) => p.memberIds()),
      ),
      gamesById(
        games,
        tx,
        recent.map((p) => p.gameId),
      ),
      Promise.all(eventIds.map((id) => events.findById(tx, id))),
    ]);
    const eventById = new Map(nights.flatMap((e) => (e ? [[e.id, e] as const] : [])));
    const groupById = new Map(myGroups.map((g) => [g.id, g]));
    return recent.flatMap((play): DashboardPlayView[] => {
      const game = gameMap.get(play.gameId);
      const group = groupById.get(play.groupId);
      if (!game || !group) return [];
      const event = play.eventId ? eventById.get(play.eventId) : undefined;
      return [
        {
          play,
          group,
          game,
          event: event ? { id: event.id, title: event.title } : null,
          winnerNames: play.participants
            .filter((p) => p.isWinner)
            .map((p) =>
              p.userId ? (people.get(p.userId)?.displayName ?? 'Former member') : p.guestName!,
            ),
        },
      ];
    });
  }
}
