import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let riley: Player;
let sam: Player;
let casey: Player;

beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  t.games.addBggGame({
    id: '00000000-0000-7000-8000-00000000000a',
    name: 'Azul',
    minPlayers: 2,
    maxPlayers: 4,
  });
  t.games.addBggGame({ id: '00000000-0000-7000-8000-00000000000b', name: 'Brass: Birmingham' });
  t.games.addBggGame({ id: '00000000-0000-7000-8000-00000000000c', name: 'Mansions of Madness' });
  t.games.addBggGame({ id: '00000000-0000-7000-8000-00000000000d', name: '100% Orange Juice' });
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
  casey = await signIn(app, 'casey');
  // Riley and Sam share a group; Casey doesn't.
  const groupId = expectResponse(
    await riley.request('POST', '/groups', { body: { name: 'Crew' } }),
    'createGroup',
    201,
  ).id;
  const group = (await t.groups.findById({} as never, groupId))!;
  group.addMember(sam.id, t.clock.now());
  await t.groups.save({} as never, group);
});
afterEach(() => app.close());

const search = (p: Player, query: string) =>
  p.request('GET', `/games?query=${encodeURIComponent(query)}`);
const names = (body: { items: { name: string }[] }) => body.items.map((g) => g.name);

describe('searching the catalog', () => {
  it('matches case-insensitively, exact and prefix matches first', async () => {
    expect(names(expectResponse(await search(riley, 'A'), 'searchGames', 200))).toEqual([
      'Azul',
      '100% Orange Juice',
      'Brass: Birmingham',
      'Mansions of Madness',
    ]);
    expect(names(expectResponse(await search(riley, 'azul'), 'searchGames', 200))).toEqual([
      'Azul',
    ]);
  });

  it('treats LIKE wildcards literally', async () => {
    expect(names(expectResponse(await search(riley, '%'), 'searchGames', 200))).toEqual([
      '100% Orange Juice',
    ]);
  });

  it('needs a query', async () => {
    expectResponse(await riley.request('GET', '/games'), 'searchGames', 400, 'VALIDATION_FAILED');
  });
});

describe('custom games', () => {
  it('can be added and found by people who share a group with the creator', async () => {
    const res = await riley.request('POST', '/games', {
      body: { name: '  Kitchen Quest ', minPlayers: 2, maxPlayers: 6, maxPlaytime: 45 },
    });
    const game = expectResponse(res, 'createCustomGame', 201);
    expect(game).toMatchObject({
      name: 'Kitchen Quest',
      isCustom: true,
      bggId: null,
      maxPlaytime: 45,
    });

    expect(names(expectResponse(await search(sam, 'kitchen'), 'searchGames', 200))).toEqual([
      'Kitchen Quest',
    ]);
    expectResponse(await sam.request('GET', `/games/${game.id}`), 'getGame', 200);

    // BR-9 spirit: invisible to strangers.
    expect(names(expectResponse(await search(casey, 'kitchen'), 'searchGames', 200))).toEqual([]);
    expectResponse(
      await casey.request('GET', `/games/${game.id}`),
      'getGame',
      404,
      'GAME_NOT_FOUND',
    );
  });

  it.each([
    [{ name: '   ' }, 'INVALID_GAME_NAME'],
    [{ name: 'X', minPlayers: 5, maxPlayers: 2 }, 'INVALID_PLAYER_COUNT'],
    [{ name: 'X', minPlaytime: 90, maxPlaytime: 30 }, 'INVALID_PLAYTIME'],
    [{ name: 'X', minPlayers: 0 }, 'VALIDATION_FAILED'],
  ])('rejects %j with %s', async (body, code) => {
    expectResponse(await riley.request('POST', '/games', { body }), 'createCustomGame', 400, code);
  });
});

describe('getting a game', () => {
  it('returns BGG games to anyone, and 404 for unknown IDs', async () => {
    const azul = expectResponse(
      await casey.request('GET', '/games/00000000-0000-7000-8000-00000000000a'),
      'getGame',
      200,
    );
    expect(azul).toMatchObject({ name: 'Azul', isCustom: false, minPlayers: 2, maxPlayers: 4 });
    expectResponse(
      await casey.request('GET', '/games/00000000-0000-7000-8000-0000000000ff'),
      'getGame',
      404,
      'GAME_NOT_FOUND',
    );
  });
});
