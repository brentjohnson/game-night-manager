import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FAKE_BGG_CATALOG, type FakeBggGame } from './catalog.js';

/**
 * A stand-in for BoardGameGeek's XML API2 (`/search`, `/thing`), for development and tests
 * until the real token arrives. It answers in BGG's XML shape, wants a bearer token like the
 * real API, and can be told to fail so callers' fallbacks can be tested.
 */
export interface FakeBgg {
  /** XML API2 root, e.g. `http://127.0.0.1:4100/xmlapi2`. */
  baseUrl: string;
  /** Request paths with query strings, oldest first. */
  requests: string[];
  /** Answer the next `count` API requests (to `path`, if given) with this status and no body. */
  failNext(status: number, opts?: { count?: number; path?: 'search' | 'thing' }): void;
  close(): Promise<void>;
}

const TERMS = 'https://boardgamegeek.com/xmlapi/termsofuse';

const escapeXml = (text: string) =>
  text.replace(
    /[<>&"']/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#039;' })[c]!,
  );

const value = (tag: string, v: string | number) => `<${tag} value="${escapeXml(String(v))}" />`;

function searchXml(games: FakeBggGame[], query: string): string {
  const q = query.toLowerCase();
  const hits = games.flatMap((g) => {
    const matched = [g.name, ...(g.alternates ?? [])].find((n) => n.toLowerCase().includes(q));
    return matched ? [{ g, matched }] : [];
  });
  const items = hits.map(
    ({ g, matched }) =>
      `<item type="${g.type ?? 'boardgame'}" id="${g.bggId}">` +
      `<name type="${matched === g.name ? 'primary' : 'alternate'}" value="${escapeXml(matched)}"/>` +
      (g.year ? value('yearpublished', g.year) : '') +
      `</item>`,
  );
  return `<?xml version="1.0" encoding="utf-8"?><items total="${hits.length}" termsofuse="${TERMS}">${items.join('')}</items>`;
}

function thingXml(games: FakeBggGame[], origin: string): string {
  const items = games.map(
    (g) => `
  <item type="${g.type ?? 'boardgame'}" id="${g.bggId}">
    <thumbnail>${origin}/img/${g.bggId}.svg</thumbnail>
    <image>${origin}/img/${g.bggId}.svg</image>
    <name type="primary" sortindex="1" value="${escapeXml(g.name)}" />
    ${(g.alternates ?? []).map((n) => `<name type="alternate" sortindex="1" value="${escapeXml(n)}" />`).join('')}
    <description>A game from the fake BoardGameGeek.</description>
    ${value('yearpublished', g.year)}
    ${value('minplayers', g.minPlayers)}
    ${value('maxplayers', g.maxPlayers)}
    ${value('playingtime', g.maxPlaytime)}
    ${value('minplaytime', g.minPlaytime)}
    ${value('maxplaytime', g.maxPlaytime)}
    <statistics page="1"><ratings>${value('averageweight', g.weight)}</ratings></statistics>
  </item>`,
  );
  return `<?xml version="1.0" encoding="utf-8"?><items termsofuse="${TERMS}">${items.join('')}</items>`;
}

/** A box-art placeholder: the game's initials on a colour picked from its ID. */
function coverSvg(game: FakeBggGame | undefined): string {
  const initials = (game?.name ?? '?')
    .split(/[\s:]+/)
    .filter((w) => /^[\p{L}\d]/u.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const hue = ((game?.bggId ?? 0) * 47) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="hsl(${hue} 45% 45%)"/><text x="50" y="62" font-family="sans-serif" font-size="36" font-weight="700" fill="#fff" text-anchor="middle">${escapeXml(initials)}</text></svg>`;
}

export async function startFakeBgg(
  opts: { port?: number; host?: string; catalog?: FakeBggGame[] } = {},
): Promise<FakeBgg> {
  const catalog = opts.catalog ?? FAKE_BGG_CATALOG;
  const byId = new Map(catalog.map((g) => [g.bggId, g]));
  const requests: string[] = [];
  const failures: { status: number; path?: string }[] = [];

  function handle(req: IncomingMessage, res: ServerResponse) {
    const origin = `http://${req.headers.host}`;
    const url = new URL(req.url ?? '/', origin);
    const send = (status: number, type: string, body: string) =>
      res.writeHead(status, { 'content-type': type }).end(body);

    const image = /^\/img\/(\d+)\.svg$/.exec(url.pathname);
    if (image) return send(200, 'image/svg+xml', coverSvg(byId.get(Number(image[1]))));

    if (!url.pathname.startsWith('/xmlapi2/')) return send(404, 'text/plain', 'Not found');
    requests.push(`${url.pathname}${url.search}`);
    const failing = failures.findIndex((f) => !f.path || url.pathname === `/xmlapi2/${f.path}`);
    if (failing >= 0) return send(failures.splice(failing, 1)[0]!.status, 'text/plain', '');
    if (!/^Bearer \S+/.test(req.headers.authorization ?? '')) {
      return send(401, 'text/plain', 'Unauthorized');
    }

    const xml = 'text/xml; charset=utf-8';
    if (url.pathname === '/xmlapi2/search') {
      const query = url.searchParams.get('query') ?? '';
      return send(200, xml, searchXml(query ? catalog : [], query));
    }
    if (url.pathname === '/xmlapi2/thing') {
      const ids = (url.searchParams.get('id') ?? '').split(',').map(Number);
      if (ids.length > 20) {
        return send(400, xml, '<error><message>Cannot load more than 20 items</message></error>');
      }
      const games = ids.flatMap((id) => byId.get(id) ?? []);
      return send(200, xml, thingXml(games, origin));
    }
    return send(404, 'text/plain', 'Not found');
  }

  const server = createServer(handle);
  await new Promise<void>((resolve) =>
    server.listen(opts.port ?? 0, opts.host ?? '127.0.0.1', resolve),
  );
  const { address, port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://${address}:${port}/xmlapi2`,
    requests,
    failNext(status, { count = 1, path } = {}) {
      for (let i = 0; i < count; i++) failures.push({ status, path });
    },
    close: () => new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
