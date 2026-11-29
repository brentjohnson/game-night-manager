import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectMatchesSpec } from '../support/spec.js';
import { mintToken } from '../support/tokens.js';

let app: FastifyInstance;

beforeEach(async () => {
  ({ app } = await buildTestApp());
});
afterEach(() => app.close());

const auth = async (
  sub = 'google-oauth2|riley',
  claims = { email: 'riley@example.com', name: 'Riley Chen' },
) => ({
  authorization: `Bearer ${await mintToken(sub, claims)}`,
});

describe('authentication', () => {
  it('rejects requests without a token with a 401 problem', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/me' });
    expect(res.statusCode).toBe(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.json()).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expectMatchesSpec('getMe', 401, 'application/problem+json', res.json());
  });

  it('rejects expired tokens', async () => {
    const token = await mintToken('google-oauth2|riley', {}, { expiresIn: '-1m' });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects tokens signed with the wrong key', async () => {
    const token = await mintToken('google-oauth2|riley', {}, { secret: 'x'.repeat(48) });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('GET /api/v1/me', () => {
  it('provisions a new user on first call', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/me', headers: await auth() });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      username: null,
      displayName: 'Riley Chen',
      email: 'riley@example.com',
      timeZone: 'UTC',
      needsOnboarding: true,
    });
    expectMatchesSpec('getMe', 200, 'application/json', body);
  });

  it('returns the same user on later calls', async () => {
    const headers = await auth();
    const first = (await app.inject({ method: 'GET', url: '/api/v1/me', headers })).json();
    const second = (await app.inject({ method: 'GET', url: '/api/v1/me', headers })).json();
    expect(second.id).toBe(first.id);
  });
});

describe('PATCH /api/v1/me', () => {
  const patch = async (payload: unknown, headers?: Record<string, string>) =>
    app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { 'content-type': 'application/merge-patch+json', ...(headers ?? (await auth())) },
      payload: JSON.stringify(payload),
    });

  it('completes onboarding', async () => {
    const res = await patch({
      username: 'riley',
      displayName: 'Riley C.',
      timeZone: 'America/Chicago',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      username: 'riley',
      displayName: 'Riley C.',
      timeZone: 'America/Chicago',
      needsOnboarding: false,
    });
    expectMatchesSpec('updateMe', 200, 'application/json', res.json());
  });

  it('also accepts plain application/json', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me',
      headers: { 'content-type': 'application/json', ...(await auth()) },
      payload: JSON.stringify({ bggUsername: 'riley_plays' }),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().bggUsername).toBe('riley_plays');
  });

  it('rejects a username that breaks the spec pattern before reaching the use case', async () => {
    const res = await patch({ username: 'Not Valid!' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    expectMatchesSpec('updateMe', 400, 'application/problem+json', res.json());
  });

  it('rejects unknown fields and empty patches', async () => {
    expect((await patch({ isAdmin: true })).statusCode).toBe(400);
    expect((await patch({})).statusCode).toBe(400);
  });

  it('rejects an unknown time zone with a domain error code', async () => {
    const res = await patch({ timeZone: 'Mars/Olympus_Mons' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_TIME_ZONE' });
  });

  it('returns 409 USERNAME_TAKEN when someone else has the username', async () => {
    await patch({ username: 'riley' });
    const other = await auth('github|sam', { email: 'sam@example.com', name: 'Sam' });
    const res = await patch({ username: 'riley' }, other);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'USERNAME_TAKEN' });
    expectMatchesSpec('updateMe', 409, 'application/problem+json', res.json());
  });

  it('returns 409 USERNAME_ALREADY_SET when changing an existing username', async () => {
    await patch({ username: 'riley' });
    const res = await patch({ username: 'riley2' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'USERNAME_ALREADY_SET' });
  });
});

describe('operational endpoints', () => {
  it('serves health, readiness and the spec without auth', async () => {
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/health/ready' })).statusCode).toBe(200);
    const spec = await app.inject({ method: 'GET', url: '/api/v1/openapi.yaml' });
    expect(spec.statusCode).toBe(200);
    expect(spec.body).toContain('openapi: 3.1.0');
  });

  it('returns a problem for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'ROUTE_NOT_FOUND' });
  });
});
