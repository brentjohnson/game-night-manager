import { Notification } from '../../domain/notification/notification.js';
import type { Clock } from '../ports/clock.js';
import type { IdGenerator } from '../ports/id-generator.js';
import type { NotificationRepository } from '../ports/notification-repository.js';
import type { Tx } from '../ports/unit-of-work.js';
import type { UserRepository } from '../ports/user-repository.js';
import { planNotification, type NotificationFact } from './policy.js';

/**
 * Turns facts into in-app notifications, written in the caller's transaction so a change and
 * its notifications commit together (architecture §9). Email and push will hang off here too.
 */
export class Notifier {
  constructor(
    private readonly deps: {
      notifications: NotificationRepository;
      users: UserRepository;
      clock: Clock;
      ids: IdGenerator;
    },
  ) {}

  async notify(tx: Tx, fact: NotificationFact): Promise<void> {
    const plan = planNotification(fact);
    if (plan.recipientIds.length === 0) return;
    const actor = await this.deps.users.findById(tx, fact.actorId);
    const now = this.deps.clock.now();
    await this.deps.notifications.createMany(
      tx,
      plan.recipientIds.map((userId) =>
        Notification.create({
          id: this.deps.ids.newId(),
          userId,
          type: plan.type,
          payload: { ...plan.payload, actorName: actor?.displayName ?? null },
          createdAt: now,
        }),
      ),
    );
  }
}
