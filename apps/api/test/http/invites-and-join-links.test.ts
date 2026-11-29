import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let clock: { advance(ms: number): void };
let riley: Player; // owner
let sam: Player; // admin
let priya: Player; // member
let casey: Player; // outsider
let morgan: Player; // outsider
let groupId: string;

const DAY = 86_400_000;

beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  clock = t.clock;
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
  priya = await signIn(app, 'priya');
  casey = await signIn(app, 'casey');
  morgan = await signIn(app, 'morgan');
  groupId = expectResponse(
    await riley.request('POST', '/groups', { body: { name: 'Friday Crew' } }),
    'createGroup',
    201,
  ).id;
  const group = (await t.groups.findById({} as never, groupId))!;
  group.addMember(sam.id, t.clock.now());
  group.addMember(priya.id, t.clock.now());
  group.changeRole(sam.id, 'admin', t.clock.now());
  await t.groups.save({} as never, group);
});
afterEach(() => app.close());

const invite = (p: Player, userId: string) =>
  p.request('POST', `/groups/${groupId}/invites`, { body: { userId } });

describe('direct invites', () => {
  it('runs the full flow: invite, see it on the dashboard list, accept', async () => {
    const created = expectResponse(await invite(sam, casey.id), 'createGroupInvite', 201);
    expect(created).toMatchObject({
      groupId,
      invitee: { id: casey.id },
      invitedBy: { id: sam.id },
      status: 'pending',
    });

    const pending = expectResponse(
      await riley.request('GET', `/groups/${groupId}/invites`),
      'listGroupInvites',
      200,
    );
    expect(pending.items).toHaveLength(1);

    const mine = expectResponse(
      await casey.request('GET', '/me/group-invites'),
      'listMyGroupInvites',
      200,
    );
    expect(mine.items).toEqual([
      expect.objectContaining({
        id: created.id,
        group: { id: groupId, name: 'Friday Crew', description: null, memberCount: 3 },
        invitedBy: expect.objectContaining({ username: 'sam' }),
      }),
    ]);

    const joined = expectResponse(
      await casey.request('POST', `/me/group-invites/${created.id}/accept`),
      'acceptGroupInvite',
      200,
    );
    expect(joined).toMatchObject({ id: groupId, myRole: 'member', memberCount: 4 });
    expect(
      expectResponse(await casey.request('GET', '/me/group-invites'), 'listMyGroupInvites', 200)
        .items,
    ).toEqual([]);

    expectResponse(
      await casey.request('POST', `/me/group-invites/${created.id}/accept`),
      'acceptGroupInvite',
      409,
      'INVITE_NOT_PENDING',
    );
  });

  it('can be declined', async () => {
    const created = expectResponse(await invite(riley, casey.id), 'createGroupInvite', 201);
    expectResponse(
      await casey.request('POST', `/me/group-invites/${created.id}/decline`),
      'declineGroupInvite',
      204,
    );
    expectResponse(await casey.request('GET', `/groups/${groupId}`), 'getGroup', 404);
    expectResponse(
      await casey.request('POST', `/me/group-invites/${created.id}/decline`),
      'declineGroupInvite',
      409,
      'INVITE_NOT_PENDING',
    );
  });

  it('can be revoked by an admin', async () => {
    const created = expectResponse(await invite(riley, casey.id), 'createGroupInvite', 201);
    expectResponse(
      await sam.request('DELETE', `/groups/${groupId}/invites/${created.id}`),
      'revokeGroupInvite',
      204,
    );
    expect(
      expectResponse(await casey.request('GET', '/me/group-invites'), 'listMyGroupInvites', 200)
        .items,
    ).toEqual([]);
    expectResponse(
      await sam.request('DELETE', `/groups/${groupId}/invites/${created.id}`),
      'revokeGroupInvite',
      409,
      'INVITE_NOT_PENDING',
    );
  });

  it('is only visible to and answerable by the invitee', async () => {
    const created = expectResponse(await invite(riley, casey.id), 'createGroupInvite', 201);
    expectResponse(
      await morgan.request('POST', `/me/group-invites/${created.id}/accept`),
      'acceptGroupInvite',
      404,
      'INVITE_NOT_FOUND',
    );
    expectResponse(
      await sam.request(
        'DELETE',
        `/groups/${groupId}/invites/00000000-0000-7000-8000-000000000000`,
      ),
      'revokeGroupInvite',
      404,
      'INVITE_NOT_FOUND',
    );
  });

  it('rejects duplicates, existing members and unknown users', async () => {
    expectResponse(await invite(riley, casey.id), 'createGroupInvite', 201);
    expectResponse(await invite(sam, casey.id), 'createGroupInvite', 409, 'INVITE_ALREADY_PENDING');
    expectResponse(await invite(riley, priya.id), 'createGroupInvite', 409, 'ALREADY_MEMBER');
    expectResponse(
      await invite(riley, '00000000-0000-7000-8000-000000000000'),
      'createGroupInvite',
      404,
      'USER_NOT_FOUND',
    );
  });

  it('is limited to owners and admins', async () => {
    expectResponse(
      await invite(priya, casey.id),
      'createGroupInvite',
      403,
      'INSUFFICIENT_GROUP_ROLE',
    );
    expectResponse(
      await priya.request('GET', `/groups/${groupId}/invites`),
      'listGroupInvites',
      403,
      'INSUFFICIENT_GROUP_ROLE',
    );
  });

  it('disappears when the group is deleted', async () => {
    expectResponse(await invite(riley, casey.id), 'createGroupInvite', 201);
    await riley.request('DELETE', `/groups/${groupId}`);
    expect(
      expectResponse(await casey.request('GET', '/me/group-invites'), 'listMyGroupInvites', 200)
        .items,
    ).toEqual([]);
  });
});

describe('join links', () => {
  const createLink = (p: Player, body: object = {}) =>
    p.request('POST', `/groups/${groupId}/join-links`, { body });

  it('returns the secrets once, then lists the link without them', async () => {
    const res = await createLink(sam, { maxUses: 10 });
    const created = expectResponse(res, 'createJoinLink', 201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(created).toMatchObject({ status: 'active', maxUses: 10, useCount: 0, expiresAt: null });
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);

    const list = expectResponse(
      await riley.request('GET', `/groups/${groupId}/join-links`),
      'listJoinLinks',
      200,
    );
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).not.toHaveProperty('token');
    expect(list.items[0]).not.toHaveProperty('code');
    expect(JSON.stringify(list)).not.toContain(created.token);
  });

  it('previews and joins by token, idempotently', async () => {
    const { token } = expectResponse(await createLink(riley), 'createJoinLink', 201);

    const preview = expectResponse(
      await casey.request('GET', `/join/${token}`),
      'previewJoinLink',
      200,
    );
    expect(preview).toEqual({
      group: { id: groupId, name: 'Friday Crew', description: null, memberCount: 3 },
      alreadyMember: false,
    });

    const joined = expectResponse(await casey.request('POST', `/join/${token}`), 'joinGroup', 200);
    expect(joined).toMatchObject({ id: groupId, myRole: 'member', memberCount: 4 });
    // Joining again succeeds without using the link up.
    expectResponse(await casey.request('POST', `/join/${token}`), 'joinGroup', 200);
    expect(
      expectResponse(await casey.request('GET', `/join/${token}`), 'previewJoinLink', 200)
        .alreadyMember,
    ).toBe(true);

    const [link] = expectResponse(
      await riley.request('GET', `/groups/${groupId}/join-links`),
      'listJoinLinks',
      200,
    ).items;
    expect(link.useCount).toBe(1);
  });

  it('accepts the short code in any case, with or without the dash', async () => {
    const { code } = expectResponse(await createLink(riley), 'createJoinLink', 201);
    const typed = (code as string).replace('-', '').toLowerCase();
    expectResponse(await casey.request('POST', `/join/${typed}`), 'joinGroup', 200);
  });

  it('stops working once used up', async () => {
    const { token } = expectResponse(
      await createLink(riley, { maxUses: 1 }),
      'createJoinLink',
      201,
    );
    expectResponse(await casey.request('POST', `/join/${token}`), 'joinGroup', 200);
    expectResponse(
      await morgan.request('GET', `/join/${token}`),
      'previewJoinLink',
      409,
      'JOIN_LINK_EXHAUSTED',
    );
    expectResponse(
      await morgan.request('POST', `/join/${token}`),
      'joinGroup',
      409,
      'JOIN_LINK_EXHAUSTED',
    );
  });

  it('stops working after it expires', async () => {
    const expiresAt = new Date(Date.parse('2026-11-28T20:00:00Z') + DAY).toISOString();
    const { token } = expectResponse(await createLink(riley, { expiresAt }), 'createJoinLink', 201);
    clock.advance(DAY);
    expectResponse(
      await casey.request('POST', `/join/${token}`),
      'joinGroup',
      409,
      'JOIN_LINK_EXPIRED',
    );
  });

  it('stops working when revoked', async () => {
    const created = expectResponse(await createLink(riley), 'createJoinLink', 201);
    expectResponse(
      await sam.request('DELETE', `/groups/${groupId}/join-links/${created.id}`),
      'revokeJoinLink',
      204,
    );
    // Revoking twice is fine.
    expectResponse(
      await sam.request('DELETE', `/groups/${groupId}/join-links/${created.id}`),
      'revokeJoinLink',
      204,
    );
    expectResponse(
      await casey.request('POST', `/join/${created.token}`),
      'joinGroup',
      409,
      'JOIN_LINK_REVOKED',
    );
    const [link] = expectResponse(
      await riley.request('GET', `/groups/${groupId}/join-links`),
      'listJoinLinks',
      200,
    ).items;
    expect(link.status).toBe('revoked');
  });

  it('answers 404 for unknown links', async () => {
    expectResponse(
      await casey.request('GET', '/join/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'),
      'previewJoinLink',
      404,
      'JOIN_LINK_NOT_FOUND',
    );
    expectResponse(
      await riley.request(
        'DELETE',
        `/groups/${groupId}/join-links/00000000-0000-7000-8000-000000000000`,
      ),
      'revokeJoinLink',
      404,
      'JOIN_LINK_NOT_FOUND',
    );
  });

  it('answers a pending invite when the invitee joins by link', async () => {
    expectResponse(await invite(riley, casey.id), 'createGroupInvite', 201);
    const { token } = expectResponse(await createLink(riley), 'createJoinLink', 201);
    expectResponse(await casey.request('POST', `/join/${token}`), 'joinGroup', 200);
    expect(
      expectResponse(await casey.request('GET', '/me/group-invites'), 'listMyGroupInvites', 200)
        .items,
    ).toEqual([]);
  });

  it('validates options', async () => {
    expectResponse(
      await createLink(riley, { expiresAt: '2026-01-01T00:00:00Z' }),
      'createJoinLink',
      400,
      'INVALID_JOIN_LINK_EXPIRY',
    );
    expectResponse(
      await createLink(riley, { maxUses: 0 }),
      'createJoinLink',
      400,
      'VALIDATION_FAILED',
    );
  });

  it('is limited to owners and admins', async () => {
    expectResponse(await createLink(priya), 'createJoinLink', 403, 'INSUFFICIENT_GROUP_ROLE');
    expectResponse(
      await priya.request('GET', `/groups/${groupId}/join-links`),
      'listJoinLinks',
      403,
      'INSUFFICIENT_GROUP_ROLE',
    );
    expectResponse(await createLink(casey), 'createJoinLink', 404, 'GROUP_NOT_FOUND');
  });
});
