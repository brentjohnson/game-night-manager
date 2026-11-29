import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let clock: { advance(ms: number): void };
let riley: Player; // owner
let sam: Player; // admin
let priya: Player; // member
let kai: Player; // member
let outsider: Player;
let groupId: string;

const AZUL = '00000000-0000-7000-8000-00000000000a';
const BRASS = '00000000-0000-7000-8000-00000000000b';
const UNKNOWN = '00000000-0000-7000-8000-0000000000ff';
const NOW = Date.parse('2026-11-28T20:00:00Z');
const HOUR = 3_600_000;
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  clock = t.clock;
  t.games.addBggGame({ id: AZUL, name: 'Azul' });
  t.games.addBggGame({ id: BRASS, name: 'Brass' });
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
  priya = await signIn(app, 'priya');
  kai = await signIn(app, 'kai');
  outsider = await signIn(app, 'outsider');
  groupId = expectResponse(
    await riley.request('POST', '/groups', { body: { name: 'Friday Crew' } }),
    'createGroup',
    201,
  ).id;
  const group = (await t.groups.findById({} as never, groupId))!;
  for (const p of [sam, priya, kai]) group.addMember(p.id, t.clock.now());
  group.changeRole(sam.id, 'admin', t.clock.now());
  await t.groups.save({} as never, group);
});
afterEach(() => app.close());

const log = (p: Player, body: object) =>
  p.request('POST', `/groups/${groupId}/plays`, {
    body: {
      gameId: AZUL,
      participants: [{ userId: p.id, isWinner: true }, { guestName: 'Aunt May' }],
      ...body,
    },
  });
const logged = async (p: Player, body: object = {}) =>
  expectResponse(await log(p, body), 'logPlay', 201);
const list = async (p: Player, query = '') =>
  expectResponse(await p.request('GET', `/groups/${groupId}/plays${query}`), 'listGroupPlays', 200);

describe('logging a play', () => {
  it('records members and guests with scores and winners', async () => {
    const res = await log(priya, {
      durationMinutes: 45,
      notes: 'Close one',
      participants: [
        { userId: priya.id, score: 81.5, position: 1, isWinner: true },
        { userId: sam.id, score: 77, position: 2 },
        { guestName: 'Aunt May', score: null },
      ],
    });
    const play = expectResponse(res, 'logPlay', 201);
    expect(res.headers.etag).toBe('"1"');
    expect(play).toMatchObject({
      groupId,
      event: null,
      game: { id: AZUL, name: 'Azul' },
      playedAt: at(0),
      durationMinutes: 45,
      notes: 'Close one',
      recordedBy: { id: priya.id },
      canEdit: true,
    });
    expect(play.participants).toEqual([
      expect.objectContaining({ name: 'Priya', score: 81.5, position: 1, isWinner: true }),
      expect.objectContaining({ name: 'Sam', user: expect.objectContaining({ id: sam.id }) }),
      {
        user: null,
        guestName: 'Aunt May',
        name: 'Aunt May',
        score: null,
        position: null,
        isWinner: false,
      },
    ]);
    const fetched = expectResponse(await sam.request('GET', `/plays/${play.id}`), 'getPlay', 200);
    expect(fetched.participants).toEqual(play.participants);
  });

  it.each<[string, object, string]>([
    ['a non-member player', { participants: [{ userId: 'OUTSIDER' }] }, 'PARTICIPANT_NOT_MEMBER'],
    ['an unknown game', { gameId: UNKNOWN }, 'UNKNOWN_GAME'],
    [
      'a player twice',
      { participants: [{ guestName: 'Kim' }, { guestName: 'KIM' }] },
      'DUPLICATE_PARTICIPANT',
    ],
    ['a future date', { playedAt: at(2) }, 'PLAYED_IN_FUTURE'],
    [
      'a member and guest at once',
      { participants: [{ userId: 'ME', guestName: 'x' }] },
      'VALIDATION_FAILED',
    ],
    ['nobody', { participants: [] }, 'VALIDATION_FAILED'],
  ])('rejects %s', async (_, body, code) => {
    const json = JSON.parse(
      JSON.stringify(body).replace('OUTSIDER', outsider.id).replace('ME', priya.id),
    );
    expectResponse(await log(priya, json), 'logPlay', 400, code);
  });

  it('is only for members of the group', async () => {
    expectResponse(await log(outsider, {}), 'logPlay', 404, 'GROUP_NOT_FOUND');
    const play = await logged(priya);
    expectResponse(
      await outsider.request('GET', `/plays/${play.id}`),
      'getPlay',
      404,
      'PLAY_NOT_FOUND',
    );
    expectResponse(
      await outsider.request('GET', `/groups/${groupId}/plays`),
      'listGroupPlays',
      404,
      'GROUP_NOT_FOUND',
    );
  });
});

describe('plays at a game night', () => {
  const night = async (dateOptions: object[]) =>
    expectResponse(
      await riley.request('POST', `/groups/${groupId}/events`, {
        body: { title: 'December Night', dateOptions, publish: true },
      }),
      'createEvent',
      201,
    );

  it('can be logged once it starts, which completes the night', async () => {
    const event = await night([{ startsAt: at(1) }]);
    expectResponse(await log(priya, { eventId: event.id }), 'logPlay', 409, 'EVENT_NOT_PLAYED');

    clock.advance(3 * HOUR);
    const first = await logged(priya, { eventId: event.id });
    expect(first.event).toEqual({ id: event.id, title: 'December Night' });
    expect(first.playedAt).toBe(at(1)); // defaults to the night's start
    const after = expectResponse(
      await riley.request('GET', `/events/${event.id}`),
      'getEvent',
      200,
    );
    expect(after.status).toBe('completed');

    // A rematch, and a play outside the night.
    await logged(kai, { eventId: event.id, gameId: BRASS, playedAt: at(2) });
    await logged(kai);
    const forNight = await list(riley, `?eventId=${event.id}`);
    expect(forNight.items.map((p: { game: { name: string } }) => p.game.name)).toEqual([
      'Brass',
      'Azul',
    ]);
  });

  it("can't be logged while the date is still being polled", async () => {
    const event = await night([{ startsAt: at(1) }, { startsAt: at(2) }]);
    clock.advance(3 * HOUR);
    expectResponse(await log(priya, { eventId: event.id }), 'logPlay', 409, 'EVENT_NOT_PLAYED');
  });

  it("can't be logged for a cancelled night", async () => {
    const event = await night([{ startsAt: at(1) }]);
    await riley.request('POST', `/events/${event.id}/cancel`);
    clock.advance(3 * HOUR);
    expectResponse(await log(priya, { eventId: event.id }), 'logPlay', 409, 'EVENT_NOT_PLAYED');
  });

  it("lets the night's host edit plays others logged there", async () => {
    const event = expectResponse(
      await priya.request('POST', `/groups/${groupId}/events`, {
        body: { title: "Priya's Night", dateOptions: [{ startsAt: at(1) }], publish: true },
      }),
      'createEvent',
      201,
    );
    clock.advance(3 * HOUR);
    const play = await logged(kai, { eventId: event.id });
    expect((await list(priya)).items[0].canEdit).toBe(true); // host, plain member
    expectResponse(
      await priya.request('PATCH', `/plays/${play.id}`, { body: { notes: 'GG' } }),
      'updatePlay',
      200,
    );
  });
});

describe('editing and deleting', () => {
  it('limits changes to the recorder and the group’s owner and admins', async () => {
    const play = await logged(priya);
    expect((await list(kai)).items[0].canEdit).toBe(false);
    expectResponse(
      await kai.request('PATCH', `/plays/${play.id}`, { body: { notes: 'mine now' } }),
      'updatePlay',
      403,
      'NOT_PLAY_EDITOR',
    );
    expectResponse(
      await kai.request('DELETE', `/plays/${play.id}`),
      'deletePlay',
      403,
      'NOT_PLAY_EDITOR',
    );
    expectResponse(
      await sam.request('PATCH', `/plays/${play.id}`, { body: { notes: 'admin fix' } }),
      'updatePlay',
      200,
    );
  });

  it('patches only the given fields, with If-Match', async () => {
    const play = await logged(priya, { durationMinutes: 30, notes: 'n' });
    const res = await priya.request('PATCH', `/plays/${play.id}`, {
      body: { notes: null, gameId: BRASS, participants: [{ guestName: 'Kim', isWinner: true }] },
      headers: { 'if-match': '"1"' },
    });
    const edited = expectResponse(res, 'updatePlay', 200);
    expect(res.headers.etag).toBe('"2"');
    expect(edited).toMatchObject({ notes: null, durationMinutes: 30, game: { name: 'Brass' } });
    expect(edited.participants.map((p: { name: string }) => p.name)).toEqual(['Kim']);

    expectResponse(
      await priya.request('PATCH', `/plays/${play.id}`, {
        body: { durationMinutes: 60 },
        headers: { 'if-match': '"1"' },
      }),
      'updatePlay',
      412,
      'PRECONDITION_FAILED',
    );
  });

  it('keeps players who have since left the group (BR-5), but adds only members', async () => {
    const play = await logged(priya, {
      participants: [{ userId: priya.id }, { userId: kai.id, isWinner: true }],
    });
    await riley.request('DELETE', `/groups/${groupId}/members/${kai.id}`);

    const kept = expectResponse(await priya.request('GET', `/plays/${play.id}`), 'getPlay', 200);
    expect(kept.participants[1]).toMatchObject({ name: 'Kai', isWinner: true });
    expectResponse(
      await priya.request('PATCH', `/plays/${play.id}`, {
        body: { participants: [{ userId: priya.id, isWinner: true }, { userId: kai.id }] },
      }),
      'updatePlay',
      200,
    );
    expectResponse(
      await priya.request('PATCH', `/plays/${play.id}`, {
        body: { participants: [{ userId: outsider.id }] },
      }),
      'updatePlay',
      400,
      'PARTICIPANT_NOT_MEMBER',
    );
  });

  it('deletes', async () => {
    const play = await logged(priya);
    expectResponse(await priya.request('DELETE', `/plays/${play.id}`), 'deletePlay', 204);
    expectResponse(
      await priya.request('GET', `/plays/${play.id}`),
      'getPlay',
      404,
      'PLAY_NOT_FOUND',
    );
  });
});

describe('listing', () => {
  it('pages by when it was played, newest first, and filters by game', async () => {
    await logged(priya, { playedAt: at(-48), notes: 'oldest' });
    await logged(priya, { playedAt: at(-1), notes: 'newest' });
    await logged(priya, { playedAt: at(-24), notes: 'middle', gameId: BRASS });

    const first = await list(sam, '?limit=2');
    expect(first.items.map((p: { notes: string }) => p.notes)).toEqual(['newest', 'middle']);
    const second = await list(sam, `?limit=2&cursor=${first.nextCursor}`);
    expect(second.items.map((p: { notes: string }) => p.notes)).toEqual(['oldest']);
    expect(second.nextCursor).toBeNull();

    const brass = await list(sam, `?gameId=${BRASS}`);
    expect(brass.items.map((p: { notes: string }) => p.notes)).toEqual(['middle']);
  });
});
