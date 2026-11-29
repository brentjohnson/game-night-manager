import type { Event } from '../../domain/event/event.js';
import type { Group } from '../../domain/group/group.js';
import type {
  NotificationPayload,
  NotificationType,
} from '../../domain/notification/notification.js';

/**
 * Something that happened which people should hear about. Use cases report facts; the policy
 * decides who is told. Facts about drafts are never reported (only the host knows of them).
 */
export type NotificationFact =
  | { type: 'group_invite'; actorId: string; group: Group; inviteeId: string }
  | { type: 'member_joined'; actorId: string; group: Group }
  | { type: 'event_invite'; actorId: string; group: Group; event: Event; recipientIds?: string[] }
  | { type: 'date_confirmed'; actorId: string; group: Group; event: Event }
  | { type: 'voting_opened'; actorId: string; group: Group; event: Event }
  | { type: 'games_decided'; actorId: string; group: Group; event: Event; gameNames: string[] }
  | { type: 'event_cancelled'; actorId: string; group: Group; event: Event };

export interface PlannedNotification {
  type: NotificationType;
  recipientIds: string[];
  payload: Omit<NotificationPayload, 'actorName'>;
}

/** Who hears about a fact. Nobody is told about their own action. */
export function planNotification(fact: NotificationFact): PlannedNotification {
  const base = { groupId: fact.group.id, groupName: fact.group.name };
  const noEvent = {
    eventId: null,
    eventTitle: null,
    startsAt: null,
    timeZone: null,
    gameNames: [],
  };
  const others = (ids: readonly string[]) => [...new Set(ids)].filter((id) => id !== fact.actorId);

  switch (fact.type) {
    case 'group_invite':
      return {
        type: fact.type,
        recipientIds: others([fact.inviteeId]),
        payload: { ...base, ...noEvent },
      };
    case 'member_joined':
      return {
        type: fact.type,
        recipientIds: others(
          fact.group.members.filter((m) => m.role !== 'member').map((m) => m.userId),
        ),
        payload: { ...base, ...noEvent },
      };
    default: {
      const { event } = fact;
      const invitees = event.invitees.map((i) => i.userId);
      const recipients =
        fact.type === 'event_invite' && fact.recipientIds ? fact.recipientIds : invitees;
      return {
        type: fact.type,
        recipientIds: others(recipients),
        payload: {
          ...base,
          eventId: event.id,
          eventTitle: event.title,
          startsAt: event.confirmedDate?.startsAt.toISOString() ?? null,
          timeZone: event.timeZone,
          gameNames: fact.type === 'games_decided' ? fact.gameNames : [],
        },
      };
    }
  }
}
