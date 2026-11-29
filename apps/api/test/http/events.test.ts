import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let clock: { advance(ms: number): void };
let riley: Player; // group owner, usually the host
let sam: Player; // group admin
let priya: Player; // member
let jordan: Player; // member
let casey: Player; // not in the group
let groupId: string;

const DAY = 86_400_000;
const NOW = Date.parse('2026-11-28T20:00:00Z');
const inDays = (d: number) => new Date(NOW + d * DAY).toISOString();

beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  clock = t.clock;
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
  priya = await signIn(app, 'priya');
  jordan = await signIn(app, 'jordan');
  casey = await signIn(app, 'casey');
  groupId = expectResponse(
    await riley.request('POST', '/groups', { body: { name: 'Friday Crew' } }),
    'createGroup',
    201,
  ).id;
  const group = (await t.groups.findById({} as never, groupId))!;
  for (const p of [sam, priya, jordan]) group.addMember(p.id, t.clock.now());
  group.changeRole(sam.id, 'admin', t.clock.now());
  await t.groups.save({} as never, group);
});
afterEach(() => app.close());

const create = (p: Player, body: object = {}) =>
  p.request('POST', `/groups/${groupId}/events`, { body });

/** A published three-date poll hosted by Riley, inviting everyone. */
async function pollEvent() {
  return expectResponse(
    await create(riley, {
      title: 'December Game Night',
      dateOptions: [{ startsAt: inDays(6) }, { startsAt: inDays(7) }, { startsAt: inDays(8) }],
      publish: true,
    }),
    'createEvent',
    201,
  );
}

const answer = (p: Player, eventId: string, answers: [string, string][]) =>
  p.request('PUT', `/events/${eventId}/availability`, {
    body: {
      answers: answers.map(([dateOptionId, availability]) => ({ dateOptionId, availability })),
    },
  });

describe('creating events', () => {
  it('saves a draft that invites everyone, visible only to the host', async () => {
    const res = await create(priya, {
      title: '  Co-op Thursday ',
      location: "Priya's",
      dateOptions: [{ startsAt: inDays(5), endsAt: inDays(5.2) }],
    });
    const event = expectResponse(res, 'createEvent', 201);
    expect(res.headers.etag).toBe('"0"');
    expect(event).toMatchObject({
      title: 'Co-op Thursday',
      status: 'draft',
      timeZone: 'UTC',
      groupName: 'Friday Crew',
      host: { id: priya.id },
      viewer: { isHost: true, isInvitee: true, canCancel: true, rsvp: 'pending' },
    });
    expect(event.invitees.map((i: { user: { username: string } }) => i.user.username)).toEqual([
      'priya',
      'jordan',
      'riley',
      'sam',
    ]);

    expectResponse(
      await riley.request('GET', `/events/${event.id}`),
      'getEvent',
      404,
      'EVENT_NOT_FOUND',
    );
    const list = expectResponse(
      await riley.request('GET', `/groups/${groupId}/events`),
      'listGroupEvents',
      200,
    );
    expect(list.items).toEqual([]);
  });

  it('defaults the title and the host’s time zone', async () => {
    await riley.request('PATCH', '/me', { body: { timeZone: 'America/Chicago' } });
    const event = expectResponse(await create(riley), 'createEvent', 201);
    expect(event).toMatchObject({
      title: 'Game Night',
      timeZone: 'America/Chicago',
      dateOptions: [],
    });
  });

  it('invites a chosen subset, always including the host (BR-1)', async () => {
    const event = expectResponse(
      await create(riley, { inviteeIds: [priya.id] }),
      'createEvent',
      201,
    );
    expect(event.invitees.map((i: { user: { id: string } }) => i.user.id)).toEqual([
      riley.id,
      priya.id,
    ]);
    expectResponse(
      await create(riley, { inviteeIds: [casey.id] }),
      'createEvent',
      400,
      'INVITEE_NOT_MEMBER',
    );
  });

  it('publishes straight to scheduled with one date', async () => {
    const event = expectResponse(
      await create(riley, { dateOptions: [{ startsAt: inDays(3) }], publish: true }),
      'createEvent',
      201,
    );
    expect(event).toMatchObject({ status: 'scheduled', startsAt: inDays(3) });
    expect(event.confirmedDateOptionId).toBe(event.dateOptions[0].id);
  });

  it.each([
    [{ dateOptions: [{ startsAt: inDays(-1) }] }, 'DATE_OPTION_IN_PAST'],
    [{ dateOptions: [{ startsAt: inDays(2), endsAt: inDays(1) }] }, 'INVALID_DATE_OPTION'],
    [{ dateOptions: [{ startsAt: inDays(2) }, { startsAt: inDays(2) }] }, 'DUPLICATE_DATE_OPTION'],
    [{ title: '   ' }, 'INVALID_EVENT_TITLE'],
    [{ timeZone: 'Mars/Olympus_Mons' }, 'INVALID_TIME_ZONE'],
  ])('rejects %j with %s', async (body, code) => {
    expectResponse(await create(riley, body), 'createEvent', 400, code);
  });

  it('needs a date to publish', async () => {
    expectResponse(await create(riley, { publish: true }), 'createEvent', 409, 'NO_DATE_OPTIONS');
  });

  it('is open to members only', async () => {
    expectResponse(await create(casey), 'createEvent', 404, 'GROUP_NOT_FOUND');
  });
});

describe('the date poll', () => {
  it('collects availability, tallies it and lets the host confirm', async () => {
    const event = await pollEvent();
    expect(event.status).toBe('date_polling');
    const [d1, d2, d3] = event.dateOptions.map((o: { id: string }) => o.id);

    expectResponse(
      await answer(riley, event.id, [
        [d1, 'yes'],
        [d2, 'yes'],
        [d3, 'no'],
      ]),
      'setMyAvailability',
      200,
    );
    expectResponse(
      await answer(sam, event.id, [
        [d1, 'no'],
        [d2, 'yes'],
        [d3, 'yes'],
      ]),
      'setMyAvailability',
      200,
    );
    const mine = expectResponse(
      await answer(priya, event.id, [[d2, 'if_needed']]),
      'setMyAvailability',
      200,
    );
    expect(mine.viewer.availability).toEqual([{ dateOptionId: d2, availability: 'if_needed' }]);
    expect(mine.respondedCount).toBe(2);

    const tally = expectResponse(
      await jordan.request('GET', `/events/${event.id}/availability`),
      'getEventAvailability',
      200,
    );
    expect(tally.bestDateOptionId).toBe(d2);
    expect(
      tally.options.map((o: Record<string, number>) => [o.yes, o.ifNeeded, o.no, o.noResponse]),
    ).toEqual([
      [1, 0, 1, 2],
      [2, 1, 0, 1],
      [1, 0, 1, 2],
    ]);
    expect(tally.rows).toHaveLength(4);

    const confirmed = expectResponse(
      await riley.request('POST', `/events/${event.id}/confirm-date`, {
        body: { dateOptionId: d2 },
      }),
      'confirmEventDate',
      200,
    );
    expect(confirmed).toMatchObject({ status: 'scheduled', startsAt: inDays(7) });
    const rsvps = Object.fromEntries(
      confirmed.invitees.map((i: { user: { username: string }; rsvp: string }) => [
        i.user.username,
        i.rsvp,
      ]),
    );
    expect(rsvps).toEqual({ riley: 'going', sam: 'going', priya: 'maybe', jordan: 'pending' });

    expectResponse(
      await answer(priya, event.id, [[d2, 'yes']]),
      'setMyAvailability',
      409,
      'AVAILABILITY_CLOSED',
    );
  });

  it('checks answers and who may give them', async () => {
    const event = await pollEvent();
    const d1 = event.dateOptions[0].id;
    expectResponse(
      await answer(sam, event.id, [['00000000-0000-7000-8000-000000000000', 'yes']]),
      'setMyAvailability',
      400,
      'UNKNOWN_DATE_OPTION',
    );
    expectResponse(
      await answer(sam, event.id, [
        [d1, 'yes'],
        [d1, 'no'],
      ]),
      'setMyAvailability',
      400,
      'DUPLICATE_ANSWER',
    );
    expectResponse(
      await answer(casey, event.id, [[d1, 'yes']]),
      'setMyAvailability',
      404,
      'EVENT_NOT_FOUND',
    );

    // A member who isn't invited can look but not answer.
    await riley.request('PUT', `/events/${event.id}/invitees`, { body: { userIds: [sam.id] } });
    expectResponse(await jordan.request('GET', `/events/${event.id}`), 'getEvent', 200);
    expectResponse(
      await answer(jordan, event.id, [[d1, 'yes']]),
      'setMyAvailability',
      403,
      'NOT_INVITED',
    );
  });

  it('only lets the host confirm, and only a date of this event', async () => {
    const event = await pollEvent();
    const confirm = (p: Player, dateOptionId: string) =>
      p.request('POST', `/events/${event.id}/confirm-date`, { body: { dateOptionId } });
    expectResponse(
      await confirm(sam, event.dateOptions[0].id),
      'confirmEventDate',
      403,
      'NOT_EVENT_HOST',
    );
    expectResponse(
      await confirm(riley, '00000000-0000-7000-8000-000000000000'),
      'confirmEventDate',
      400,
      'UNKNOWN_DATE_OPTION',
    );
    expectResponse(await confirm(riley, event.dateOptions[0].id), 'confirmEventDate', 200);
    expectResponse(
      await confirm(riley, event.dateOptions[1].id),
      'confirmEventDate',
      409,
      'EVENT_NOT_POLLING',
    );
  });
});

describe('date options', () => {
  it('can be added and withdrawn while polling', async () => {
    const event = await pollEvent();
    const added = expectResponse(
      await riley.request('POST', `/events/${event.id}/date-options`, {
        body: { startsAt: inDays(2) },
      }),
      'addDateOption',
      201,
    );
    expect(added.dateOptions).toHaveLength(4);
    expect(added.dateOptions[0].startsAt).toBe(inDays(2));

    expectResponse(
      await riley.request('DELETE', `/events/${event.id}/date-options/${added.dateOptions[0].id}`),
      'removeDateOption',
      204,
    );
    expectResponse(
      await riley.request(
        'DELETE',
        `/events/${event.id}/date-options/00000000-0000-7000-8000-000000000000`,
      ),
      'removeDateOption',
      404,
      'DATE_OPTION_NOT_FOUND',
    );
    expectResponse(
      await sam.request('POST', `/events/${event.id}/date-options`, {
        body: { startsAt: inDays(3) },
      }),
      'addDateOption',
      403,
      'NOT_EVENT_HOST',
    );
  });

  it('keep at least one while polling, and freeze once a date is confirmed', async () => {
    const event = await pollEvent();
    const ids = event.dateOptions.map((o: { id: string }) => o.id);
    await riley.request('DELETE', `/events/${event.id}/date-options/${ids[0]}`);
    await riley.request('DELETE', `/events/${event.id}/date-options/${ids[1]}`);
    expectResponse(
      await riley.request('DELETE', `/events/${event.id}/date-options/${ids[2]}`),
      'removeDateOption',
      409,
      'LAST_DATE_OPTION',
    );
    await riley.request('POST', `/events/${event.id}/confirm-date`, {
      body: { dateOptionId: ids[2] },
    });
    expectResponse(
      await riley.request('POST', `/events/${event.id}/date-options`, {
        body: { startsAt: inDays(9) },
      }),
      'addDateOption',
      409,
      'DATE_ALREADY_CONFIRMED',
    );
  });
});

describe('RSVPs', () => {
  it('open once scheduled and close when the night starts', async () => {
    const event = expectResponse(
      await create(riley, { dateOptions: [{ startsAt: inDays(2) }], publish: true }),
      'createEvent',
      201,
    );
    const rsvp = (p: Player, value: string) =>
      p.request('PUT', `/events/${event.id}/rsvp`, { body: { rsvp: value } });

    const res = expectResponse(await rsvp(priya, 'going'), 'setMyRsvp', 200);
    expect(res.viewer.rsvp).toBe('going');
    expectResponse(await rsvp(priya, 'pending'), 'setMyRsvp', 400, 'VALIDATION_FAILED');
    expectResponse(await rsvp(casey, 'going'), 'setMyRsvp', 404, 'EVENT_NOT_FOUND');

    clock.advance(2 * DAY);
    expectResponse(await rsvp(priya, 'declined'), 'setMyRsvp', 409, 'RSVP_CLOSED');
  });

  it('are closed during the date poll', async () => {
    const event = await pollEvent();
    expectResponse(
      await sam.request('PUT', `/events/${event.id}/rsvp`, { body: { rsvp: 'going' } }),
      'setMyRsvp',
      409,
      'RSVP_CLOSED',
    );
  });

  it("don't change the ETag, which tracks host edits", async () => {
    const event = expectResponse(
      await create(riley, { dateOptions: [{ startsAt: inDays(2) }], publish: true }),
      'createEvent',
      201,
    );
    const before = (await riley.request('GET', `/events/${event.id}`)).headers.etag;
    await priya.request('PUT', `/events/${event.id}/rsvp`, { body: { rsvp: 'going' } });
    expect((await riley.request('GET', `/events/${event.id}`)).headers.etag).toBe(before);
  });
});

describe('editing', () => {
  const patch = (p: Player, eventId: string, body: object, headers: Record<string, string> = {}) =>
    p.request('PATCH', `/events/${eventId}`, {
      body,
      headers: { 'content-type': 'application/merge-patch+json', ...headers },
    });

  it('lets the host edit details with If-Match', async () => {
    const event = await pollEvent();
    const etag = (await riley.request('GET', `/events/${event.id}`)).headers.etag as string;
    const res = await patch(
      riley,
      event.id,
      { location: "Sam's place", description: null },
      { 'if-match': etag },
    );
    expect(expectResponse(res, 'updateEvent', 200).location).toBe("Sam's place");
    expectResponse(
      await patch(riley, event.id, { title: 'Again' }, { 'if-match': etag }),
      'updateEvent',
      412,
      'PRECONDITION_FAILED',
    );
  });

  it('is host-only, even for group admins', async () => {
    const event = await pollEvent();
    expectResponse(
      await patch(sam, event.id, { title: 'Mine' }),
      'updateEvent',
      403,
      'NOT_EVENT_HOST',
    );
  });

  it('replaces invitees, keeping the host (BR-1)', async () => {
    const event = await pollEvent();
    const res = await riley.request('PUT', `/events/${event.id}/invitees`, {
      body: { userIds: [priya.id] },
    });
    expect(
      expectResponse(res, 'replaceEventInvitees', 200).invitees.map(
        (i: { user: { id: string } }) => i.user.id,
      ),
    ).toEqual([riley.id, priya.id]);
    expectResponse(
      await riley.request('PUT', `/events/${event.id}/invitees`, { body: { userIds: [casey.id] } }),
      'replaceEventInvitees',
      400,
      'INVITEE_NOT_MEMBER',
    );
  });
});

describe('lifecycle', () => {
  it('publishes a draft once', async () => {
    const draft = expectResponse(
      await create(riley, { dateOptions: [{ startsAt: inDays(2) }, { startsAt: inDays(3) }] }),
      'createEvent',
      201,
    );
    expectResponse(
      await sam.request('POST', `/events/${draft.id}/publish`),
      'publishEvent',
      404,
      'EVENT_NOT_FOUND',
    );
    expect(
      expectResponse(
        await riley.request('POST', `/events/${draft.id}/publish`),
        'publishEvent',
        200,
      ).status,
    ).toBe('date_polling');
    expectResponse(
      await riley.request('POST', `/events/${draft.id}/publish`),
      'publishEvent',
      409,
      'EVENT_NOT_DRAFT',
    );
  });

  it('deletes drafts only', async () => {
    const draft = expectResponse(await create(riley), 'createEvent', 201);
    expectResponse(await riley.request('DELETE', `/events/${draft.id}`), 'deleteEvent', 204);
    expectResponse(
      await riley.request('GET', `/events/${draft.id}`),
      'getEvent',
      404,
      'EVENT_NOT_FOUND',
    );

    const event = await pollEvent();
    expectResponse(
      await riley.request('DELETE', `/events/${event.id}`),
      'deleteEvent',
      409,
      'EVENT_NOT_DRAFT',
    );
  });

  it('lets the host or group admins cancel (BR-3), but not plain members', async () => {
    const event = await pollEvent();
    expect(
      expectResponse(await priya.request('GET', `/events/${event.id}`), 'getEvent', 200).viewer
        .canCancel,
    ).toBe(false);
    expectResponse(
      await priya.request('POST', `/events/${event.id}/cancel`),
      'cancelEvent',
      403,
      'NOT_EVENT_HOST',
    );
    expect(
      expectResponse(await sam.request('POST', `/events/${event.id}/cancel`), 'cancelEvent', 200)
        .status,
    ).toBe('cancelled');
    expectResponse(
      await riley.request('POST', `/events/${event.id}/cancel`),
      'cancelEvent',
      409,
      'EVENT_CLOSED',
    );

    const past = expectResponse(
      await riley.request('GET', `/groups/${groupId}/events?scope=past`),
      'listGroupEvents',
      200,
    );
    expect(past.items.map((e: { id: string }) => e.id)).toEqual([event.id]);
  });

  it('completes a scheduled night once it has started', async () => {
    const event = expectResponse(
      await create(riley, { dateOptions: [{ startsAt: inDays(1) }], publish: true }),
      'createEvent',
      201,
    );
    expectResponse(
      await riley.request('POST', `/events/${event.id}/complete`),
      'completeEvent',
      409,
      'EVENT_NOT_STARTED',
    );
    clock.advance(DAY);
    expect(
      expectResponse(
        await riley.request('POST', `/events/${event.id}/complete`),
        'completeEvent',
        200,
      ).status,
    ).toBe('completed');

    const polling = await pollEvent();
    expectResponse(
      await riley.request('POST', `/events/${polling.id}/complete`),
      'completeEvent',
      409,
      'EVENT_NOT_SCHEDULED',
    );
  });
});

describe('listing', () => {
  it('pages a group’s upcoming events with summaries', async () => {
    const first = await pollEvent();
    const second = expectResponse(
      await create(sam, { title: 'Second', dateOptions: [{ startsAt: inDays(2) }], publish: true }),
      'createEvent',
      201,
    );
    const page1 = expectResponse(
      await priya.request('GET', `/groups/${groupId}/events?limit=1`),
      'listGroupEvents',
      200,
    );
    expect(page1.items[0]).toMatchObject({
      id: second.id,
      status: 'scheduled',
      startsAt: inDays(2),
      dateOptionCount: 1,
      inviteeCount: 4,
      myRsvp: 'pending',
      host: { id: sam.id },
    });
    const page2 = expectResponse(
      await priya.request('GET', `/groups/${groupId}/events?limit=1&cursor=${page1.nextCursor}`),
      'listGroupEvents',
      200,
    );
    expect(page2.items.map((e: { id: string }) => e.id)).toEqual([first.id]);
    expect(page2.nextCursor).toBeNull();
  });

  it('is members-only', async () => {
    expectResponse(
      await casey.request('GET', `/groups/${groupId}/events`),
      'listGroupEvents',
      404,
      'GROUP_NOT_FOUND',
    );
  });
});

describe('leaving the group (BR-5)', () => {
  it('drops the member from open events and cancels the ones they host', async () => {
    const rileys = await pollEvent();
    const d1 = rileys.dateOptions[0].id;
    await answer(priya, rileys.id, [[d1, 'yes']]);
    const priyas = expectResponse(
      await create(priya, { dateOptions: [{ startsAt: inDays(4) }], publish: true }),
      'createEvent',
      201,
    );

    expectResponse(
      await priya.request('DELETE', `/groups/${groupId}/members/${priya.id}`),
      'removeGroupMember',
      204,
    );

    const after = expectResponse(
      await riley.request('GET', `/events/${rileys.id}`),
      'getEvent',
      200,
    );
    expect(after.invitees.map((i: { user: { id: string } }) => i.user.id)).not.toContain(priya.id);
    const tally = expectResponse(
      await riley.request('GET', `/events/${rileys.id}/availability`),
      'getEventAvailability',
      200,
    );
    expect(tally.options[0].yes).toBe(0);
    expect(
      expectResponse(await riley.request('GET', `/events/${priyas.id}`), 'getEvent', 200).status,
    ).toBe('cancelled');
  });
});
