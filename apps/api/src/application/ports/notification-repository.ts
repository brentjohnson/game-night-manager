import type { Notification } from '../../domain/notification/notification.js';
import type { Tx } from './unit-of-work.js';

export interface NotificationRepository {
  createMany(tx: Tx, notifications: readonly Notification[]): Promise<void>;
  /** Newest first, starting after `afterId` (exclusive). */
  listForUser(
    tx: Tx,
    userId: string,
    page: { limit: number; afterId?: string },
  ): Promise<Notification[]>;
  countUnread(tx: Tx, userId: string): Promise<number>;
  /** Mark the user's notifications read: the given IDs, or all. Others' IDs are ignored. */
  markRead(tx: Tx, userId: string, which: readonly string[] | 'all', now: Date): Promise<void>;
}
