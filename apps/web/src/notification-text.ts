import type { AppNotification } from '@gnm/api-client';
import { formatWhen } from './datetime';

/** One line describing a notification, in the reader's time zone. */
export function notificationText(n: AppNotification, timeZone: string): string {
  const who = n.actorName ?? 'Someone';
  const night = n.eventTitle ?? 'a game night';
  const when = n.startsAt ? formatWhen(n.startsAt, null, timeZone) : null;
  switch (n.type) {
    case 'group_invite':
      return `${who} invited you to ${n.groupName}`;
    case 'member_joined':
      return `${who} joined ${n.groupName}`;
    case 'event_invite':
      return when
        ? `${who} invited you to ${night}: ${when}`
        : `${who} invited you to ${night}. Which dates work?`;
    case 'date_confirmed':
      return `Date confirmed for ${night}${when ? `: ${when}` : ''}`;
    case 'voting_opened':
      return `Vote on the game for ${night}`;
    case 'games_decided':
      return `${night} will play ${n.gameNames.join(' + ') || 'the chosen games'}`;
    case 'event_cancelled':
      return `${night} was cancelled`;
  }
}

/** Where a notification leads. */
export function notificationLink(n: AppNotification): string {
  if (n.type === 'group_invite') return '/';
  if (n.eventId) return `/events/${n.eventId}`;
  return `/groups/${n.groupId}`;
}

/** "5 min ago", "3 h ago", "2 d ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
