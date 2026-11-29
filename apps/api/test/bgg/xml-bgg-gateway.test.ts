import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startFakeBgg, type FakeBgg } from '../../dev/fake-bgg/server.js';
import { BggBusyError } from '../../src/infrastructure/bgg/request-spacer.js';
import {
  BggUnavailableError,
  XmlBggGateway,
  type XmlBggGatewayOptions,
} from '../../src/infrastructure/bgg/xml-bgg-gateway.js';

let bgg: FakeBgg;
let logged: string[];

beforeEach(async () => {
  bgg = await startFakeBgg();
  logged = [];
});
afterEach(() => bgg.close());

const gateway = (opts: Partial<XmlBggGatewayOptions> = {}) =>
  new XmlBggGateway({
    baseUrl: bgg.baseUrl,
    token: 'test-token',
    minIntervalMs: 0,
    log: (msg, details) => logged.push(`${msg}: ${String(details.err)}`),
    ...opts,
  });

describe('XmlBggGateway', () => {
  it('searches board games and fetches their details, with the token', async () => {
    const gw = gateway();
    const hits = await gw.search('Brass');
    expect(hits.map((h) => h.bggId).sort((a, b) => a - b)).toEqual([28720, 224517]);
    expect(bgg.requests).toEqual(['/xmlapi2/search?query=brass&type=boardgame']);

    const [thing] = await gw.fetchThings([224517]);
    expect(thing).toMatchObject({ name: 'Brass: Birmingham', minPlayers: 2, weight: 3.87 });
    expect(thing!.thumbnailUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/img\/224517\.svg$/);
    expect(bgg.requests[1]).toBe('/xmlapi2/thing?id=224517&stats=1');
  });

  it('reuses search results for the same query for a while', async () => {
    let now = 0;
    const gw = gateway({ now: () => now, searchCacheTtlMs: 1000 });
    await gw.search('Brass');
    await gw.search('  BRASS ');
    expect(bgg.requests).toHaveLength(1);
    now = 1001;
    await gw.search('brass');
    expect(bgg.requests).toHaveLength(2);
  });

  it.each([202, 429, 500, 503])('fails (and logs) when BGG answers %i', async (status) => {
    bgg.failNext(status);
    await expect(gateway().search('azul')).rejects.toBeInstanceOf(BggUnavailableError);
    expect(logged).toEqual([
      `BoardGameGeek request failed: BoardGameGeek answered ${status} for /search.`,
    ]);
  });

  it('fails without a token BGG accepts', async () => {
    await expect(gateway({ token: '' }).search('azul')).rejects.toThrow(/answered 401/);
  });

  it('spaces requests out, one at a time', async () => {
    const gw = gateway({ minIntervalMs: 60 });
    const started = Date.now();
    await Promise.all([gw.search('a'), gw.search('b'), gw.search('c')]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(115);
  });

  it('refuses rather than queueing too many requests', async () => {
    const gw = gateway({ minIntervalMs: 50, maxWaiting: 2 });
    const results = await Promise.allSettled(['a', 'b', 'c'].map((q) => gw.search(q)));
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    expect((results[2] as PromiseRejectedResult).reason).toBeInstanceOf(BggBusyError);
  });

  it('takes at most 20 things per call', async () => {
    const ids = Array.from({ length: 21 }, (_, i) => i + 1);
    await expect(gateway().fetchThings(ids)).rejects.toBeInstanceOf(RangeError);
  });
});
