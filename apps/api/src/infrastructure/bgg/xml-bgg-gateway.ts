import {
  BGG_THINGS_PER_CALL,
  type BggGateway,
  type BggSearchHit,
  type BggThing,
} from '../../application/ports/bgg-gateway.js';
import { parseSearch, parseThings } from './bgg-xml.js';
import { RequestSpacer } from './request-spacer.js';

export const BGG_DEFAULT_BASE_URL = 'https://boardgamegeek.com/xmlapi2';

export interface XmlBggGatewayOptions {
  /** XML API2 root, without a trailing slash. A fake server's URL in development. */
  baseUrl: string;
  /** The registered application token (sent as a bearer token). */
  token: string;
  /** Minimum gap between request starts. */
  minIntervalMs: number;
  /** Requests allowed to wait for their turn before more are refused. */
  maxWaiting?: number;
  timeoutMs?: number;
  /** How long search results are reused for the same query. */
  searchCacheTtlMs?: number;
  log?: (msg: string, details: Record<string, unknown>) => void;
  fetch?: typeof fetch;
  now?: () => number;
}

export class BggUnavailableError extends Error {
  override readonly name = 'BggUnavailableError';
}

const SEARCH_CACHE_SIZE = 500;

/** {@link BggGateway} over BGG's XML API2, behind one process-wide spacer (ADR 0008). */
export class XmlBggGateway implements BggGateway {
  private readonly spacer: RequestSpacer;
  private readonly searchCache = new Map<string, { at: number; hits: BggSearchHit[] }>();
  private readonly fetch: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly opts: XmlBggGatewayOptions) {
    this.now = opts.now ?? Date.now;
    this.fetch = opts.fetch ?? fetch;
    this.spacer = new RequestSpacer(opts.minIntervalMs, opts.maxWaiting ?? 3, this.now);
  }

  async search(query: string): Promise<BggSearchHit[]> {
    const key = query.trim().toLowerCase();
    const cached = this.searchCache.get(key);
    const ttl = this.opts.searchCacheTtlMs ?? 60 * 60_000;
    if (cached && this.now() - cached.at < ttl) return cached.hits;

    const hits = await this.get('search', { query: key, type: 'boardgame' }, parseSearch);
    this.searchCache.delete(key);
    this.searchCache.set(key, { at: this.now(), hits });
    if (this.searchCache.size > SEARCH_CACHE_SIZE) {
      this.searchCache.delete(this.searchCache.keys().next().value!);
    }
    return hits;
  }

  async fetchThings(bggIds: readonly number[]): Promise<BggThing[]> {
    const ids = [...new Set(bggIds)];
    if (ids.length === 0) return [];
    if (ids.length > BGG_THINGS_PER_CALL) {
      throw new RangeError(`At most ${BGG_THINGS_PER_CALL} things per call.`);
    }
    return this.get('thing', { id: ids.join(','), stats: '1' }, parseThings);
  }

  private get<T>(
    path: string,
    params: Record<string, string>,
    parse: (xml: string) => T,
  ): Promise<T> {
    const url = `${this.opts.baseUrl}/${path}?${new URLSearchParams(params)}`;
    return this.spacer
      .schedule(async () => {
        const res = await this.fetch(url, {
          headers: { authorization: `Bearer ${this.opts.token}`, accept: 'application/xml' },
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
        });
        // 202 means "try again later" (BGG is preparing the data); for search and thing
        // calls that's a miss this time, like 429 and 5xx.
        if (res.status !== 200) {
          await res.body?.cancel();
          throw new BggUnavailableError(`BoardGameGeek answered ${res.status} for /${path}.`);
        }
        return parse(await res.text());
      })
      .catch((err: unknown) => {
        this.opts.log?.('BoardGameGeek request failed', {
          path,
          err: err instanceof Error ? err.message : String(err),
        });
        throw err;
      });
  }
}
