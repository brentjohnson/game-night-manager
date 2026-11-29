import createClient, { type Client, type Middleware } from 'openapi-fetch';
import type { components, paths } from '@gnm/api-spec';

export type { components, operations, paths } from '@gnm/api-spec';
export type Schemas = components['schemas'];
export type User = Schemas['User'];
export type PublicUser = Schemas['PublicUser'];
export type Group = Schemas['Group'];
export type GroupRole = Schemas['GroupRole'];
export type GroupMember = Schemas['GroupMember'];
export type GroupInvite = Schemas['GroupInvite'];
export type MyGroupInvite = Schemas['MyGroupInvite'];
export type JoinLink = Schemas['JoinLink'];
export type CreatedJoinLink = Schemas['CreatedJoinLink'];
export type GameEvent = Schemas['Event'];
export type EventSummary = Schemas['EventSummary'];
export type EventStatus = Schemas['EventStatus'];
export type Availability = Schemas['Availability'];
export type Rsvp = Schemas['Rsvp'];
export type AvailabilityTally = Schemas['AvailabilityTally'];
export type Game = Schemas['Game'];
export type GameMode = Schemas['GameMode'];
export type GameSelection = Schemas['GameSelection'];
export type Candidate = Schemas['Candidate'];
export type VoteResults = Schemas['VoteResults'];
export type AppNotification = Schemas['Notification'];
export type Play = Schemas['Play'];
export type PlayParticipant = Schemas['PlayParticipant'];
export type PlayParticipantInput = Schemas['PlayParticipantInput'];
export type Dashboard = Schemas['Dashboard'];
export type DashboardItem = Schemas['DashboardItem'];
export type DashboardEvent = Schemas['DashboardEvent'];
export type DashboardPlay = Schemas['DashboardPlay'];
export type Problem = Schemas['Problem'];
export type ApiClient = Client<paths>;

export interface ApiClientOptions {
  /** Base URL including the version prefix, e.g. `/api/v1` or `https://example.com/api/v1`. */
  baseUrl: string;
  /** Returns a current access token (the Auth0 SDK refreshes it as needed). */
  getAccessToken: () => Promise<string>;
  fetch?: typeof globalThis.fetch;
}

/** Error thrown by `unwrap` when the API answers with a Problem Details body. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem | undefined,
  ) {
    super(problem?.detail ?? problem?.title ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
  }
  get code(): string | undefined {
    return this.problem?.code;
  }
}

/**
 * A fully typed client: paths, parameters, bodies and responses all come from the
 * OpenAPI spec, so a breaking spec change shows up as a compile error in every client.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    ...(options.fetch && { fetch: options.fetch }),
  });
  const auth: Middleware = {
    async onRequest({ request }) {
      request.headers.set('Authorization', `Bearer ${await options.getAccessToken()}`);
      return request;
    },
  };
  client.use(auth);
  return client;
}

/** Return `data` from an openapi-fetch result, or throw an ApiError for error responses. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || result.data === undefined) {
    throw new ApiError(result.response.status, result.error as Problem | undefined);
  }
  return result.data;
}
