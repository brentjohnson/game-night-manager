import type { Clock } from '../../src/application/ports/clock.js';
import type { GameRepository } from '../../src/application/ports/game-repository.js';
import type { NotificationRepository } from '../../src/application/ports/notification-repository.js';
import type { PlayRepository } from '../../src/application/ports/play-repository.js';
import {
  StaleEventError,
  type EventRepository,
  type EventScope,
} from '../../src/application/ports/event-repository.js';
import {
  InviteAlreadyPendingError,
  type GroupInviteRepository,
} from '../../src/application/ports/group-invite-repository.js';
import {
  StaleGroupError,
  type GroupRepository,
} from '../../src/application/ports/group-repository.js';
import type { JoinLinkRepository } from '../../src/application/ports/join-link-repository.js';
import type { IdGenerator } from '../../src/application/ports/id-generator.js';
import type { Tx, UnitOfWork } from '../../src/application/ports/unit-of-work.js';
import {
  IdentityAlreadyLinkedError,
  UsernameTakenError,
  type UserRepository,
} from '../../src/application/ports/user-repository.js';
import { Event, type EventProps } from '../../src/domain/event/event.js';
import { Game, type GameProps } from '../../src/domain/game/game.js';
import { Play, type PlayProps } from '../../src/domain/play/play.js';
import {
  Notification,
  type NotificationProps,
} from '../../src/domain/notification/notification.js';
import { Group, type GroupProps } from '../../src/domain/group/group.js';
import { GroupInvite, type GroupInviteProps } from '../../src/domain/group/group-invite.js';
import { JoinLink, type JoinLinkProps } from '../../src/domain/group/join-link.js';
import { User, type UserProps } from '../../src/domain/user/user.js';

/** In-memory adapters for fast tests of use cases and HTTP handlers. */
export class InMemoryUnitOfWork implements UnitOfWork {
  run<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return work({} as Tx);
  }
}

export class InMemoryUserRepository implements UserRepository {
  readonly rows = new Map<string, UserProps>();
  readonly identities = new Map<string, string>(); // subject -> userId

  async findById(_tx: Tx, id: string) {
    const row = this.rows.get(id);
    return row ? User.rehydrate(row) : null;
  }

  async findByIdentity(tx: Tx, subject: string) {
    const userId = this.identities.get(subject);
    return userId ? this.findById(tx, userId) : null;
  }

  async findByUsername(_tx: Tx, username: string) {
    const row = [...this.rows.values()].find((r) => r.username === username);
    return row ? User.rehydrate(row) : null;
  }

  async findByEmail(_tx: Tx, email: string) {
    const row = [...this.rows.values()].find((r) => r.email === email);
    return row ? User.rehydrate(row) : null;
  }

  async findByIds(_tx: Tx, ids: readonly string[]) {
    return ids.flatMap((id) => {
      const row = this.rows.get(id);
      return row ? [User.rehydrate(row)] : [];
    });
  }

  async isUsernameTaken(_tx: Tx, username: string, exceptUserId: string) {
    return [...this.rows.values()].some((r) => r.username === username && r.id !== exceptUserId);
  }

  async create(_tx: Tx, user: User, subject: string) {
    if (this.identities.has(subject)) throw new IdentityAlreadyLinkedError(subject);
    this.rows.set(user.id, { ...user.toProps() });
    this.identities.set(subject, user.id);
  }

  async save(_tx: Tx, user: User) {
    const props = user.toProps();
    const clash = [...this.rows.values()].some(
      (r) => props.username !== null && r.username === props.username && r.id !== props.id,
    );
    if (clash) throw new UsernameTakenError(props.username ?? '');
    this.rows.set(user.id, { ...props });
  }
}

/** Newest first by ID, which is how UUIDv7 (and sequentialIds) sort by creation time. */
const newestFirst = <T extends { id: string }>(a: T, b: T) => b.id.localeCompare(a.id);

export class InMemoryGroupRepository implements GroupRepository {
  readonly rows = new Map<string, GroupProps>();

  async findById(_tx: Tx, id: string) {
    const row = this.rows.get(id);
    return row && !row.archivedAt ? Group.rehydrate(row) : null;
  }

  async listForMember(_tx: Tx, userId: string, page: { limit: number; afterId?: string }) {
    return [...this.rows.values()]
      .filter((g) => !g.archivedAt && g.members.some((m) => m.userId === userId))
      .filter((g) => !page.afterId || g.id < page.afterId)
      .sort(newestFirst)
      .slice(0, page.limit)
      .map((g) => Group.rehydrate(g));
  }

  async create(_tx: Tx, group: Group) {
    this.rows.set(group.id, group.toProps() as GroupProps);
  }

  async save(_tx: Tx, group: Group) {
    const current = this.rows.get(group.id);
    if (!current || current.version !== group.version) throw new StaleGroupError(group.id);
    group.markSaved(group.version + 1);
    this.rows.set(group.id, group.toProps() as GroupProps);
  }
}

export class InMemoryGroupInviteRepository implements GroupInviteRepository {
  readonly rows = new Map<string, GroupInviteProps>();

  private all() {
    return [...this.rows.values()].sort(newestFirst);
  }

  async findById(_tx: Tx, id: string) {
    const row = this.rows.get(id);
    return row ? GroupInvite.rehydrate(row) : null;
  }

  async findPending(_tx: Tx, groupId: string, inviteeId: string) {
    const row = this.all().find(
      (r) => r.groupId === groupId && r.inviteeId === inviteeId && r.status === 'pending',
    );
    return row ? GroupInvite.rehydrate(row) : null;
  }

  async listPendingForGroup(_tx: Tx, groupId: string) {
    return this.all()
      .filter((r) => r.groupId === groupId && r.status === 'pending')
      .map((r) => GroupInvite.rehydrate(r));
  }

  async listPendingForInvitee(_tx: Tx, inviteeId: string) {
    return this.all()
      .filter((r) => r.inviteeId === inviteeId && r.status === 'pending')
      .map((r) => GroupInvite.rehydrate(r));
  }

  async create(tx: Tx, invite: GroupInvite) {
    if (await this.findPending(tx, invite.groupId, invite.inviteeId)) {
      throw new InviteAlreadyPendingError(invite.id);
    }
    this.rows.set(invite.id, { ...invite.toProps() });
  }

  async save(_tx: Tx, invite: GroupInvite) {
    this.rows.set(invite.id, { ...invite.toProps() });
  }
}

export class InMemoryJoinLinkRepository implements JoinLinkRepository {
  readonly rows = new Map<string, JoinLinkProps>();

  async findById(_tx: Tx, id: string) {
    const row = this.rows.get(id);
    return row ? JoinLink.rehydrate(row) : null;
  }

  async findBySecretHash(_tx: Tx, hash: string) {
    const row = [...this.rows.values()].find((r) => r.tokenHash === hash || r.codeHash === hash);
    return row ? JoinLink.rehydrate(row) : null;
  }

  async listForGroup(_tx: Tx, groupId: string) {
    return [...this.rows.values()]
      .filter((r) => r.groupId === groupId)
      .sort(newestFirst)
      .map((r) => JoinLink.rehydrate(r));
  }

  async create(_tx: Tx, link: JoinLink) {
    this.rows.set(link.id, { ...link.toProps() });
  }

  async save(_tx: Tx, link: JoinLink) {
    this.rows.set(link.id, { ...link.toProps() });
  }
}

export class InMemoryEventRepository implements EventRepository {
  readonly rows = new Map<string, EventProps>();

  async findById(_tx: Tx, id: string) {
    const row = this.rows.get(id);
    return row ? Event.rehydrate(row) : null;
  }

  async listForGroup(
    _tx: Tx,
    groupId: string,
    query: { viewerId: string; scope: EventScope; limit: number; afterId?: string },
  ) {
    const upcoming = ['draft', 'date_polling', 'scheduled'];
    return [...this.rows.values()]
      .filter((e) => e.groupId === groupId)
      .filter((e) => upcoming.includes(e.status) === (query.scope === 'upcoming'))
      .filter((e) => e.status !== 'draft' || e.hostId === query.viewerId)
      .filter((e) => !query.afterId || e.id < query.afterId)
      .sort(newestFirst)
      .slice(0, query.limit)
      .map((e) => Event.rehydrate(e));
  }

  async listOpenForGroup(_tx: Tx, groupId: string) {
    return [...this.rows.values()]
      .filter(
        (e) => e.groupId === groupId && ['draft', 'date_polling', 'scheduled'].includes(e.status),
      )
      .map((e) => Event.rehydrate(e));
  }

  async listOpenForUser(_tx: Tx, userId: string) {
    return [...this.rows.values()]
      .filter((e) => ['draft', 'date_polling', 'scheduled'].includes(e.status))
      .filter((e) => e.invitees.some((i) => i.userId === userId))
      .filter((e) => e.status !== 'draft' || e.hostId === userId)
      .map((e) => Event.rehydrate(e));
  }

  async create(_tx: Tx, event: Event) {
    this.rows.set(event.id, event.toProps() as EventProps);
  }

  async save(_tx: Tx, event: Event) {
    const current = this.rows.get(event.id);
    if (!current || current.version !== event.version) throw new StaleEventError(event.id);
    event.markSaved(event.version + 1);
    this.rows.set(event.id, event.toProps() as EventProps);
  }

  async saveResponses(_tx: Tx, event: Event, userId: string) {
    const current = this.rows.get(event.id)!;
    const next = event.toProps();
    this.rows.set(event.id, {
      ...current,
      gameSelection: {
        ...current.gameSelection,
        ballots: [
          ...current.gameSelection.ballots.filter((b) => b.userId !== userId),
          ...next.gameSelection.ballots.filter((b) => b.userId === userId),
        ],
      },
      invitees: current.invitees.map((i) =>
        i.userId === userId ? { ...next.invitees.find((n) => n.userId === userId)! } : i,
      ),
      availability: [
        ...current.availability.filter((a) => a.userId !== userId),
        ...next.availability.filter((a) => a.userId === userId),
      ],
    });
  }

  async delete(_tx: Tx, id: string) {
    this.rows.delete(id);
  }
}

/** Custom games are visible to their creator and anyone sharing a group with them. */
export class InMemoryGameRepository implements GameRepository {
  readonly rows = new Map<string, GameProps>();

  constructor(private readonly groups: InMemoryGroupRepository) {}

  private visible(game: GameProps, viewerId: string): boolean {
    if (!game.isCustom || game.createdById === viewerId) return true;
    return [...this.groups.rows.values()].some(
      (g) =>
        !g.archivedAt &&
        g.members.some((m) => m.userId === viewerId) &&
        g.members.some((m) => m.userId === game.createdById),
    );
  }

  async findByIds(_tx: Tx, ids: readonly string[]) {
    return ids.flatMap((id) => {
      const row = this.rows.get(id);
      return row ? [Game.rehydrate(row)] : [];
    });
  }

  async findVisible(tx: Tx, ids: readonly string[], viewerId: string) {
    return (await this.findByIds(tx, ids)).filter((g) => this.visible(g.toProps(), viewerId));
  }

  async search(_tx: Tx, query: { text: string; viewerId: string; limit: number }) {
    const text = query.text.toLowerCase();
    const rank = (name: string) => (name === text ? 0 : name.startsWith(text) ? 1 : 2);
    return [...this.rows.values()]
      .filter((g) => g.name.toLowerCase().includes(text) && this.visible(g, query.viewerId))
      .sort(
        (a, b) =>
          rank(a.name.toLowerCase()) - rank(b.name.toLowerCase()) ||
          a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
      )
      .slice(0, query.limit)
      .map((g) => Game.rehydrate(g));
  }

  async create(_tx: Tx, game: Game) {
    this.rows.set(game.id, game.toProps());
  }

  async findByBggIds(_tx: Tx, bggIds: readonly number[]) {
    return [...this.rows.values()]
      .filter((g) => g.bggId !== null && bggIds.includes(g.bggId))
      .map((g) => Game.rehydrate(g));
  }

  async upsertBggGames(_tx: Tx, games: readonly Game[]) {
    return games.map((game) => {
      const fresh = game.toProps();
      const existing = [...this.rows.values()].find((g) => g.bggId === fresh.bggId);
      const stored = existing
        ? { ...fresh, id: existing.id, createdAt: existing.createdAt }
        : fresh;
      this.rows.set(stored.id, stored);
      return Game.rehydrate(stored);
    });
  }

  /** Test helper: a BGG game in the catalog. */
  addBggGame(props: Partial<GameProps> & { id: string; name: string }) {
    this.rows.set(props.id, {
      bggId: Math.floor(Math.random() * 1e6),
      year: null,
      minPlayers: null,
      maxPlayers: null,
      minPlaytime: null,
      maxPlaytime: null,
      weight: null,
      thumbnailUrl: null,
      imageUrl: null,
      isCustom: false,
      createdById: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      ...props,
    });
    return props.id;
  }
}

export class InMemoryNotificationRepository implements NotificationRepository {
  readonly rows = new Map<string, NotificationProps>();

  async createMany(_tx: Tx, list: readonly Notification[]) {
    for (const n of list) this.rows.set(n.id, n.toProps());
  }

  async listForUser(_tx: Tx, userId: string, page: { limit: number; afterId?: string }) {
    return [...this.rows.values()]
      .filter((n) => n.userId === userId && (!page.afterId || n.id < page.afterId))
      .sort(newestFirst)
      .slice(0, page.limit)
      .map((n) => Notification.rehydrate(n));
  }

  async countUnread(_tx: Tx, userId: string) {
    return [...this.rows.values()].filter((n) => n.userId === userId && !n.readAt).length;
  }

  async markRead(_tx: Tx, userId: string, which: readonly string[] | 'all', now: Date) {
    for (const n of this.rows.values()) {
      if (n.userId === userId && !n.readAt && (which === 'all' || which.includes(n.id))) {
        n.readAt = now;
      }
    }
  }
}

export class InMemoryPlayRepository implements PlayRepository {
  readonly rows = new Map<string, PlayProps>();

  async findById(_tx: Tx, id: string) {
    const row = this.rows.get(id);
    return row ? Play.rehydrate(row) : null;
  }

  async listForGroup(
    _tx: Tx,
    groupId: string,
    query: { eventId?: string; gameId?: string; limit: number; afterId?: string },
  ) {
    const recentFirst = (a: PlayProps, b: PlayProps) =>
      b.playedAt.getTime() - a.playedAt.getTime() || b.id.localeCompare(a.id);
    const all = [...this.rows.values()]
      .filter((p) => p.groupId === groupId)
      .filter((p) => !query.eventId || p.eventId === query.eventId)
      .filter((p) => !query.gameId || p.gameId === query.gameId)
      .sort(recentFirst);
    const cursor = query.afterId ? this.rows.get(query.afterId) : undefined;
    return all
      .filter((p) => !cursor || recentFirst(cursor, p) < 0)
      .slice(0, query.limit)
      .map((p) => Play.rehydrate(p));
  }

  async listRecentForGroups(_tx: Tx, groupIds: readonly string[], limit: number) {
    return [...this.rows.values()]
      .filter((p) => groupIds.includes(p.groupId))
      .sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map((p) => Play.rehydrate(p));
  }

  async create(_tx: Tx, play: Play) {
    this.rows.set(play.id, play.toProps() as PlayProps);
  }

  async save(_tx: Tx, play: Play) {
    play.markSaved(play.version + 1);
    this.rows.set(play.id, play.toProps() as PlayProps);
  }

  async delete(_tx: Tx, id: string) {
    this.rows.delete(id);
  }
}

/** A clock tests can move forward. */
export function mutableClock(iso = '2026-11-28T20:00:00Z') {
  let now = new Date(iso);
  return {
    now: () => now,
    advance(ms: number) {
      now = new Date(now.getTime() + ms);
    },
  };
}

export const fixedClock = (iso = '2026-11-28T20:00:00Z'): Clock => ({ now: () => new Date(iso) });

export function sequentialIds(): IdGenerator {
  let n = 0;
  return {
    newId: () => `01937d3a-5b7c-7e3f-9a51-${String(++n).padStart(12, '0')}`,
  };
}
