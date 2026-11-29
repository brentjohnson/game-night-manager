import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startFakeBgg, type FakeBgg } from '../../dev/fake-bgg/server.js';
import { XmlBggGateway } from '../../src/infrastructure/bgg/xml-bgg-gateway.js';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let bgg: FakeBgg;
let app: FastifyInstance;
let catalog: Awaited<ReturnType<typeof buildTestApp>>['games'];
let riley: Player;

const AZUL = '00000000-0000-7000-8000-00000000000a';

beforeEach(async () => {
  bgg = await startFakeBgg();
  const t = await buildTestApp({
    bgg: new XmlBggGateway({ baseUrl: bgg.baseUrl, token: 'test', minIntervalMs: 0 }),
  });
  app = t.app;
  catalog = t.games;
  catalog.addBggGame({ id: AZUL, bggId: 230802, name: 'Azul' });
  riley = await signIn(app, 'riley');
});
afterEach(async () => {
  await app.close();
  await bgg.close();
});

type GameDto = { id: string; name: string; bggId: number | null };
const search = async (query: string, limit = 20) =>
  expectResponse(
    await riley.request('GET', `/games?query=${encodeURIComponent(query)}&limit=${limit}`),
    'searchGames',
    200,
  ).items as GameDto[];
const names = (games: GameDto[]) => games.map((g) => g.name);
const calls = (path: string) => bgg.requests.filter((r) => r.startsWith(`/xmlapi2/${path}`));

describe('searching with BoardGameGeek', () => {
  it('fills a miss from BGG and adds the games to the catalog', async () => {
    const found = await search('brass');
    expect(names(found)).toEqual(['Brass: Birmingham', 'Brass: Lancashire']);
    expect(found[0]).toMatchObject({
      bggId: 224517,
      isCustom: false,
      minPlayers: 2,
      maxPlayers: 4,
      weight: 3.87,
      thumbnailUrl: expect.stringContaining('/img/224517.svg'),
    });
    expect(calls('thing')).toEqual(['/xmlapi2/thing?id=224517%2C28720&stats=1']);

    // Now they're local: an exact match settles it without BGG, and the game is usable.
    expect(names(await search('Brass: Birmingham'))).toEqual(['Brass: Birmingham']);
    expect(calls('search')).toHaveLength(1);
    expectResponse(await riley.request('GET', `/games/${found[0]!.id}`), 'getGame', 200);
  });

  it('only fetches details for games not already in the catalog', async () => {
    const found = await search('azu');
    expect(found).toEqual([expect.objectContaining({ id: AZUL, name: 'Azul' })]);
    expect(calls('search')).toHaveLength(1);
    expect(calls('thing')).toEqual([]);
  });

  it('includes games that matched by an alternate name, after name matches', async () => {
    expect(names(await search('zug um'))).toEqual(['Ticket to Ride']);
    expect(names(await search('catan'))).toEqual(['CATAN', 'CATAN: Seafarers']);
  });

  it("doesn't call BGG when local results settle it or the query is short", async () => {
    await search('Azul'); // exact match
    await search('az'); // too short
    expect(bgg.requests).toEqual([]);
  });

  it('respects the limit', async () => {
    expect(names(await search('ticket to ride', 1))).toEqual(['Ticket to Ride']);
    expect(calls('thing')).toEqual(['/xmlapi2/thing?id=9209&stats=1']);
  });

  it('falls back to local results when BGG fails', async () => {
    bgg.failNext(503);
    expect(names(await search('azu'))).toEqual(['Azul']);
    bgg.failNext(500);
    expect(names(await search('wingspan'))).toEqual([]);
    expect(names(await search('wingspan'))).toEqual(['Wingspan']); // BGG back
  });

  it('adds nothing when fetching details fails, and tries again next time', async () => {
    bgg.failNext(500, { path: 'thing' });
    expect(names(await search('cascadia'))).toEqual([]);
    expect(catalog.rows.size).toBe(1);
    expect(names(await search('cascadia'))).toEqual(['Cascadia']);
    expect(calls('search')).toHaveLength(1); // the hits were cached
  });
});
