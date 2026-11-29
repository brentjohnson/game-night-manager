import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let riley: Player;
let sam: Player;

// signIn itself makes one request (PATCH /me), so each user starts with 1 of 4 used.
beforeEach(async () => {
  app = (await buildTestApp({ rateLimits: { perMinute: 4, lookupsPerMinute: 2 } })).app;
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
});
afterEach(() => app.close());

describe('rate limits', () => {
  it('limits each user separately, with Retry-After', async () => {
    for (let i = 0; i < 3; i++) expectResponse(await riley.request('GET', '/me'), 'getMe', 200);
    const limited = await riley.request('GET', '/me');
    expectResponse(limited, 'getMe', 429, 'RATE_LIMITED');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.headers['content-type']).toMatch(/application\/problem\+json/);

    // Same IP (everything here is 127.0.0.1), different user: unaffected.
    expectResponse(await sam.request('GET', '/me'), 'getMe', 200);
  });

  it('gives guessable lookups their own, tighter limit', async () => {
    const lookup = () => riley.request('GET', '/users/lookup?username=sam');
    expectResponse(await lookup(), 'lookupUser', 200);
    expectResponse(await lookup(), 'lookupUser', 200);
    expectResponse(await lookup(), 'lookupUser', 429, 'RATE_LIMITED');
    expectResponse(
      await riley.request('GET', '/join/ABCD-EFGH'),
      'previewJoinLink',
      429,
      'RATE_LIMITED',
    );

    // The general allowance is untouched by lookups.
    expectResponse(await riley.request('GET', '/me'), 'getMe', 200);
  });

  it('checks the token first, and leaves health checks alone', async () => {
    const anonymous = await app.inject({ method: 'GET', url: '/api/v1/me' });
    expect(anonymous.statusCode).toBe(401);
    for (let i = 0; i < 10; i++) {
      expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    }
  });
});
