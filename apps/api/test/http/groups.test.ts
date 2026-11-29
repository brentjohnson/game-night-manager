import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/app.js';
import { expectResponse, signIn, type Player } from '../support/http.js';

let app: FastifyInstance;
let riley: Player; // owner
let sam: Player; // admin
let priya: Player; // member
let jordan: Player; // member
let casey: Player; // not in the group
let groupId: string;

/** Riley owns "Friday Crew"; Sam is an admin; Priya and Jordan are members. */
beforeEach(async () => {
  const t = await buildTestApp();
  app = t.app;
  riley = await signIn(app, 'riley');
  sam = await signIn(app, 'sam');
  priya = await signIn(app, 'priya');
  jordan = await signIn(app, 'jordan');
  casey = await signIn(app, 'casey');
  const created = expectResponse(
    await riley.request('POST', '/groups', {
      body: { name: 'Friday Crew', description: 'Every other Friday.' },
    }),
    'createGroup',
    201,
  );
  groupId = created.id;
  // Join via the in-memory repository to keep setup short; joining is tested below.
  const group = (await t.groups.findById({} as never, groupId))!;
  for (const p of [sam, priya, jordan]) group.addMember(p.id, t.clock.now());
  group.changeRole(sam.id, 'admin', t.clock.now());
  await t.groups.save({} as never, group);
});
afterEach(() => app.close());

describe('POST /groups', () => {
  it('creates a group owned by the caller, with an ETag', async () => {
    const res = await casey.request('POST', '/groups', { body: { name: '  Book Club ' } });
    const body = expectResponse(res, 'createGroup', 201);
    expect(body).toMatchObject({
      name: 'Book Club',
      description: null,
      myRole: 'owner',
      memberCount: 1,
    });
    expect(res.headers.etag).toBe('"0"');
  });

  it('rejects a blank name with a domain code', async () => {
    const res = await casey.request('POST', '/groups', { body: { name: '   ' } });
    expectResponse(res, 'createGroup', 400, 'INVALID_GROUP_NAME');
  });

  it('rejects unknown fields per the spec', async () => {
    const res = await casey.request('POST', '/groups', { body: { name: 'X', ownerId: riley.id } });
    expectResponse(res, 'createGroup', 400, 'VALIDATION_FAILED');
  });
});

describe('GET /groups', () => {
  it('lists my groups newest first, with cursor pagination', async () => {
    for (const name of ['Second', 'Third']) {
      await riley.request('POST', '/groups', { body: { name } });
    }
    const first = expectResponse(
      await riley.request('GET', '/groups?limit=2'),
      'listMyGroups',
      200,
    );
    expect(first.items.map((g: { name: string }) => g.name)).toEqual(['Third', 'Second']);
    expect(first.nextCursor).toEqual(expect.any(String));

    const second = expectResponse(
      await riley.request('GET', `/groups?limit=2&cursor=${first.nextCursor}`),
      'listMyGroups',
      200,
    );
    expect(second.items.map((g: { name: string }) => g.name)).toEqual(['Friday Crew']);
    expect(second.nextCursor).toBeNull();
  });

  it('shows each member their own role', async () => {
    const body = expectResponse(await sam.request('GET', '/groups'), 'listMyGroups', 200);
    expect(body.items[0]).toMatchObject({ name: 'Friday Crew', myRole: 'admin', memberCount: 4 });
    expect(
      expectResponse(await casey.request('GET', '/groups'), 'listMyGroups', 200).items,
    ).toEqual([]);
  });

  it('rejects a malformed cursor', async () => {
    const res = await riley.request('GET', '/groups?cursor=bm9wZQ');
    expectResponse(res, 'listMyGroups', 400, 'INVALID_CURSOR');
  });
});

describe('GET /groups/{groupId}', () => {
  it('returns the group to members', async () => {
    const res = await priya.request('GET', `/groups/${groupId}`);
    expect(expectResponse(res, 'getGroup', 200).myRole).toBe('member');
    expect(res.headers.etag).toMatch(/^"\d+"$/);
  });

  it('hides the group from non-members with 404', async () => {
    const res = await casey.request('GET', `/groups/${groupId}`);
    expectResponse(res, 'getGroup', 404, 'GROUP_NOT_FOUND');
  });
});

describe('PATCH /groups/{groupId}', () => {
  const patch = (p: Player, body: unknown, headers: Record<string, string> = {}) =>
    p.request('PATCH', `/groups/${groupId}`, {
      body,
      headers: { 'content-type': 'application/merge-patch+json', ...headers },
    });

  it('lets admins edit and honors If-Match', async () => {
    const etag = (await sam.request('GET', `/groups/${groupId}`)).headers.etag as string;
    const res = await patch(
      sam,
      { name: 'Friday Night Crew', description: null },
      { 'if-match': etag },
    );
    expect(expectResponse(res, 'updateGroup', 200)).toMatchObject({
      name: 'Friday Night Crew',
      description: null,
    });
    expect(res.headers.etag).not.toBe(etag);

    // The old ETag is now stale.
    const stale = await patch(sam, { name: 'Again' }, { 'if-match': etag });
    expectResponse(stale, 'updateGroup', 412, 'PRECONDITION_FAILED');
  });

  it('accepts If-Match: * and requests without If-Match', async () => {
    expectResponse(await patch(riley, { name: 'A' }, { 'if-match': '*' }), 'updateGroup', 200);
    expectResponse(await patch(riley, { name: 'B' }), 'updateGroup', 200);
  });

  it('forbids plain members', async () => {
    expectResponse(
      await patch(priya, { name: 'Mine now' }),
      'updateGroup',
      403,
      'INSUFFICIENT_GROUP_ROLE',
    );
  });

  it('rejects an overlong description before reaching the use case', async () => {
    const tooLong = await patch(riley, { description: 'x'.repeat(501) });
    expectResponse(tooLong, 'updateGroup', 400, 'VALIDATION_FAILED');
  });
});

describe('DELETE /groups/{groupId}', () => {
  it('lets only the owner delete, after which the group is gone for everyone', async () => {
    expectResponse(
      await sam.request('DELETE', `/groups/${groupId}`),
      'deleteGroup',
      403,
      'INSUFFICIENT_GROUP_ROLE',
    );
    expectResponse(await riley.request('DELETE', `/groups/${groupId}`), 'deleteGroup', 204);
    expectResponse(
      await priya.request('GET', `/groups/${groupId}`),
      'getGroup',
      404,
      'GROUP_NOT_FOUND',
    );
    expect(
      expectResponse(await priya.request('GET', '/groups'), 'listMyGroups', 200).items,
    ).toEqual([]);
  });
});

describe('POST /groups/{groupId}/transfer-ownership', () => {
  const transfer = (p: Player, userId: string) =>
    p.request('POST', `/groups/${groupId}/transfer-ownership`, { body: { userId } });

  it('hands ownership over; the old owner becomes admin', async () => {
    const body = expectResponse(await transfer(riley, priya.id), 'transferGroupOwnership', 200);
    expect(body.myRole).toBe('admin');
    const members = expectResponse(
      await riley.request('GET', `/groups/${groupId}/members`),
      'listGroupMembers',
      200,
    );
    expect(members.items[0]).toMatchObject({ user: { id: priya.id }, role: 'owner' });
  });

  it('is owner-only', async () => {
    expectResponse(
      await transfer(sam, sam.id),
      'transferGroupOwnership',
      403,
      'INSUFFICIENT_GROUP_ROLE',
    );
  });

  it('rejects non-members and the current owner', async () => {
    expectResponse(
      await transfer(riley, casey.id),
      'transferGroupOwnership',
      404,
      'MEMBER_NOT_FOUND',
    );
    expectResponse(await transfer(riley, riley.id), 'transferGroupOwnership', 409, 'ALREADY_OWNER');
  });
});

describe('GET /groups/{groupId}/members', () => {
  it('lists owner, admins, then members by name, without emails', async () => {
    const body = expectResponse(
      await priya.request('GET', `/groups/${groupId}/members`),
      'listGroupMembers',
      200,
    );
    expect(
      body.items.map((m: { user: { username: string }; role: string }) => [
        m.user.username,
        m.role,
      ]),
    ).toEqual([
      ['riley', 'owner'],
      ['sam', 'admin'],
      ['jordan', 'member'],
      ['priya', 'member'],
    ]);
    expect(JSON.stringify(body)).not.toContain('@example.com');
  });

  it('is members-only', async () => {
    expectResponse(
      await casey.request('GET', `/groups/${groupId}/members`),
      'listGroupMembers',
      404,
      'GROUP_NOT_FOUND',
    );
  });
});

describe('PATCH /groups/{groupId}/members/{userId}', () => {
  const setRole = (p: Player, target: Player, role: string) =>
    p.request('PATCH', `/groups/${groupId}/members/${target.id}`, { body: { role } });

  it('lets the owner promote and demote', async () => {
    const promoted = expectResponse(await setRole(riley, priya, 'admin'), 'updateGroupMember', 200);
    expect(promoted).toMatchObject({ user: { id: priya.id }, role: 'admin' });
    expect(expectResponse(await setRole(riley, sam, 'member'), 'updateGroupMember', 200).role).toBe(
      'member',
    );
  });

  it('forbids admins from changing roles', async () => {
    expectResponse(
      await setRole(sam, priya, 'admin'),
      'updateGroupMember',
      403,
      'INSUFFICIENT_GROUP_ROLE',
    );
  });

  it("won't change the owner's role or touch non-members", async () => {
    // The owner can't demote themself; they must transfer ownership.
    expectResponse(
      await setRole(riley, riley, 'member'),
      'updateGroupMember',
      409,
      'OWNER_ROLE_FIXED',
    );
    expectResponse(
      await setRole(riley, casey, 'admin'),
      'updateGroupMember',
      404,
      'MEMBER_NOT_FOUND',
    );
  });

  it("can't grant ownership through a role change", async () => {
    expectResponse(
      await setRole(riley, priya, 'owner'),
      'updateGroupMember',
      400,
      'VALIDATION_FAILED',
    );
  });
});

describe('DELETE /groups/{groupId}/members/{userId} (permission matrix, feature doc §4.4.2)', () => {
  const remove = (p: Player, target: Player) =>
    p.request('DELETE', `/groups/${groupId}/members/${target.id}`);

  it.each<[string, () => [Player, Player], number]>([
    ['owner removes an admin', () => [riley, sam], 204],
    ['owner removes a member', () => [riley, priya], 204],
    ['admin removes a member', () => [sam, priya], 204],
    ['admin removes the owner', () => [sam, riley], 403],
    ['member removes a member', () => [priya, jordan], 403],
    ['member removes the owner', () => [priya, riley], 403],
    ['member leaves', () => [priya, priya], 204],
    ['admin leaves', () => [sam, sam], 204],
  ])('%s → %i', async (_label, who, status) => {
    const [actor, target] = who();
    const res = await remove(actor, target);
    expectResponse(
      res,
      'removeGroupMember',
      status,
      status === 403 ? 'INSUFFICIENT_GROUP_ROLE' : undefined,
    );
    if (status === 204) {
      expectResponse(await target.request('GET', `/groups/${groupId}`), 'getGroup', 404);
    }
  });

  it('stops the owner leaving without a transfer (BR-7)', async () => {
    expectResponse(await remove(riley, riley), 'removeGroupMember', 409, 'OWNER_CANNOT_LEAVE');
  });

  it('answers 404 for someone who is not a member', async () => {
    expectResponse(await remove(riley, casey), 'removeGroupMember', 404, 'MEMBER_NOT_FOUND');
    expectResponse(await remove(casey, priya), 'removeGroupMember', 404, 'GROUP_NOT_FOUND');
  });
});

describe('GET /users/lookup', () => {
  it('finds users by exact username or case-insensitive email, never exposing the email', async () => {
    const byName = expectResponse(
      await riley.request('GET', '/users/lookup?username=casey'),
      'lookupUser',
      200,
    );
    expect(byName).toEqual({
      id: casey.id,
      username: 'casey',
      displayName: 'Casey',
      avatarUrl: null,
    });
    const byEmail = expectResponse(
      await riley.request('GET', '/users/lookup?email=Casey@Example.com'),
      'lookupUser',
      200,
    );
    expect(byEmail.id).toBe(casey.id);
  });

  it('does no partial matching', async () => {
    expectResponse(
      await riley.request('GET', '/users/lookup?username=case'),
      'lookupUser',
      404,
      'USER_NOT_FOUND',
    );
  });

  it('needs exactly one query parameter', async () => {
    expectResponse(
      await riley.request('GET', '/users/lookup'),
      'lookupUser',
      400,
      'LOOKUP_QUERY_INVALID',
    );
    expectResponse(
      await riley.request('GET', '/users/lookup?username=casey&email=casey@example.com'),
      'lookupUser',
      400,
      'LOOKUP_QUERY_INVALID',
    );
  });
});
