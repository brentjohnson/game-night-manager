import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let riley: Player; // group owner, the host
let sam: Player; // group admin
let priya: Player; // member
let jordan: Player; // member
let casey: Player; // not in the group
let groupId: string;

const AZUL = '00000000-0000-7000-8000-00000000000a';
const BRASS = '00000000-0000-7000-8000-00000000000b';
const CASCADIA = '00000000-0000-7000-8000-00000000000c';
const DUNE = '00000000-0000-7000-8000-00000000000d';
const UNKNOWN = '00000000-0000-7000-8000-0000000000ff';
const NOW = Date.parse('2026-11-28T20:00:00Z');
const inDays = (d: number) => new Date(NOW + d * 86_400_000).toISOString();

beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  for (const [id, name] of [
    [AZUL, 'Azul'],
    [BRASS, 'Brass'],
    [CASCADIA, 'Cascadia'],
    [DUNE, 'Dune: Imperium'],
  ] as const) {
    t.games.addBggGame({ id, name });
  }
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

const create = (body: object) =>
  riley.request('POST', `/groups/${groupId}/events`, {
    body: { dateOptions: [{ startsAt: inDays(5) }], ...body },
  });

/** A published shortlist night (Azul, Brass, Cascadia) with voting open. */
async function votingEvent(extra: object = {}) {
  return expectResponse(
    await create({
      gameMode: 'host_list',
      gameIds: [AZUL, BRASS, CASCADIA],
      publish: true,
      ...extra,
    }),
    'createEvent',
    201,
  );
}

type Candidate = { id: string; game: { name: string } };
const candidateId = (event: { gameSelection: { candidates: Candidate[] } }, name: string) =>
  event.gameSelection.candidates.find((c) => c.game.name === name)!.id;

const vote = (p: Player, eventId: string, approvedCandidateIds: string[]) =>
  p.request('PUT', `/events/${eventId}/ballot`, {
    body: { method: 'approval', approvedCandidateIds },
  });
const post = (p: Player, eventId: string, action: 'open-voting' | 'close-voting') =>
  p.request('POST', `/events/${eventId}/game-selection/${action}`);
const select = (p: Player, eventId: string, gameIds: string[]) =>
  p.request('PUT', `/events/${eventId}/selected-games`, { body: { gameIds } });

describe('one game (fixed)', () => {
  it('is the default, and decided when the host picks', async () => {
    const plain = expectResponse(await create({}), 'createEvent', 201);
    expect(plain.gameSelection).toMatchObject({
      mode: 'fixed',
      voteMethod: null,
      status: 'not_started',
      candidates: [],
      selectedGames: [],
      canVote: false,
    });

    const picked = expectResponse(await create({ gameIds: [DUNE, AZUL] }), 'createEvent', 201);
    expect(picked.gameSelection.status).toBe('decided');
    expect(picked.gameSelection.selectedGames.map((g: { name: string }) => g.name)).toEqual([
      'Dune: Imperium',
      'Azul',
    ]);

    const repicked = expectResponse(
      await select(riley, picked.id, [BRASS]),
      'setSelectedGames',
      200,
    );
    expect(repicked.gameSelection.selectedGames.map((g: { name: string }) => g.name)).toEqual([
      'Brass',
    ]);
  });

  it('rejects unknown games and has no shortlist', async () => {
    expectResponse(await create({ gameIds: [UNKNOWN] }), 'createEvent', 400, 'UNKNOWN_GAME');
    const event = expectResponse(await create({}), 'createEvent', 201);
    expectResponse(
      await select(riley, event.id, [UNKNOWN]),
      'setSelectedGames',
      400,
      'UNKNOWN_GAME',
    );
    expectResponse(await select(riley, event.id, []), 'setSelectedGames', 400, 'VALIDATION_FAILED');
    expectResponse(
      await riley.request('POST', `/events/${event.id}/candidates`, { body: { gameId: AZUL } }),
      'addEventCandidate',
      409,
      'NOT_A_SHORTLIST',
    );
  });

  it('only the host picks', async () => {
    const event = expectResponse(await create({}), 'createEvent', 201);
    await riley.request('POST', `/events/${event.id}/publish`);
    expectResponse(await select(sam, event.id, [AZUL]), 'setSelectedGames', 403, 'NOT_EVENT_HOST');
  });
});

describe('shortlist vote (host_list, approval)', () => {
  it('runs end to end: vote, close, see results, confirm the winner', async () => {
    const event = await votingEvent();
    expect(event.gameSelection).toMatchObject({
      mode: 'host_list',
      voteMethod: 'approval',
      status: 'voting',
    });
    const azul = candidateId(event, 'Azul');
    const brass = candidateId(event, 'Brass');
    const cascadia = candidateId(event, 'Cascadia');

    const mine = expectResponse(await vote(priya, event.id, [brass, cascadia]), 'setMyBallot', 200);
    expect(mine.gameSelection).toMatchObject({
      canVote: true,
      ballotCount: 1,
      myBallot: { method: 'approval', approvedCandidateIds: [brass, cascadia] },
    });
    await vote(sam, event.id, [brass]);
    await vote(jordan, event.id, [azul]);
    await vote(jordan, event.id, [azul, brass]); // changed their mind (BR-10)

    // Hidden until voting closes.
    const hidden = expectResponse(
      await priya.request('GET', `/events/${event.id}/results`),
      'getVoteResults',
      200,
    );
    expect(hidden).toMatchObject({ visible: false, ballotCount: 3, voterCount: 4, results: [] });

    const viewed = expectResponse(
      await riley.request('GET', `/events/${event.id}`),
      'getEvent',
      200,
    );
    const voted = Object.fromEntries(
      viewed.invitees.map((i: { user: { username: string }; voted: boolean }) => [
        i.user.username,
        i.voted,
      ]),
    );
    expect(voted).toEqual({ riley: false, sam: true, priya: true, jordan: true });

    const closed = expectResponse(await post(riley, event.id, 'close-voting'), 'closeVoting', 200);
    expect(closed.gameSelection.status).toBe('voting_closed');
    expectResponse(await vote(priya, event.id, [azul]), 'setMyBallot', 409, 'VOTING_NOT_OPEN');

    const results = expectResponse(
      await priya.request('GET', `/events/${event.id}/results`),
      'getVoteResults',
      200,
    );
    expect(
      results.results.map(
        (r: { game: { name: string }; score: number; rank: number; tied: boolean }) => [
          r.game.name,
          r.score,
          r.rank,
          r.tied,
        ],
      ),
    ).toEqual([
      ['Brass', 3, 1, false],
      ['Azul', 1, 2, true],
      ['Cascadia', 1, 2, true],
    ]);
    expect(results.winnerCandidateIds).toEqual([brass]);

    const decided = expectResponse(
      await select(riley, event.id, [BRASS, AZUL]),
      'setSelectedGames',
      200,
    );
    expect(decided.gameSelection.status).toBe('decided');
    expect(decided.gameSelection.selectedGames.map((g: { name: string }) => g.name)).toEqual([
      'Brass',
      'Azul',
    ]);

    const list = expectResponse(
      await priya.request('GET', `/groups/${groupId}/events`),
      'listGroupEvents',
      200,
    );
    expect(list.items[0]).toMatchObject({
      gameMode: 'host_list',
      gameSelectionStatus: 'decided',
      selectedGameNames: ['Brass', 'Azul'],
    });
  });

  it('shows live results when the host turns them on', async () => {
    const event = await votingEvent({ liveResults: true });
    await vote(priya, event.id, [candidateId(event, 'Azul')]);
    const live = expectResponse(
      await sam.request('GET', `/events/${event.id}/results`),
      'getVoteResults',
      200,
    );
    expect(live.visible).toBe(true);
    expect(live.results[0].game.name).toBe('Azul');
  });

  it('checks ballots and who casts them', async () => {
    const event = await votingEvent();
    const azul = candidateId(event, 'Azul');
    expectResponse(await vote(priya, event.id, [UNKNOWN]), 'setMyBallot', 400, 'UNKNOWN_CANDIDATE');
    expectResponse(
      await vote(priya, event.id, [azul, azul]),
      'setMyBallot',
      400,
      'VALIDATION_FAILED',
    );
    expectResponse(
      await priya.request('PUT', `/events/${event.id}/ballot`, {
        body: { method: 'ranked', approvedCandidateIds: [] },
      }),
      'setMyBallot',
      400,
      'VALIDATION_FAILED',
    );
    expectResponse(await vote(casey, event.id, [azul]), 'setMyBallot', 404, 'EVENT_NOT_FOUND');

    await riley.request('PUT', `/events/${event.id}/invitees`, { body: { userIds: [priya.id] } });
    expectResponse(await vote(jordan, event.id, [azul]), 'setMyBallot', 403, 'NOT_INVITED');
  });

  it("ballots don't change the ETag", async () => {
    const event = await votingEvent();
    const before = (await riley.request('GET', `/events/${event.id}`)).headers.etag;
    await vote(priya, event.id, [candidateId(event, 'Azul')]);
    expect((await riley.request('GET', `/events/${event.id}`)).headers.etag).toBe(before);
  });

  it('needs voting closed before confirming, and picks from the shortlist', async () => {
    const event = await votingEvent();
    expectResponse(
      await select(riley, event.id, [AZUL]),
      'setSelectedGames',
      409,
      'VOTING_NOT_CLOSED',
    );
    await post(riley, event.id, 'close-voting');
    expectResponse(
      await select(riley, event.id, [DUNE]),
      'setSelectedGames',
      400,
      'NOT_A_CANDIDATE',
    );
    expectResponse(
      await post(riley, event.id, 'close-voting'),
      'closeVoting',
      409,
      'VOTING_NOT_OPEN',
    );
  });

  it('is run by the host only', async () => {
    const event = await votingEvent();
    expectResponse(await post(sam, event.id, 'close-voting'), 'closeVoting', 403, 'NOT_EVENT_HOST');
    expectResponse(
      await sam.request('POST', `/events/${event.id}/candidates`, { body: { gameId: DUNE } }),
      'addEventCandidate',
      403,
      'NOT_EVENT_HOST',
    );
  });
});

describe('managing the shortlist', () => {
  it('opens voting once published with two games', async () => {
    const draft = expectResponse(
      await create({ gameMode: 'host_list', gameIds: [AZUL] }),
      'createEvent',
      201,
    );
    expectResponse(
      await post(riley, draft.id, 'open-voting'),
      'openVoting',
      409,
      'EVENT_NOT_PUBLISHED',
    );
    await riley.request('POST', `/events/${draft.id}/publish`);
    expectResponse(
      await post(riley, draft.id, 'open-voting'),
      'openVoting',
      409,
      'TOO_FEW_CANDIDATES',
    );

    const added = expectResponse(
      await riley.request('POST', `/events/${draft.id}/candidates`, { body: { gameId: BRASS } }),
      'addEventCandidate',
      201,
    );
    expect(added.gameSelection.candidates[1]).toMatchObject({
      game: { name: 'Brass' },
      addedBy: { id: riley.id },
    });
    expectResponse(
      await riley.request('POST', `/events/${draft.id}/candidates`, { body: { gameId: BRASS } }),
      'addEventCandidate',
      409,
      'DUPLICATE_CANDIDATE',
    );
    expectResponse(
      await riley.request('POST', `/events/${draft.id}/candidates`, { body: { gameId: UNKNOWN } }),
      'addEventCandidate',
      400,
      'UNKNOWN_GAME',
    );

    expect(
      expectResponse(await post(riley, draft.id, 'open-voting'), 'openVoting', 200).gameSelection
        .status,
    ).toBe('voting');
    expectResponse(
      await post(riley, draft.id, 'open-voting'),
      'openVoting',
      409,
      'VOTING_ALREADY_OPENED',
    );
  });

  it('removes candidates and their votes, keeping two while voting', async () => {
    const event = await votingEvent();
    const azul = candidateId(event, 'Azul');
    const brass = candidateId(event, 'Brass');
    await vote(priya, event.id, [azul, brass]);

    expectResponse(
      await riley.request('DELETE', `/events/${event.id}/candidates/${azul}`),
      'removeEventCandidate',
      204,
    );
    const after = expectResponse(
      await priya.request('GET', `/events/${event.id}`),
      'getEvent',
      200,
    );
    expect(after.gameSelection.myBallot.approvedCandidateIds).toEqual([brass]);

    expectResponse(
      await riley.request('DELETE', `/events/${event.id}/candidates/${brass}`),
      'removeEventCandidate',
      409,
      'TOO_FEW_CANDIDATES',
    );
    expectResponse(
      await riley.request('DELETE', `/events/${event.id}/candidates/${UNKNOWN}`),
      'removeEventCandidate',
      404,
      'CANDIDATE_NOT_FOUND',
    );
  });

  it('is final once voting closes', async () => {
    const event = await votingEvent();
    await post(riley, event.id, 'close-voting');
    expectResponse(
      await riley.request('POST', `/events/${event.id}/candidates`, { body: { gameId: DUNE } }),
      'addEventCandidate',
      409,
      'VOTING_CLOSED',
    );
  });
});

describe('settings', () => {
  const patch = (eventId: string, body: object) =>
    riley.request('PATCH', `/events/${eventId}`, {
      body,
      headers: { 'content-type': 'application/merge-patch+json' },
    });

  it('can switch mode before voting opens, which starts over', async () => {
    const draft = expectResponse(
      await create({ gameMode: 'host_list', gameIds: [AZUL, BRASS] }),
      'createEvent',
      201,
    );
    const fixed = expectResponse(await patch(draft.id, { gameMode: 'fixed' }), 'updateEvent', 200);
    expect(fixed.gameSelection).toMatchObject({ mode: 'fixed', voteMethod: null, candidates: [] });
  });

  it('locks the mode once voting opens, but deadline and live results stay editable', async () => {
    const event = await votingEvent();
    expectResponse(
      await patch(event.id, { gameMode: 'fixed' }),
      'updateEvent',
      409,
      'GAME_SELECTION_LOCKED',
    );
    const res = expectResponse(
      await patch(event.id, { votingDeadline: inDays(3), liveResults: true }),
      'updateEvent',
      200,
    );
    expect(res.gameSelection).toMatchObject({ votingDeadline: inDays(3), liveResults: true });
  });
});

describe('leaving the group (BR-5)', () => {
  it("drops the leaver's ballot", async () => {
    const event = await votingEvent();
    await vote(priya, event.id, [candidateId(event, 'Azul')]);
    await priya.request('DELETE', `/groups/${groupId}/members/${priya.id}`);
    const after = expectResponse(
      await riley.request('GET', `/events/${event.id}`),
      'getEvent',
      200,
    );
    expect(after.gameSelection.ballotCount).toBe(0);
  });
});
