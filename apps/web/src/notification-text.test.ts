import type { AppNotification } from '@gnm/api-client';
import { describe, expect, it } from 'vitest';
import { notificationLink, notificationText, timeAgo } from './notification-text';

const base: AppNotification = {
  id: 'n1',
  type: 'event_invite',
  actorName: 'Riley',
  groupId: 'g1',
  groupName: 'Friday Crew',
  eventId: 'e1',
  eventTitle: 'December Night',
  startsAt: null,
  timeZone: 'UTC',
  gameNames: [],
  readAt: null,
  createdAt: '2026-11-28T20:00:00Z',
};

describe('notificationText', () => {
  it.each<[Partial<AppNotification>, RegExp]>([
    [{ type: 'group_invite', eventId: null }, /^Riley invited you to Friday Crew$/],
    [{ type: 'member_joined', actorName: 'Sam' }, /^Sam joined Friday Crew$/],
    [{}, /invited you to December Night\. Which dates work\?/],
    [{ startsAt: '2026-12-05T01:00:00Z' }, /invited you to December Night: .+/],
    [
      { type: 'date_confirmed', startsAt: '2026-12-05T01:00:00Z' },
      /^Date confirmed for December Night: /,
    ],
    [{ type: 'voting_opened' }, /^Vote on the game for December Night$/],
    [{ type: 'games_decided', gameNames: ['Brass', 'Azul'] }, /will play Brass \+ Azul$/],
    [{ type: 'event_cancelled' }, /^December Night was cancelled$/],
  ])('%j', (overrides, text) => {
    expect(notificationText({ ...base, ...overrides }, 'America/Chicago')).toMatch(text);
  });

  it('links to the event, the group, or home for invites', () => {
    expect(notificationLink(base)).toBe('/events/e1');
    expect(notificationLink({ ...base, type: 'member_joined', eventId: null })).toBe('/groups/g1');
    expect(notificationLink({ ...base, type: 'group_invite', eventId: null })).toBe('/');
  });

  it('says how long ago', () => {
    const now = Date.parse('2026-11-28T20:00:00Z');
    expect(timeAgo('2026-11-28T19:59:50Z', now)).toBe('just now');
    expect(timeAgo('2026-11-28T19:45:00Z', now)).toBe('15 min ago');
    expect(timeAgo('2026-11-28T17:00:00Z', now)).toBe('3 h ago');
    expect(timeAgo('2026-11-26T20:00:00Z', now)).toBe('2 d ago');
  });
});
