import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let clock: { advance(ms: number): void };
let riley: Player; // owner
let sam: Player; // admin
let priya: Player; // member
let jordan: Player; // not yet a member
let groupId: string;

const AZUL = '00000000-0000-7000-8000-00000000000a';
const BRASS = '00000000-0000-7000-8000-00000000000b';
const NOW = Date.parse('2026-11-28T20:00:00Z');
const inDays = (d: number) => new Date(NOW + d * 86_400_000).toISOString();

beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  clock = t.clock;
  t.games.addBggGame({ id: AZUL, name: 'Azul' });
  t.games.addBggGame({ id: BRASS, name: 'Brass' });
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
  priya = await signIn(app, 'priya');
  jordan = await signIn(app, 'jordan');
  groupId = expectResponse(
    await riley.request('POST', '/groups', { body: { name: 'Friday Crew' } }),
    'createGroup',
    201,
  ).id;
  const group = (await t.groups.findById({} as never, groupId))!;
  for (const p of [sam, priya]) group.addMember(p.id, t.clock.now());
  group.changeRole(sam.id, 'admin', t.clock.now());
  await t.groups.save({} as never, group);
});
afterEach(() => app.close());

type Note = { id: string; type: string; actorName: string | null; eventTitle: string | null };
async function inbox(p: Player) {
  return expectResponse(
    await p.request('GET', '/me/notifications'),
    'listMyNotifications',
    200,
  ) as {
    items: (Note & Record<string, unknown>)[];
    unreadCount: number;
    nextCursor: string | null;
  };
}
const types = async (p: Player) => (await inbox(p)).items.map((n) => n.type);

const createEvent = (p: Player, body: object) =>
  p.request('POST', `/groups/${groupId}/events`, {
    body: { title: 'December Night', dateOptions: [{ startsAt: inDays(5) }], ...body },
  });

describe('group notifications', () => {
  it('tells an invitee, then the owner and admins when they join', async () => {
    await riley.request('POST', `/groups/${groupId}/invites`, { body: { userId: jordan.id } });
    const [invite] = (await inbox(jordan)).items;
    expect(invite).toMatchObject({
      type: 'group_invite',
      actorName: 'Riley',
      groupId,
      groupName: 'Friday Crew',
      eventId: null,
      readAt: null,
    });

    const mine = expectResponse(
      await jordan.request('GET', '/me/group-invites'),
      'listMyGroupInvites',
      200,
    );
    await jordan.request('POST', `/me/group-invites/${mine.items[0].id}/accept`);
    expect(await types(riley)).toEqual(['member_joined']);
    expect(await types(sam)).toEqual(['member_joined']);
    expect(await types(priya)).toEqual([]); // plain members aren't told
    expect(await types(jordan)).toEqual(['group_invite']); // not about their own join
  });

  it('tells the owner and admins about joins through a link', async () => {
    const link = expectResponse(
      await sam.request('POST', `/groups/${groupId}/join-links`, { body: {} }),
      'createJoinLink',
      201,
    );
    await jordan.request('POST', `/join/${link.token}`);
    expect((await inbox(riley)).items[0]).toMatchObject({
      type: 'member_joined',
      actorName: 'Jordan',
    });
    expect(await types(sam)).toEqual(['member_joined']);
  });
});

describe('game night notifications', () => {
  it('stay quiet for drafts, then tell invitees (not the host) on publish', async () => {
    const draft = expectResponse(await createEvent(riley, {}), 'createEvent', 201);
    expect(await types(sam)).toEqual([]);
    await riley.request('POST', `/events/${draft.id}/publish`);
    expect((await inbox(sam)).items[0]).toMatchObject({
      type: 'event_invite',
      actorName: 'Riley',
      eventId: draft.id,
      eventTitle: 'December Night',
      startsAt: inDays(5),
      timeZone: 'UTC',
    });
    expect(await types(priya)).toEqual(['event_invite']);
    expect(await types(riley)).toEqual([]);
  });

  it('invite only the people added to a published night', async () => {
    const event = expectResponse(
      await createEvent(riley, { inviteeIds: [sam.id], publish: true }),
      'createEvent',
      201,
    );
    expect(await types(priya)).toEqual([]);
    await riley.request('PUT', `/events/${event.id}/invitees`, {
      body: { userIds: [sam.id, priya.id] },
    });
    expect(await types(priya)).toEqual(['event_invite']);
    expect(await types(sam)).toEqual(['event_invite']); // not told twice
  });

  it('announce a confirmed date', async () => {
    const event = expectResponse(
      await createEvent(riley, {
        dateOptions: [{ startsAt: inDays(5) }, { startsAt: inDays(6) }],
        publish: true,
      }),
      'createEvent',
      201,
    );
    await riley.request('POST', `/events/${event.id}/confirm-date`, {
      body: { dateOptionId: event.dateOptions[1].id },
    });
    expect((await inbox(priya)).items[0]).toMatchObject({
      type: 'date_confirmed',
      startsAt: inDays(6),
    });
  });

  it('announce voting and the chosen games', async () => {
    const event = expectResponse(
      await createEvent(riley, { gameMode: 'host_list', gameIds: [AZUL], publish: true }),
      'createEvent',
      201,
    );
    await riley.request('POST', `/events/${event.id}/candidates`, { body: { gameId: BRASS } });
    await riley.request('POST', `/events/${event.id}/game-selection/open-voting`);
    await riley.request('POST', `/events/${event.id}/game-selection/close-voting`);
    await riley.request('PUT', `/events/${event.id}/selected-games`, {
      body: { gameIds: [BRASS, AZUL] },
    });
    const items = (await inbox(sam)).items;
    expect(items.map((n) => n.type)).toEqual(['games_decided', 'voting_opened', 'event_invite']);
    expect(items[0]!.gameNames).toEqual(['Brass', 'Azul']);
  });

  it('announce a cancellation, including to the host when an admin cancels', async () => {
    const event = expectResponse(await createEvent(riley, { publish: true }), 'createEvent', 201);
    await sam.request('POST', `/events/${event.id}/cancel`);
    expect((await inbox(riley)).items[0]).toMatchObject({
      type: 'event_cancelled',
      actorName: 'Sam',
    });
    expect(await types(priya)).toEqual(['event_cancelled', 'event_invite']);
    expect(await types(sam)).toEqual(['event_invite']);
  });

  it('announce nights cancelled because their host left (BR-5)', async () => {
    await createEvent(priya, { publish: true });
    await createEvent(priya, {}); // a draft: nobody else knows of it
    await priya.request('DELETE', `/groups/${groupId}/members/${priya.id}`);
    expect(await types(riley)).toEqual(['event_cancelled', 'event_invite']);
  });
});

describe('reading notifications', () => {
  beforeEach(async () => {
    for (let i = 0; i < 3; i++) {
      await createEvent(riley, { title: `Night ${i}`, publish: true });
      clock.advance(1000);
    }
  });

  it('pages newest first with an unread count', async () => {
    const first = expectResponse(
      await sam.request('GET', '/me/notifications?limit=2'),
      'listMyNotifications',
      200,
    );
    expect(first.items.map((n: Note) => n.eventTitle)).toEqual(['Night 2', 'Night 1']);
    expect(first.unreadCount).toBe(3);
    const second = expectResponse(
      await sam.request('GET', `/me/notifications?limit=2&cursor=${first.nextCursor}`),
      'listMyNotifications',
      200,
    );
    expect(second.items.map((n: Note) => n.eventTitle)).toEqual(['Night 0']);
    expect(second.nextCursor).toBeNull();
  });

  it('marks some read, ignoring other people’s IDs, or all', async () => {
    const [newest] = (await inbox(sam)).items;
    const [priyas] = (await inbox(priya)).items;
    const res = expectResponse(
      await sam.request('POST', '/me/notifications/mark-read', {
        body: { ids: [newest!.id, priyas!.id] },
      }),
      'markNotificationsRead',
      200,
    );
    expect(res.unreadCount).toBe(2);
    expect((await inbox(priya)).unreadCount).toBe(3);
    expect((await inbox(sam)).items[0]!.readAt).toBe(inDays(0).replace('20:00:00', '20:00:03'));

    const all = expectResponse(
      await sam.request('POST', '/me/notifications/mark-read', { body: { all: true } }),
      'markNotificationsRead',
      200,
    );
    expect(all.unreadCount).toBe(0);
  });

  it.each([[{}], [{ ids: [] }], [{ all: false }], [{ ids: ['x'], all: true }]])(
    'rejects the mark-read body %j',
    async (body) => {
      expectResponse(
        await sam.request('POST', '/me/notifications/mark-read', { body }),
        'markNotificationsRead',
        400,
        'VALIDATION_FAILED',
      );
    },
  );
});
