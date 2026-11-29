import { and, count, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { NotificationRepository } from '../../application/ports/notification-repository.js';
import type { Tx } from '../../application/ports/unit-of-work.js';
import { Notification } from '../../domain/notification/notification.js';
import { notifications } from '../db/schema.js';
import { asDbTx } from '../db/unit-of-work.js';

export class DrizzleNotificationRepository implements NotificationRepository {
  async createMany(tx: Tx, list: readonly Notification[]): Promise<void> {
    if (list.length === 0) return;
    await asDbTx(tx)
      .insert(notifications)
      .values(list.map((n) => n.toProps()));
  }

  async listForUser(
    tx: Tx,
    userId: string,
    page: { limit: number; afterId?: string },
  ): Promise<Notification[]> {
    const rows = await asDbTx(tx)
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          page.afterId ? lt(notifications.id, page.afterId) : undefined,
        ),
      )
      .orderBy(desc(notifications.id))
      .limit(page.limit);
    return rows.map((row) => Notification.rehydrate(row));
  }

  async countUnread(tx: Tx, userId: string): Promise<number> {
    const [row] = await asDbTx(tx)
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return row?.n ?? 0;
  }

  async markRead(
    tx: Tx,
    userId: string,
    which: readonly string[] | 'all',
    now: Date,
  ): Promise<void> {
    if (which !== 'all' && which.length === 0) return;
    await asDbTx(tx)
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          eq(notifications.userId, userId),
          isNull(notifications.readAt),
          which === 'all' ? undefined : inArray(notifications.id, [...which]),
        ),
      );
  }
}
