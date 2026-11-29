import type { Notification } from '../../domain/notification/notification.js';
import type { Actor } from '../auth.js';
import { decodeCursor, DEFAULT_PAGE_SIZE, toPage } from '../pagination.js';
import type { Clock } from '../ports/clock.js';
import type { NotificationRepository } from '../ports/notification-repository.js';
import type { UnitOfWork } from '../ports/unit-of-work.js';

interface Deps {
  uow: UnitOfWork;
  notifications: NotificationRepository;
}

export interface NotificationPageView {
  items: Notification[];
  nextCursor: string | null;
  unreadCount: number;
}

export class ListMyNotifications {
  constructor(private readonly deps: Deps) {}

  execute(actor: Actor, query: { limit?: number; cursor?: string }): Promise<NotificationPageView> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const afterId = decodeCursor(query.cursor);
    return this.deps.uow.run(async (tx) => {
      const [rows, unreadCount] = await Promise.all([
        this.deps.notifications.listForUser(tx, actor.userId, { limit: limit + 1, afterId }),
        this.deps.notifications.countUnread(tx, actor.userId),
      ]);
      return { ...toPage(rows, limit), unreadCount };
    });
  }
}

export class MarkNotificationsRead {
  constructor(private readonly deps: Deps & { clock: Clock }) {}

  execute(actor: Actor, which: readonly string[] | 'all'): Promise<number> {
    return this.deps.uow.run(async (tx) => {
      await this.deps.notifications.markRead(tx, actor.userId, which, this.deps.clock.now());
      return this.deps.notifications.countUnread(tx, actor.userId);
    });
  }
}
