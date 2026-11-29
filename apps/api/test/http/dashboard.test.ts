import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let clock: { advance(ms: number): void };
let riley: Player; // owner and usual host
let sam: Player;
let jordan: Player; // invited to the group, not a member
let groupId: string;

const AZUL = '00000000-0000-7000-8000-00000000000a';
const BRASS = '00000000-0000-7000-8000-00000000000b';
const NOW = Date.parse('2026-11-28T20:00:00Z');
const DAY = 86_400_000;
const inDays = (d: number) => new Date(NOW + d * DAY).toISOString();

beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  clock = t.clock;
  t.games.addBggGame({ id: AZUL, name: 'Azul' });
  t.games.addBggGame({ id: BRASS, name: 'Brass' });
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
  jordan = await signIn(app, 'jordan');
  groupId = expectResponse(
    await riley.request('POST', '/groups', { body: { name: 'Friday Crew' } }),
    'createGroup',
    201,
  ).id;
  const group = (await t.groups.findById({} as never, groupId))!;
  group.addMember(sam.id, t.clock.now());
  await t.groups.save({} as never, group);
});
afterEach(() => app.close());

const dashboard = async (p: Player) =>
  expectResponse(await p.request('GET', '/me/dashboard'), 'getDashboard', 200);
const create = async (body: object) =>
  expectResponse(
    await riley.request('POST', `/groups/${groupId}/events`, { body }),
    'createEvent',
    201,
  );
type Item = { kind: string; event: { title: string } | null; deadline: string | null };
const turn = (d: { needsResponse: Item[] }) =>
  d.needsResponse.map((i) => `${i.kind}:${i.event?.title ?? 'invite'}`);

describe('needs your response', () => {
  it('lists invites first, then date polls, votes and RSVPs by deadline', async () => {
    await riley.request('POST', `/groups/${groupId}/invites`, { body: { userId: jordan.id } });
    expect(turn(await dashboard(jordan))).toEqual(['group_invite:invite']);

    await create({
      title: 'Poll',
      dateOptions: [{ startsAt: inDays(5) }, { startsAt: inDays(6) }],
      availabilityDeadline: inDays(3),
      publish: true,
    });
    await create({
      title: 'Vote',
      dateOptions: [{ startsAt: inDays(4) }],
      gameMode: 'host_list',
      gameIds: [AZUL, BRASS],
      votingDeadline: inDays(2),
      publish: true,
    });
    await create({ title: 'Draft', dateOptions: [{ startsAt: inDays(9) }] });

    const d = await dashboard(sam);
    // "Vote" is scheduled, so it also wants an RSVP (no deadline: last).
    expect(turn(d)).toEqual(['vote:Vote', 'mark_dates:Poll', 'rsvp:Vote']);
    expect(d.needsResponse[0].deadline).toBe(inDays(2));
    expect(d.needsResponse[0].invite).toBeNull();
  });

  it('drops each item once answered', async () => {
    const poll = await create({
      title: 'Poll',
      dateOptions: [{ startsAt: inDays(5) }, { startsAt: inDays(6) }],
      publish: true,
    });
    const vote = await create({
      title: 'Vote',
      dateOptions: [{ startsAt: inDays(4) }],
      gameMode: 'host_list',
      gameIds: [AZUL, BRASS],
      publish: true,
    });
    await sam.request('PUT', `/events/${poll.id}/availability`, {
      body: {
        answers: poll.dateOptions.map((o: { id: string }) => ({
          dateOptionId: o.id,
          availability: 'yes',
        })),
      },
    });
    await sam.request('PUT', `/events/${vote.id}/ballot`, {
      body: { method: 'approval', approvedCandidateIds: [] },
    });
    await sam.request('PUT', `/events/${vote.id}/rsvp`, { body: { rsvp: 'going' } });
    expect(turn(await dashboard(sam))).toEqual([]);
  });

  it("doesn't ask the host about their own draft", async () => {
    await create({
      title: 'Draft',
      dateOptions: [{ startsAt: inDays(5) }, { startsAt: inDays(6) }],
    });
    expect(turn(await dashboard(riley))).toEqual([]);
  });
});

describe('upcoming and groups', () => {
  it('orders scheduled by date, then polls, then the viewer’s drafts', async () => {
    await create({ title: 'Draft', dateOptions: [] });
    await create({
      title: 'Poll',
      dateOptions: [{ startsAt: inDays(2) }, { startsAt: inDays(3) }],
      publish: true,
    });
    await create({ title: 'Later', dateOptions: [{ startsAt: inDays(8) }], publish: true });
    const sooner = await create({
      title: 'Sooner',
      dateOptions: [{ startsAt: inDays(4) }],
      gameIds: [BRASS],
      publish: true,
    });

    const d = await dashboard(riley);
    expect(d.upcoming.map((e: { title: string }) => e.title)).toEqual([
      'Sooner',
      'Later',
      'Poll',
      'Draft',
    ]);
    expect(d.upcoming[0]).toMatchObject({
      id: sooner.id,
      groupName: 'Friday Crew',
      isHost: true,
      myRsvp: 'pending',
      startsAt: inDays(4),
      selectedGameNames: ['Brass'],
      gameSelectionStatus: 'decided',
    });
    expect(d.groups).toHaveLength(1);
    expect(d.groups[0]).toMatchObject({
      group: { name: 'Friday Crew', myRole: 'owner' },
      nextEvent: { title: 'Sooner' },
    });

    // Other members don't see the draft.
    expect((await dashboard(sam)).upcoming.map((e: { title: string }) => e.title)).toEqual([
      'Sooner',
      'Later',
      'Poll',
    ]);
  });

  it('keeps tonight’s game night for a while after it starts, then drops it', async () => {
    await create({ title: 'Tonight', dateOptions: [{ startsAt: inDays(0.5) }], publish: true });
    clock.advance(DAY / 2 + 3_600_000);
    expect((await dashboard(sam)).upcoming).toHaveLength(1);
    clock.advance(12 * 3_600_000);
    expect((await dashboard(sam)).upcoming).toHaveLength(0);
  });

  it('shows the unread notification count', async () => {
    await create({ title: 'Night', dateOptions: [{ startsAt: inDays(2) }], publish: true });
    expect((await dashboard(sam)).unreadNotificationCount).toBe(1);
    expect((await dashboard(riley)).unreadNotificationCount).toBe(0);
  });
});
