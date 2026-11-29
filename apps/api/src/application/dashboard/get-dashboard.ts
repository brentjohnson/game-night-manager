import type { Event } from '../../domain/event/event.js';
import type { Game } from '../../domain/game/game.js';
import type { Group } from '../../domain/group/group.js';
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
import type { UnitOfWork } from '../ports/unit-of-work.js';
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

export interface DashboardView {
  needsResponse: NeedsResponse[];
  upcoming: DashboardEventView[];
  groups: { group: Group; nextEvent: DashboardEventView | null }[];
  unreadNotificationCount: number;
  viewerId: string;
}

/** A scheduled night still shows for a while after it starts (it's tonight, after all). */
const STILL_UPCOMING_MS = 12 * 3_600_000;
/** Enough for anyone's groups at this scale; the dashboard isn't paged. */
const MAX_GROUPS = 200;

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
        unreadNotificationCount,
        viewerId: me,
      };
    });
  }
}
