import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import { expectMatchesSpec } from './spec.js';
import { mintToken } from './tokens.js';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface Player {
  id: string;
  username: string;
  request(
    method: Method,
    url: string,
    opts?: { body?: unknown; headers?: Record<string, string> },
  ): Promise<LightMyRequestResponse>;
}

/**
 * Sign a player in through the real auth path and complete onboarding, so tests can act
 * as several distinct users against one app.
 */
export async function signIn(app: FastifyInstance, username: string): Promise<Player> {
  const token = await mintToken(`auth0|${username}`, {
    email: `${username}@example.com`,
    name: username.charAt(0).toUpperCase() + username.slice(1),
  });
  const request: Player['request'] = (method, url, opts = {}) =>
    app.inject({
      method,
      url: `/api/v1${url}`,
      headers: {
        authorization: `Bearer ${token}`,
        ...(opts.body !== undefined && { 'content-type': 'application/json' }),
        ...opts.headers,
      },
      ...(opts.body !== undefined && { payload: JSON.stringify(opts.body) }),
    });
  const res = await request('PATCH', '/me', { body: { username } });
  expect(res.statusCode).toBe(200);
  return { id: res.json().id, username, request };
}

/** Assert status (and, for errors, the problem code), check the body against the spec, return it. */
export function expectResponse(
  res: LightMyRequestResponse,
  operationId: string,
  status: number,
  code?: string,
): any {
  if (res.statusCode !== status) {
    throw new Error(`Expected ${status} from ${operationId}, got ${res.statusCode}: ${res.body}`);
  }
  if (status === 204) {
    expect(res.body).toBe('');
    return undefined;
  }
  const isProblem = status >= 400;
  const body = res.json();
  expectMatchesSpec(
    operationId,
    status,
    isProblem ? 'application/problem+json' : 'application/json',
    body,
  );
  if (code) expect(body.code).toBe(code);
  return body;
}
